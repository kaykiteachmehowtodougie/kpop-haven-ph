begin;

-- Phase 5 accepts manual proof plus authorized reconciliation, with one payment method per order.
alter table public.payments add constraint one_payment_per_order unique(order_id);

update storage.buckets
set file_size_limit = 5242880, allowed_mime_types = array['application/pdf','image/jpeg','image/png']
where id in ('payment-proofs', 'claim-evidence');

create function kph_private.can_upload_private_file(p_bucket text, p_name text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select split_part(p_name, '/', 1) = auth.uid()::text
     and array_length(string_to_array(p_name, '/'), 1) = 3
     and split_part(p_name, '/', 3) ~ '^[A-Za-z0-9_-]{1,90}\.(pdf|jpg|jpeg|png)$'
     and case p_bucket
       when 'payment-proofs' then exists (
         select from public.orders o join public.payments p on p.order_id = o.id
         where o.id::text = split_part(p_name, '/', 2) and kph_private.owns_order(o.id)
           and o.fulfillment = 'placed' and o.payment in ('unpaid', 'failed')
           and o.unpaid_expires_at > now() and p.method in ('gcash','maya','bank_transfer')
       )
       when 'claim-evidence' then exists (
         select from public.claims c where c.id::text = split_part(p_name, '/', 2)
           and c.state = 'pending' and kph_private.owns_order(c.order_id)
       )
       else false
     end;
$$;
revoke execute on function kph_private.can_upload_private_file(text,text) from public, anon, authenticated;
grant execute on function kph_private.can_upload_private_file(text,text) to authenticated;

create policy upload_owned_private_file on storage.objects for insert to authenticated
with check (bucket_id in ('payment-proofs', 'claim-evidence')
  and kph_private.can_upload_private_file(bucket_id, name));

create function public.submit_payment_proof(p_order uuid, p_object text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  payment_id uuid;
  proof_id uuid;
begin
  select * into target from public.orders o where o.id = p_order for update;
  if not found or not kph_private.owns_order(p_order) then
    raise exception 'Order access denied' using errcode = '42501';
  end if;
  select p.id into strict payment_id from public.payments p where p.order_id = p_order;
  select pp.id into proof_id from public.payment_proofs pp where pp.object_name = p_object and pp.payment_id = payment_id;
  if found then return proof_id; end if;
  if split_part(p_object, '/', 2) is distinct from p_order::text
    or not coalesce(kph_private.can_upload_private_file('payment-proofs', p_object), false)
    or not exists (
      select from storage.objects so where so.bucket_id = 'payment-proofs' and so.name = p_object
      and so.owner_id = auth.uid()::text and so.metadata->>'mimetype' in ('application/pdf','image/jpeg','image/png')
      and so.metadata->>'size' ~ '^[0-9]{1,7}$' and (so.metadata->>'size')::integer between 1 and 5242880
    ) then
    raise exception 'Use an uploaded proof for this payable order' using errcode = '22023';
  end if;
  insert into public.payment_proofs(payment_id, object_name) values (payment_id, p_object) returning id into proof_id;
  perform kph_private.change_payment(target, 'awaiting_verification', 'Private proof submitted', 'proof_submitted');
  return proof_id;
end;
$$;

create function public.review_payment_proof(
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
  if proof.accepted = p_accept then return; end if;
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

create function public.record_cash_settlement(p_order uuid, p_received bigint, p_reference text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  attempt public.payments%rowtype;
  receipt public.payment_events%rowtype;
begin
  select * into target from public.orders o where o.id = p_order for update;
  if not found or not kph_private.can_operate_branch(target.branch_id) then
    raise exception 'Order access denied' using errcode = '42501';
  end if;
  select * into strict attempt from public.payments p where p.order_id = p_order;
  select * into receipt from public.payment_events e where e.payment_id = attempt.id and e.kind = 'cash_settled';
  if found and receipt.amount_centavos = p_received and receipt.transaction_reference = btrim(p_reference) then return receipt.id; end if;
  if target.payment <> 'unpaid' or not (
      (attempt.method = 'cod' and target.fulfillment = 'shipped')
      or (attempt.method = 'cash_pickup' and target.fulfillment = 'ready_for_pickup')
    ) or p_received is distinct from attempt.expected_centavos or nullif(btrim(p_reference), '') is null then
    raise exception 'Cash settlement is unavailable or does not match the payable order' using errcode = '22023';
  end if;
  insert into public.payment_events(payment_id, kind, amount_centavos, transaction_reference, recorded_by)
  values (attempt.id, 'cash_settled', p_received, btrim(p_reference), auth.uid()) returning * into receipt;
  perform kph_private.change_payment(target, 'paid', 'Cash settlement recorded', 'cash_settled');
  return receipt.id;
end;
$$;

create function public.record_late_receipt(p_order uuid, p_received bigint, p_reference text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  attempt public.payments%rowtype;
  receipt public.payment_events%rowtype;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  select * into target from public.orders o where o.id = p_order for update;
  if not found or target.fulfillment <> 'cancelled' or p_received is null or p_received <= 0
     or nullif(btrim(p_reference), '') is null then
    raise exception 'Only confirmed late funds for a cancelled order can be recorded' using errcode = '22023';
  end if;
  select * into strict attempt from public.payments p where p.order_id = p_order;
  if attempt.method in ('cod', 'cash_pickup') then raise exception 'Electronic method required' using errcode = '22023'; end if;
  select * into receipt from public.payment_events where transaction_reference = btrim(p_reference);
  if found and receipt.payment_id = attempt.id and receipt.kind = 'late_receipt' and receipt.amount_centavos = p_received then return receipt.id; end if;

  insert into public.payment_events(payment_id, kind, amount_centavos, transaction_reference, recorded_by)
  values (attempt.id, 'late_receipt', p_received, btrim(p_reference), auth.uid()) returning * into receipt;
  insert into kph_private.audit_log(actor_id, action, target_id, details)
  values (auth.uid(), 'late_receipt', p_order, jsonb_build_object('receipt_id', receipt.id));
  return receipt.id;
end;
$$;

create function public.request_return(p_order uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  claim_key uuid;
begin
  select * into target from public.orders o where o.id = p_order for update;
  if not found or not (kph_private.owns_order(p_order) or kph_private.can_operate_branch(target.branch_id)) then
    raise exception 'Order access denied' using errcode = '42501';
  end if;
  if target.fulfillment not in ('shipped','completed') or nullif(btrim(p_reason), '') is null then
    raise exception 'Return requires dispatched or collected merchandise and a reason' using errcode = '22023';
  end if;
  select id into claim_key from public.claims where order_id = p_order and state in ('pending','approved') order by created_at limit 1;
  if found then return claim_key; end if;
  insert into public.claims(order_id, reason) values (p_order, p_reason) returning id into claim_key;
  return claim_key;
end;
$$;

create function public.attach_claim_evidence(p_claim uuid, p_object text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  evidence_key uuid;
begin
  if split_part(p_object, '/', 2) is distinct from p_claim::text
    or not coalesce(kph_private.can_upload_private_file('claim-evidence', p_object), false)
    or not exists (
      select from storage.objects so where so.bucket_id = 'claim-evidence' and so.name = p_object
      and so.owner_id = auth.uid()::text and so.metadata->>'mimetype' in ('application/pdf','image/jpeg','image/png')
      and so.metadata->>'size' ~ '^[0-9]{1,7}$' and (so.metadata->>'size')::integer between 1 and 5242880
    ) then
    raise exception 'Use uploaded evidence for this pending claim' using errcode = '22023';
  end if;
  insert into public.claim_evidence(claim_id, object_name) values (p_claim, p_object)
  on conflict (object_name) do nothing returning id into evidence_key;
  if evidence_key is null then
    select id into strict evidence_key from public.claim_evidence where claim_id = p_claim and object_name = p_object;
  end if;
  return evidence_key;
end;
$$;

alter table public.inventory_movements add column return_claim_id uuid references public.claims(id);

create function public.review_return(p_claim uuid, p_approve boolean, p_condition text, p_restock jsonb default '[]')
returns void language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  claim public.claims%rowtype;
  line record;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_approve is null or nullif(btrim(p_condition), '') is null or jsonb_typeof(p_restock) is distinct from 'array' then
    raise exception 'Decision, inspection and valid stock list are required' using errcode = '22023';
  end if;
  select o.* into target from public.orders o join public.claims c on c.order_id = o.id where c.id = p_claim for update of o;
  if not found then raise exception 'Unknown claim' using errcode = '22023'; end if;
  select * into strict claim from public.claims where id = p_claim for update;
  if claim.state <> 'pending' then return; end if;
  if not p_approve and jsonb_array_length(p_restock) > 0 then
    raise exception 'Declined claims cannot be restocked' using errcode = '22023';
  end if;

  for line in
    select r.variant_id, sum(r.quantity)::integer as quantity
    from jsonb_to_recordset(p_restock) r(variant_id uuid, quantity integer)
    group by r.variant_id order by r.variant_id
  loop
    if line.quantity is null or line.quantity <= 0 or not exists (
      select from public.inventory_reservations r
      where r.order_id = target.id and r.variant_id = line.variant_id and r.state = 'consumed'
      and r.quantity >= line.quantity + coalesce((
        select sum(m.on_hand_delta) from public.inventory_movements m
        where m.order_id = target.id and m.variant_id = line.variant_id and m.return_claim_id is not null
      ), 0)
    ) then
      raise exception 'Restock exceeds consumed and unreturned stock' using errcode = '22023';
    end if;
    update public.inventory set on_hand = on_hand + line.quantity
    where branch_id = target.branch_id and variant_id = line.variant_id;
    insert into public.inventory_movements(branch_id,variant_id,order_id,actor_id,reason,on_hand_delta,reserved_delta,return_claim_id)
    values (target.branch_id,line.variant_id,target.id,auth.uid(),p_condition,line.quantity,0,p_claim);
  end loop;

  update public.claims set state = case when p_approve then 'approved'::public.request_state else 'declined'::public.request_state end,
    inspected_by = auth.uid(), inspected_at = clock_timestamp(), inspection_result = p_condition where id = p_claim;
  insert into kph_private.audit_log(actor_id,action,target_id,details)
  values (auth.uid(),'return_inspection',p_claim,jsonb_build_object('approved',p_approve));
end;
$$;

alter table public.refunds add column operation_key uuid unique;

create function public.authorize_refund(p_receipt uuid, p_amount bigint, p_reason text, p_key uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  receipt public.payment_events%rowtype;
  existing public.refunds%rowtype;
  refund_key uuid;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_key is null or nullif(btrim(p_reason), '') is null then
    raise exception 'Refund amount, reason and operation key are required' using errcode = '22023';
  end if;
  select o.* into target from public.orders o join public.payments p on p.order_id = o.id
  join public.payment_events e on e.payment_id = p.id where e.id = p_receipt for update of o;
  if not found then raise exception 'Unknown collection record' using errcode = '22023'; end if;
  select * into strict receipt from public.payment_events where id = p_receipt;
  select * into existing from public.refunds where operation_key = p_key;
  if found then
    if (existing.payment_event_id, existing.amount_centavos, existing.reason) is distinct from (p_receipt, p_amount, p_reason) then
      raise exception 'Refund operation key has different details' using errcode = '22023';
    end if;
    return existing.id;
  end if;
  if target.fulfillment <> 'cancelled' and not exists (
    select from public.claims where order_id = target.id and state in ('approved','completed')
  ) then raise exception 'Cancellation or a reviewed claim is required' using errcode = '22023'; end if;
  if p_amount > receipt.amount_centavos - (
    select coalesce(sum(r.amount_centavos),0) from public.refunds r
    where r.payment_event_id = p_receipt and r.state <> 'declined'
  ) then raise exception 'Refund exceeds remaining verified funds' using errcode = '22023'; end if;

  insert into public.refunds(payment_event_id, amount_centavos, reason, state, recorded_by, operation_key)
  values (p_receipt,p_amount,p_reason,'approved',auth.uid(),p_key) returning id into refund_key;
  insert into kph_private.audit_log(actor_id, action, target_id) values (auth.uid(),'refund_authorized',refund_key);
  if receipt.kind <> 'late_receipt' then
    perform kph_private.change_payment(target, 'refund_pending', p_reason, 'refund_pending');
  end if;
  return refund_key;
end;
$$;

create function public.record_refund_outcome(p_refund uuid, p_completed boolean, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  refund public.refunds%rowtype;
  receipt public.payment_events%rowtype;
  refunded bigint;
  pending boolean;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_completed is null or nullif(btrim(p_reason), '') is null then raise exception 'Outcome and reason required' using errcode = '22023'; end if;
  select o.* into target from public.orders o join public.payments p on p.order_id = o.id
  join public.payment_events e on e.payment_id = p.id join public.refunds r on r.payment_event_id = e.id
  where r.id = p_refund for update of o;
  if not found then raise exception 'Unknown refund' using errcode = '22023'; end if;
  select * into strict refund from public.refunds where id = p_refund for update;
  if refund.state <> 'approved' then return; end if;
  select * into strict receipt from public.payment_events where id = refund.payment_event_id;
  update public.refunds set state = case when p_completed then 'completed'::public.request_state else 'declined'::public.request_state end,
    completed_at = case when p_completed then clock_timestamp() end where id = p_refund;
  insert into kph_private.audit_log(actor_id,action,target_id,details)
  values (auth.uid(),'refund_outcome',p_refund,jsonb_build_object('completed',p_completed,'reason',p_reason));
  if receipt.kind <> 'late_receipt' then
    select coalesce(sum(amount_centavos) filter (where state = 'completed'),0), coalesce(bool_or(state = 'approved'),false)
    into refunded,pending from public.refunds where payment_event_id = receipt.id;
    perform kph_private.change_payment(target,
      case when refunded = receipt.amount_centavos then 'refunded'::public.payment_state
           when pending then 'refund_pending'::public.payment_state else 'paid'::public.payment_state end,
      p_reason, 'refund_outcome');
  end if;
end;
$$;

revoke execute on function public.submit_payment_proof(uuid,text), public.review_payment_proof(uuid,boolean,text,bigint,text),
  public.record_cash_settlement(uuid,bigint,text), public.record_late_receipt(uuid,bigint,text),
  public.request_return(uuid,text), public.attach_claim_evidence(uuid,text), public.review_return(uuid,boolean,text,jsonb),
  public.authorize_refund(uuid,bigint,text,uuid), public.record_refund_outcome(uuid,boolean,text)
  from public, anon, authenticated;
grant execute on function public.submit_payment_proof(uuid,text), public.review_payment_proof(uuid,boolean,text,bigint,text),
  public.record_cash_settlement(uuid,bigint,text), public.record_late_receipt(uuid,bigint,text),
  public.request_return(uuid,text), public.attach_claim_evidence(uuid,text), public.review_return(uuid,boolean,text,jsonb),
  public.authorize_refund(uuid,bigint,text,uuid), public.record_refund_outcome(uuid,boolean,text)
  to authenticated;

commit;
