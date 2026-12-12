begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_catalog;
select plan(43);
update kph_private.reporting_configuration set environment='development' where singleton;

create temporary table test_orders (label text primary key, id uuid not null);
grant select, insert on test_orders to authenticated;
select set_config('kph.test_zone', (select id::text from public.shipping_zones where code = 'dev-cod'), true);
select set_config('kph.test_no_cod', (select id::text from public.shipping_zones where code = 'dev-delivery'), true);

create function pg_temp.purchase(
  key_suffix text, lines jsonb, method public.fulfillment_method default 'delivery',
  pay public.payment_method default 'gcash', branch uuid default null,
  voucher text default null, zone uuid default null
) returns uuid language sql security definer set search_path = '' as $$
  select kph_private.place_order(
    ('12000000-0000-4000-8000-0000000000' || key_suffix)::uuid, lines, method, pay,
    '{"name":"DEV Fixture"}',
    case when method = 'delivery' then '{"locality":"DEV Destination"}'::jsonb end,
    case when method = 'delivery' then coalesce(zone, current_setting('kph.test_zone')::uuid) end,
    branch, null, voucher
  );
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
insert into test_orders values ('prepaid', pg_temp.purchase('01',
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1},{"variant_id":"960f8c2d-d2a7-4642-a440-000000000012","quantity":1}]',
  voucher => 'DEV-TEN'));
select is((select branch_id::text from public.orders where id = (select id from test_orders where label = 'prepaid')),
  '351f8dc8-724e-4bc2-9a92-000000000002', 'whole-cart priority falls back to Talisay');
select is((select total_centavos from public.orders where id = (select id from test_orders where label = 'prepaid')),
  261000::bigint, 'category percentage applied and free shipping after discount');
select is(pg_temp.purchase('01',
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1},{"variant_id":"960f8c2d-d2a7-4642-a440-000000000012","quantity":1}]',
  voucher => 'DEV-TEN'), (select id from test_orders where label = 'prepaid'), 'request replay returns original order');
select throws_ok($$select pg_temp.purchase('01',
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1}]')$$,
  '22023', 'Order request key was used with different details','mismatched replay rejected');
select throws_ok($$select pg_temp.purchase('10',
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000016","quantity":1}]')$$,
  '22023', 'A variant is unavailable', 'display-only pre-order cannot be purchased');
select throws_ok($$select pg_temp.purchase('10',
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1,"price_centavos":1}]')$$,
  '22023', 'Each line requires only a variant ID and integer quantity', 'client pricing input is rejected');
select throws_ok($$select pg_temp.purchase('10',
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1.5}]')$$,
  '22023', 'Each line requires only a variant ID and integer quantity', 'fractional quantity is rejected');
select throws_ok($$select pg_temp.purchase('10',
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":8},{"variant_id":"960f8c2d-d2a7-4642-a440-000000000012","quantity":7}]')$$,
  'P0001', 'No eligible branch can fulfill the entire order', 'stock on separate branches cannot be combined');
select throws_ok($$select pg_temp.purchase('10',
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1}]', voucher => 'DEV-EXPIRED')$$,
  '22023', 'Voucher is unavailable', 'expired voucher rejected');
select throws_ok($$select pg_temp.purchase('10',
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1}]', voucher => 'DEV-TEN')$$,
  '22023', 'Order does not qualify for this voucher', 'per-customer voucher limit enforced');
select throws_ok($$select pg_temp.purchase('10',
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1}]',
  pay => 'cod', zone => current_setting('kph.test_no_cod')::uuid)$$,
  '22023', 'Delivery or payment method unavailable for this order', 'COD limited to eligible zones');
select throws_ok($$select pg_temp.purchase('10',
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":3}]', pay => 'cod')$$,
  '22023', 'Delivery or payment method unavailable for this order', 'COD cap uses pre-discount merchandise');
insert into test_orders values ('single', pg_temp.purchase('02',
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1}]'));
select is((select branch_id::text from public.orders where id = (select id from test_orders where label = 'single')),
  '351f8dc8-724e-4bc2-9a92-000000000001', 'Bacolod selected first for delivery');
select is((select shipping_centavos from public.orders where id = (select id from test_orders where label = 'single')),
  18000::bigint, 'shipping below the threshold is PHP 180');
insert into test_orders values ('pickup', pg_temp.purchase('03',
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000012","quantity":1}]', 'pickup', 'cash_pickup',
  '351f8dc8-724e-4bc2-9a92-000000000003'));
select is((select shipping_centavos from public.orders where id = (select id from test_orders where label = 'pickup')),
  0::bigint, 'pickup is free at the selected eligible branch');
select throws_ok($$select pg_temp.purchase('10',
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000012","quantity":1}]', 'pickup', 'cash_pickup',
  '351f8dc8-724e-4bc2-9a92-000000000001')$$, 'P0001',
  'No eligible branch can fulfill the entire order', 'pickup cannot silently switch branches');

-- Storage metadata stands in for a fictional local file; no external file is uploaded by the suite.
reset role;
insert into storage.objects(bucket_id, name, owner_id, metadata)
select 'payment-proofs', '960f8c2d-d2a7-4642-a440-000000000021/' || id || '/fixture.pdf',
  '960f8c2d-d2a7-4642-a440-000000000021', '{"mimetype":"application/pdf","size":20}'::jsonb
from test_orders where label in ('prepaid', 'single');

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
insert into test_orders
select 'proof_' || label, public.submit_payment_proof(id,
  '960f8c2d-d2a7-4642-a440-000000000021/' || id || '/fixture.pdf')
from test_orders where label in ('prepaid','single');
select is((select payment::text from public.orders where id = (select id from test_orders where label = 'prepaid')),
  'awaiting_verification', 'proof submission does not mark payment paid');
select is((select count(*) from storage.objects where bucket_id = 'payment-proofs'), 2::bigint,
  'registered proof metadata is visible to its owner');
select throws_ok($$select public.review_payment_proof((select id from test_orders where label = 'proof_prepaid'),
  true, 'Test receipt',261000,'DEV-PAY-1')$$, '42501', 'Administrator required','customer cannot verify payment');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000022","role":"authenticated"}';
select is((select count(*) from public.orders where id in (select id from test_orders)),0::bigint,'another customer cannot read test orders');
select is((select count(*) from storage.objects where bucket_id = 'payment-proofs'),0::bigint,'another customer cannot see private proof metadata');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000024","role":"authenticated"}';
select throws_ok($$select public.branch_operations('351f8dc8-724e-4bc2-9a92-000000000003')$$,
  '42501','Branch access denied','staff cannot query another branch dashboard');
select throws_ok($$select public.commerce_collections(current_date,current_date)$$,
  '42501','Administrator required','staff cannot query collection reports');
select throws_ok($$select public.transition_fulfillment((select id from test_orders where label = 'single'),'processing','Test')$$,
  '22023','Electronic payment must be verified first','assigned staff cannot process unverified electronic order');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select throws_ok($$select public.review_payment_proof((select id from test_orders where label = 'proof_prepaid'),
  true, 'Test receipt',100,'DEV-PAY-1')$$,
  '22023','Confirmed amount and reference must match the payable order','incorrect amount is rejected');
select lives_ok($$select public.review_payment_proof((select id from test_orders where label = 'proof_prepaid'),
  true, 'Test receipt',261000,'DEV-PAY-1')$$, 'admin verifies actual amount');
select lives_ok($$select public.review_payment_proof((select id from test_orders where label = 'proof_prepaid'),
  true, 'Test receipt',261000,'DEV-PAY-1')$$, 'proof verification retry is harmless');
select is((select count(*) from public.payment_events where transaction_reference = 'DEV-PAY-1'),1::bigint,
  'verification records one payment event');
select lives_ok($$select public.review_payment_proof((select id from test_orders where label = 'proof_single'),
  false, 'Test rejected proof')$$, 'admin may reject proof');

insert into test_orders
select 'cancel_request',public.request_cancellation(id,'DEV cancellation before dispatch') from test_orders where label = 'prepaid';
select lives_ok($$select public.review_cancellation((select id from test_orders where label = 'cancel_request'),
  true,'DEV approved cancellation')$$, 'admin approves pre-dispatch cancellation');
select is((select count(*) from public.inventory_reservations where order_id =
  (select id from test_orders where label = 'prepaid') and state = 'released'),2::bigint,'cancellation releases all reservations');
select is((select state::text from public.voucher_redemptions where order_id =
  (select id from test_orders where label = 'prepaid')),'released','cancellation releases voucher usage');

insert into test_orders
select 'refund',public.authorize_refund(id,100000,'DEV partial refund','12000000-0000-4000-8000-000000000081')
from public.payment_events where transaction_reference = 'DEV-PAY-1';
select throws_ok($$select public.authorize_refund(
  (select id from public.payment_events where transaction_reference = 'DEV-PAY-1'),200000,'Too much','12000000-0000-4000-8000-000000000082')$$,
  '22023','Refund exceeds remaining verified funds','concurrent-safe refund balance includes pending obligations');
select lives_ok($$select public.record_refund_outcome((select id from test_orders where label = 'refund'),true,'DEV only')$$,
  'admin records fictional partial refund outcome');
select is((select payment::text from public.orders where id = (select id from test_orders where label = 'prepaid')),
  'paid','partial refund leaves paid state when no other refund is pending');
select is((select net_collections_centavos from public.commerce_collections((now() at time zone 'Asia/Manila')::date,
  (now() at time zone 'Asia/Manila')::date,'351f8dc8-724e-4bc2-9a92-000000000002')),
  161000::bigint,'Manila collection report subtracts completed partial refunds');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000025","role":"authenticated"}';
select public.transition_fulfillment((select id from test_orders where label = 'pickup'),'processing','DEV processing');
select public.transition_fulfillment((select id from test_orders where label = 'pickup'),'packed','DEV prepared');
select public.transition_fulfillment((select id from test_orders where label = 'pickup'),'ready_for_pickup','DEV ready');
select throws_ok($$select public.transition_fulfillment((select id from test_orders where label = 'pickup'),'completed','Test')$$,
  '22023','Payment must be settled before completion','cash pickup cannot complete before settlement');
select lives_ok($$select public.record_cash_settlement((select id from test_orders where label = 'pickup'),145000,'DEV-CASH-1')$$,
  'assigned staff records cash settlement');
select lives_ok($$select public.transition_fulfillment((select id from test_orders where label = 'pickup'),'completed','DEV collected')$$,
  'pickup consumes stock on collection');
select lives_ok($$select public.transition_fulfillment((select id from test_orders where label = 'pickup'),'completed','DEV retry')$$,
  'duplicate collection is harmless');

reset role;
select is((select count(*) from public.inventory_movements where order_id = (select id from test_orders where label = 'pickup')
  and on_hand_delta = -1),1::bigint,'collection deducts stock exactly once');
update public.orders set unpaid_expires_at = now() - interval '1 minute'
where id = (select id from test_orders where label = 'single');

set local role service_role;
select is(public.expire_unpaid_orders(),1,'expired rejected electronic proof releases the order');
select is(public.expire_unpaid_orders(),0,'expiry retry is harmless');

reset role;
select * from finish();
rollback;
