begin;

create function kph_private.change_payment(
  p_order public.orders, p_next public.payment_state, p_reason text, p_kind text
) returns void
language plpgsql set search_path = ''
as $$
begin
  if p_order.payment = p_next then return; end if;
  update public.orders set payment = p_next where id = p_order.id;
  perform kph_private.record_order_event(p_order.id, null, null, p_order.payment, p_next, p_reason, p_kind);
end;
$$;

create function kph_private.close_reservations(
  p_order uuid, p_state public.hold_state, p_reason text
) returns void
language plpgsql set search_path = ''
as $$
declare
  hold public.inventory_reservations%rowtype;
  removal integer;
begin
  if p_state not in ('released', 'consumed') then raise exception 'Invalid reservation effect'; end if;

  -- Match checkout's voucher-before-inventory lock order. Locking the voucher makes
  -- redemption counts consistent with placement even when expiry races a new checkout.
  perform v.id from public.vouchers v
  join public.voucher_redemptions r on r.voucher_id = v.id
  where r.order_id = p_order and r.state = 'active' for update of v;

  for hold in
    select * from public.inventory_reservations r
    where r.order_id = p_order and r.state = 'active'
    order by r.branch_id, r.variant_id for update
  loop
    removal := case when p_state = 'consumed' then hold.quantity else 0 end;
    update public.inventory i set on_hand = i.on_hand - removal, reserved = i.reserved - hold.quantity
    where i.variant_id = hold.variant_id and i.branch_id = hold.branch_id;
    update public.inventory_reservations
    set state = p_state, changed_at = clock_timestamp()
    where order_id = p_order and variant_id = hold.variant_id;
    insert into public.inventory_movements(
      branch_id, variant_id, order_id, actor_id, reason, on_hand_delta, reserved_delta
    ) values (hold.branch_id, hold.variant_id, p_order, auth.uid(), p_reason, -removal, -hold.quantity);
  end loop;

  update public.voucher_redemptions set state = p_state, changed_at = clock_timestamp()
  where order_id = p_order and state = 'active';
end;
$$;

create function public.transition_fulfillment(
  p_order uuid, p_next public.fulfillment_state, p_reason text,
  p_courier text default null, p_tracking text default null
) returns public.fulfillment_state
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  method public.payment_method;
  event_kind text;
begin
  select * into target from public.orders o where o.id = p_order for update;
  if not found or not kph_private.can_operate_branch(target.branch_id) then
    raise exception 'Order access denied' using errcode = '42501';
  end if;
  if p_next is null or nullif(btrim(p_reason), '') is null then
    raise exception 'Transition and reason are required' using errcode = '22023';
  end if;
  if target.fulfillment = p_next then return p_next; end if;

  select p.method into strict method from public.payments p where p.order_id = p_order;
  case
    when target.fulfillment = 'placed' and p_next = 'processing' then
      if method in ('gcash', 'maya', 'bank_transfer') and target.payment <> 'paid' then
        raise exception 'Electronic payment must be verified first' using errcode = '22023';
      end if;
    when target.fulfillment = 'processing' and p_next = 'packed' then null;
    when target.fulfillment = 'packed' and p_next = 'shipped' and target.method = 'delivery' then
      if nullif(btrim(p_courier), '') is null then
        raise exception 'A courier is required for dispatch' using errcode = '22023';
      end if;
      insert into public.shipments(order_id, courier, tracking_reference, dispatched_at)
      values (p_order, btrim(p_courier), nullif(btrim(p_tracking), ''), clock_timestamp());
      perform kph_private.close_reservations(p_order, 'consumed', p_reason);
    when target.fulfillment = 'packed' and p_next = 'ready_for_pickup' and target.method = 'pickup' then
      update public.orders set ready_at = clock_timestamp() where id = p_order;
    when target.fulfillment in ('shipped', 'ready_for_pickup') and p_next = 'completed' then
      if target.payment <> 'paid' then
        raise exception 'Payment must be settled before completion' using errcode = '22023';
      end if;
      if target.method = 'pickup' then
        perform kph_private.close_reservations(p_order, 'consumed', p_reason);
      else
        update public.shipments set delivered_at = clock_timestamp() where order_id = p_order;
      end if;
    else
      raise exception 'Fulfillment transition not permitted' using errcode = '22023';
  end case;
  event_kind := case p_next when 'ready_for_pickup' then 'order_ready_for_pickup' else 'order_' || p_next::text end;
  update public.orders set fulfillment = p_next where id = p_order;
  perform kph_private.record_order_event(p_order, target.fulfillment, p_next, null, null, p_reason, event_kind);
  return p_next;
end;
$$;

create function kph_private.cancel_order_locked(p_order public.orders, p_reason text) returns void
language plpgsql set search_path = ''
as $$
begin
  perform kph_private.close_reservations(p_order.id, 'released', p_reason);
  update public.orders set fulfillment = 'cancelled' where id = p_order.id;
  perform kph_private.record_order_event(p_order.id, p_order.fulfillment, 'cancelled', null, null, p_reason, 'order_cancelled');
end;
$$;

create function public.request_cancellation(p_order uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  request_id uuid;
begin
  select * into target from public.orders o where o.id = p_order for update;
  if not found or not (kph_private.owns_order(p_order) or kph_private.can_operate_branch(target.branch_id)) then
    raise exception 'Order access denied' using errcode = '42501';
  end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'Reason is required' using errcode = '22023'; end if;
  if target.fulfillment in ('shipped', 'completed', 'cancelled') then
    raise exception 'Cancellation request is unavailable' using errcode = '22023';
  end if;

  insert into public.cancellation_requests(order_id, requested_by, reason)
  values (p_order, auth.uid(), p_reason)
  on conflict (order_id) where state = 'pending' do nothing returning id into request_id;
  if request_id is null then
    select id into strict request_id from public.cancellation_requests where order_id = p_order and state = 'pending';
  end if;
  return request_id;
end;
$$;

create function public.cancel_unpaid_order(p_order uuid, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
begin
  select * into target from public.orders o where o.id = p_order for update;
  if not found or not kph_private.owns_order(p_order) then
    raise exception 'Order access denied' using errcode = '42501';
  end if;
  if target.fulfillment = 'cancelled' then return; end if;
  if target.payment <> 'unpaid' or target.fulfillment <> 'placed' or nullif(btrim(p_reason), '') is null then
    raise exception 'Self-service cancellation is unavailable' using errcode = '22023';
  end if;
  perform kph_private.cancel_order_locked(target, p_reason);
  update public.cancellation_requests set state = 'completed' where order_id = p_order and state = 'pending';
end;
$$;

create function public.review_cancellation(p_request uuid, p_approve boolean, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  request public.cancellation_requests%rowtype;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_approve is null or nullif(btrim(p_reason), '') is null then
    raise exception 'Decision and reason are required' using errcode = '22023';
  end if;
  select o.* into target from public.orders o join public.cancellation_requests r on r.order_id = o.id
  where r.id = p_request for update of o;
  if not found then raise exception 'Unknown cancellation request' using errcode = '22023'; end if;
  select * into strict request from public.cancellation_requests where id = p_request for update;
  if request.state <> 'pending' then return; end if;

  if p_approve then
    if target.fulfillment in ('shipped', 'completed', 'cancelled') or target.payment = 'awaiting_verification' then
      raise exception 'Order is not ready for cancellation' using errcode = '22023';
    end if;
    perform kph_private.cancel_order_locked(target, p_reason);
  end if;
  update public.cancellation_requests
  set state = case when p_approve then 'approved'::public.request_state else 'declined'::public.request_state end
  where id = p_request;
  insert into kph_private.audit_log(actor_id, action, target_id, details)
  values (auth.uid(), 'review_cancellation', p_request, jsonb_build_object('approved', p_approve, 'reason', p_reason));
end;
$$;

create function public.expire_unpaid_orders(p_limit integer default 1) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  expired integer := 0;
begin
  -- One order per transaction avoids retaining locks across unrelated vouchers and branches.
  if p_limit is distinct from 1 then raise exception 'Run one expiry per transaction' using errcode = '22023'; end if;
  for target in
    select o.* from public.orders o
    where o.fulfillment = 'placed' and o.payment in ('unpaid', 'failed') and o.unpaid_expires_at <= now()
      and exists (select from public.payments p where p.order_id = o.id and p.method in ('gcash', 'maya', 'bank_transfer'))
    order by o.unpaid_expires_at, o.id limit 1 for update of o skip locked
  loop
    perform kph_private.cancel_order_locked(target, 'Electronic proof deadline expired');
    update public.cancellation_requests set state = 'completed' where order_id = target.id and state = 'pending';
    expired := expired + 1;
  end loop;
  return expired;
end;
$$;

revoke execute on function kph_private.change_payment(public.orders,public.payment_state,text,text),
  kph_private.close_reservations(uuid,public.hold_state,text), kph_private.cancel_order_locked(public.orders,text)
  from public, anon, authenticated;
revoke execute on function public.transition_fulfillment(uuid,public.fulfillment_state,text,text,text),
  public.request_cancellation(uuid,text), public.cancel_unpaid_order(uuid,text), public.review_cancellation(uuid,boolean,text),
  public.expire_unpaid_orders(integer) from public, anon, authenticated;
grant execute on function public.transition_fulfillment(uuid,public.fulfillment_state,text,text,text),
  public.request_cancellation(uuid,text), public.cancel_unpaid_order(uuid,text), public.review_cancellation(uuid,boolean,text)
  to authenticated;
grant execute on function public.expire_unpaid_orders(integer) to service_role;

commit;
