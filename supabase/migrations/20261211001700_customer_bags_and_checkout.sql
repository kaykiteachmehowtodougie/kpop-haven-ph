begin;

create table kph_private.customer_bags (
  customer_id uuid primary key references public.customers(id) on delete cascade,
  revision integer not null default 0,
  lines jsonb not null default '[]'
);

create table kph_private.checkout_submissions (
  customer_id uuid references public.customers(id) on delete cascade,
  request_id uuid,
  review_key text not null,
  order_id uuid unique references public.orders(id),
  primary key (customer_id, request_id)
);

-- Delivery matches approved address rules on the server. Only fictional mappings are seeded here.
create table kph_private.checkout_delivery_areas (
  city text not null,
  province text not null,
  postal_code text not null,
  zone_id uuid not null references public.shipping_zones(id),
  primary key (city, province, postal_code)
);
insert into kph_private.checkout_delivery_areas(city,province,postal_code,zone_id)
select case code when 'dev-cod' then 'fixture city' else 'fixture delivery city' end,
       'fixture province','0000',id
from public.shipping_zones where code in ('dev-cod','dev-delivery') and name like 'DEV ONLY %';

alter table kph_private.customer_bags enable row level security;
alter table kph_private.checkout_submissions enable row level security;
alter table kph_private.checkout_delivery_areas enable row level security;
revoke all on kph_private.customer_bags,kph_private.checkout_submissions,kph_private.checkout_delivery_areas
from public,anon,authenticated;

create function kph_private.checkout_customer()
returns uuid language plpgsql security definer set search_path = ''
as $$
declare customer uuid;
begin
  select customer_id into customer from public.read_account_access() where access_role='customer';
  if customer is null then raise exception 'A verified customer account is required' using errcode='42501'; end if;
  return customer;
end;
$$;

create function kph_private.valid_bag(p_lines jsonb)
returns void language plpgsql set search_path = ''
as $$
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) > 100 then
    raise exception 'A bag can have at most 100 variants' using errcode='22023';
  end if;
  if exists (
    select from jsonb_to_recordset(p_lines) l("variantId" uuid, quantity numeric)
    where l."variantId" is null or l.quantity is null or l.quantity <> trunc(l.quantity) or l.quantity not between 1 and 1000
  ) or exists (
    select from jsonb_to_recordset(p_lines) l("variantId" uuid) group by l."variantId" having count(*) > 1
  ) then raise exception 'Invalid bag variant or quantity' using errcode='22023'; end if;
end;
$$;

create function public.read_checkout_bag()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce((select jsonb_build_object('revision',b.revision,'lines',b.lines)
    from kph_private.customer_bags b where b.customer_id = c.id),
    jsonb_build_object('revision',0,'lines','[]'::jsonb))
  from kph_private.checkout_customer() c(id);
$$;

create function public.write_checkout_bag(p_lines jsonb,p_revision integer,p_merge boolean default false)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  customer uuid := kph_private.checkout_customer();
  bag kph_private.customer_bags%rowtype;
  next_lines jsonb;
begin
  perform kph_private.valid_bag(p_lines);
  insert into kph_private.customer_bags(customer_id) values (customer) on conflict do nothing;
  select * into strict bag from kph_private.customer_bags where customer_id=customer for update;
  if bag.revision is distinct from p_revision then
    raise exception 'Your bag changed in another tab. Review it and try again.' using errcode='40001';
  end if;
  with previous as (select * from jsonb_to_recordset(bag.lines) l("variantId" uuid,quantity integer,"priceAtAdd" bigint)),
  requested as (
    select l."variantId" as variant, l.quantity from jsonb_to_recordset(p_lines) l("variantId" uuid,quantity integer)
    union all select l."variantId",l.quantity from previous l where p_merge
  ), merged as (select variant,max(quantity) as quantity from requested group by variant)
  select coalesce(jsonb_agg(jsonb_build_object(
    'productId',v.product_id,'variantId',v.id,'quantity',m.quantity,
    'priceAtAdd',coalesce(old."priceAtAdd",v.price_centavos)) order by v.id),'[]'::jsonb)
  into next_lines from merged m join public.product_variants v on v.id=m.variant
  join public.products p on p.id=v.product_id join public.categories c on c.id=p.category_id
  left join previous old on old."variantId"=v.id
  where old."variantId" is not null or (v.sellable and p.published and p.archived_at is null and not c.display_only);

  perform kph_private.valid_bag(next_lines);
  if next_lines is distinct from bag.lines then
    update kph_private.customer_bags set lines=next_lines,revision=revision+1 where customer_id=customer returning * into bag;
  end if;
  return jsonb_build_object('revision',bag.revision,'lines',bag.lines);
end;
$$;

-- Public customers can ask if a quantity is possible, without seeing stock counts per branch.
create function public.review_storefront_bag(p_lines jsonb)
returns table(variant_id uuid, price_centavos bigint, availability text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform kph_private.valid_bag(p_lines);
  return query select l."variantId",
    case when p.id is not null and c.id is not null then v.price_centavos end,
    case when p.id is null or c.id is null then 'unavailable'
      when exists (select from public.inventory i join public.branches b on b.id=i.branch_id and b.active
                    where i.variant_id=v.id and i.available>=l.quantity) then 'available'
      when exists (select from public.inventory i join public.branches b on b.id=i.branch_id and b.active
                    where i.variant_id=v.id and i.available>0) then 'insufficient'
      else 'sold_out' end
  from jsonb_to_recordset(p_lines) l("variantId" uuid,quantity integer)
  left join public.product_variants v on v.id=l."variantId" and v.sellable
  left join public.products p on p.id=v.product_id and p.published and p.archived_at is null
  left join public.categories c on c.id=p.category_id and not c.display_only;
end;
$$;

create function public.read_checkout_options()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare customer uuid := kph_private.checkout_customer();
begin
  return jsonb_build_object(
    'pickup',coalesce((select jsonb_agg(jsonb_build_object('id', b.id,'name',b.name,'address',l.address) order by b.delivery_priority)
      from public.branches b join public.pickup_locations l on l.branch_id=b.id where b.active and l.enabled),'[]'::jsonb),
    'fixture_account',exists(select from public.customers c where c.id=customer and c.email in
      ('phase6-customer-a@example.invalid','phase6-customer-b@example.invalid','dev-customer-a@example.invalid','dev-customer-b@example.invalid')),
    'recipient',(select display_name from public.customers where id=customer),
    'phone',(select phone from public.customers where id=customer)
  );
end;
$$;

create function kph_private.checkout_details(
  p_customer uuid,p_method public.fulfillment_method,p_address uuid,p_branch uuid,
  p_name text,p_phone text,p_notes text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  address_fields jsonb;
  zone uuid;
begin
  if char_length(coalesce(p_notes,'')) > 500 then raise exception 'Keep order notes within 500 characters.' using errcode='22023'; end if;
  if p_method='delivery' then
    select a.address into address_fields from public.customer_addresses a
      where a.id=p_address and a.customer_id=p_customer for share;
    if not found then raise exception 'Select an address from your own address book.' using errcode='42501'; end if;
    if exists (select from unnest(array['recipient','phone','street','city','province','postalCode']) f(key)
               where nullif(btrim(address_fields->>f.key),'') is null) then
      raise exception 'Complete the recipient, phone and delivery address in your address book.' using errcode='22023';
    end if;
    select a.zone_id into zone from kph_private.checkout_delivery_areas a
      join public.shipping_zones z on z.id=a.zone_id and z.enabled
      where a.city=lower(btrim(address_fields->>'city')) and a.province=lower(btrim(address_fields->>'province'))
        and a.postal_code=btrim(address_fields->>'postalCode') for share of a,z;
    if not found then raise exception 'Delivery is unavailable for this address. Choose an approved test address or pickup.' using errcode='22023'; end if;
    p_name := address_fields->>'recipient';
    p_phone := address_fields->>'phone';
  elsif p_method='pickup' then
    if p_branch is null then raise exception 'Select a pickup branch.' using errcode='22023'; end if;
  else
    raise exception 'Select delivery or pickup.' using errcode='22023';
  end if;
  if nullif(btrim(p_name),'') is null or nullif(btrim(p_phone),'') is null then
    raise exception 'Enter the recipient name and phone number.' using errcode='22023';
  end if;
  return jsonb_build_object(
    'contact',jsonb_strip_nulls(jsonb_build_object('name',btrim(p_name),'phone',btrim(p_phone),'notes',nullif(btrim(p_notes),''))),
    'address',address_fields,'zone',zone
  );
end;
$$;

create function kph_private.order_review_key(
  p_items jsonb,p_branch uuid,p_method public.fulfillment_method,p_payment public.payment_method,
  p_contact jsonb,p_destination jsonb,p_date date,p_voucher jsonb,p_subtotal bigint,p_discount bigint,p_shipping bigint
) returns text language sql immutable set search_path = ''
as $$
  select md5(jsonb_build_array(
    (select jsonb_agg(jsonb_build_array(l.variant_id,l.quantity,l.price_centavos) order by l.variant_id)
     from jsonb_to_recordset(p_items) l(variant_id uuid,quantity integer,price_centavos bigint)),
    p_branch,p_method,p_payment,p_contact,p_destination,p_date,nullif(p_voucher,'null'::jsonb),
    p_subtotal,p_discount,p_shipping
  )::text);
$$;

create function public.review_checkout(
  p_revision integer,p_method public.fulfillment_method,p_payment public.payment_method,
  p_address uuid default null,p_branch uuid default null,p_date date default null,
  p_voucher text default null,p_name text default '',p_phone text default '',p_notes text default ''
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  customer uuid := kph_private.checkout_customer();
  bag kph_private.customer_bags%rowtype;
  order_lines jsonb;
  details jsonb;
  calculation jsonb;
  branch_name text;
begin
  select * into bag from kph_private.customer_bags where customer_id=customer;
  if not found or bag.lines='[]'::jsonb then raise exception 'Add items before checkout.' using errcode='22023'; end if;
  if bag.revision is distinct from p_revision then raise exception 'Your bag changed. Review the latest items.' using errcode='40001'; end if;
  if p_payment is null then raise exception 'Select a payment method.' using errcode='22023'; end if;
  details := kph_private.checkout_details(customer,p_method,p_address,p_branch,p_name,p_phone,p_notes);
  select jsonb_agg(jsonb_build_object('variant_id',l."variantId",'quantity',l.quantity) order by l."variantId")
  into order_lines from jsonb_to_recordset(bag.lines) l("variantId" uuid,quantity integer);
  calculation := kph_private.calculate_order(order_lines,p_method,p_payment,nullif(details->'address','null'::jsonb),
    (details->>'zone')::uuid,p_branch,p_date,p_voucher,false,customer,false);
  select name into branch_name from public.branches where id=(calculation->>'branch')::uuid;
  return (calculation - 'destination' - 'voucher_id' - 'rules_version') || jsonb_build_object(
    'branch_name',branch_name,
    'key',kph_private.order_review_key(calculation->'cart',(calculation->>'branch')::uuid,p_method,p_payment,
      details->'contact',calculation->'destination',p_date,calculation->'voucher_snapshot',
      (calculation->>'subtotal')::bigint,(calculation->>'discount')::bigint,(calculation->>'shipping')::bigint));
end;
$$;

create function public.submit_checkout(
  p_request uuid,p_expected text,p_revision integer,p_method public.fulfillment_method,p_payment public.payment_method,
  p_address uuid default null,p_branch uuid default null,p_date date default null,
  p_voucher text default null,p_name text default '',p_phone text default '',p_notes text default ''
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  customer uuid := kph_private.checkout_customer();
  submission kph_private.checkout_submissions%rowtype;
  bag kph_private.customer_bags%rowtype;
  order_lines jsonb;
  placed_lines jsonb;
  details jsonb;
  placed_order uuid;
  placed public.orders%rowtype;
begin
  -- Hosted placement is restricted to the existing fictional development customers.
  if not exists (select from public.customers c where c.id=customer and c.email in
    ('phase6-customer-a@example.invalid','phase6-customer-b@example.invalid','dev-customer-a@example.invalid','dev-customer-b@example.invalid')) then
    raise exception 'Order placement is enabled only for fictional development customers.' using errcode='42501';
  end if;
  if p_request is null or p_expected is null or p_expected !~ '^[a-f0-9]{32}$' then
    raise exception 'Review the current total before placing the order.' using errcode='22023';
  end if;
  insert into kph_private.checkout_submissions(customer_id,request_id,review_key)
    values (customer,p_request,p_expected) on conflict do nothing;
  select * into strict submission from kph_private.checkout_submissions
    where customer_id=customer and request_id=p_request for update;
  if submission.review_key is distinct from p_expected then
    raise exception 'This checkout request belongs to a different review.' using errcode='22023';
  end if;
  if submission.order_id is not null then return submission.order_id; end if;
  select * into bag from kph_private.customer_bags where customer_id=customer for update;
  if not found or bag.revision is distinct from p_revision then
    raise exception 'Your bag changed. Review the latest items.' using errcode='40001';
  end if;
  details := kph_private.checkout_details(customer,p_method,p_address,p_branch,p_name,p_phone,p_notes);
  select jsonb_agg(jsonb_build_object('variant_id',l."variantId",'quantity',l.quantity) order by l."variantId")
  into order_lines from jsonb_to_recordset(bag.lines) l("variantId" uuid,quantity integer);
  placed_order := public.place_order(p_request,order_lines,p_method,p_payment,details->'contact',
    nullif(details->'address','null'::jsonb),(details->>'zone')::uuid,p_branch,p_date,p_voucher,false);
  select * into strict placed from public.orders where id=placed_order and customer_id=customer;
  select jsonb_agg(jsonb_build_object('variant_id',i.variant_id,'quantity',i.quantity,'price_centavos',i.unit_price_centavos))
  into placed_lines from public.order_items i where i.order_id=placed_order;
  if kph_private.order_review_key(placed_lines,placed.branch_id,placed.method,p_payment,placed.contact_snapshot,
    placed.destination_snapshot,placed.preferred_pickup_date,placed.voucher_snapshot,placed.subtotal_centavos,
    placed.discount_centavos,placed.shipping_centavos) is distinct from p_expected then
    raise exception 'Prices, availability or checkout details changed. Review the updated order before confirming.' using errcode='22023';
  end if;
  update kph_private.checkout_submissions set order_id=placed_order where customer_id=customer and request_id=p_request;
  update kph_private.customer_bags set lines='[]',revision=revision+1 where customer_id=customer;
  return placed_order;
end;
$$;

create function public.find_checkout_order(p_request uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select s.order_id from kph_private.checkout_submissions s
  where s.customer_id=(select kph_private.checkout_customer()) and s.request_id=p_request;
$$;

revoke execute on function kph_private.checkout_customer(),kph_private.valid_bag(jsonb),
  kph_private.checkout_details(uuid,public.fulfillment_method,uuid,uuid,text,text,text),
  kph_private.order_review_key(jsonb,uuid,public.fulfillment_method,public.payment_method,jsonb,jsonb,date,jsonb,bigint,bigint,bigint)
from public,anon,authenticated;
revoke execute on function public.read_checkout_bag(),public.write_checkout_bag(jsonb,integer,boolean),
  public.review_storefront_bag(jsonb),public.read_checkout_options(),public.find_checkout_order(uuid),
  public.review_checkout(integer,public.fulfillment_method,public.payment_method,uuid,uuid,date,text,text,text,text),
  public.submit_checkout(uuid,text,integer,public.fulfillment_method,public.payment_method,uuid,uuid,date,text,text,text,text)
from public,anon,authenticated;
grant execute on function public.review_storefront_bag(jsonb) to anon,authenticated;
grant execute on function public.read_checkout_bag(),public.write_checkout_bag(jsonb,integer,boolean),
  public.read_checkout_options(),public.find_checkout_order(uuid),
  public.review_checkout(integer,public.fulfillment_method,public.payment_method,uuid,uuid,date,text,text,text,text),
  public.submit_checkout(uuid,text,integer,public.fulfillment_method,public.payment_method,uuid,uuid,date,text,text,text,text)
to authenticated;

commit;
