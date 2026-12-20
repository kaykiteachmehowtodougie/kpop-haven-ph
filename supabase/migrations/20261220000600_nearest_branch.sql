-- Delivery orders go to the nearest branch that has every item. Run after 20261220000400_delivery_areas.sql.
-- Distance is a straight line between town centres, not road distance.
begin;

alter table kph_private.checkout_delivery_areas add column latitude numeric, add column longitude numeric;
update kph_private.checkout_delivery_areas a set latitude = t.lat, longitude = t.lon
from (values
  ('bacolod', 10.677, 122.951),
  ('bago', 10.538, 122.838),
  ('binalbagan', 10.194, 122.862),
  ('cadiz', 10.951, 123.289),
  ('calatrava', 10.592, 123.479),
  ('candoni', 9.834, 122.648),
  ('cauayan', 9.975, 122.623),
  ('enrique b. magalona', 10.876, 122.983),
  ('escalante', 10.841, 123.499),
  ('himamaylan', 10.1, 122.87),
  ('hinigaran', 10.27, 122.85),
  ('hinoba-an', 9.6, 122.47),
  ('ilog', 10.025, 122.767),
  ('isabela', 10.2, 122.99),
  ('kabankalan', 9.99, 122.813),
  ('la carlota', 10.423, 122.921),
  ('la castellana', 10.323, 123.022),
  ('manapla', 10.958, 123.123),
  ('moises padilla', 10.271, 123.079),
  ('murcia', 10.606, 123.042),
  ('pontevedra', 10.37, 122.868),
  ('pulupandan', 10.519, 122.801),
  ('sagay', 10.897, 123.417),
  ('salvador benedicto', 10.541, 123.228),
  ('san carlos', 10.48, 123.418),
  ('san enrique', 10.415, 122.855),
  ('silay', 10.8, 122.976),
  ('sipalay', 9.752, 122.404),
  ('talisay', 10.737, 122.967),
  ('toboso', 10.715, 123.516),
  ('valladolid', 10.465, 122.828),
  ('victorias', 10.901, 123.071)
) t(city, lat, lon)
where a.city = t.city and a.province = 'negros occidental';

-- Each branch sits in the town it is named after.
create function kph_private.branch_distance(p_branch uuid, p_destination jsonb) returns numeric
language sql stable security definer set search_path = ''
as $$
  select (buyer.latitude - shop.latitude) ^ 2 + 0.967 * (buyer.longitude - shop.longitude) ^ 2
  from public.branches b
  join kph_private.checkout_delivery_areas shop on shop.city = b.code and shop.province = 'negros occidental'
  join kph_private.checkout_delivery_areas buyer
    on buyer.city = lower(btrim(p_destination->>'city'))
    and buyer.province = lower(btrim(p_destination->>'province'))
    and buyer.postal_code = btrim(p_destination->>'postalCode')
  where b.id = p_branch
$$;
revoke execute on function kph_private.branch_distance(uuid, jsonb) from public, anon, authenticated;

create or replace function kph_private.calculate_order(
  p_lines jsonb,p_method public.fulfillment_method,p_payment public.payment_method,
  p_destination jsonb,p_zone uuid,p_branch uuid,p_pickup_date date,p_voucher text,
  p_walk_in boolean,customer_key uuid,p_lock boolean
) returns jsonb language plpgsql set search_path = ''
as $$
declare
  cart jsonb;
  branch_key uuid;
  candidates uuid[];
  zone public.shipping_zones%rowtype;
  rules public.shipping_rules%rowtype;
  voucher public.vouchers%rowtype;
  voucher_code text := nullif(upper(btrim(p_voucher)), '');
  qualifying bigint;
  subtotal bigint;
  discount bigint := 0;
  shipping bigint := 0;
  item_count integer;
  destination jsonb;
  methods public.payment_method[];
begin
  select jsonb_agg(to_jsonb(grouped) order by grouped.variant_id), count(*)
  into cart, item_count
  from (
    select l.variant_id, sum(l.quantity)::integer as quantity
    from jsonb_to_recordset(p_lines) as l(variant_id uuid, quantity integer)
    group by l.variant_id
  ) grouped;
  if exists (select from jsonb_to_recordset(cart) as l(variant_id uuid, quantity integer)
             where l.quantity not between 1 and 1000) then
    raise exception 'Variant quantity exceeds the order limit' using errcode = '22023';
  end if;

  -- Block concurrent edits to the exact pricing, catalog and policy rows read by checkout.
  if p_lock then
    perform v.id from jsonb_to_recordset(cart) as l(variant_id uuid, quantity integer)
  join public.product_variants v on v.id = l.variant_id
  join public.products p on p.id = v.product_id
  join public.categories c on c.id = p.category_id
  order by v.id for share of v, p, c;
  end if;

  select jsonb_agg(to_jsonb(available) order by available.variant_id),
         sum(available.quantity * available.price_centavos), count(*)
  into cart, subtotal, item_count
  from (
    select v.id as variant_id, l.quantity, v.price_centavos, v.sku, v.label,
           p.name, p.category_id, a.name as artist
    from jsonb_to_recordset(cart) as l(variant_id uuid, quantity integer)
    left join public.product_variants v on v.id = l.variant_id and v.sellable
    left join public.products p on p.id = v.product_id and p.published and p.archived_at is null
    left join public.categories c on c.id = p.category_id and not c.display_only
    left join public.artists a on a.id = p.artist_id
    order by v.id
  ) available;
  if item_count = 0 or exists (
    select from jsonb_array_elements(cart) l where l->>'variant_id' is null or l->>'category_id' is null
  ) then
    raise exception 'A variant is unavailable' using errcode = '22023';
  end if;
  -- The category eligibility join above must reject display-only categories even with a sellable variant.
  if exists (select from jsonb_to_recordset(cart) as l(category_id uuid)
             join public.categories c on c.id = l.category_id where c.display_only) then
    raise exception 'A variant is unavailable' using errcode = '22023';
  end if;

  select * into strict rules from public.shipping_rules where active for share;
  if p_method = 'delivery' then
    if p_pickup_date is not null or (not p_walk_in and p_branch is not null)
      or jsonb_typeof(p_destination) is distinct from 'object'
      or p_payment = 'cash_pickup' then
      raise exception 'Invalid delivery or payment details' using errcode = '22023';
    end if;
    select * into zone from public.shipping_zones z where z.id = p_zone and z.enabled for share;
    if not found or (p_payment = 'cod' and (not zone.cod_enabled or subtotal > rules.cod_max_centavos)) then
      raise exception 'Delivery or payment method unavailable for this order' using errcode = '22023';
    end if;
    select array_agg(b.id order by b.distance nulls last, b.delivery_priority) into candidates
    from (
      select br.id, br.delivery_priority, kph_private.branch_distance(br.id, p_destination) as distance
      from public.branches br join public.branch_shipping_zones bz on bz.branch_id = br.id
      where br.active and bz.zone_id = zone.id and (not p_walk_in or br.id = p_branch)
      order by br.id for share of br, bz
    ) b;
    destination := p_destination || jsonb_build_object('zone', zone.name);
  else
    if p_zone is not null or p_destination is not null or p_payment = 'cod' then
      raise exception 'Invalid pickup or payment details' using errcode = '22023';
    end if;
    select jsonb_build_object('branch', b.name, 'address', l.address, 'hours', l.hours)
    into destination
    from public.branches b join public.pickup_locations l on l.branch_id = b.id
    where b.id = p_branch and b.active and l.enabled and (p_payment <> 'cash_pickup' or l.cash_enabled)
    for share of b, l;
    if not found then raise exception 'Pickup or payment method unavailable' using errcode = '22023'; end if;
    candidates := array[p_branch];
  end if;

  if voucher_code is not null then
    if p_lock then perform from public.vouchers v where v.code = voucher_code for update; end if;
    select * into voucher from public.vouchers v where v.code = voucher_code;
    if not found or not voucher.enabled or statement_timestamp() < voucher.starts_at
       or statement_timestamp() >= voucher.expires_at then
      raise exception 'Voucher is unavailable' using errcode = '22023';
    end if;
    select coalesce(sum(l.quantity * l.price_centavos), 0) into qualifying
    from jsonb_to_recordset(cart) as l(category_id uuid, quantity integer, price_centavos bigint)
    where not exists (select from public.voucher_categories vc where vc.voucher_id = voucher.id)
       or exists (select from public.voucher_categories vc where vc.voucher_id = voucher.id and vc.category_id = l.category_id);
    if qualifying = 0 or qualifying < voucher.minimum_centavos
      or (voucher.kind = 'free_shipping' and p_method <> 'delivery')
      or (voucher.maximum_uses is not null and voucher.maximum_uses <= (
        select count(*) from public.voucher_redemptions r where r.voucher_id = voucher.id and r.state <> 'released'
      ))
      or (voucher.per_customer_uses is not null and (customer_key is null or voucher.per_customer_uses <= (
        select count(*) from public.voucher_redemptions r
        where r.voucher_id = voucher.id and r.customer_id = customer_key and r.state <> 'released'
      ))) then
      raise exception 'Order does not qualify for this voucher' using errcode = '22023';
    end if;
    discount := case voucher.kind
      when 'percentage' then ((qualifying * voucher.amount + 5000) / 10000)
      when 'fixed' then least(qualifying, voucher.amount)
      else 0
    end;
  end if;

  if p_method = 'delivery' and subtotal - discount < rules.free_threshold_centavos
    and voucher.kind is distinct from 'free_shipping' then
    shipping := rules.shipping_centavos;
  end if;

  -- All contenders lock candidate rows in the same global order, then check fresh availability.
  if p_lock then
    perform i.branch_id from public.inventory i
  join jsonb_to_recordset(cart) as l(variant_id uuid) on l.variant_id = i.variant_id
  where i.branch_id = any(candidates)
  order by i.branch_id, i.variant_id for no key update of i;
  end if;
  select c.branch into branch_key
  from unnest(candidates) with ordinality c(branch, priority)
  where not exists (
    select from jsonb_to_recordset(cart) as l(variant_id uuid, quantity integer)
    left join public.inventory i on i.branch_id = c.branch and i.variant_id = l.variant_id
    where i.available is null or i.available < l.quantity
  )
  order by c.priority limit 1;
  if branch_key is null then
    raise exception 'No eligible branch can fulfill the entire order' using errcode = 'P0001';
  end if;

  methods := case when p_method = 'delivery' then
    case when zone.cod_enabled and subtotal <= rules.cod_max_centavos then
      array['gcash','maya','bank_transfer','cod']::public.payment_method[]
    else array['gcash','maya','bank_transfer']::public.payment_method[] end
  else
    case when exists (select from public.pickup_locations l where l.branch_id = branch_key and l.cash_enabled) then
      array['gcash','maya','bank_transfer','cash_pickup']::public.payment_method[]
    else array['gcash','maya','bank_transfer']::public.payment_method[] end
  end;
  return jsonb_build_object(
    'cart',cart,'branch',branch_key,'destination',destination,'rules_version',rules.version,
    'voucher_id',voucher.id,'voucher_snapshot',case when voucher.id is not null then jsonb_build_object(
      'code',voucher.code,'kind',voucher.kind,'amount',voucher.amount,'discount_centavos',discount
    ) end,
    'subtotal',subtotal,'discount',discount,'shipping',shipping,'payment_methods',methods
  );
end;
$$;

commit;
