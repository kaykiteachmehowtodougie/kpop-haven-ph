-- Online payment with a reference number, and pay on delivery across Negros Occidental.
-- No money is moved or checked: a reference of the right shape marks the order paid, so this
-- only works while the application environment is 'development'.
begin;

update public.shipping_zones set cod_enabled = true where code = 'negros-occidental';

create function public.submit_paid_checkout(
  p_request uuid,p_expected text,p_revision integer,p_method public.fulfillment_method,p_payment public.payment_method,
  p_reference text,p_address uuid default null,p_branch uuid default null,p_date date default null,
  p_voucher text default null,p_name text default '',p_phone text default '',p_notes text default ''
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  reference text := upper(btrim(coalesce(p_reference,'')));
  placed uuid;
  target public.orders%rowtype;
  attempt public.payments%rowtype;
begin
  if kph_private.application_environment() is distinct from 'development' then
    raise exception 'Online payment is unavailable.' using errcode='42501';
  end if;
  if p_payment is null or p_payment not in ('gcash','maya','bank_transfer') then
    raise exception 'Choose an online payment method.' using errcode='22023';
  end if;
  if reference !~ '^[A-Z0-9-]{8,30}$' then
    raise exception 'Enter the 8 to 30 character reference number from your receipt.' using errcode='22023';
  end if;
  -- Placing and paying share one transaction, so a refused reference places nothing.
  placed := public.submit_checkout(p_request,p_expected,p_revision,p_method,p_payment,
    p_address,p_branch,p_date,p_voucher,p_name,p_phone,p_notes);
  select * into strict target from public.orders o where o.id = placed for update;
  if target.payment = 'paid' then return placed; end if;
  select * into strict attempt from public.payments p where p.order_id = placed;
  if exists (select from public.payment_events e where e.transaction_reference = reference) then
    raise exception 'This reference number was already used for another payment.' using errcode='22023';
  end if;
  insert into public.payment_events(payment_id, kind, amount_centavos, transaction_reference, recorded_by)
  values (attempt.id, 'verified', attempt.expected_centavos, reference, auth.uid());
  perform kph_private.change_payment(target, 'paid', 'Paid at checkout', 'payment_verified');
  return placed;
end $$;
revoke execute on function public.submit_paid_checkout(uuid,text,integer,public.fulfillment_method,public.payment_method,
  text,uuid,uuid,date,text,text,text,text) from public, anon, authenticated;
grant execute on function public.submit_paid_checkout(uuid,text,integer,public.fulfillment_method,public.payment_method,
  text,uuid,uuid,date,text,text,text,text) to authenticated;

commit;
