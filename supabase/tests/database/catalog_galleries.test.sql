begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_catalog;
select plan(26);

create function pg_temp.gallery_entry(id text, variant_id text, path text, item_order smallint)
returns jsonb language sql as $$
  select jsonb_build_object('id',id,'variant_id',variant_id,'asset_path','storage:' || path,'alt','Fictional inclusion','sort_order',item_order)
$$;

create function pg_temp.can_remove_image(asset text) returns boolean
language sql security definer set search_path = ''
as $$ select kph_private.catalog_can_delete(asset) $$;

create function pg_temp.save_gallery(previous jsonb, gallery jsonb)
returns uuid language sql as $$
  select public.save_catalog_listing_gallery('b0000000-0000-4000-8000-000000000001','Fictional gallery listing',
    (select id from public.categories where slug='albums'),'','', '',false,
    '[{"id":"b0000000-0000-4000-8000-000000000011","label":"Version A","sku":"DEV-GALLERY-A","price_centavos":50000,"is_default":true,"sellable":true},{"id":"b0000000-0000-4000-8000-000000000012","label":"Version B","sku":"DEV-GALLERY-B","price_centavos":60000,"is_default":false,"sellable":true}]',
    previous, gallery)
$$;

create temporary table gallery_test (entry text primary key, asset text, data jsonb);
grant select,insert on table gallery_test to authenticated, anon;
insert into gallery_test
select label, path, pg_temp.gallery_entry(id,variant_id,path, position::smallint)
from (values
  ('cover','b0000000-0000-4000-8000-000000000021',null,0,'b0000000-0000-4000-8000-000000000001/b0000000-0000-4000-8000-000000000031.jpg'),
  ('general','b0000000-0000-4000-8000-000000000022',null,1,'b0000000-0000-4000-8000-000000000001/b0000000-0000-4000-8000-000000000032.jpg'),
  ('version','b0000000-0000-4000-8000-000000000023','b0000000-0000-4000-8000-000000000011',0,'b0000000-0000-4000-8000-000000000001/b0000000-0000-4000-8000-000000000033.jpg'),
  ('version detail','b0000000-0000-4000-8000-000000000024','b0000000-0000-4000-8000-000000000011',1,'b0000000-0000-4000-8000-000000000001/b0000000-0000-4000-8000-000000000034.jpg'),
  ('unused','b0000000-0000-4000-8000-000000000025',null,2,'b0000000-0000-4000-8000-000000000001/b0000000-0000-4000-8000-000000000035.jpg'),
  ('new cover','b0000000-0000-4000-8000-000000000021',null,1,'b0000000-0000-4000-8000-000000000001/b0000000-0000-4000-8000-000000000036.jpg')
) v(label,id,variant_id,position,path);
insert into gallery_test(entry,data)
select 'initial',jsonb_agg(data) from gallery_test where entry in ('cover','general','version','version detail');
insert into gallery_test(entry,data)
select 'changed',jsonb_agg(case when entry='general' then data || '{"sort_order":0}'::jsonb else data end)
from gallery_test where entry in ('new cover','general','version');

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000024","role":"authenticated"}';
select throws_ok($$select public.stage_catalog_images(array[(select asset from gallery_test where entry='cover')])$$,'42501',null,'staff cannot stage image uploads');
select throws_ok($$select public.claim_catalog_image_cleanup()$$,'42501',null,'staff cannot claim cleanup');
select throws_ok($$select pg_temp.save_gallery('[]','[]')$$,'42501',null,'staff cannot save galleries');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select throws_ok($$insert into storage.objects(bucket_id,name) select 'catalog-images',asset from gallery_test where entry='cover'$$,'42501',null,'unregistered upload denied');
select public.stage_catalog_images((select array_agg(asset) from gallery_test where asset is not null));
select lives_ok($$insert into storage.objects(bucket_id,name)
  select 'catalog-images',asset from gallery_test where asset is not null$$,'admin registers staged image metadata');
select lives_ok($$select pg_temp.save_gallery('[]',(select data from gallery_test where entry='initial'))$$,'product and variant galleries save atomically');
select is((select count(*) from public.product_images where product_id='b0000000-0000-4000-8000-000000000001'),4::bigint,'four image records are attached');
select is((select count(*) from public.inventory where variant_id in ('b0000000-0000-4000-8000-000000000011','b0000000-0000-4000-8000-000000000012')),6::bigint,'stock rows remain per variant and branch');
select is((select count(*) from public.claim_catalog_image_cleanup((select array_agg(asset) from gallery_test where entry='cover'))),0::bigint,'attached image cannot be queued');
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select set_config('storage.operation','storage.object.sign_many',true);
select is((select count(*) from storage.objects where name like 'b0000000%'),0::bigint,'draft gallery cannot be signed');
select is((select count(*) from public.read_catalog() where product_id='b0000000-0000-4000-8000-000000000001'),0::bigint,'draft gallery omitted from catalog');

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select public.set_catalog_publication('b0000000-0000-4000-8000-000000000001',true);

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select is((select jsonb_array_length(images) from public.read_catalog() where variant_id='b0000000-0000-4000-8000-000000000011'),4,'published variant receives its own and product images');
select is((select jsonb_array_length(images) from public.read_catalog() where variant_id='b0000000-0000-4000-8000-000000000012'),2,'other variant receives product images only');
select is((select images->0->>'path' from public.read_catalog() where variant_id='b0000000-0000-4000-8000-000000000012'),
  (select 'storage:'||asset from gallery_test where entry='cover'),'main product image is first');
select is((select sku from public.read_storefront_catalog() where variant_id='b0000000-0000-4000-8000-000000000012'),
  'DEV-GALLERY-B','public storefront projection returns the selected published variant SKU');
select is((select count(*) from storage.objects where name like 'b0000000%'),4::bigint,'only published attached uploads may be signed');
select set_config('storage.operation','storage.object.list',true);
select is((select count(*) from storage.objects where name like 'b0000000%'),0::bigint,'anonymous gallery listing is denied');
reset role;

-- Simulate a legacy shared reference, which must survive replacement.
insert into public.product_images(product_id,asset_path,alt)
select '960f8c2d-d2a7-4642-a440-000000000001','storage:'||asset,'Fictional legacy share'
from gallery_test where entry='cover';

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select lives_ok($$select pg_temp.save_gallery((select data from gallery_test where entry='initial'),(select data from gallery_test where entry='changed'))$$,'administrator replaces, reorders and removes images together');
select lives_ok($$select pg_temp.save_gallery((select data from gallery_test where entry='initial'),(select data from gallery_test where entry='changed'))$$,'retry with the same desired gallery succeeds');
select throws_ok($$select pg_temp.save_gallery('[]','[]')$$,'22023',null,'stale editor cannot remove a newer gallery');
select is((select images->0->>'path' from public.read_catalog() where variant_id='b0000000-0000-4000-8000-000000000012'),
  (select 'storage:'||asset from gallery_test where entry='general'),'reordered image becomes cover');
select is((select count(*) from public.claim_catalog_image_cleanup(array[(select asset from gallery_test where entry='unused')])
  where claim_catalog_image_cleanup in (select asset from gallery_test where entry in ('cover','general','version','new cover'))),0::bigint,'cleanup excludes every still-referenced file, including a shared image');
select is((select count(*) from public.claim_catalog_image_cleanup()
  where claim_catalog_image_cleanup in (select asset from gallery_test where entry in ('unused','version detail'))),2::bigint,'removed and abandoned uploads are queued');
select is((select count(*) from gallery_test where entry in ('cover','unused') and pg_temp.can_remove_image(asset)),1::bigint,
  'storage delete predicate permits retired uploads and blocks shared files');
select throws_ok($$select public.stage_catalog_images(array[(select asset from gallery_test where entry='version detail')])$$,'22023',null,'retired upload path cannot be claimed again');
select public.set_catalog_publication('b0000000-0000-4000-8000-000000000001',false);
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select set_config('storage.operation','storage.object.sign_many',true);
select is((select count(*) from storage.objects where name like 'b0000000%' and name <> (select asset from gallery_test where entry='cover')),0::bigint,'unpublished listing issues no new image links');
reset role;

select * from finish();
rollback;
