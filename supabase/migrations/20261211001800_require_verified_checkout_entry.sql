begin;

-- Keep the original transaction and lock ordering. Only the scoped checkout
-- entry point can derive a customer's delivery zone from an owned address.
alter function public.place_order(uuid,jsonb,public.fulfillment_method,public.payment_method,jsonb,jsonb,uuid,uuid,date,text,boolean)
  set schema kph_private;
revoke execute on function kph_private.place_order(uuid,jsonb,public.fulfillment_method,public.payment_method,jsonb,jsonb,uuid,uuid,date,text,boolean)
from public,anon,authenticated;

create function public.place_order(
  p_key uuid,p_lines jsonb,p_method public.fulfillment_method,p_payment public.payment_method,p_contact jsonb,
  p_destination jsonb default null,p_zone uuid default null,p_branch uuid default null,
  p_pickup_date date default null,p_voucher text default null,p_walk_in boolean default false
) returns uuid language plpgsql security definer set search_path = ''
as $$
begin
  if p_walk_in is distinct from true then
    raise exception 'Use the verified customer checkout to place online orders.' using errcode='42501';
  end if;
  return kph_private.place_order(p_key,p_lines,p_method,p_payment,p_contact,p_destination,p_zone,p_branch,p_pickup_date,p_voucher,true);
end;
$$;
revoke execute on function public.place_order(uuid,jsonb,public.fulfillment_method,public.payment_method,jsonb,jsonb,uuid,uuid,date,text,boolean)
from public,anon,authenticated;
grant execute on function public.place_order(uuid,jsonb,public.fulfillment_method,public.payment_method,jsonb,jsonb,uuid,uuid,date,text,boolean)
to authenticated;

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

commit;
