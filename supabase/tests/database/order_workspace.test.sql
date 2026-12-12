begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_catalog;
select plan(31);

create temporary table phase9_fixture(id uuid primary key, owner uuid not null, label text unique);
grant select, insert on phase9_fixture to authenticated;
create function pg_temp.key(p_label text) returns uuid language sql as $$
  select id from phase9_fixture where label = p_label
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
insert into phase9_fixture
select public.save_customer_address(null,'Phase 9 fixture',
  '{"recipient":"Fictional Phase 9 customer","phone":"00000000000","street":"Fictional street","city":"Fixture City","province":"Fixture Province","postalCode":"0000"}'),
  auth.uid(),'address';
select public.write_checkout_bag('[{"variantId":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1}]',0);
insert into phase9_fixture
select public.submit_checkout('09000000-f90d-4b6d-90eb-100009000001',
  public.review_checkout(1,'delivery','gcash',pg_temp.key('address'))->>'key',1,'delivery','gcash',pg_temp.key('address')),
  auth.uid(),'order';
reset role;

create function pg_temp.proof_path(p_name text) returns text language sql as $$
  select owner::text || '/' || id::text || '/' || p_name || '.pdf' from phase9_fixture where label='order'
$$;

insert into storage.objects(bucket_id,name,owner_id,metadata)
select 'payment-proofs',pg_temp.proof_path(source),owner::text,'{"mimetype":"application/pdf","size":64}'::jsonb
from phase9_fixture cross join (values ('first-proof'),('second-proof')) proof(source) where label='order';

set local role anon;
select throws_ok($$select public.read_order_list()$$,'42501',null,'anonymous cannot read order lists');
select throws_ok($$select public.read_order_detail('any')$$,'42501',null,'anonymous cannot read orders');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000022","role":"authenticated"}';
select is(public.read_order_detail(pg_temp.key('order')::text),null::jsonb,'other customer cannot read order detail');
select is(jsonb_array_length(public.read_order_list(p_query=>'Fictional Phase 9 customer')),0,'customer workspace search cannot enumerate another customer');
select throws_ok($$select public.register_payment_proof(pg_temp.key('order'),pg_temp.proof_path('first-proof'),'DEV-FIRST')$$,
  '42501',null,'another customer cannot register a proof');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select is(public.read_order_detail(pg_temp.key('order')::text)->>'payment_method','gcash','owner detail contains the chosen payment method');
select is(public.read_order_detail(pg_temp.key('order')::text)#>>'{lines,0,sku}','DEV-DAY-BLUE','owner detail includes stable snapshot SKU');
select ok(public.read_order_detail(pg_temp.key('order')::text)->'timeline' @> '[{"fulfillment":"placed"}]',
  'tracking includes actual placement alongside the initial payment state');
select ok(not (public.read_order_detail(pg_temp.key('order')::text)#>'{timeline,0}' ? 'reason'),'owner timeline omits internal audit notes');
select throws_ok($$select public.register_payment_proof(pg_temp.key('order'),pg_temp.proof_path('first-proof'),' ')$$,
  '22023',null,'blank transaction reference rejected');
insert into phase9_fixture
select public.register_payment_proof(pg_temp.key('order'),pg_temp.proof_path('first-proof'),' DEV-FIRST '),auth.uid(),'first';
select is(public.register_payment_proof(pg_temp.key('order'),pg_temp.proof_path('first-proof'),'DEV-FIRST'),pg_temp.key('first'),'registration retry returns original proof');
select throws_ok($$select public.register_payment_proof(pg_temp.key('order'),pg_temp.proof_path('first-proof'),'DEV-OTHER')$$,
  '22023',null,'retry cannot change registered reference');
select is(public.read_order_detail(pg_temp.key('order')::text)#>>'{proofs,0,submitted_reference}','DEV-FIRST','owner can read submitted reference');
select throws_ok($$select public.cancel_unpaid_order(pg_temp.key('order'),'DEV test')$$,'22023',null,'awaiting proof review prevents owner cancellation');
insert into phase9_fixture
select id,auth.uid(),'notification' from public.notifications where order_id=pg_temp.key('order') and kind='proof_submitted';
select lives_ok($$select public.mark_order_notification_read(pg_temp.key('notification'))$$,'owner acknowledges in-app notice');
select ok((select read_at is not null from public.notifications where id=pg_temp.key('notification')),'notice has a read timestamp');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000022","role":"authenticated"}';
select throws_ok($$select public.mark_order_notification_read(pg_temp.key('notification'))$$,'42501',null,'other customer cannot acknowledge a notice');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000024","role":"authenticated"}';
select is(jsonb_array_length(public.read_order_list(true,'Fictional Phase 9 customer')),1,'assigned branch staff finds only the fixture order');
select is(public.read_order_detail(pg_temp.key('order')::text,true)->'proofs','[]'::jsonb,'staff projection omits electronic proof details');
select is(public.read_order_detail(pg_temp.key('order')::text,true)->'receipts','[]'::jsonb,'staff projection omits payment reconciliation history');
select throws_ok($$select public.read_order_list(true,p_branch=>'351f8dc8-724e-4bc2-9a92-000000000003')$$,
  '42501',null,'assigned staff cannot search another branch');
select throws_ok($$select public.review_payment_proof(pg_temp.key('first'),true,'DEV',163000,'DEV-FIRST')$$,
  '42501',null,'branch staff cannot approve electronic funds');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select is(public.read_order_detail(pg_temp.key('order')::text,true)#>>'{proofs,0,submitted_reference}','DEV-FIRST',
  'administrator sees submitted reference for reconciliation');
select lives_ok($$select public.review_payment_proof(pg_temp.key('first'),false,'DEV needs a clearer proof')$$,
  'admin can reject an incomplete proof');
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
insert into phase9_fixture
select public.register_payment_proof(pg_temp.key('order'),pg_temp.proof_path('second-proof'),'DEV-P9-WORKSPACE-SECOND'),auth.uid(),'second';
select is(public.read_order_detail(pg_temp.key('order')::text)->>'payment','awaiting_verification','resubmission re-enters review before deadline');

set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select throws_ok($$select public.review_payment_proof(pg_temp.key('second'),true,'DEV checked',1,'DEV-P9-WORKSPACE-SECOND')$$,
  '22023',null,'server rejects a mismatched amount');
select lives_ok($$select public.review_payment_proof(pg_temp.key('second'),true,'DEV checked',163000,'DEV-P9-WORKSPACE-SECOND')$$,
  'server accepts exact verified collection');
select is(public.read_order_detail(pg_temp.key('order')::text,true)#>>'{receipts,0,reference}','DEV-P9-WORKSPACE-SECOND',
  'administrator can reconcile the recorded receipt');
select lives_ok($$select public.review_payment_proof(pg_temp.key('second'),true,'DEV checked',163000,'DEV-P9-WORKSPACE-SECOND')$$,
  'administrator can replay the same approval result');
select throws_ok($$select public.review_payment_proof(pg_temp.key('second'),true,'DEV checked',163000,'DEV-CONFLICTING-REPLAY')$$,
  '22023','Proof already approved with a different amount or reference','conflicting approval replay is rejected');
reset role;
select is((select array_agg(channel order by channel) from kph_private.notification_outbox
  where notification_id=pg_temp.key('notification') and delivered_at is not null),
  array['in_app']::text[],'in-app acknowledgment preserves the pending email job');
select * from finish();
rollback;
