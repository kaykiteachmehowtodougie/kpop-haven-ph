begin;

alter table public.payment_events add column report_origin text
  check (report_origin in ('development','production','approved_import'));
alter table public.payment_events alter column report_origin set default kph_private.report_origin_for_write();
alter table public.refunds add column report_origin text
  check (report_origin in ('development','production','approved_import'));
alter table public.refunds alter column report_origin set default kph_private.report_origin_for_write();

create view kph_private.reportable_payment_events as
select e.* from public.payment_events e cross join kph_private.reporting_configuration config
where kph_private.report_includes(e.report_origin,config.environment);

create or replace view kph_private.report_payment_activity as
select e.id,e.occurred_at,o.id as order_id,o.branch_id,o.customer_id,p.method,e.kind,
  e.amount_centavos as amount,
  case when e.kind <> 'late_receipt' and e.id=(
    select first_event.id from kph_private.reportable_payment_events first_event
    join public.payments attempt on attempt.id=first_event.payment_id
    where attempt.order_id=o.id and first_event.kind in ('verified','cash_settled')
    order by first_event.occurred_at,first_event.id limit 1
  ) then o.subtotal_centavos end as gross,
  o.discount_centavos as order_discount,o.shipping_centavos as order_shipping
from kph_private.reportable_payment_events e join public.payments p on p.id=e.payment_id
join kph_private.reportable_orders o on o.id=p.order_id
union all
select r.id,r.completed_at,o.id,o.branch_id,o.customer_id,p.method,'refund',r.amount_centavos,null,0,0
from public.refunds r join kph_private.reportable_payment_events e on e.id=r.payment_event_id
join public.payments p on p.id=e.payment_id join kph_private.reportable_orders o on o.id=p.order_id
cross join kph_private.reporting_configuration config
where r.state='completed' and kph_private.report_includes(r.report_origin,config.environment);

-- Preserve the ranked report's function signature and use only settlements with eligible provenance.
create or replace function public.read_best_sellers(p_from date default null,p_to date default null,p_branch uuid default null)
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
        select from public.payments p join kph_private.reportable_payment_events e on e.payment_id=p.id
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

revoke all on kph_private.reportable_payment_events from public,anon,authenticated;

commit;
