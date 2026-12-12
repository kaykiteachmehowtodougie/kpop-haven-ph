begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_catalog;
select plan(45);

create function pg_temp.write_listing(
  p_name text default 'Fictional Phase 7 Release', p_sku text default 'DEV-PHASE7-A',
  p_category text default 'albums', p_image text default ''
) returns uuid language sql as $$
  select public.save_catalog_listing('960f8c2d-d2a7-4642-a440-000000000071', p_name,
    (select id from public.categories where slug = p_category), 'Fictional Phase 7 Artist',
    'Fictional Phase 7 Supplier', 'Fictional catalog test', true,
    jsonb_build_array(
      jsonb_build_object('id','960f8c2d-d2a7-4642-a440-000000000072','sku',p_sku,'label','A',
        'price_centavos',123456,'compare_at_centavos',150000,'is_default',false,'sellable',true),
      jsonb_build_object('id','960f8c2d-d2a7-4642-a440-000000000073','sku','DEV-PHASE7-B','label','B',
        'price_centavos',99999,'is_default',true,'sellable',true)
    ),p_image);
$$;

set local role anon;
select throws_ok('select public.read_catalog_workspace()','42501',null,'anonymous workspace request denied');
select throws_ok($$select public.read_inventory_history(null,null)$$,'42501',null,'anonymous history denied');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated","user_metadata":{"role":"admin"}}';
select throws_ok('select public.read_catalog_workspace()','42501',null,'customer workspace request denied');
select throws_ok('select pg_temp.write_listing()','42501',null,'customer cannot create a product');
select throws_ok($$insert into storage.objects(bucket_id,name) values ('catalog-images','960f8c2d-d2a7-4642-a440-000000000071/960f8c2d-d2a7-4642-a440-000000000074.jpg')$$,
  '42501',null,'customer cannot upload a catalog image');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select is(jsonb_array_length(public.read_catalog_workspace()->'branches'),3,'administrator workspace includes all branches');
select throws_ok($$select pg_temp.write_listing('Invalid SKU','DEV-DAY-BLUE')$$,'23505',null,'conflicting SKU rolls back the listing');
select is((select count(*) from public.products where id = '960f8c2d-d2a7-4642-a440-000000000071'),0::bigint,'failed creation leaves no product row');
select is(pg_temp.write_listing(),'960f8c2d-d2a7-4642-a440-000000000071'::uuid,'administrator creates multi-variant draft');
select is(pg_temp.write_listing(),'960f8c2d-d2a7-4642-a440-000000000071'::uuid,'retry preserves listing identity');
select is((select count(*) from public.inventory where variant_id in ('960f8c2d-d2a7-4642-a440-000000000072','960f8c2d-d2a7-4642-a440-000000000073')),6::bigint,'creation initializes zero inventory per branch and variant');
select is((select count(*) from public.read_catalog() where product_id='960f8c2d-d2a7-4642-a440-000000000071'),0::bigint,'draft remains absent from public catalog');
select throws_ok($$select pg_temp.write_listing(p_image=>'wrong/path.jpg')$$,'22023',null,'foreign or missing image cannot attach');
select public.stage_catalog_images(array['960f8c2d-d2a7-4642-a440-000000000071/960f8c2d-d2a7-4642-a440-000000000074.jpg']);
select lives_ok($$insert into storage.objects(bucket_id,name) values ('catalog-images','960f8c2d-d2a7-4642-a440-000000000071/960f8c2d-d2a7-4642-a440-000000000074.jpg')$$,'administrator can register valid catalog image metadata');
select lives_ok($$select pg_temp.write_listing('Fictional Revised Release',p_image=>'960f8c2d-d2a7-4642-a440-000000000071/960f8c2d-d2a7-4642-a440-000000000074.jpg')$$,'administrator edits product and attaches uploaded image');
select is((select slug from public.products where id='960f8c2d-d2a7-4642-a440-000000000071'),'product-960f8c2d-d2a7-4642-a440-000000000071','rename preserves slug');
reset role;

set local role anon;
select set_config('storage.operation','storage.object.sign_many',true);
select is((select count(*) from storage.objects where bucket_id='catalog-images' and name like '960f8c2d-d2a7-4642-a440-000000000071/%'),0::bigint,'draft image cannot be signed');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000024","role":"authenticated"}';
select is(public.read_catalog_workspace()->'branches'->0->>'code','bacolod','staff workspace includes assigned branch');
select is(jsonb_array_length(public.read_catalog_workspace()->'branches'),1,'staff workspace hides other branches');
select is((select count(distinct row->>'branch_id') from jsonb_array_elements(public.read_catalog_workspace()->'stock') row),1::bigint,'staff cannot retrieve inventory counts for other branches');
select throws_ok('select pg_temp.write_listing()','42501',null,'staff cannot edit or create listings');
select throws_ok($$select public.set_catalog_publication('960f8c2d-d2a7-4642-a440-000000000071',true)$$,'42501',null,'staff cannot publish a listing');
select throws_ok($$select public.archive_catalog_product('960f8c2d-d2a7-4642-a440-000000000071','denied')$$,'42501',null,'staff cannot archive a listing');
select throws_ok($$select public.read_inventory_history('351f8dc8-724e-4bc2-9a92-000000000002','960f8c2d-d2a7-4642-a440-000000000072')$$,'42501',null,'staff cannot read other branch history');
select throws_ok($$select public.adjust_inventory('351f8dc8-724e-4bc2-9a92-000000000003','960f8c2d-d2a7-4642-a440-000000000072',3,'denied','960f8c2d-d2a7-4642-a440-000000000075')$$,'42501',null,'staff cannot adjust other branch stock');
select lives_ok($$select public.adjust_inventory('351f8dc8-724e-4bc2-9a92-000000000001','960f8c2d-d2a7-4642-a440-000000000072',3,'Fictional receipt','960f8c2d-d2a7-4642-a440-000000000075')$$,'staff can post an adjustment in their branch');
select lives_ok($$select public.adjust_inventory('351f8dc8-724e-4bc2-9a92-000000000001','960f8c2d-d2a7-4642-a440-000000000072',3,'Fictional receipt','960f8c2d-d2a7-4642-a440-000000000075')$$,'stock transaction is retry safe');
select is((select reason from public.read_inventory_history('351f8dc8-724e-4bc2-9a92-000000000001','960f8c2d-d2a7-4642-a440-000000000072')),'Fictional receipt','branch staff reads its own ledger entry with reason');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select lives_ok($$select public.set_catalog_publication('960f8c2d-d2a7-4642-a440-000000000071',true)$$,'administrator publishes draft');
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select is((select count(*) from public.read_catalog() where product_id='960f8c2d-d2a7-4642-a440-000000000071'),2::bigint,'public reads two variants');
select is((select in_stock from public.read_catalog() where variant_id='960f8c2d-d2a7-4642-a440-000000000072'),true,'variant with branch stock is available');
select is((select in_stock from public.read_catalog() where variant_id='960f8c2d-d2a7-4642-a440-000000000073'),false,'variant with zero stock is sold out');
select is((select price_centavos from public.read_catalog() where variant_id='960f8c2d-d2a7-4642-a440-000000000072'),123456::bigint,'public sees an exact variant price');
select is((select count(*) from storage.objects where bucket_id='catalog-images' and name like '960f8c2d-d2a7-4642-a440-000000000071/%'),1::bigint,'published private image can be signed');
select set_config('storage.operation','storage.object.list',true);
select is((select count(*) from storage.objects where bucket_id='catalog-images' and name like '960f8c2d-d2a7-4642-a440-000000000071/%'),0::bigint,'anonymous callers cannot list catalog assets');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select lives_ok($$select public.set_catalog_publication('960f8c2d-d2a7-4642-a440-000000000071',false)$$,'administrator unpublishes listing');
select is((select count(*) from public.read_catalog() where product_id='960f8c2d-d2a7-4642-a440-000000000071'),0::bigint,'unpublishing removes public listing');
select lives_ok($$select public.set_catalog_publication('960f8c2d-d2a7-4642-a440-000000000071',true)$$,'administrator can republish');
select lives_ok($$select public.archive_catalog_product('960f8c2d-d2a7-4642-a440-000000000071','Fictional archive')$$,'administrator archives for a reason');
select is((select count(*) from public.read_catalog() where product_id='960f8c2d-d2a7-4642-a440-000000000071'),0::bigint,'archive removes public listing');
select is((select count(*) from public.product_variants where product_id='960f8c2d-d2a7-4642-a440-000000000071'),2::bigint,'archive preserves variant identities');
select is((select on_hand from public.inventory where variant_id='960f8c2d-d2a7-4642-a440-000000000072' and branch_id='351f8dc8-724e-4bc2-9a92-000000000001'),3,'archive preserves stock and retry did not duplicate it');
select throws_ok($$select public.set_catalog_publication('960f8c2d-d2a7-4642-a440-000000000071',true)$$,'22023',null,'archived listing cannot be republished');
select throws_ok('select pg_temp.write_listing()','22023',null,'archived listing cannot be edited');
reset role;
insert into public.orders(id,branch_id,walk_in,method,contact_snapshot,destination_snapshot,shipping_rule_version,subtotal_centavos)
values ('960f8c2d-d2a7-4642-a440-000000000076','351f8dc8-724e-4bc2-9a92-000000000001',true,'pickup','{}','{}',
  (select min(version) from public.shipping_rules),0);
insert into public.inventory_movements(branch_id,variant_id,reason,on_hand_delta,reserved_delta,order_id)
values ('351f8dc8-724e-4bc2-9a92-000000000001','960f8c2d-d2a7-4642-a440-000000000072',
  'Private fictional cancellation note',0,-1,'960f8c2d-d2a7-4642-a440-000000000076');
set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000024","role":"authenticated"}';
select is((select reason from public.read_inventory_history('351f8dc8-724e-4bc2-9a92-000000000001','960f8c2d-d2a7-4642-a440-000000000072') where reserved_delta = -1),
  'Reservation released','branch history omits unrelated order notes');
reset role;
select * from finish();
rollback;
