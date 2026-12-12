begin;

create view kph_private.reportable_orders as
select o.* from public.orders o cross join kph_private.reporting_configuration config
where kph_private.report_includes(o.report_origin,config.environment);

-- One fact per received payment or completed refund. Order amounts belong to the first regular settlement only.
create view kph_private.report_payment_activity as
select e.id,e.occurred_at,o.id as order_id,o.branch_id,o.customer_id,p.method,e.kind,
  e.amount_centavos as amount,
  case when e.kind <> 'late_receipt' and e.id=(
    select first_event.id from public.payment_events first_event
    join public.payments attempt on attempt.id=first_event.payment_id
    where attempt.order_id=o.id and first_event.kind in ('verified','cash_settled')
    order by first_event.occurred_at,first_event.id limit 1
  ) then o.subtotal_centavos end as gross,
  o.discount_centavos as order_discount,o.shipping_centavos as order_shipping
from public.payment_events e join public.payments p on p.id=e.payment_id
join kph_private.reportable_orders o on o.id=p.order_id
union all
select r.id,r.completed_at,o.id,o.branch_id,o.customer_id,p.method,'refund',r.amount_centavos,null,0,0
from public.refunds r join public.payment_events e on e.id=r.payment_event_id
join public.payments p on p.id=e.payment_id join kph_private.reportable_orders o on o.id=p.order_id
where r.state='completed';

create function public.read_business_report(
  p_kind text, p_from date default null, p_to date default null, p_branch uuid default null,
  p_grain text default 'day', p_query text default null
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  environment text := kph_private.require_reporting_admin();
  starts timestamptz := p_from::timestamp at time zone 'Asia/Manila';
  ends timestamptz := (p_to+1)::timestamp at time zone 'Asia/Manila';
begin
  if p_from > p_to or p_kind is null or p_kind not in ('overview','sales','customers')
    or p_grain is null or p_grain not in ('day','month')
  then raise exception 'Invalid report selection' using errcode='22023'; end if;

  return (
    with events as materialized (
      select a.*, date_trunc(p_grain,a.occurred_at at time zone 'Asia/Manila')::date as bucket,
        case when a.kind='refund' then -a.amount else a.amount end as net
      from kph_private.report_payment_activity a
      where (p_branch is null or a.branch_id=p_branch)
        and (starts is null or a.occurred_at>=starts) and (ends is null or a.occurred_at<ends)
    ), totals as (
      select coalesce(sum(gross),0) as gross_merchandise,
        coalesce(sum(order_discount) filter (where gross is not null),0) as discounts,
        coalesce(sum(order_shipping) filter (where gross is not null),0) as shipping,
        coalesce(sum(amount) filter (where kind in ('verified','cash_settled')),0) as collections,
        coalesce(sum(amount) filter (where kind='late_receipt'),0) as late_receipts,
        coalesce(sum(amount) filter (where kind='refund'),0) as refunds,
        coalesce(sum(net),0) as net_collections,
        count(distinct order_id) filter (where kind in ('verified','cash_settled')) as settled_orders
      from events
    ), breakdown as (
      select branch_id,method,grouping(method) as by_branch,
        count(distinct order_id) filter (where kind in ('verified','cash_settled')) as settled_orders,
        coalesce(sum(gross),0) as gross_merchandise,
        coalesce(sum(order_discount) filter (where gross is not null),0) as discounts,
        coalesce(sum(order_shipping) filter (where gross is not null),0) as shipping,
        coalesce(sum(amount) filter (where kind in ('verified','cash_settled')),0) as collections,
        coalesce(sum(amount) filter (where kind='late_receipt'),0) as late_receipts,
        coalesce(sum(amount) filter (where kind='refund'),0) as refunds,
        sum(net) as net_collections
      from events group by grouping sets ((branch_id),(branch_id,method))
    ), buyers as (
      select customer_id, count(distinct order_id) filter (where kind in ('verified','cash_settled')) as settled_orders,
        coalesce(sum(amount) filter (where kind in ('verified','cash_settled')),0) as collections,
        coalesce(sum(amount) filter (where kind='late_receipt'),0) as late_receipts,
        coalesce(sum(amount) filter (where kind='refund'),0) as refunds, sum(net) as net_collections
      from events group by customer_id
    ), period_orders as (
      select count(*) as orders_placed,count(distinct o.customer_id) as linked_customers
      from kph_private.reportable_orders o where (p_branch is null or o.branch_id=p_branch)
        and (starts is null or o.placed_at>=starts) and (ends is null or o.placed_at<ends)
    ), trend as (
      select bucket,sum(net) as net_collections from events group by bucket
    ), recent as (
      select o.id,o.reference,o.placed_at,o.method,o.fulfillment,o.payment,o.total_centavos,b.name as branch,
        o.contact_snapshot->>'name' as customer,
        (select string_agg(distinct i.name_snapshot,', ' order by i.name_snapshot) from public.order_items i where i.order_id=o.id) as items,
        (select sum(i.quantity) from public.order_items i where i.order_id=o.id) as units
      from kph_private.reportable_orders o join public.branches b on b.id=o.branch_id
      where (p_branch is null or o.branch_id=p_branch) and (
        nullif(btrim(p_query),'') is null or strpos(lower(o.reference),lower(btrim(p_query)))>0
        or strpos(lower(o.contact_snapshot->>'name'),lower(btrim(p_query)))>0 or exists (
          select from public.order_items i where i.order_id=o.id and strpos(lower(i.name_snapshot),lower(btrim(p_query)))>0
        )
      ) order by o.placed_at desc,o.id desc limit 5
    )
    select jsonb_build_object('environment',environment,'totals',(select to_jsonb(t) from totals t)) ||
      case p_kind
        when 'sales' then jsonb_build_object('breakdown',coalesce((select jsonb_agg(
          to_jsonb(x)||jsonb_build_object('branch',b.name) order by b.delivery_priority,x.by_branch desc,x.method)
          from breakdown x join public.branches b on b.id=x.branch_id),'[]'::jsonb))
        when 'customers' then jsonb_build_object('buyers',coalesce((select jsonb_agg(
          to_jsonb(x)||jsonb_build_object('customer',coalesce(c.display_name,'Unlinked walk-ins'),'email',c.email)
          order by x.net_collections desc,x.customer_id) from buyers x left join public.customers c on c.id=x.customer_id),'[]'::jsonb))
        else jsonb_build_object('period_orders',(select to_jsonb(o) from period_orders o),
          'trend',coalesce((select jsonb_agg(to_jsonb(t) order by t.bucket) from trend t),'[]'::jsonb),
          'recent',coalesce((select jsonb_agg(to_jsonb(r) order by r.placed_at desc,r.id desc) from recent r),'[]'::jsonb))
      end
  );
end;
$$;

create function public.read_sales_report_activity(
  p_from date default null,p_to date default null,p_branch uuid default null,
  p_before_at timestamptz default null,p_before_id uuid default null,p_before_kind text default null
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  starts timestamptz := p_from::timestamp at time zone 'Asia/Manila';
  ends timestamptz := (p_to+1)::timestamp at time zone 'Asia/Manila';
begin
  perform kph_private.require_reporting_admin();
  if p_from > p_to or num_nonnulls(p_before_at,p_before_id,p_before_kind) not in (0,3) then
    raise exception 'Invalid sales report range or cursor' using errcode='22023';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.occurred_at desc,x.id desc,x.kind desc) from (
    select a.id,a.occurred_at,a.kind,a.method,o.reference,b.name as branch,
      coalesce(c.display_name,'Unlinked walk-in') as customer,o.fulfillment,
      (select string_agg(i.quantity::text || ' × ' || i.name_snapshot,', ' order by i.name_snapshot,i.variant_id)
        from public.order_items i where i.order_id=o.id) as items,
      coalesce(a.gross,0) as gross_merchandise,
      case when a.gross is null then 0 else a.order_discount end as discounts,
      case when a.gross is null then 0 else a.order_shipping end as shipping,
      case when a.kind in ('verified','cash_settled') then a.amount else 0 end as collections,
      case when a.kind='late_receipt' then a.amount else 0 end as late_receipts,
      case when a.kind='refund' then a.amount else 0 end as refunds,
      case when a.kind='refund' then -a.amount else a.amount end as net_collections
    from kph_private.report_payment_activity a join public.orders o on o.id=a.order_id
    join public.branches b on b.id=a.branch_id left join public.customers c on c.id=a.customer_id
    where (p_branch is null or a.branch_id=p_branch) and (starts is null or a.occurred_at>=starts)
      and (ends is null or a.occurred_at<ends)
      and (p_before_at is null or (a.occurred_at,a.id,a.kind)<(p_before_at,p_before_id,p_before_kind))
    order by a.occurred_at desc,a.id desc,a.kind desc limit 101
  ) x),'[]'::jsonb);
end;
$$;

create function public.read_best_sellers(p_from date default null,p_to date default null,p_branch uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  environment text := kph_private.require_reporting_admin();
  starts timestamptz := p_from::timestamp at time zone 'Asia/Manila';
  ends timestamptz := (p_to+1)::timestamp at time zone 'Asia/Manila';
begin
  if p_from > p_to then raise exception 'Invalid report range' using errcode='22023'; end if;
  return (
    with recognized as (
      select o.id,case when o.method='delivery' then s.dispatched_at else pickup.occurred_at end as fulfilled_at
      from kph_private.reportable_orders o left join public.shipments s on s.order_id=o.id
      left join lateral (
        select min(e.occurred_at) as occurred_at from public.order_events e
        where e.order_id=o.id and e.new_fulfillment='completed' and o.method='pickup'
      ) pickup on true
      where o.fulfillment<>'cancelled' and (p_branch is null or o.branch_id=p_branch) and exists (
        select from public.payments p join public.payment_events e on e.payment_id=p.id
        where p.order_id=o.id and e.kind in ('verified','cash_settled')
      )
    ), sold as (
      select i.variant_id,sum(i.quantity) as units,sum(i.quantity*i.unit_price_centavos) as gross
      from recognized f join public.inventory_reservations r on r.order_id=f.id and r.state='consumed'
      join public.order_items i using(order_id,variant_id)
      where f.fulfilled_at is not null and (starts is null or f.fulfilled_at>=starts) and (ends is null or f.fulfilled_at<ends)
      group by i.variant_id
    ), restocked as (
      select m.variant_id,sum(m.on_hand_delta) as restocks from kph_private.reportable_inventory_movements m
      join public.claims c on c.id=m.return_claim_id and c.state='approved' and c.inspected_at is not null
      where m.on_hand_delta>0 and (p_branch is null or m.branch_id=p_branch)
        and (starts is null or m.created_at>=starts) and (ends is null or m.created_at<ends)
      group by m.variant_id
    ), variants as (
      select v.id as variant_id,v.label as variant,v.sku,p.id as product_id,p.name as product,a.id as artist_id,a.name as artist,
        coalesce(s.units,0) as fulfilled_units,coalesce(s.gross,0) as gross_merchandise,coalesce(r.restocks,0) as restocked_units
      from sold s full join restocked r using(variant_id) join public.product_variants v on v.id=variant_id
      join public.products p on p.id=v.product_id left join public.artists a on a.id=p.artist_id
    ), products as (
      select product_id,product,sum(fulfilled_units) as fulfilled_units,sum(gross_merchandise) as gross_merchandise
      from variants where fulfilled_units>0 group by product_id,product
    ), artists as (
      select artist_id,coalesce(artist,'Unassigned') as artist,sum(fulfilled_units) as fulfilled_units,
        sum(gross_merchandise) as gross_merchandise from variants where fulfilled_units>0 group by artist_id,artist
    )
    select jsonb_build_object('environment',environment,
      'products',coalesce((select jsonb_agg(to_jsonb(p) order by p.fulfilled_units desc,p.gross_merchandise desc,p.product_id) from products p),'[]'::jsonb),
      'variants',coalesce((select jsonb_agg(to_jsonb(v) order by v.fulfilled_units desc,v.gross_merchandise desc,v.variant_id)
        from variants v where v.fulfilled_units>0),'[]'::jsonb),
      'artists',coalesce((select jsonb_agg(to_jsonb(a) order by a.fulfilled_units desc,a.gross_merchandise desc,a.artist_id) from artists a),'[]'::jsonb),
      'restocks',coalesce((select jsonb_agg(to_jsonb(v) order by v.restocked_units desc,v.variant_id)
        from variants v where v.restocked_units>0),'[]'::jsonb))
  );
end;
$$;

create function public.read_inventory_report_stock(p_branch uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare environment text := kph_private.require_reporting_admin();
begin
  return (
    with ledger as (
      select branch_id,variant_id,sum(on_hand_delta) as on_hand,sum(reserved_delta) as reserved
      from kph_private.reportable_inventory_movements
      where environment='production' and (p_branch is null or branch_id=p_branch)
      group by branch_id,variant_id
    ), stock as (
      select b.id as branch_id,b.name as branch,p.id as product_id,p.name as product,coalesce(a.name,'') as artist,
        c.name as category,coalesce(s.name,'') as supplier,v.id as variant_id,v.label as variant,v.sku,
        v.price_centavos,p.published and v.sellable and not c.display_only as counts_for_low_stock,
        case when environment='production' then coalesce(l.on_hand,0) else coalesce(i.on_hand,0) end as on_hand,
        case when environment='production' then coalesce(l.reserved,0) else coalesce(i.reserved,0) end as reserved
      from public.branches b cross join public.product_variants v join public.products p on p.id=v.product_id
      join public.categories c on c.id=p.category_id left join public.artists a on a.id=p.artist_id
      left join public.suppliers s on s.id=p.supplier_id
      left join public.inventory i on i.branch_id=b.id and i.variant_id=v.id
      left join ledger l on l.branch_id=b.id and l.variant_id=v.id
      where b.active and (p_branch is null or b.id=p_branch) and p.archived_at is null
    )
    select jsonb_build_object('environment',environment,
      'low_stock_threshold',(select low_stock_threshold from public.business_settings),
      'rows',coalesce((select jsonb_agg(to_jsonb(s)||jsonb_build_object('available',s.on_hand-s.reserved)
        order by s.product,s.product_id,s.variant,s.variant_id,s.branch) from stock s),'[]'::jsonb))
  );
end;
$$;

revoke all on kph_private.reportable_orders,kph_private.report_payment_activity from public,anon,authenticated;
revoke execute on function public.read_business_report(text,date,date,uuid,text,text),
  public.read_sales_report_activity(date,date,uuid,timestamptz,uuid,text),public.read_best_sellers(date,date,uuid),
  public.read_inventory_report_stock(uuid) from public,anon,authenticated;
grant execute on function public.read_business_report(text,date,date,uuid,text,text),
  public.read_sales_report_activity(date,date,uuid,timestamptz,uuid,text),public.read_best_sellers(date,date,uuid),
  public.read_inventory_report_stock(uuid) to authenticated;

commit;
