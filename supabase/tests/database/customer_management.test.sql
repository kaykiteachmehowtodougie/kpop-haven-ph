begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_catalog;
select plan(24);

update kph_private.reporting_configuration set environment='development' where singleton;
create function pg_temp.directory_id(n integer) returns uuid language sql immutable as $$
  select ('76200000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;

insert into public.customers(id,display_name,email,phone,favorite_artist,archived_at)
values (pg_temp.directory_id(1),'Directory QA Alpha','directory-alpha@example.invalid','00000000000','Fictional Artist',null),
  (pg_temp.directory_id(2),'Directory QA Alpha','directory-second@example.invalid',null,'',null),
  (pg_temp.directory_id(3),'Directory QA Zulu','directory-zulu@example.invalid',null,'',now());

insert into public.orders(id,reference,customer_id,branch_id,walk_in,method,fulfillment,payment,contact_snapshot,
  destination_snapshot,shipping_rule_version,placed_at,subtotal_centavos,report_origin)
select pg_temp.directory_id(f.id),'P1231-DIRECTORY-'||f.id,
  case when f.id<>17 then pg_temp.directory_id(f.customer) end,b.id,f.id=17,'pickup',
  f.fulfillment::public.fulfillment_state,f.payment::public.payment_state,
  '{"name":"Fictional order contact","phone":"00000000000"}','{}',
  (select min(version) from public.shipping_rules),'2034-01-01T16:00:00Z',f.amount,f.origin
from (values (11,1,'completed','paid',10000,'production','talisay'),
  (12,1,'placed','unpaid',6000,'production','bacolod'),(13,1,'cancelled','refunded',4000,'production','talisay'),
  (14,1,'completed','paid',20000,'development','talisay'),(15,1,'placed','awaiting_verification',7000,'production','bacolod'),
  (16,2,'cancelled','unpaid',1000,'production','bacolod'),(17,1,'completed','paid',80000,'production','talisay'),
  (18,1,'completed','paid',6000,null,'talisay'),(19,1,'completed','paid',5000,'approved_import','talisay'))
  f(id,customer,fulfillment,payment,amount,origin,branch)
join public.branches b on b.code=f.branch;

insert into public.payments(id,order_id,method,expected_centavos)
select pg_temp.directory_id(f.id+20),o.id,f.method::public.payment_method,o.total_centavos
from (values (11,'cash_pickup'),(12,'gcash'),(13,'gcash'),(14,'cash_pickup'),(15,'gcash'),
  (16,'gcash'),(17,'cash_pickup'),(18,'gcash'),(19,'cash_pickup')) f(id,method)
join public.orders o on o.id=pg_temp.directory_id(f.id);

insert into public.payment_proofs(payment_id,object_name)
values (pg_temp.directory_id(35),'fixture/p1231/pending.pdf');

insert into public.payment_events(id,payment_id,kind,amount_centavos,transaction_reference,report_origin)
select pg_temp.directory_id(f.id),pg_temp.directory_id(f.payment),f.kind,f.amount,'P1231-RECEIPT-'||f.id,f.origin
from (values (51,31,'cash_settled',10000,'production'),(52,33,'verified',4000,'production'),
  (53,33,'late_receipt',9000,'production'),(54,34,'cash_settled',20000,'development'),
  (55,37,'cash_settled',80000,'production'),(56,38,'verified',6000,'production'),
  (57,39,'cash_settled',5000,'approved_import'),(58,39,'late_receipt',1000,'development')) f(id,payment,kind,amount,origin);

insert into public.refunds(payment_event_id,amount_centavos,reason,state,completed_at,report_origin)
values (pg_temp.directory_id(52),4000,'Fictional completed refund','completed',now(),'production'),
  (pg_temp.directory_id(51),2500,'Fictional partial refund','completed',now(),'production'),
  (pg_temp.directory_id(51),1500,'Fictional approved refund','approved',null,'production'),
  (pg_temp.directory_id(57),800,'Fictional unclassified refund','completed',now(),null);

set local role anon;
select throws_ok($$select public.read_customer_directory()$$,'42501',null,'anonymous directory is denied');
select throws_ok($$select public.read_customer_management_detail(pg_temp.directory_id(1))$$,'42501',null,'anonymous details are denied');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select throws_ok($$select public.read_customer_directory()$$,'42501',null,'verified customers cannot list profiles');
select throws_ok($$select public.read_customer_management_detail(pg_temp.directory_id(1))$$,'42501',null,'verified customers cannot read directory details');
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000024","role":"authenticated"}';
select throws_ok($$select public.read_customer_directory()$$,'42501',null,'staff cannot list customers');
select throws_ok($$select public.read_customer_management_detail(pg_temp.directory_id(1))$$,'42501',null,'staff cannot read directory details');
select is((select count(*) from public.customers where id=pg_temp.directory_id(1)),0::bigint,'staff cannot bypass the directory through base tables');
select is(public.read_order_detail('P1231-DIRECTORY-12',true)->>'reference','P1231-DIRECTORY-12','staff still see an order in their assigned branch');
select is(public.read_order_detail('P1231-DIRECTORY-11',true),null::jsonb,'staff cannot see the same customer order in another branch');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select is(public.read_customer_directory('  DIRECTORY QA  ')->>'environment','development','directory explicitly labels development');
select is((public.read_customer_directory('  DIRECTORY QA  ')->>'total')::int,3,'trimmed case-insensitive name search returns all matching customer records');
select is((public.read_customer_directory('directory-alpha@example.invalid')->'customers'->0->>'lifetime_net_centavos')::int,
  37700,'only verified collections and completed refunds contribute, including development and approved-import events');
select is((public.read_customer_directory('directory-alpha@example.invalid')->'customers'->0->>'order_count')::int,6,
  'order count excludes cancelled orders and counts unpaid orders');
select is((public.read_customer_directory('Directory QA','has_orders')->>'total')::int,1,'has orders filter excludes cancelled-only profiles');
select is((public.read_customer_directory('Directory QA','no_orders')->>'total')::int,2,'no orders includes cancelled-only and never-ordered profiles');
select is((public.read_customer_directory('Directory QA',p_offset=>1,p_limit=>1)->'customers'->0->>'id')::uuid,
  pg_temp.directory_id(2),'directory pagination is deterministic when names match');
select is((public.read_customer_management_detail(pg_temp.directory_id(1))->>'order_total')::int,7,'detail retains every linked order including cancellations');
select is((public.read_customer_management_detail(pg_temp.directory_id(1),1,1)->'orders'->0->>'id')::uuid,
  pg_temp.directory_id(18),'history pagination is deterministic when order timestamps match');
select ok(not (public.read_customer_management_detail(pg_temp.directory_id(1))->'orders'->0 ?| array['contact','destination','proofs','receipts']),
  'history projection excludes order contact snapshots and private evidence');
select ok((public.read_customer_management_detail(pg_temp.directory_id(3))->'customer'->>'archived')::boolean,
  'archived profiles remain available without mutation controls');
select is(public.read_customer_management_detail(pg_temp.directory_id(999)),null::jsonb,'an unknown profile returns no detail');
select throws_ok($$select public.read_customer_directory(p_limit=>101)$$,'22023',null,'directory caps page size');
reset role;

update kph_private.reporting_configuration set environment='production' where singleton;
set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select is(public.read_customer_directory('Directory QA')->>'environment','production','production dataset is explicitly labeled');
select is((public.read_customer_directory('directory-alpha@example.invalid')->'customers'->0->>'lifetime_net_centavos')::int,
  12500,'production excludes development and unclassified orders and refund events');
reset role;

select * from finish();
rollback;
