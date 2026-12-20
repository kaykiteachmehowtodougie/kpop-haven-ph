-- Cancellation requests are decided by staff of the order's branch, not by administrators.
begin;

create or replace function public.review_cancellation(p_request uuid, p_approve boolean, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  request public.cancellation_requests%rowtype;
begin
  if p_approve is null or nullif(btrim(p_reason), '') is null then
    raise exception 'Decision and reason are required' using errcode = '22023';
  end if;
  select o.* into target from public.orders o join public.cancellation_requests r on r.order_id = o.id
  where r.id = p_request for update of o;
  if not found then raise exception 'Unknown cancellation request' using errcode = '22023'; end if;
  if kph_private.is_admin() or not kph_private.can_operate_branch(target.branch_id) then
    raise exception 'Branch staff required' using errcode = '42501';
  end if;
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

-- Staff need to see the request they are asked to decide.
create or replace function public.read_order_detail(p_key text, p_workspace boolean default false)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  o public.orders%rowtype;
  pay public.payments%rowtype;
  admin_view boolean := p_workspace and coalesce(kph_private.is_admin(), false);
  private_view boolean := admin_view or not p_workspace;
begin
  select target.* into o from public.orders target
  where (target.id = case when p_key ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then p_key::uuid end
    or target.reference = upper(btrim(p_key)))
    and (case when p_workspace then kph_private.can_operate_branch(target.branch_id) else kph_private.owns_order(target.id) end);
  if not found then return null; end if;
  select * into strict pay from public.payments where order_id=o.id;
  return jsonb_build_object(
    'id',o.id,'reference',o.reference,'placed_at',o.placed_at,'method',o.method,'fulfillment',o.fulfillment,
    'payment',o.payment,'subtotal_centavos',o.subtotal_centavos,'discount_centavos',o.discount_centavos,
    'shipping_centavos',o.shipping_centavos,'total_centavos',o.total_centavos,'payment_method',pay.method,
    'deadline',o.unpaid_expires_at,'ready_notice_issued_at',o.ready_notice_issued_at,
    'branch',(select name from public.branches where id=o.branch_id),
    'contact',o.contact_snapshot,'destination',o.destination_snapshot,
    'lines',coalesce((select jsonb_agg(jsonb_build_object('variant_id',li.variant_id,'name',li.name_snapshot,
      'sku',li.sku_snapshot,'variant',li.variant_snapshot,'quantity',li.quantity,'unit_centavos',li.unit_price_centavos)
      order by li.name_snapshot,li.variant_id) from public.order_items li where li.order_id=o.id),'[]'::jsonb),
    'shipment',(select to_jsonb(s)-'order_id' from public.shipments s where s.order_id=o.id),
    'timeline',coalesce((select jsonb_agg(
      jsonb_build_object('id',e.id,'fulfillment',e.new_fulfillment,'payment',e.new_payment,'at',e.occurred_at)
      || case when admin_view then jsonb_build_object('actor',e.actor_id,'reason',e.reason) else '{}'::jsonb end
      order by e.occurred_at,e.id) from public.order_events e where e.order_id=o.id),'[]'::jsonb),
    'proofs',case when private_view then coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'object_name',p.object_name,
      'submitted_reference',p.submitted_reference,'submitted_at',p.submitted_at,'reviewed_at',p.reviewed_at,
      'accepted',p.accepted,'rejection_reason',p.rejection_reason)
      order by p.submitted_at desc,p.id desc) from public.payment_proofs p where p.payment_id=pay.id),'[]'::jsonb) else '[]'::jsonb end,
    'cancellations',case when private_view or p_workspace then coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'state',r.state,'reason',r.reason)
      order by r.created_at desc,r.id desc) from public.cancellation_requests r where r.order_id=o.id),'[]'::jsonb) else '[]'::jsonb end,
    'claims',case when private_view then coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'state',c.state,'reason',c.reason,
      'evidence',coalesce((select jsonb_agg(ev.object_name order by ev.created_at,ev.id) from public.claim_evidence ev where ev.claim_id=c.id),'[]'::jsonb))
      order by c.created_at desc,c.id desc) from public.claims c where c.order_id=o.id),'[]'::jsonb) else '[]'::jsonb end,
    'receipts',case when admin_view then coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,
      'amount_centavos',e.amount_centavos,'reference',e.transaction_reference,'at',e.occurred_at,'actor',e.recorded_by)
      order by e.occurred_at,e.id) from public.payment_events e where e.payment_id=pay.id),'[]'::jsonb) else '[]'::jsonb end,
    'refunds',case when private_view then coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'state',r.state,
      'amount_centavos',r.amount_centavos,'at',r.created_at,'completed_at',r.completed_at,
      'receipt_id',case when admin_view then r.payment_event_id end)
      order by r.created_at,r.id) from public.refunds r join public.payment_events e on e.id=r.payment_event_id
      where e.payment_id=pay.id),'[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

commit;
