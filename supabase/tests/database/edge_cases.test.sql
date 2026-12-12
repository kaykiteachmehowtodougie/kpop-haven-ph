begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_catalog;
select plan(23);
update kph_private.reporting_configuration set environment='development' where singleton;
update public.vouchers set minimum_centavos = 100000 where code = 'DEV-FREE-SHIP';

create temporary table edge (label text primary key, key uuid not null);
grant select,insert on edge to authenticated,service_role;
select set_config('kph.zone', (select id::text from public.shipping_zones where code = 'dev-cod'), true);
set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select set_config('kph.edge_collections_before',(
  select sum(collected_payments_centavos)::text from public.commerce_collections(
    (now() at time zone 'Asia/Manila')::date,(now() at time zone 'Asia/Manila')::date)
),true);
reset role;

create function pg_temp.edge_order(key_suffix text, variant uuid, quantity integer,
  method public.fulfillment_method default 'delivery', pay public.payment_method default 'gcash',
  branch uuid default null, voucher text default null) returns uuid language sql security definer set search_path = '' as $$
  select kph_private.place_order(('14000000-0000-4000-8000-0000000000' || key_suffix)::uuid,
    jsonb_build_array(jsonb_build_object('variant_id',variant,'quantity',quantity)),method,pay,
    '{"name":"DEV Edge fixture"}',
    case when method = 'delivery' then '{"locality":"DEV Edge fixture"}'::jsonb end,
    case when method = 'delivery' then current_setting('kph.zone')::uuid end,branch,null,voucher);
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select throws_ok($$update public.orders set payment = 'paid'$$,'42501',null,'customer cannot set payment directly');
select throws_ok($$select pg_temp.edge_order('01','960f8c2d-d2a7-4642-a440-000000000012',7,
  voucher => 'DEV-TEN,DEV-FIXED')$$,'22023','Voucher is unavailable','checkout accepts a single matching voucher');
select throws_ok($$select pg_temp.edge_order('01','960f8c2d-d2a7-4642-a440-000000000013',1,
  voucher => 'DEV-TEN')$$,'22023','Order does not qualify for this voucher','ineligible categories do not count toward voucher minimum');
select throws_ok($$select pg_temp.edge_order('01','960f8c2d-d2a7-4642-a440-000000000015',1,
  voucher => 'DEV-FREE-SHIP')$$,'22023','Order does not qualify for this voucher','category-qualified subtotal must meet voucher minimum');
select throws_ok($$select pg_temp.edge_order('01','960f8c2d-d2a7-4642-a440-000000000012',8)$$,
  'P0001','No eligible branch can fulfill the entire order','insufficient stock rolls back checkout');

insert into edge values ('proof_order',pg_temp.edge_order('01','960f8c2d-d2a7-4642-a440-000000000012',7,pay => 'maya'));
select is((select branch_id::text from public.orders where id = (select key from edge where label = 'proof_order')),
  '351f8dc8-724e-4bc2-9a92-000000000003','Silay chosen last when Bacolod and Talisay cannot fulfill');
select is((select unpaid_expires_at - placed_at from public.orders where id = (select key from edge where label = 'proof_order')),
  interval '24 hours','electronic expiry deadline is 24 hours');

insert into edge values ('cash',pg_temp.edge_order('02','960f8c2d-d2a7-4642-a440-000000000011',1,
  'pickup','cash_pickup','351f8dc8-724e-4bc2-9a92-000000000001'));
insert into edge values ('unpaid',pg_temp.edge_order('03','960f8c2d-d2a7-4642-a440-000000000011',1));

reset role;
select is((select count(*) from public.inventory_reservations where order_id = (select key from edge where label = 'proof_order')
  and state = 'active' and quantity = 7),1::bigint,'successful placement holds all units in one reservation');
insert into storage.objects(bucket_id,name,owner_id,metadata)
select 'payment-proofs','960f8c2d-d2a7-4642-a440-000000000021/' || key || '/edge.pdf',
  '960f8c2d-d2a7-4642-a440-000000000021','{"mimetype":"application/pdf","size":20}' from edge where label = 'proof_order';
set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select public.submit_payment_proof(key,'960f8c2d-d2a7-4642-a440-000000000021/' || key || '/edge.pdf')
from edge where label = 'proof_order';
select throws_ok($$select public.expire_unpaid_orders()$$,'42501',null,'customer cannot invoke the expiry worker');

reset role;
update public.orders set unpaid_expires_at = now()-interval '1 minute' where id in (select key from edge);
set local role service_role;
select is(public.expire_unpaid_orders(),1,'only eligible electronic order expires');
select is(public.expire_unpaid_orders(),0,'pending proof and cash are exempt even when dates are past');
reset role;

select is((select fulfillment::text from public.orders where id = (select key from edge where label = 'proof_order')),
  'placed','proof under review remains placed');
select is((select fulfillment::text from public.orders where id = (select key from edge where label = 'cash')),
  'placed','unsettled cash order remains placed');
select is((select state::text from public.inventory_reservations where order_id = (select key from edge where label = 'unpaid')),
  'released','expiry releases the stock hold');
select is((select count(*) from public.inventory_movements where order_id = (select key from edge where label = 'unpaid')
  and reserved_delta = -1),1::bigint,'expiry releases each hold exactly once');

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000024","role":"authenticated"}';
select public.transition_fulfillment((select key from edge where label = 'cash'),'processing','DEV test');
select public.transition_fulfillment((select key from edge where label = 'cash'),'packed','DEV test');
select public.transition_fulfillment((select key from edge where label = 'cash'),'ready_for_pickup','DEV test');
select ok((select inventory_retail_centavos from public.branch_operations('351f8dc8-724e-4bc2-9a92-000000000001')) > 0,
  'assigned dashboard exposes an explicitly labeled inventory retail amount');

reset role;
create temporary table jobs(job_id uuid, lease_token uuid, notification_id uuid,event_kind text);
grant select,insert on jobs to service_role;
grant select on jobs to authenticated;
set local role service_role;
insert into jobs select * from public.lease_notification_jobs('in_app',50) where event_kind = 'order_ready_for_pickup';
select is((select count(*) from jobs),1::bigint,'readiness queues a leaseable in-app job');
select ok(not (select public.finish_notification_job(job_id,lease_token,true,'DEV in-app acknowledgement') from jobs),
  'service role cannot acknowledge a customer notice');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select public.mark_order_notification_read(notification_id) from jobs;

reset role;
select ok((select ready_notice_issued_at >= ready_at from public.orders where id = (select key from edge where label = 'cash')),
  'confirmation timestamps ready notice after readiness');
select is((select count(*) from kph_private.notification_outbox j join public.notifications n on n.id = j.notification_id
  where n.order_id = (select key from edge where label = 'cash') and j.channel = 'email' and j.delivered_at is not null),
  0::bigint,'in-app fixture does not mark any email delivered');

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select is((select sum(collected_payments_centavos)::bigint from public.commerce_collections(
  (now() at time zone 'Asia/Manila')::date,(now() at time zone 'Asia/Manila')::date)),
  current_setting('kph.edge_collections_before')::bigint,'unpaid fixture orders do not add to existing collections');

select public.record_late_receipt((select key from edge where label = 'unpaid'),163000,'DEV-MANILA-MIDNIGHT');
reset role;
update public.payment_events set occurred_at = timestamptz '2040-02-01 16:00:00+00' where transaction_reference = 'DEV-MANILA-MIDNIGHT';
set local role authenticated;
select is((select sum(late_receipts_centavos)::bigint from public.commerce_collections('2040-02-01','2040-02-01')),
  0::bigint,'Manila midnight is outside the previous report day');
select is((select sum(late_receipts_centavos)::bigint from public.commerce_collections('2040-02-02','2040-02-02')),
  163000::bigint,'Manila midnight is included on the new report day');

reset role;
select * from finish();
rollback;
