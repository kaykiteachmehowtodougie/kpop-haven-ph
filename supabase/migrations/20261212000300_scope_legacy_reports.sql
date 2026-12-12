begin;

create or replace function public.commerce_collections(p_from date,p_to date,p_branch uuid default null)
returns table (
  branch_id uuid, gross_merchandise_centavos bigint, merchandise_discounts_centavos bigint,
  net_merchandise_centavos bigint, shipping_collected_centavos bigint, collected_payments_centavos bigint,
  late_receipts_centavos bigint, completed_refunds_centavos bigint, net_collections_centavos bigint, pending_orders bigint
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  starts timestamptz := p_from::timestamp at time zone 'Asia/Manila';
  ends timestamptz := (p_to+1)::timestamp at time zone 'Asia/Manila';
begin
  perform kph_private.require_reporting_admin();
  if p_from is null or p_to is null or p_from>p_to then
    raise exception 'Valid inclusive Manila date range required' using errcode='22023';
  end if;
  return query
  with amounts as (
    select a.branch_id,sum(a.gross) as gross,sum(a.order_discount) filter (where a.gross is not null) as discount,
      sum(a.order_shipping) filter (where a.gross is not null) as shipping,
      sum(a.amount) filter (where a.kind in ('verified','cash_settled')) as collected,
      sum(a.amount) filter (where a.kind='late_receipt') as late,
      sum(a.amount) filter (where a.kind='refund') as refunds,
      sum(case when a.kind='refund' then -a.amount else a.amount end) as net
    from kph_private.report_payment_activity a
    where a.occurred_at>=starts and a.occurred_at<ends and (p_branch is null or a.branch_id=p_branch)
    group by a.branch_id
  ), pending as (
    select o.branch_id,count(*) as quantity from kph_private.reportable_orders o
    where o.placed_at>=starts and o.placed_at<ends and o.fulfillment not in ('completed','cancelled')
      and (p_branch is null or o.branch_id=p_branch) group by o.branch_id
  )
  select b.id,coalesce(a.gross,0)::bigint,coalesce(a.discount,0)::bigint,
    (coalesce(a.gross,0)-coalesce(a.discount,0))::bigint,coalesce(a.shipping,0)::bigint,coalesce(a.collected,0)::bigint,
    coalesce(a.late,0)::bigint,coalesce(a.refunds,0)::bigint,coalesce(a.net,0)::bigint,coalesce(p.quantity,0)
  from public.branches b left join amounts a on a.branch_id=b.id left join pending p on p.branch_id=b.id
  where p_branch is null or b.id=p_branch order by b.delivery_priority;
end;
$$;

create or replace function public.fulfilled_merchandise(p_from date,p_to date,p_branch uuid default null)
returns table (branch_id uuid,variant_id uuid,fulfilled_quantity bigint,gross_merchandise_centavos bigint)
language plpgsql stable security definer set search_path = ''
as $$
declare
  starts timestamptz := p_from::timestamp at time zone 'Asia/Manila';
  ends timestamptz := (p_to+1)::timestamp at time zone 'Asia/Manila';
begin
  perform kph_private.require_reporting_admin();
  if p_from is null or p_to is null or p_from>p_to then
    raise exception 'Valid inclusive Manila date range required' using errcode='22023';
  end if;
  return query
  select o.branch_id,i.variant_id,sum(i.quantity),sum(i.quantity*i.unit_price_centavos)::bigint
  from kph_private.reportable_orders o join public.inventory_reservations r on r.order_id=o.id and r.state='consumed'
  join public.order_items i on i.order_id=r.order_id and i.variant_id=r.variant_id
  where r.changed_at>=starts and r.changed_at<ends and (p_branch is null or o.branch_id=p_branch)
  group by o.branch_id,i.variant_id order by sum(i.quantity) desc,sum(i.quantity*i.unit_price_centavos) desc,i.variant_id,o.branch_id;
end;
$$;

commit;
