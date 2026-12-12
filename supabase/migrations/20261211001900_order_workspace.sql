begin;

alter table public.payment_proofs add column submitted_reference text
  check (submitted_reference is null or char_length(btrim(submitted_reference)) between 1 and 200);

-- Keep compatibility with already registered proofs and the Phase 5 entry point.
create function public.register_payment_proof(p_order uuid, p_object text, p_reference text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  proof uuid;
  submitted text;
begin
  if p_reference is null or char_length(btrim(p_reference)) not between 1 and 200 then
    raise exception 'Enter the payment transaction reference' using errcode = '22023';
  end if;
  proof := public.submit_payment_proof(p_order, p_object);
  select submitted_reference into strict submitted from public.payment_proofs where id = proof;
  if submitted is null then
    update public.payment_proofs set submitted_reference = btrim(p_reference)
    where id = proof and reviewed_at is null;
  elsif submitted <> btrim(p_reference) then
    raise exception 'This proof already has a different reference' using errcode = '22023';
  end if;
  return proof;
end;
$$;

create function public.read_order_list(
  p_workspace boolean default false, p_query text default null, p_branch uuid default null,
  p_state public.fulfillment_state default null, p_limit integer default 30,
  p_before_date timestamptz default null, p_before_id uuid default null
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if (p_before_date is null) <> (p_before_id is null) then
    raise exception 'Both order cursor fields are required' using errcode = '22023';
  end if;
  if not coalesce(kph_private.is_verified(), false) or
    (p_workspace and p_branch is not null and not coalesce(kph_private.can_operate_branch(p_branch), false))
  then raise exception 'Order access denied' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(result) order by result.placed_at desc, result.id desc) from (
      select o.id, o.reference, o.placed_at, o.method, o.fulfillment, o.payment, o.total_centavos,
        b.name as branch, case when p_workspace then o.contact_snapshot->>'name' end as customer,
        (select string_agg(distinct li.name_snapshot, ', ' order by li.name_snapshot)
          from public.order_items li where li.order_id=o.id) as items,
        (select sum(li.quantity) from public.order_items li where li.order_id=o.id) as units
      from public.orders o join public.branches b on b.id=o.branch_id
      where (case when p_workspace then kph_private.can_operate_branch(o.branch_id) else kph_private.owns_order(o.id) end)
        and (p_branch is null or o.branch_id=p_branch)
        and (p_state is null or o.fulfillment=p_state)
        and (p_before_date is null or (o.placed_at,o.id)<(p_before_date,p_before_id))
        and (nullif(btrim(p_query),'') is null or strpos(lower(o.reference),lower(btrim(p_query)))>0
          or (p_workspace and strpos(lower(o.contact_snapshot->>'name'),lower(btrim(p_query)))>0)
          or exists (select from public.order_items li where li.order_id=o.id
            and strpos(lower(li.name_snapshot),lower(btrim(p_query)))>0))
      order by o.placed_at desc,o.id desc limit greatest(1,least(coalesce(p_limit,30),100))
    ) result
  ), '[]'::jsonb);
end;
$$;

create function public.read_order_detail(p_key text, p_workspace boolean default false)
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
    'cancellations',case when private_view then coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'state',r.state,'reason',r.reason)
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

create function public.mark_order_notification_read(p_notification uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.notifications n set read_at=coalesce(n.read_at,clock_timestamp())
  where n.id=p_notification and kph_private.owns_customer(n.customer_id) and kph_private.owns_order(n.order_id);
  if not found then raise exception 'Notification access denied' using errcode = '42501'; end if;
end;
$$;

revoke execute on function public.register_payment_proof(uuid,text,text),
  public.read_order_list(boolean,text,uuid,public.fulfillment_state,integer,timestamptz,uuid),
  public.read_order_detail(text,boolean), public.mark_order_notification_read(uuid)
  from public, anon, authenticated;
grant execute on function public.register_payment_proof(uuid,text,text),
  public.read_order_list(boolean,text,uuid,public.fulfillment_state,integer,timestamptz,uuid),
  public.read_order_detail(text,boolean), public.mark_order_notification_read(uuid) to authenticated;

commit;
