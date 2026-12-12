begin;

create or replace function public.review_payment_proof(
  p_proof uuid, p_accept boolean, p_reason text, p_received bigint default null, p_reference text default null
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  proof public.payment_proofs%rowtype;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_accept is null or nullif(btrim(p_reason), '') is null then raise exception 'Decision and reason required' using errcode = '22023'; end if;

  select o.* into target from public.orders o
  join public.payments p on p.order_id = o.id
  join public.payment_proofs pp on pp.payment_id = p.id
  where pp.id = p_proof and p.method in ('gcash','maya','bank_transfer') for update of o;
  if not found then raise exception 'Unknown electronic proof' using errcode = '22023'; end if;
  select * into strict proof from public.payment_proofs where id = p_proof for update;
  if proof.accepted = p_accept then
    if p_accept and not exists (
      select from public.payment_events e where e.payment_id=proof.payment_id and e.kind='verified'
        and e.amount_centavos=p_received and e.transaction_reference=btrim(p_reference)
    ) then
      raise exception 'Proof already approved with a different amount or reference' using errcode = '22023';
    end if;
    return;
  end if;
  if proof.reviewed_at is not null or target.payment <> 'awaiting_verification' or target.fulfillment <> 'placed' then
    raise exception 'Proof cannot be reviewed in this state' using errcode = '22023';
  end if;
  if p_accept and (p_received is distinct from target.total_centavos or nullif(btrim(p_reference), '') is null) then
    raise exception 'Confirmed amount and reference must match the payable order' using errcode = '22023';
  end if;
  update public.payment_proofs
  set accepted = p_accept, reviewed_at = clock_timestamp(), reviewed_by = auth.uid(),
      rejection_reason = case when not p_accept then p_reason end
  where id = p_proof;
  if p_accept then
    insert into public.payment_events(payment_id, kind, amount_centavos, transaction_reference, recorded_by)
    values (proof.payment_id, 'verified', p_received, btrim(p_reference), auth.uid());
    perform kph_private.change_payment(target, 'paid', p_reason, 'payment_verified');
  else
    perform kph_private.change_payment(target, 'failed', p_reason, 'payment_rejected');
  end if;
end;
$$;

commit;
