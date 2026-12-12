begin;

create or replace function public.submit_payment_proof(p_order uuid, p_object text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  attempt_key uuid;
  proof_id uuid;
begin
  select * into target from public.orders o where o.id = p_order for update;
  if not found or not kph_private.owns_order(p_order) then
    raise exception 'Order access denied' using errcode = '42501';
  end if;
  select p.id into strict attempt_key from public.payments p where p.order_id = p_order;
  select pp.id into proof_id from public.payment_proofs pp where pp.object_name = p_object and pp.payment_id = attempt_key;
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
  insert into public.payment_proofs(payment_id, object_name) values (attempt_key, p_object) returning id into proof_id;
  perform kph_private.change_payment(target, 'awaiting_verification', 'Private proof submitted', 'proof_submitted');
  return proof_id;
end;
$$;

commit;
