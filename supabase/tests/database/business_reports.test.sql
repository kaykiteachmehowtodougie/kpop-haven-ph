begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_catalog;
select plan(28);

update kph_private.reporting_configuration set environment='development' where singleton;
create function pg_temp.report_id(n integer) returns uuid language sql immutable as $$
  select ('76100000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;

insert into public.orders(id,reference,customer_id,branch_id,walk_in,method,fulfillment,payment,contact_snapshot,
  destination_snapshot,shipping_rule_version,placed_at,subtotal_centavos,discount_centavos,report_origin)
select pg_temp.report_id(f.n),'P10-REPORT-' || f.n,case when f.n in (1,2) then c.id end,b.id,f.n not in (1,2),
  'pickup',f.fulfillment::public.fulfillment_state,f.payment::public.payment_state,'{"name":"Private walk-in fixture"}',
  '{}',(select min(version) from public.shipping_rules),
  case when f.n=6 then '2034-01-04T00:00:00Z' else '2034-01-01T16:00:00Z' end::timestamptz,f.subtotal,f.discount,f.origin
from (values (1,'completed','refunded',10000,1000,'production','talisay'),
  (2,'cancelled','refunded',6000,0,'development','talisay'),(3,'placed','unpaid',7000,0,null,'talisay'),
  (4,'placed','paid',4000,0,'approved_import','bacolod'),(5,'placed','paid',3000,0,null,'bacolod'),
  (6,'completed','paid',4000,0,'production','talisay'))
  f(n,fulfillment,payment,subtotal,discount,origin,branch)
join public.branches b on b.code=f.branch
cross join (select id from public.customers where auth_user_id='960f8c2d-d2a7-4642-a440-000000000021') c;

insert into public.payments(id,order_id,method,expected_centavos)
select pg_temp.report_id(10+n),pg_temp.report_id(n),case when n=1 then 'cash_pickup'::public.payment_method else 'gcash' end,
  (select total_centavos from public.orders where id=pg_temp.report_id(n)) from generate_series(1,6) n;
insert into public.payment_events(id,payment_id,kind,amount_centavos,transaction_reference,occurred_at,report_origin)
select pg_temp.report_id(id),pg_temp.report_id(payment),kind,amount,'P10-REPORT-' || id,at::timestamptz,origin from (values
  (21,11,'cash_settled',9000,'2034-01-01T16:00:00Z','production'),(22,12,'verified',6000,'2034-01-01T15:59:59Z','development'),
  (23,12,'late_receipt',1000,'2034-01-02T04:00:00Z','production'),(24,14,'verified',4000,'2034-01-02T06:00:00Z','approved_import'),
  (25,15,'verified',3000,'2034-01-02T06:00:00Z','production'),(26,16,'verified',4000,'2034-01-04T02:00:00Z',null)
) f(id,payment,kind,amount,at,origin);
insert into public.refunds(id,payment_event_id,amount_centavos,reason,state,completed_at,report_origin)
select pg_temp.report_id(id),pg_temp.report_id(event),amount,'Fictional report refund',state::public.request_state,at::timestamptz,origin
from (values (31,21,2000,'completed','2034-01-02T08:00:00Z','production'),(32,21,1000,'approved',null,'production'),
  (33,21,7000,'completed','2034-01-02T16:00:00Z','production'),(34,22,6000,'completed','2034-01-02T10:00:00Z','development'),
  (35,24,1000,'completed','2034-01-04T03:00:00Z',null),(36,26,1000,'completed','2034-01-04T04:00:00Z','production')) f(id,event,amount,state,at,origin);

insert into public.order_items(order_id,variant_id,name_snapshot,sku_snapshot,variant_snapshot,quantity,unit_price_centavos)
select pg_temp.report_id(f.n),v.id,p.name,v.sku,v.label,1,f.price
from (values (1,'DEV-DAY-BLUE',6000),(1,'DEV-DAY-WHITE',4000),(2,'DEV-DAY-BLUE',6000),(4,'DEV-DAY-WHITE',4000),
  (6,'DEV-DAY-WHITE',4000)) f(n,sku,price)
join public.product_variants v using(sku) join public.products p on p.id=v.product_id;
insert into public.inventory_reservations(order_id,variant_id,branch_id,quantity,state,changed_at)
select i.order_id,i.variant_id,o.branch_id,i.quantity,'consumed',
  case when o.id=pg_temp.report_id(6) then '2034-01-04T05:00:00Z' else '2034-01-02T05:00:00Z' end::timestamptz
from public.order_items i join public.orders o on o.id=i.order_id
where i.order_id in (pg_temp.report_id(1),pg_temp.report_id(2),pg_temp.report_id(6));
insert into public.order_events(order_id,new_fulfillment,reason,occurred_at)
values (pg_temp.report_id(1),'completed','Fictional pickup','2034-01-02T04:00:00Z'),
  (pg_temp.report_id(2),'completed','Fixture exclusion','2034-01-02T04:00:00Z'),
  (pg_temp.report_id(6),'completed','Unclassified payment exclusion','2034-01-04T04:00:00Z');
insert into public.claims(id,order_id,reason,state,inspected_at)
values (pg_temp.report_id(40),pg_temp.report_id(1),'Fictional return','approved','2034-01-02T08:00:00Z');
insert into public.inventory_movements(branch_id,variant_id,order_id,return_claim_id,reason,on_hand_delta,reserved_delta,created_at,report_origin)
select o.branch_id,v.id,o.id,pg_temp.report_id(40),'Fictional restock',1,0,'2034-01-02T08:00:00Z','production'
from public.orders o cross join public.product_variants v where o.id=pg_temp.report_id(1) and v.sku='DEV-DAY-BLUE';

set local role anon;
select throws_ok($$select public.read_business_report('overview')$$,'42501',null,'anonymous cannot execute reports');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select throws_ok($$select public.read_business_report('customers')$$,'42501',null,'customers cannot read the customer report');
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000024","role":"authenticated"}';
select throws_ok($$select public.read_business_report('sales',p_branch=>'351f8dc8-724e-4bc2-9a92-000000000002')$$,
  '42501',null,'staff cannot read financial data even for their assigned branch');
select throws_ok($$select public.read_inventory_report_stock()$$,'42501',null,'staff cannot use the administrator stock export');
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select is((public.read_business_report('sales','2034-01-02','2034-01-02')->'totals'),
  '{"gross_merchandise":17000,"discounts":1000,"shipping":0,"collections":16000,"late_receipts":1000,"refunds":8000,"net_collections":9000,"settled_orders":3}'::jsonb,
  'stock lines, approved refunds, unpaid orders and earlier receipts do not inflate period collections');
select is((public.read_business_report('sales','2034-01-02','2034-01-02','351f8dc8-724e-4bc2-9a92-000000000002')->'totals'->>'net_collections')::integer,
  2000,'the branch filter retains its own receipts and refunds');
select is((select sum((event->>'net_collections')::int) from jsonb_array_elements(public.read_sales_report_activity('2034-01-02','2034-01-02')) as event),
  9000::bigint,'sales activity reconciles to net collections');
select is(jsonb_array_length(public.read_sales_report_activity('2034-01-02','2034-01-02')),6,'each payment or completed refund contributes one activity row');
select is((public.read_business_report('overview','2034-01-02','2034-01-02')->'period_orders'),
  '{"orders_placed":5,"linked_customers":1}'::jsonb,'overview counts placements once and counts distinct linked customers');
select is((public.read_business_report('overview','2034-01-03','2034-01-03')->'trend'->0->>'net_collections')::integer,
  -7000,'refund-only Manila period retains negative net collection');
select is((public.read_business_report('customers','2034-01-02','2034-01-02')->'buyers'->0->>'net_collections')::integer,
  7000,'unlinked walk-ins are combined');
select is((public.read_business_report('customers','2034-01-02','2034-01-02')->'buyers'->0->>'email'),null::text,
  'walk-in contact details are omitted');
select is((public.read_best_sellers('2034-01-02','2034-01-02')->'products'->0->>'fulfilled_units')::integer,2,
  'only settled and fulfilled units are ranked, regardless of later refunds');
select is(jsonb_array_length(public.read_best_sellers('2034-01-02','2034-01-02')->'variants'),2,'distinct stable variants remain separate');
select is((public.read_best_sellers('2034-01-02','2034-01-02')->'restocks'->0->>'restocked_units')::integer,1,
  'inspected restocks are reported separately');
select is((public.read_best_sellers('2034-01-02','2034-01-02')->'products'->0->>'gross_merchandise')::integer,10000,
  'line gross is snapshotted without discount or refund allocations');
reset role;

update kph_private.reporting_configuration set environment='production' where singleton;
update public.products set report_origin='approved_import' where slug='daydream';
update public.product_variants set report_origin='approved_import' where sku='DEV-DAY-BLUE';
set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select is((public.read_business_report('sales','2034-01-02','2034-01-02')->'totals'->>'net_collections')::integer,
  11000,'production excludes unclassified and development orders including their financial history');
select is((public.read_business_report('overview','2034-01-02','2034-01-02')->'period_orders'->>'orders_placed')::integer,
  2,'production includes production and approved imports only');
select is((select count(*) from public.read_inventory_report_movements(null,'2034-01-02','2034-01-02')),1::bigint,
  'production movement report keeps approved-provenance inspected restock');
select is((select sum((row->>'on_hand')::int) from jsonb_array_elements(public.read_inventory_report_stock()->'rows') as row),
  1::bigint,'production stock projection excludes unclassified opening balances');
select is((select array_agg(distinct row->>'sku') from jsonb_array_elements(public.read_inventory_report_stock()->'rows') as row),
  array['DEV-DAY-BLUE'],'unclassified catalog rows cannot appear as zero-stock alerts in production');
select is((select sum(net_collections_centavos) from public.commerce_collections('2034-01-02','2034-01-02')),
  11000::numeric,'legacy collections endpoint uses the same production scope');
select is((select sum(fulfilled_quantity) from public.fulfilled_merchandise('2034-01-02','2034-01-02')),
  2::numeric,'legacy fulfilled quantities also exclude development orders');
select is((public.read_business_report('sales','2034-01-04','2034-01-04')->'totals'->>'net_collections')::integer,
  0,'unclassified payments and refunds on eligible orders are excluded from production');
select is(jsonb_array_length(public.read_sales_report_activity('2034-01-04','2034-01-04')),0,
  'a tagged refund cannot include the activity of an unclassified original collection');
select is(jsonb_array_length(public.read_best_sellers('2034-01-04','2034-01-04')->'variants'),0,
  'fulfilled stock requires a settlement with eligible event provenance in production');
reset role;
update kph_private.reporting_configuration set environment='unconfigured' where singleton;
set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select throws_ok($$select public.read_business_report('sales')$$,'55000',null,'unconfigured reporting fails closed');
select throws_ok($$select public.read_inventory_report_stock()$$,'55000',null,'unconfigured stock reporting fails closed');
select * from finish();
rollback;
