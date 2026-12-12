-- Run against a freshly seeded isolated Supabase stack with the CLI test runner.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_catalog;
select plan(19);

select results_eq(
  'select code from public.branches order by delivery_priority',
  array['bacolod', 'talisay', 'silay']::text[],
  'delivery branch priority is stable'
);
select throws_ok(
  $$insert into public.product_variants (product_id, sku, label, price_centavos)
     select product_id, sku, 'Duplicate', 1 from public.product_variants where sku = 'DEV-DAY-BLUE'$$,
  '23505', null, 'duplicate SKU rejected'
);
select throws_ok(
  $$insert into public.product_variants (product_id, sku, label, price_centavos)
     values ('00000000-0000-0000-0000-000000000000', 'DEV-BAD-FK', 'Foreign key', 1)$$,
  '23503', null, 'orphan variant rejected'
);
select throws_ok(
  $$update public.inventory set on_hand = -1 where variant_id = '960f8c2d-d2a7-4642-a440-000000000011'$$,
  '23514', null, 'negative stock rejected'
);
select throws_ok(
  $$update public.product_variants set price_centavos = -1 where sku = 'DEV-DAY-BLUE'$$,
  '23514', null, 'negative price rejected'
);

set local role anon;
select ok(exists(select from public.read_catalog() where slug = 'daydream'), 'anonymous catalog projection');
select ok(
  exists(select from public.read_catalog() where slug = 'tomorrow' and display_only and not in_stock),
  'pre-order has no sellable availability'
);
select throws_ok('select * from public.suppliers', '42501', null, 'anonymous supplier read denied');
select throws_ok('select * from public.orders', '42501', null, 'anonymous order read denied');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select is((select count(*) from public.customer_addresses), 1::bigint, 'customer reads only their address');
select throws_ok(
  $$insert into public.work_memberships (user_id, role) values (auth.uid(), 'admin')$$,
  '42501', null, 'customer cannot assign an admin membership'
);
select throws_ok(
  $$update public.product_variants set price_centavos = 1$$,
  '42501', null, 'customer cannot write prices'
);

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000024","role":"authenticated"}';
select is((select count(distinct branch_id) from public.inventory), 1::bigint, 'staff reads one assigned branch');
select throws_ok(
  $$select public.adjust_inventory('351f8dc8-724e-4bc2-9a92-000000000003',
    '960f8c2d-d2a7-4642-a440-000000000011', 1, 'unassigned', '960f8c2d-d2a7-4642-a440-000000000031')$$,
  '42501', 'Branch access denied', 'staff cannot adjust an unassigned branch'
);
select lives_ok(
  $$select public.adjust_inventory('351f8dc8-724e-4bc2-9a92-000000000001',
    '960f8c2d-d2a7-4642-a440-000000000011', 1, 'assigned', '960f8c2d-d2a7-4642-a440-000000000032')$$,
  'staff can adjust assigned stock'
);
select lives_ok(
  $$select public.adjust_inventory('351f8dc8-724e-4bc2-9a92-000000000001',
    '960f8c2d-d2a7-4642-a440-000000000011', 1, 'assigned', '960f8c2d-d2a7-4642-a440-000000000032')$$,
  'the same adjustment can be retried'
);
select is(
  (select on_hand from public.inventory where branch_id = '351f8dc8-724e-4bc2-9a92-000000000001'
    and variant_id = '960f8c2d-d2a7-4642-a440-000000000011'),
  9,
  'retry does not change quantities twice'
);
select throws_ok(
  $$select public.adjust_inventory('351f8dc8-724e-4bc2-9a92-000000000001',
    '960f8c2d-d2a7-4642-a440-000000000011', 2, 'assigned', '960f8c2d-d2a7-4642-a440-000000000032')$$,
  '22023', 'Operation key was used for a different adjustment', 'changed payload with a retry key is rejected'
);

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select is((select count(*) from public.branches), 3::bigint, 'admin sees all branches');
reset role;
select * from finish();
rollback;
