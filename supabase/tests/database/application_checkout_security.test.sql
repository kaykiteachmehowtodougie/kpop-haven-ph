begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions,pg_catalog;
select plan(34);

create temporary table checkout_security(k text primary key,value text);
grant select,insert on checkout_security to authenticated;
create function pg_temp.secure_value(key text) returns text language sql as $$
  select value from checkout_security where k=key
$$;
create function pg_temp.secure_quote() returns jsonb language sql as $$
  select public.review_checkout((public.read_checkout_bag()->>'revision')::integer,'pickup','gcash',
    p_branch=>'351f8dc8-724e-4bc2-9a92-000000000002',p_name=>'Fictional security check',p_phone=>'00000000000')
$$;
create function pg_temp.secure_submit() returns uuid language sql as $$
  select public.submit_checkout('76400000-0000-4000-8000-000000000001',
    coalesce(pg_temp.secure_value('quote'),repeat('a',32)),(public.read_checkout_bag()->>'revision')::integer,
    'pickup','gcash',p_branch=>'351f8dc8-724e-4bc2-9a92-000000000002',p_name=>'Fictional security check',p_phone=>'00000000000')
$$;
create function pg_temp.secure_walk_in() returns uuid language sql as $$
  select public.place_order('76400000-0000-4000-8000-000000000002',
    '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1}]','pickup','cash_pickup',
    '{"name":"Fictional security check"}',p_branch=>'351f8dc8-724e-4bc2-9a92-000000000001',p_walk_in=>true)
$$;

set local role anon;
select is(public.read_application_environment(),'development','anonymous bootstrap may see the development environment label');
select throws_ok($$select public.read_checkout_options()$$,'42501',null,'anonymous cannot read customer checkout options');
select throws_ok($$select public.read_walk_in_availability()$$,'42501',null,'anonymous cannot read walk-in availability');
select throws_ok($$select public.submit_checkout(gen_random_uuid(),repeat('a',32),0,'pickup','gcash')$$,
  '42501',null,'anonymous cannot place orders');
reset role;

set local role authenticated;
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select is((public.read_checkout_options()->>'placement_allowed')::boolean,true,'existing approved fixture customer retains checkout access');
select ok(not (public.read_checkout_options() ? 'fixture_account'),'checkout returns availability instead of an email-derived flag');
select throws_ok($$select public.read_walk_in_availability()$$,'42501',null,'customer cannot access workspace availability');
select throws_ok($$select pg_temp.secure_walk_in()$$,'42501',null,'customer fixture cannot place a walk-in order');
select public.write_checkout_bag('[{"variantId":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1}]',
  (public.read_checkout_bag()->>'revision')::integer);
insert into checkout_security values ('quote',pg_temp.secure_quote()->>'key');
select ok(pg_temp.secure_value('quote') ~ '^[a-f0-9]{32}$','the permitted fixture produces a canonical checkout quote');
select throws_ok($$select public.place_order(gen_random_uuid(),'[]','pickup','gcash','{}')$$,'42501',null,'legacy entry point remains closed to online checkout');
select throws_ok($$select kph_private.place_order(gen_random_uuid(),'[]','pickup','gcash','{}')$$,
  '42501',null,'authenticated clients cannot call the transactional engine directly');
select throws_ok($$update kph_private.application_configuration set ordering_mode='live'$$,'42501',null,'customer cannot change checkout settings');
select throws_ok($$insert into kph_private.checkout_fixture_accounts(account_id,walk_in) values (auth.uid(),true)$$,
  '42501',null,'customer cannot self-allowlist');

set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000024","role":"authenticated"}';
select is((public.read_walk_in_availability()->>'placement_allowed')::boolean,true,'approved branch staff retains fictional walk-in access');
select throws_ok($$select public.read_checkout_options()$$,'42501',null,'staff cannot act as an online customer');
select throws_ok($$select public.place_order(gen_random_uuid(),
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1}]','pickup','cash_pickup','{"name":"Fictional check"}',
  p_branch=>'351f8dc8-724e-4bc2-9a92-000000000003',p_walk_in=>true)$$,'42501','Walk-in orders require an assigned branch',
  'walk-in availability does not bypass branch restrictions');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select is((public.read_walk_in_availability()->>'placement_allowed')::boolean,true,'approved administrator can use the fictional workspace mode');
select throws_ok($$update kph_private.application_configuration set ordering_mode='disabled'$$,'42501',null,
  'even a browser administrator cannot change release configuration');
reset role;

delete from kph_private.checkout_fixture_accounts where account_id='960f8c2d-d2a7-4642-a440-000000000021';
set local role authenticated;
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select is((public.read_checkout_options()->>'placement_allowed')::boolean,false,'a matching historical email does not override a missing Auth ID grant');
select throws_ok($$select pg_temp.secure_quote()$$,'42501',null,'non-allowlisted customers cannot review checkout');
select throws_ok($$select pg_temp.secure_submit()$$,'42501',null,'a cached prior quote cannot bypass a revoked fixture grant');
reset role;
insert into kph_private.checkout_fixture_accounts(account_id,customer_checkout)
values ('960f8c2d-d2a7-4642-a440-000000000021',true);

select throws_ok($$update kph_private.application_configuration set ordering_mode='live'$$,'23514',null,
  'a development configuration cannot enable live ordering');
update kph_private.application_configuration set ordering_mode='disabled' where singleton;
set local role authenticated;
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select throws_ok($$select pg_temp.secure_submit()$$,'42501',null,'disabled configuration rejects new customer order attempts');
select is(jsonb_array_length(public.read_checkout_bag()->'lines'),1,'denied submissions leave the bag intact');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000024","role":"authenticated"}';
select throws_ok($$select pg_temp.secure_walk_in()$$,'42501',null,'disabled configuration also blocks direct walk-in calls');
reset role;

update kph_private.application_configuration set environment='staging',ordering_mode='fixtures' where singleton;
select is(public.read_application_environment(),'staging','separate staging is labeled when using test reporting provenance');
set local role authenticated;
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select is((public.read_checkout_options()->>'placement_allowed')::boolean,true,'staging fixture mode is compatible with the same explicit Auth ID grant');
reset role;

update kph_private.application_configuration set environment='production',ordering_mode='disabled' where singleton;
select is(public.read_application_environment(),'unconfigured','production cannot use development reporting data');
select throws_ok($$update kph_private.application_configuration set ordering_mode='fixtures'$$,'23514',null,
  'production cannot enable fixture ordering');
update kph_private.reporting_configuration set environment='production' where singleton;
select is(public.read_application_environment(),'production','matching production configuration reports its own environment');
set local role authenticated;
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select is((public.read_checkout_options()->>'placement_allowed')::boolean,false,'production ordering starts disabled despite fixture data');
select throws_ok($$select pg_temp.secure_submit()$$,'42501',null,'production without release approval rejects order writes');
reset role;
select is((select count(*) from kph_private.checkout_submissions where request_id='76400000-0000-4000-8000-000000000001'),
  0::bigint,'denied online requests do not leave submission records');
select is((select count(*) from kph_private.order_request_keys where request_key='76400000-0000-4000-8000-000000000002'),
  0::bigint,'denied workspace calls do not leave order request records');

select * from finish();
rollback;
