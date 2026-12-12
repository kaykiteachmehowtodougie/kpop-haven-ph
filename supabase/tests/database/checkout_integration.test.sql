begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions,pg_catalog;
select plan(49);

create temporary table p8_state(k text primary key, val jsonb);
grant select,insert,update on p8_state to authenticated;
-- Fresh installs load the fictional seed after migrations.
insert into kph_private.checkout_delivery_areas
select 'fixture city','fixture province','0000',id from public.shipping_zones where code='dev-cod'
on conflict do nothing;
insert into kph_private.checkout_delivery_areas
select 'fixture delivery city','fixture province','0000',id from public.shipping_zones where code='dev-delivery'
on conflict do nothing;
insert into public.vouchers(code,kind,amount,starts_at,expires_at,maximum_uses,per_customer_uses,enabled)
values ('DEV-P8-FIXED','fixed',50000,now()-interval '1 day',now()+interval '1 day',1,1,true),
       ('DEV-P8-EXPIRED','fixed',50000,now()-interval '2 days',now()-interval '1 day',null,null,true);
create function pg_temp.lines(q integer default 1) returns jsonb language sql immutable as $$
  select jsonb_build_array(
    jsonb_build_object('variantId','960f8c2d-d2a7-4642-a440-000000000011','quantity',q),
    jsonb_build_object('variantId','960f8c2d-d2a7-4642-a440-000000000012','quantity',q))
$$;
create function pg_temp.address(k text) returns uuid language sql as $$
  select (val #>> '{}')::uuid from p8_state where p8_state.k=$1
$$;
create function pg_temp.revision() returns integer language sql as $$
  select (public.read_checkout_bag()->>'revision')::integer
$$;
create function pg_temp.quote(code text default null,payment public.payment_method default 'gcash')
returns jsonb language sql as $$
  select public.review_checkout(pg_temp.revision(),'delivery',payment,pg_temp.address('a'),p_voucher=>code)
$$;
create function pg_temp.place(token text,p_voucher text default 'DEV-P8-FIXED')
returns uuid language sql as $$
  select public.submit_checkout('7f8836c1-c569-421d-8fbb-19093791a801', token,
    coalesce((select (val #>> '{}')::integer from p8_state where k='accepted_revision'),pg_temp.revision()),
    'delivery','cod',pg_temp.address('a'),p_voucher=>p_voucher)
$$;

set local role anon;
select is((select count(*) from public.review_storefront_bag(pg_temp.lines()) where availability='available'),2::bigint,'anonymous availability check can see two purchasable variants');
select is((select availability from public.review_storefront_bag('[{"variantId":"960f8c2d-d2a7-4642-a440-000000000014","quantity":1}]')),'sold_out','sold-out line is explicit');
select is((select availability from public.review_storefront_bag('[{"variantId":"960f8c2d-d2a7-4642-a440-000000000016","quantity":1}]')),'unavailable','display-only preorder cannot be bought');
select is((select availability from public.review_storefront_bag(pg_temp.lines(1000)) limit 1),'insufficient','quantities are checked without exposing stock counts');
select throws_ok('select public.read_checkout_bag()','42501',null,'anonymous users cannot read customer bags');
select throws_ok($$select public.review_checkout(0,'pickup','gcash')$$,'42501',null,'anonymous users cannot review orders');
reset role;

set local role authenticated;
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000024","role":"authenticated"}';
select throws_ok($$select public.write_checkout_bag(pg_temp.lines(),0)$$,'42501',null,'staff cannot act as a checkout customer');
select throws_ok($$select public.place_order(gen_random_uuid(),'[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1}]','pickup','cash_pickup','{"name":"Fixture"}',p_branch=>'351f8dc8-724e-4bc2-9a92-000000000003',p_walk_in=>true)$$,'42501',null,'staff cannot bypass assigned branch through the walk-in entry point');

set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000022","role":"authenticated"}';
insert into p8_state values ('b',to_jsonb(public.save_customer_address(null,'Checkout fixture B',
  '{"recipient":"Fixture B","phone":"00000000000","street":"Fictional Street","city":"Fixture Delivery City","province":"Fixture Province","postalCode":"0000"}')));

set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select throws_ok($$select public.place_order(gen_random_uuid(),'[]','delivery','cod','{"name":"Fixture"}')$$,
  '42501',null,'customers cannot bypass address validation with the legacy entry point');
insert into p8_state values ('a',to_jsonb(public.save_customer_address(null,'Checkout fixture A',
  '{"recipient":"Fixture A","phone":"00000000000","street":"Fictional Street","city":"Fixture City","province":"Fixture Province","postalCode":"0000"}')));
select is(jsonb_array_length(public.write_checkout_bag(pg_temp.lines(),0)->'lines'),2,'cart keeps two variants of one product');
select is((public.write_checkout_bag(pg_temp.lines(),1,true)->>'revision')::integer,1,'guest reimport of the same quantities does not duplicate items');
select throws_ok($$select public.write_checkout_bag(pg_temp.lines(2),0)$$,'40001',null,'stale cart revision rejects lost updates');
select throws_ok($$select public.review_checkout(1,'delivery','gcash',pg_temp.address('b'))$$,'42501',null,'another customer address is denied');
select is((pg_temp.quote()->>'branch')::uuid,'351f8dc8-724e-4bc2-9a92-000000000002'::uuid,'whole-cart delivery skips Bacolod when it cannot fulfill both variants');
select is((pg_temp.quote()->>'subtotal')::integer,290000,'quote uses server prices');
select is((pg_temp.quote()->>'shipping')::integer,0,'order meets approved free delivery threshold');
select is((pg_temp.quote('DEV-P8-FIXED','cod')->>'discount')::integer,50000,'eligible voucher applies exact discount');
select is((pg_temp.quote('DEV-P8-FIXED','cod')->>'shipping')::integer,18000,'discounted subtotal is used for free shipping');
select throws_ok($$select pg_temp.quote('DEV-P8-EXPIRED')$$,'22023',null,'expired voucher is rejected');
select throws_ok($$select pg_temp.quote('DEV-P8-FIXED,OTHER')$$,'22023',null,'multiple voucher codes cannot stack');
select throws_ok($$select public.review_checkout(1,'pickup','cash_pickup',p_branch=>'351f8dc8-724e-4bc2-9a92-000000000001',p_name=>'Fixture',p_phone=>'0000')$$,'P0001',null,'selected pickup branch is checked without falling back');
select is((public.review_checkout(1,'pickup','cash_pickup',p_branch=>'351f8dc8-724e-4bc2-9a92-000000000002',p_name=>'Fixture',p_phone=>'0000')->>'shipping')::int,0,'pickup is free at the selected eligible branch');
select is((public.write_checkout_bag(pg_temp.lines(2),1)->>'revision')::integer,2,'quantity change updates the cart revision');
select throws_ok($$select pg_temp.quote(null,'cod')$$,'22023',null,'COD above pre-discount PHP 3,000 is rejected');
select is((public.write_checkout_bag(pg_temp.lines(),2)->>'revision')::integer,3,'quantity reduction restores an eligible cart');
insert into p8_state values ('token',to_jsonb(pg_temp.quote('DEV-P8-FIXED','cod')->>'key')),('accepted_revision',to_jsonb(pg_temp.revision()));

set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000022","role":"authenticated"}';
select is(jsonb_array_length(public.read_checkout_bag()->'lines'),0,'another customer does not see the first cart');
select public.write_checkout_bag(pg_temp.lines(),0);
select ok(not (public.review_checkout(1,'delivery','gcash',pg_temp.address('b'))->'payment_methods' ? 'cod'),
  'COD is absent in a fictional electronic-only zone');
reset role;

update public.product_variants set price_centavos=price_centavos+1 where sku='DEV-DAY-BLUE';
set local role authenticated;
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select throws_ok($$select pg_temp.place((select val #>> '{}' from p8_state where k='token'))$$,
  '22023','Prices, availability or checkout details changed. Review the updated order before confirming.','changed price rolls back placement');
select is(public.find_checkout_order('7f8836c1-c569-421d-8fbb-19093791a801'),null::uuid,'failed placement leaves no recoverable order');
select is(pg_temp.revision(),3,'failed placement preserves the cart');
reset role;
update public.product_variants set price_centavos=price_centavos-1 where sku='DEV-DAY-BLUE';
set local role authenticated;
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
insert into p8_state select 'orders_before',to_jsonb(count(*)) from public.orders;
insert into p8_state values ('placed',to_jsonb(pg_temp.place((select val #>> '{}' from p8_state where k='token'))));
select is(pg_temp.place((select val #>> '{}' from p8_state where k='token')),pg_temp.address('placed'),'same request replays the original order after cart clear');
select is(public.find_checkout_order('7f8836c1-c569-421d-8fbb-19093791a801'),pg_temp.address('placed'),'owner can recover the committed placement');
select is(jsonb_array_length(public.read_checkout_bag()->'lines'),0,'successful checkout clears only the owner cart');
select is((select total_centavos from public.orders where id=pg_temp.address('placed')),258000::bigint,'committed totals match the accepted review');
select is((select count(*) from public.order_items where order_id=pg_temp.address('placed')),2::bigint,'variant order snapshots are preserved');
reset role;
select is((select sum(quantity) from public.inventory_reservations where order_id=pg_temp.address('placed')),2::bigint,'both quantities are reserved once');
select is((select count(*) from public.voucher_redemptions where order_id=pg_temp.address('placed')),1::bigint,'one voucher redemption is reserved');

set local role authenticated;
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000022","role":"authenticated"}';
select is(public.find_checkout_order('7f8836c1-c569-421d-8fbb-19093791a801'),null::uuid,'other customer cannot recover the first order');
select is((select count(*) from public.orders where id=pg_temp.address('placed')),0::bigint,'other customer cannot read the receipt');
select throws_ok($$select public.review_checkout(1,'delivery','gcash',pg_temp.address('b'),p_voucher=>'DEV-P8-FIXED')$$,'22023',null,'used voucher cap is enforced across customers');
reset role;

set local role authenticated;
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select lives_ok($$select public.cancel_unpaid_order(pg_temp.address('placed'),'DEV Phase 8 replay regression cleanup')$$,
  'owner can cancel the unpaid order');
select is((select fulfillment::text from public.orders where id=pg_temp.address('placed')),
  'cancelled','reloaded receipt shows cancellation');
select is(pg_temp.place((select val #>> '{}' from p8_state where k='token')),pg_temp.address('placed'),
  'replay after cancellation still returns the original order');
select is(public.find_checkout_order('7f8836c1-c569-421d-8fbb-19093791a801'),pg_temp.address('placed'),
  'owner can still recover the cancelled receipt');
select is((select count(*) from public.orders),
  (select (val #>> '{}')::bigint + 1 from p8_state where k='orders_before'),
  'placement and both replays create exactly one order for the owner');
reset role;

select is((select count(*) from kph_private.checkout_submissions
  where request_id='7f8836c1-c569-421d-8fbb-19093791a801'),1::bigint,'replays leave one checkout submission');
select is((select count(*) from public.inventory_reservations
  where order_id=pg_temp.address('placed') and state<>'released'),0::bigint,'all stock reservations were released');
select is((select count(*) from public.voucher_redemptions
  where order_id=pg_temp.address('placed') and state<>'released'),0::bigint,'the voucher hold was released');
select is((select sum(reserved_delta) from public.inventory_movements where order_id=pg_temp.address('placed')),
  0::bigint,'reservation and release movements net to zero');

select * from finish();
rollback;
