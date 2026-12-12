begin;

-- The same calculation serves read-only previews and transactional placement.
create function kph_private.calculate_order(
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
    select array_agg(b.id order by b.delivery_priority) into candidates
    from (
      select br.id, br.delivery_priority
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
revoke execute on function kph_private.calculate_order(jsonb,public.fulfillment_method,public.payment_method,jsonb,uuid,uuid,date,text,boolean,uuid,boolean)
from public,anon,authenticated;

create or replace function public.place_order(
  p_key uuid,
  p_lines jsonb,
  p_method public.fulfillment_method,
  p_payment public.payment_method,
  p_contact jsonb,
  p_destination jsonb default null,
  p_zone uuid default null,
  p_branch uuid default null,
  p_pickup_date date default null,
  p_voucher text default null,
  p_walk_in boolean default false
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  customer_key uuid;
  payload jsonb;
  prior kph_private.order_request_keys%rowtype;
  cart jsonb;
  branch_key uuid;
  calculated jsonb;
  voucher_code text := nullif(upper(btrim(p_voucher)), '');
  subtotal bigint;
  discount bigint := 0;
  shipping bigint := 0;
  order_key uuid;
  expires_at timestamptz;
  destination jsonb;
begin
  if caller is null or not kph_private.is_verified() then
    raise exception 'Verified sign-in required' using errcode = '42501';
  end if;
  if p_key is null or p_method is null or p_payment is null or p_walk_in is null
    or jsonb_typeof(p_lines) is distinct from 'array'
    or jsonb_typeof(p_contact) is distinct from 'object'
    or nullif(btrim(p_contact->>'name'), '') is null then
    raise exception 'Order details are incomplete' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception 'Order must have between 1 and 100 lines' using errcode = '22023';
  end if;
  if exists (
    select from jsonb_array_elements(p_lines) as l(line)
    where case when jsonb_typeof(l.line) <> 'object' then true
      else l.line - 'variant_id' - 'quantity' <> '{}'::jsonb
        or jsonb_typeof(l.line->'quantity') is distinct from 'number'
        or coalesce(l.line->>'quantity', '') !~ '^[1-9][0-9]{0,3}$'
        or jsonb_typeof(l.line->'variant_id') is distinct from 'string'
    end
  ) then
    raise exception 'Each line requires only a variant ID and integer quantity' using errcode = '22023';
  end if;
  if p_walk_in then
    if p_branch is null or not kph_private.can_operate_branch(p_branch) then
      raise exception 'Walk-in orders require an assigned branch' using errcode = '42501';
    end if;
  else
    select c.id into customer_key from public.customers c
    where c.auth_user_id = caller and c.archived_at is null;
    if not found then raise exception 'Linked customer required' using errcode = '42501'; end if;
  end if;

  payload := jsonb_build_array(
    p_lines, p_method, p_payment, p_contact, p_destination, p_zone, p_branch,
    p_pickup_date, voucher_code, p_walk_in
  );
  insert into kph_private.order_request_keys(actor_id, request_key, request_payload)
  values (caller, p_key, payload)
  on conflict (actor_id, request_key) do nothing;
  select * into strict prior from kph_private.order_request_keys k
  where k.actor_id = caller and k.request_key = p_key for update;
  if prior.request_payload <> payload then
    raise exception 'Order request key was used with different details' using errcode = '22023';
  end if;
  if prior.order_id is not null then return prior.order_id; end if;

  calculated := kph_private.calculate_order(p_lines,p_method,p_payment,p_destination,p_zone,p_branch,
    p_pickup_date,p_voucher,p_walk_in,customer_key,true);
  cart := calculated->'cart';
  branch_key := (calculated->>'branch')::uuid;
  destination := calculated->'destination';
  subtotal := (calculated->>'subtotal')::bigint;
  discount := (calculated->>'discount')::bigint;
  shipping := (calculated->>'shipping')::bigint;

  if p_payment in ('gcash', 'maya', 'bank_transfer') then
    select statement_timestamp() + electronic_expiry into strict expires_at from public.business_settings;
  end if;

  insert into public.orders (
    customer_id, branch_id, placed_by, walk_in, method, contact_snapshot, destination_snapshot,
    shipping_zone_id, shipping_rule_version, preferred_pickup_date, unpaid_expires_at,
    subtotal_centavos, discount_centavos, shipping_centavos, voucher_snapshot
  ) values (
    customer_key, branch_key, caller, p_walk_in, p_method, p_contact, destination,
    p_zone, (calculated->>'rules_version')::int, p_pickup_date, expires_at, subtotal, discount, shipping,
    nullif(calculated->'voucher_snapshot','null'::jsonb)
  ) returning id into order_key;
  insert into public.order_items (
    order_id, variant_id, name_snapshot, artist_snapshot, sku_snapshot, variant_snapshot, quantity, unit_price_centavos
  )
  select order_key, l.variant_id, l.name, l.artist, l.sku, l.label, l.quantity, l.price_centavos
  from jsonb_to_recordset(cart) as l(
    variant_id uuid, name text, artist text, sku text, label text, quantity integer, price_centavos bigint
  );

  update public.inventory i set reserved = i.reserved + l.quantity from public.order_items l
  where l.order_id = order_key and i.branch_id = branch_key and i.variant_id = l.variant_id;
  insert into public.inventory_reservations(order_id, branch_id, variant_id, quantity)
  select order_key, branch_key, l.variant_id, l.quantity from public.order_items l where l.order_id = order_key;
  insert into public.inventory_movements(branch_id, variant_id, order_id, actor_id, reason, on_hand_delta, reserved_delta)
  select branch_key, l.variant_id, order_key, caller, 'Order placed', 0, l.quantity
  from public.order_items l where l.order_id = order_key;
  if calculated->>'voucher_id' is not null then
    insert into public.voucher_redemptions(order_id, voucher_id, customer_id) values (order_key, (calculated->>'voucher_id')::uuid, customer_key);
  end if;
  insert into public.payments(order_id, method, expected_centavos)
  values (order_key, p_payment, subtotal - discount + shipping);

  perform kph_private.record_order_event(order_key, null, 'placed', null, null, 'Order placed', 'order_placed');
  insert into public.order_events(order_id, actor_id, new_payment, reason)
  values (order_key, caller, 'unpaid', 'Initial payment state');
  update kph_private.order_request_keys k set order_id = order_key
  where k.actor_id = caller and k.request_key = p_key;
  return order_key;
end;
$$;


commit;
