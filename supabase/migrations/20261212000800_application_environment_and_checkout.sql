begin;

create table kph_private.application_configuration (
  singleton boolean primary key default true check (singleton),
  environment text not null check (environment in ('unconfigured','development','staging','production')),
  ordering_mode text not null check (
    ordering_mode='disabled'
    or (ordering_mode='fixtures' and environment in ('development','staging'))
    or (ordering_mode='live' and environment='production')
  )
);
insert into kph_private.application_configuration(environment,ordering_mode) values ('unconfigured','disabled');

create table kph_private.checkout_fixture_accounts (
  account_id uuid primary key references auth.users(id) on delete cascade,
  customer_checkout boolean not null default false,
  walk_in boolean not null default false,
  check (customer_checkout or walk_in)
);
revoke all on kph_private.application_configuration,kph_private.checkout_fixture_accounts from public,anon,authenticated;

create function kph_private.application_environment() returns text
language sql stable set search_path = ''
as $$
  select case
    when c.environment in ('development','staging') and r.environment='development' then c.environment
    when c.environment='production' and r.environment='production' then 'production'
    else 'unconfigured'
  end
  from kph_private.application_configuration c cross join kph_private.reporting_configuration r
  where c.singleton and r.singleton
$$;

create function public.read_application_environment() returns text
language sql stable security definer set search_path = ''
as $$ select coalesce(kph_private.application_environment(),'unconfigured') $$;

create function kph_private.ordering_allowed(p_walk_in boolean) returns boolean
language sql stable set search_path = ''
as $$
  select coalesce((
    select c.environment=kph_private.application_environment()
      and exists (select from public.read_account_access() a where
        case when p_walk_in then a.access_role in ('admin','staff')
          else a.access_role='customer' and a.customer_id is not null end)
      and (c.ordering_mode='live' or (c.ordering_mode='fixtures' and exists (
        select from kph_private.checkout_fixture_accounts f where f.account_id=auth.uid()
          and case when p_walk_in then f.walk_in else f.customer_checkout end
      )))
    from kph_private.application_configuration c where c.singleton
  ),false)
$$;

create function kph_private.require_ordering(p_walk_in boolean) returns void
language plpgsql set search_path = ''
as $$
begin
  -- Serialize new placements with operator changes to the environment or fixture grant.
  perform from kph_private.application_configuration where singleton for share;
  perform from kph_private.reporting_configuration where singleton for share;
  perform from kph_private.checkout_fixture_accounts where account_id=auth.uid() for share;
  if not kph_private.ordering_allowed(p_walk_in) then
    raise exception 'Ordering is unavailable for this account.' using errcode='42501';
  end if;
end;
$$;

create function public.read_walk_in_availability() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select from public.read_account_access() a where a.access_role in ('admin','staff')) then
    raise exception 'Workspace access required' using errcode='42501';
  end if;
  return jsonb_build_object('environment',kph_private.application_environment(),
    'placement_allowed',kph_private.ordering_allowed(true));
end;
$$;

create or replace function public.read_checkout_options()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare customer uuid := kph_private.checkout_customer();
begin
  return jsonb_build_object(
    'pickup',coalesce((select jsonb_agg(jsonb_build_object('id', b.id,'name',b.name,'address',l.address) order by b.delivery_priority)
      from public.branches b join public.pickup_locations l on l.branch_id=b.id where b.active and l.enabled),'[]'::jsonb),
    'environment',kph_private.application_environment(),
    'placement_allowed',kph_private.ordering_allowed(false),
    'recipient',(select display_name from public.customers where id=customer),
    'phone',(select phone from public.customers where id=customer)
  );
end;
$$;

create or replace function kph_private.checkout_details(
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
    if not found then raise exception 'Delivery is unavailable for this address. Choose another eligible address or pickup.' using errcode='22023'; end if;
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

create or replace function public.place_order(
  p_key uuid,p_lines jsonb,p_method public.fulfillment_method,p_payment public.payment_method,p_contact jsonb,
  p_destination jsonb default null,p_zone uuid default null,p_branch uuid default null,
  p_pickup_date date default null,p_voucher text default null,p_walk_in boolean default false
) returns uuid language plpgsql security definer set search_path = ''
as $$
begin
  if p_walk_in is distinct from true then
    raise exception 'Use the verified customer checkout to place online orders.' using errcode='42501';
  end if;
  perform kph_private.require_ordering(true);
  return kph_private.place_order(p_key,p_lines,p_method,p_payment,p_contact,p_destination,p_zone,p_branch,p_pickup_date,p_voucher,true);
end;
$$;

create or replace function public.review_checkout(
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
  if not kph_private.ordering_allowed(false) then
    raise exception 'Ordering is unavailable for this account.' using errcode='42501';
  end if;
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

create or replace function public.submit_checkout(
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
  perform kph_private.require_ordering(false);
  select * into bag from kph_private.customer_bags where customer_id=customer for update;
  if not found or bag.revision is distinct from p_revision then
    raise exception 'Your bag changed. Review the latest items.' using errcode='40001';
  end if;
  details := kph_private.checkout_details(customer,p_method,p_address,p_branch,p_name,p_phone,p_notes);
  select jsonb_agg(jsonb_build_object('variant_id',l."variantId",'quantity',l.quantity) order by l."variantId")
  into order_lines from jsonb_to_recordset(bag.lines) l("variantId" uuid,quantity integer);
  placed_order := kph_private.place_order(p_request,order_lines,p_method,p_payment,details->'contact',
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

revoke execute on function kph_private.application_environment(),kph_private.ordering_allowed(boolean),
  kph_private.require_ordering(boolean),public.read_application_environment(),public.read_walk_in_availability()
  from public,anon,authenticated;
grant execute on function public.read_application_environment() to anon,authenticated;
grant execute on function public.read_walk_in_availability() to authenticated;

commit;
