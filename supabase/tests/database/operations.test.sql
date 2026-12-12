begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_catalog;
select plan(18);
update kph_private.reporting_configuration set environment='development' where singleton;

create temporary table refs (label text primary key, key uuid not null);
grant select,insert on refs to authenticated,service_role;
select set_config('kph.zone', (select id::text from public.shipping_zones where code = 'dev-cod'), true);
select set_config('kph.albums', (select id::text from public.categories where slug = 'albums'), true);

create function pg_temp.threshold_order(p_key uuid,p_lines jsonb,p_pay public.payment_method,p_voucher text default null)
returns uuid language sql security definer set search_path = '' as $$
  select kph_private.place_order(p_key,p_lines,'delivery',p_pay,'{"name":"DEV Fixture"}',
    '{"locality":"DEV Fixture"}',current_setting('kph.zone')::uuid,p_voucher=>p_voucher)
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select throws_ok($$select public.save_catalog_product(null,'fixture','Fixture',current_setting('kph.albums')::uuid)$$,
  '42501','Administrator required','customer cannot write catalog');
select is(public.save_customer_profile('DEV Customer A',null),
  (select id from public.customers limit 1), 'profile save keeps the same verified customer');
insert into refs values ('address',public.save_customer_address(null,'DEV Added','{"city":"Fixture City"}'));
select is((select count(*) from public.customer_addresses),2::bigint,'customer can add their own address');
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000022","role":"authenticated"}';
select throws_ok($$select public.save_customer_address((select key from refs where label = 'address'),'Changed','{"city":"Fixture City"}')$$,
  '42501','Address access denied','customer address ownership also applies to writes');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
insert into refs values ('product',public.save_catalog_product(null,'dev-threshold','DEV Threshold',current_setting('kph.albums')::uuid));
insert into refs values ('variant',public.save_catalog_variant(null,(select key from refs where label = 'product'),
  'DEV-THRESHOLD','Threshold',250000,p_default => true));
select is((select count(*) from public.inventory where variant_id = (select key from refs where label = 'variant')),
  3::bigint,'new SKU has stock rows for all branches');
select public.save_catalog_product((select key from refs where label = 'product'),'dev-threshold','DEV Threshold',
  current_setting('kph.albums')::uuid,p_published => true);
select public.adjust_inventory('351f8dc8-724e-4bc2-9a92-000000000001',(select key from refs where label = 'variant'),
  5,'DEV threshold fixture','13000000-0000-4000-8000-000000000001');
select lives_ok($$select public.set_staff_branch_access('960f8c2d-d2a7-4642-a440-000000000024',
  '351f8dc8-724e-4bc2-9a92-000000000002',true)$$,'admin can provision explicit staff scope');
select public.set_staff_branch_access('960f8c2d-d2a7-4642-a440-000000000024','351f8dc8-724e-4bc2-9a92-000000000002',false);
select is((select count(*) from public.staff_branches where user_id = '960f8c2d-d2a7-4642-a440-000000000024'),
  1::bigint,'admin can remove branch assignment without deleting staff identity');
select lives_ok($$select public.save_voucher(null,'DEV-THRESHOLD-DISCOUNT','fixed',10000,0,
  now()-interval '1 hour',now()+interval '1 hour',1,1,array[current_setting('kph.albums')::uuid],true)$$,
  'admin configures voucher eligibility');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
insert into refs
select 'cash',pg_temp.threshold_order('13000000-0000-4000-8000-000000000002',
  jsonb_build_array(jsonb_build_object('variant_id',key,'quantity',1)),'cod')
from refs where label = 'variant';
select is((select shipping_centavos from public.orders where id = (select key from refs where label = 'cash')),
  0::bigint,'PHP 2,500 exact subtotal receives free delivery');
insert into refs
select 'discounted',pg_temp.threshold_order('13000000-0000-4000-8000-000000000003',
  jsonb_build_array(jsonb_build_object('variant_id',key,'quantity',1)),'maya','DEV-THRESHOLD-DISCOUNT')
from refs where label = 'variant';
select is((select shipping_centavos from public.orders where id = (select key from refs where label = 'discounted')),
  18000::bigint,'shipping threshold uses merchandise after discount');
select public.cancel_unpaid_order((select key from refs where label = 'discounted'),'DEV expiry and late payment fixture');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000024","role":"authenticated"}';
select public.transition_fulfillment((select key from refs where label = 'cash'),'processing','DEV processing');
select public.transition_fulfillment((select key from refs where label = 'cash'),'packed','DEV packed');
select lives_ok($$select public.transition_fulfillment((select key from refs where label = 'cash'),'shipped','DEV dispatch','DEV carrier')$$,
  'assigned staff can dispatch an eligible COD order');
select lives_ok($$select public.transition_fulfillment((select key from refs where label = 'cash'),'shipped','DEV dispatch retry','DEV carrier')$$,
  'dispatch retry is harmless');
select public.record_cash_settlement((select key from refs where label = 'cash'),250000,'DEV-OPERATIONS-CASH');
select public.transition_fulfillment((select key from refs where label = 'cash'),'completed','DEV delivered');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select is((select count(*) from public.inventory_movements where order_id = (select key from refs where label = 'cash') and on_hand_delta = -1),
  1::bigint,'dispatch deducts physical stock once');
select is((select fulfilled_quantity from public.fulfilled_merchandise((now() at time zone 'Asia/Manila')::date,
  (now() at time zone 'Asia/Manila')::date,'351f8dc8-724e-4bc2-9a92-000000000001')
  where variant_id = (select key from refs where label = 'variant')),1::bigint,'dispatch is counted in Manila fulfilled quantities');
select lives_ok($$select public.record_late_receipt((select key from refs where label = 'discounted'),258000,'DEV-LATE-RECEIPT')$$,
  'admin records fictional late electronic receipt');
select is((select fulfillment::text from public.orders where id = (select key from refs where label = 'discounted')),
  'cancelled','late receipt does not reactivate fulfilment');
select public.archive_catalog_product((select key from refs where label = 'product'),'DEV archive check');
select is((select count(*) from public.read_catalog() where slug = 'dev-threshold'),0::bigint,'archived product is removed from public catalog');
select is((select count(*) from public.order_items where variant_id = (select key from refs where label = 'variant')),
  2::bigint,'archiving retains historical order items');

reset role;
select * from finish();
rollback;
