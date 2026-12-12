begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions,pg_catalog;
select plan(28);

select ok(not kph_private.internal_demo_enabled(),'demo starts disabled');
select ok(not has_function_privilege('authenticated','kph_private.set_internal_demo(boolean)','EXECUTE'),'browser cannot change demo state');
select ok(not has_table_privilege('service_role','kph_private.internal_demo_accounts','INSERT'),'service API cannot enrol identities');
select throws_ok('select * from public.read_internal_demo_catalog()','42501','Demo catalog unavailable','disabled demo serves no fixture catalog');
select is(public.internal_demo_access_token_hook('{"claims":{"role":"authenticated"}}')->'claims',
  '{"role":"authenticated"}'::jsonb,'disabled hook preserves claims');

create temporary table demo_test_order(id uuid not null);
select set_config('request.jwt.claims','{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}',true);
insert into demo_test_order select kph_private.place_order(md5('internal demo rollback fixture')::uuid,
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1}]','pickup','cash_pickup',
  '{"name":"Fictional name to exclude","email":"excluded@example.invalid"}',null,null,
  '351f8dc8-724e-4bc2-9a92-000000000001',null,null);
reset request.jwt.claims;
insert into kph_private.internal_demo_accounts values ('960f8c2d-d2a7-4642-a440-000000000021'),('960f8c2d-d2a7-4642-a440-000000000023');
insert into kph_private.internal_demo_products select id from public.products where slug='daydream';
insert into kph_private.internal_demo_orders select id from demo_test_order;
create temporary table demo_original_grants as select * from kph_private.internal_demo_api_grants;
create temporary table demo_original_ordering as select ordering_mode from kph_private.application_configuration;
create function pg_temp.demo_storage_unavailable() returns boolean language plpgsql as $$
begin
  return not exists(select from storage.objects);
exception when insufficient_privilege then return true;
end;
$$;

select kph_private.set_internal_demo(true);
select ok((select count(*)>0 from kph_private.internal_demo_grants),'activation snapshots the original grants');
select ok(kph_private.internal_demo_enabled(),'read-only mode active');
select is((select ordering_mode from kph_private.application_configuration),'disabled','ordering disabled even under trusted database access');
select ok(not has_table_privilege('authenticated','public.customers','SELECT'),'authenticated clients cannot read customer table directly');
select ok(not has_table_privilege('anon','public.products','SELECT'),'anonymous clients cannot read catalog table directly');
select ok(not has_function_privilege('authenticated','public.read_customer_directory(text,text,integer,integer)','EXECUTE'),
  'privileged directory RPC cannot bypass the demo scope');
select ok(not has_function_privilege('service_role','public.expire_unpaid_orders(integer)','EXECUTE'),
  'legacy service expiry RPC cannot bypass the demo scope');
select ok(not has_function_privilege('authenticated','public.initialize_customer_account()','EXECUTE'),'browser account initialization is disabled');
select ok(not has_function_privilege('anon','public.read_storefront_catalog()','EXECUTE'),'unscoped storefront RPC is unavailable');

set local role anon;
select is((select array_agg(distinct slug) from public.read_internal_demo_catalog()),array['daydream'],'public storefront returns only reviewed fixture product');
select ok((select bool_and(images='[]'::jsonb) from public.read_internal_demo_catalog()),'storefront issues no Storage paths');
select ok(pg_temp.demo_storage_unavailable(),'anonymous Storage objects are denied or hidden');
reset role;

select is(public.internal_demo_access_token_hook('{"user_id":"960f8c2d-d2a7-4642-a440-000000000022","claims":{}}')->'error'->>'http_code',
  '403','unapproved Auth identity cannot obtain a new token through the hook');
select is(public.internal_demo_access_token_hook('{"user_id":"960f8c2d-d2a7-4642-a440-000000000021","claims":{"role":"authenticated"}}')->'claims'->>'role',
  'authenticated','verified fictional account keeps its existing claims');
set local role authenticated;
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000022","role":"authenticated"}';
select throws_ok('select public.read_internal_demo_access()','42501','Demo access unavailable','old unapproved JWT cannot resolve demo access');
select throws_ok('select * from public.read_internal_demo_catalog()','42501','Demo catalog unavailable','old unapproved JWT cannot access demo catalog');
do $$
declare result jsonb;
begin
  if to_regprocedure('graphql_public.graphql(text,text,jsonb,jsonb)') is not null then
    execute 'select graphql_public.graphql(null,$1,null,null)' into result using
      'query { customersCollection { edges { node { email } } } }';
    if result#>'{data,customersCollection}' is not null and result#>'{data,customersCollection}' <> 'null'::jsonb then
      raise exception 'Unexpected GraphQL customer collection';
    end if;
  end if;
exception when insufficient_privilege or feature_not_supported then null;
end;
$$;
select pass('managed GraphQL gateway cannot retrieve the customer collection');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select is((select count(*) from public.read_internal_demo_orders(false)),1::bigint,'verified customer reads only their approved order');
select throws_ok('select * from public.read_internal_demo_orders(true)','42501','Demo orders unavailable','customer cannot invoke administrator projection');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select is(public.read_internal_demo_access()->>'role','admin','verified administrator sign-in resolves its demo role');
select ok((select count(*)=1 and bool_and((to_jsonb(o)-array['reference','branch','fulfillment','payment','total_centavos'])='{}'::jsonb)
  from public.read_internal_demo_orders(true) o),'administrator projection excludes contact and address data');
select ok(pg_temp.demo_storage_unavailable(),'administrator receives no private or gallery Storage objects');
reset role;
reset request.jwt.claims;

select kph_private.set_internal_demo(false);
select ok(not kph_private.internal_demo_enabled() and not exists (
  (select * from demo_original_grants except select * from kph_private.internal_demo_api_grants)
  union all (select * from kph_private.internal_demo_api_grants except select * from demo_original_grants)
) and (select ordering_mode from demo_original_ordering)=(select ordering_mode from kph_private.application_configuration),
  'rollback restores original API grants and ordering configuration exactly');
select * from finish();
rollback;
