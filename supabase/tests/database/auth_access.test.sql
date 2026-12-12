begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_catalog;
select plan(26);

create temporary table phase6_refs (label text primary key, key uuid not null);
grant select,insert on phase6_refs to authenticated;
insert into auth.users (id,aud,role,email,email_confirmed_at,raw_user_meta_data,created_at,updated_at)
values
('960f8c2d-d2a7-4642-a440-000000000061','authenticated','authenticated','phase6-sql-verified@example.invalid',
  now(),'{"display_name":"Phase 6 SQL Customer","role":"admin"}',now(),now()),
('960f8c2d-d2a7-4642-a440-000000000062','authenticated','authenticated','phase6-sql-unverified@example.invalid',
  null,'{"role":"staff"}',now(),now());

set local role anon;
select throws_ok('select * from public.read_account_access()','42501',null,'anonymous access resolver denied');
select throws_ok($$select public.initialize_customer_account()$$,'42501',null,'public callers cannot initialize an account');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000062","role":"authenticated"}';
select is((select access_role from public.read_account_access()),'unverified','unconfirmed Auth user has no account access');
select throws_ok('select public.initialize_customer_account()','42501','Verified sign-in required','unconfirmed user cannot create a profile');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000061","role":"authenticated","user_metadata":{"role":"admin"}}';
select is((select access_role from public.read_account_access()),'customer','user metadata cannot grant a role');
select is((select customer_id from public.read_account_access()),null::uuid,'missing profile is explicit before initialization');
insert into phase6_refs values ('customer',public.initialize_customer_account());
select is(public.initialize_customer_account(),(select key from phase6_refs where label='customer'),'customer initialization is idempotent');
select is((select display_name from public.customers),'Phase 6 SQL Customer','only safe display preferences bootstrap the profile');
select is(public.update_customer_profile('Fictional Updated','','Sample Artist'),(select key from phase6_refs where label='customer'),'verified owner updates their own profile');
select is((select favorite_artist from public.customers),'Sample Artist','favorite artist persisted on owned profile');
select throws_ok($$update public.customers set display_name='Other profile'$$,'42501',null,'direct profile writes are unavailable');
select throws_ok($$insert into public.work_memberships(user_id,role) values (auth.uid(),'admin')$$,'42501',null,'customer cannot create privileged role');

insert into phase6_refs values ('address_a',public.save_customer_address(null,'Sample Home','{"city":"Sample City"}'));
insert into phase6_refs values ('address_b',public.save_customer_address(null,'Sample Office','{"city":"Other Sample City"}'));
select is((select label from public.customer_addresses where is_default),'Sample Home','first owned address becomes default');
select public.set_default_customer_address((select key from phase6_refs where label='address_b'));
select is((select label from public.customer_addresses where is_default),'Sample Office','owner can change the only default');
select public.save_customer_address((select key from phase6_refs where label='address_b'),'Sample Office Edited','{"city":"Edited City"}');
select is((select label from public.customer_addresses where is_default),'Sample Office Edited','editing preserves default state');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000022","role":"authenticated"}';
select is((select count(*) from public.customer_addresses where id in (select key from phase6_refs)),0::bigint,'other customer cannot read addresses');
select throws_ok($$select public.remove_customer_address((select key from phase6_refs where label='address_b'))$$,
  '42501','Address access denied','other customer cannot delete an address');
select throws_ok($$select public.set_default_customer_address((select key from phase6_refs where label='address_b'))$$,
  '42501','Address access denied','other customer cannot select an address default');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000061","role":"authenticated"}';
select public.remove_customer_address((select key from phase6_refs where label='address_b'));
select is((select label from public.customer_addresses where is_default),'Sample Home','deleting default promotes a remaining owned address');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000024","role":"authenticated"}';
select is((select access_role from public.read_account_access()),'staff','active assigned staff resolves to workspace role');
select is((select branch_codes from public.read_account_access()),array['bacolod']::text[],'staff receives only assigned branch code');
reset role;
update public.work_memberships set active=false where user_id='960f8c2d-d2a7-4642-a440-000000000024';
set local role authenticated;
select is((select access_role from public.read_account_access()),'restricted','inactive staff membership is denied');
select throws_ok($$select public.branch_operations('351f8dc8-724e-4bc2-9a92-000000000001')$$,
  '42501','Branch access denied','inactive staff cannot use previously assigned branch');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select is((select access_role from public.read_account_access()),'admin','verified administrator resolves an authoritative role');
select is((select branch_codes from public.read_account_access()),array['bacolod','talisay','silay']::text[],'administrator has all approved branch codes');
reset role;
update public.branches set active=false where code='silay';
set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000025","role":"authenticated"}';
select is((select access_role from public.read_account_access()),'restricted','active staff with no active assigned branch cannot enter workspace');

reset role;
select * from finish();
rollback;
