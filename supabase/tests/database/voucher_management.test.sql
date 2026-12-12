begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions,pg_catalog;
select plan(46);

create temporary table voucher_qa(k text primary key,id uuid);
grant select,insert on voucher_qa to authenticated;
create function pg_temp.qa_id(key text) returns uuid language sql as $$
  select id from voucher_qa where k=key
$$;
create function pg_temp.qa_save(target uuid default null,code text default 'DEV-P1232-VOUCHER',
  amount bigint default 1000,cap integer default 2,category text default 'albums',
  start_at timestamptz default now()-interval '1 day',end_at timestamptz default now()+interval '1 day',
  enabled boolean default false,kind public.voucher_kind default 'percentage',minimum bigint default 0,customer_cap integer default 1)
returns uuid language sql as $$
  select public.save_voucher(target,code,kind,amount,minimum,start_at,end_at,cap,customer_cap,
    array(select id from public.categories where slug=category),enabled)
$$;
create function pg_temp.qa_bag() returns jsonb language sql as $$
  select public.write_checkout_bag('[{"variantId":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1}]',
    (public.read_checkout_bag()->>'revision')::integer)
$$;
create function pg_temp.qa_quote(code text) returns jsonb language sql as $$
  select public.review_checkout((public.read_checkout_bag()->>'revision')::integer,'pickup','gcash',
    p_branch=>'351f8dc8-724e-4bc2-9a92-000000000002',p_voucher=>code,p_name=>'Fictional QA',p_phone=>'00000000000')
$$;
create function pg_temp.qa_place(code text) returns uuid language sql as $$
  select public.submit_checkout(gen_random_uuid(),pg_temp.qa_quote(code)->>'key',
    (public.read_checkout_bag()->>'revision')::integer,'pickup','gcash',
    p_branch=>'351f8dc8-724e-4bc2-9a92-000000000002',p_voucher=>code,p_name=>'Fictional QA',p_phone=>'00000000000')
$$;

update kph_private.reporting_configuration set environment='development' where singleton;
insert into kph_private.checkout_delivery_areas
select 'fixture city','fixture province','0000',id from public.shipping_zones where code='dev-cod'
on conflict do nothing;
set local role anon;
select throws_ok($$select public.read_voucher_workspace()$$,'42501',null,'anonymous cannot list vouchers');
select throws_ok($$select pg_temp.qa_save()$$,'42501',null,'anonymous cannot save vouchers');
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000024","role":"authenticated"}';
select throws_ok($$select public.read_voucher_workspace()$$,'42501',null,'branch staff cannot list vouchers');
select throws_ok($$select pg_temp.qa_save()$$,'42501',null,'branch staff cannot save vouchers');
select throws_ok($$select public.set_voucher_enabled(gen_random_uuid(),true)$$,'42501',null,'branch staff cannot activate vouchers');
select throws_ok($$update public.vouchers set enabled=false$$,'42501',null,'staff cannot update voucher rows directly');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select throws_ok($$select public.read_voucher_workspace()$$,'42501',null,'customers cannot discover voucher codes');
select throws_ok($$select pg_temp.qa_save()$$,'42501',null,'customers cannot save vouchers');

set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
insert into voucher_qa values ('voucher',pg_temp.qa_save(code=>' dev-p1232-voucher '));
select is(public.read_voucher_workspace(' p1232-voucher ')->>'environment','development','workspace labels the development dataset');
select is(public.read_voucher_workspace('p1232-voucher')->'vouchers'->0->>'status','Inactive','new disabled voucher is listed as inactive');
select is(jsonb_array_length(public.read_voucher_workspace('p1232-voucher','active')->'vouchers'),0,'active filter excludes disabled voucher');
select is(jsonb_array_length(public.read_voucher_workspace('p1232-voucher','inactive')->'vouchers'->0->'category_ids'),1,'category restrictions round trip');
select throws_ok($$select pg_temp.qa_save(code=>'dev-p1232-voucher')$$,'23505',null,'code uniqueness is case insensitive after normalization');
select throws_ok($$select pg_temp.qa_save(amount=>10001)$$,'22023',null,'invalid percentage rejected by database');
select throws_ok($$select pg_temp.qa_save(kind=>'free_shipping',amount=>1)$$,'22023',null,'free shipping cannot carry a monetary value');
select throws_ok($$select pg_temp.qa_save(end_at=>now()-interval '2 days')$$,'22023',null,'expiry must be after start');
select throws_ok($$select pg_temp.qa_save(cap=>0)$$,'22023',null,'configured limits must be positive');
select throws_ok($$select public.save_voucher(null,'DEV-P1232-BAD-CATEGORY','fixed',10,0,now(),now()+interval '1 day',null,null,array[gen_random_uuid()],false)$$,
  '22023',null,'unknown category is rejected');
select throws_ok($$delete from public.vouchers where id=pg_temp.qa_id('voucher')$$,'42501',null,'permanent voucher deletion is unavailable');

set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select pg_temp.qa_bag();
select throws_ok($$select pg_temp.qa_quote('DEV-P1232-VOUCHER')$$,'22023','Voucher is unavailable','disabled voucher fails checkout');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select pg_temp.qa_save(pg_temp.qa_id('voucher'),enabled=>true,category=>'apparel');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select throws_ok($$select pg_temp.qa_quote('DEV-P1232-VOUCHER')$$,'22023','Order does not qualify for this voucher','category eligibility controls checkout');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select pg_temp.qa_save(pg_temp.qa_id('voucher'),enabled=>true,minimum=>99999999);
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select throws_ok($$select pg_temp.qa_quote('DEV-P1232-VOUCHER')$$,'22023','Order does not qualify for this voucher','qualifying merchandise must meet minimum spend');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select pg_temp.qa_save(pg_temp.qa_id('voucher'),enabled=>false);
select is(public.set_voucher_enabled(pg_temp.qa_id('voucher'),true),pg_temp.qa_id('voucher'),'activation reuses the audited save');
select is(public.read_voucher_workspace('p1232-voucher','active')->'vouchers'->0->>'status','Active','active filter includes the enabled valid voucher');
select pg_temp.qa_save(code=>'DEV-P1232-FIXED',amount=>5000,enabled=>true,kind=>'fixed');
select pg_temp.qa_save(code=>'DEV-P1232-SHIP',amount=>0,enabled=>true,kind=>'free_shipping');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select is((pg_temp.qa_quote('DEV-P1232-VOUCHER')->>'discount')::bigint,14500::bigint,'activated voucher applies the approved 10 percent to eligible merchandise');
select is((pg_temp.qa_quote('DEV-P1232-FIXED')->>'discount')::bigint,5000::bigint,'fixed voucher applies the configured centavos');
select throws_ok($$select pg_temp.qa_quote('DEV-P1232-SHIP')$$,'22023','Order does not qualify for this voucher','free shipping is delivery-only');
insert into voucher_qa values ('address',public.save_customer_address(null,'Fictional voucher test address',
  '{"recipient":"Fictional QA","phone":"00000000000","street":"Fictional Street","city":"Fixture City","province":"Fixture Province","postalCode":"0000"}'));
select is((public.review_checkout((public.read_checkout_bag()->>'revision')::integer,'delivery','gcash',pg_temp.qa_id('address'))->>'shipping')::bigint,
  18000::bigint,'delivery without a voucher charges the approved shipping fee');
select is((public.review_checkout((public.read_checkout_bag()->>'revision')::integer,'delivery','gcash',pg_temp.qa_id('address'),
  p_voucher=>'DEV-P1232-SHIP')->>'shipping')::bigint,0::bigint,'free shipping removes the eligible delivery charge');
select is((public.review_checkout((public.read_checkout_bag()->>'revision')::integer,'delivery','gcash',pg_temp.qa_id('address'),
  p_voucher=>'DEV-P1232-SHIP')->>'discount')::bigint,0::bigint,'free shipping does not discount merchandise');
select throws_ok($$select pg_temp.qa_quote('DEV-P1232-VOUCHER,DEV-TEN')$$,'22023','Voucher is unavailable','voucher codes do not stack');
insert into voucher_qa values ('order',pg_temp.qa_place('DEV-P1232-VOUCHER'));
select pg_temp.qa_bag();
select throws_ok($$select pg_temp.qa_quote('DEV-P1232-VOUCHER')$$,'22023','Order does not qualify for this voucher','per-customer cap includes reserved redemption');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select is((public.read_voucher_workspace('p1232-voucher')->'vouchers'->0->>'reserved')::integer,1,'workspace reflects the reservation');
select is(public.set_voucher_enabled(pg_temp.qa_id('voucher'),false),pg_temp.qa_id('voucher'),'deactivation retains the voucher ID');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select throws_ok($$select pg_temp.qa_quote('DEV-P1232-VOUCHER')$$,'22023','Voucher is unavailable','deactivation is effective at checkout');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select pg_temp.qa_save(pg_temp.qa_id('voucher'),code=>'DEV-P1232-EDITED',amount=>300,cap=>1,enabled=>true);
select is(public.read_voucher_workspace('p1232-edited')->'vouchers'->0->>'status','Exhausted','current reservation uses the new global limit');
select is((select voucher_snapshot->>'code' from public.orders where id=pg_temp.qa_id('order')),'DEV-P1232-VOUCHER',
  'editing keeps the historical order voucher code');
select is((select (voucher_snapshot->>'amount')::integer from public.orders where id=pg_temp.qa_id('order')),1000,
  'editing keeps the historical discount configuration');
select is((select discount_centavos from public.orders where id=pg_temp.qa_id('order')),14500::bigint,
  'editing keeps the historical discount charged');
select is((select voucher_id from public.voucher_redemptions where order_id=pg_temp.qa_id('order')),pg_temp.qa_id('voucher'),
  'editing preserves the redemption relationship');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000022","role":"authenticated"}';
select pg_temp.qa_bag();
select throws_ok($$select pg_temp.qa_quote('DEV-P1232-EDITED')$$,'22023','Order does not qualify for this voucher','global cap blocks a different customer');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select pg_temp.qa_save(pg_temp.qa_id('voucher'),code=>'DEV-P1232-EDITED',enabled=>true,start_at=>now()-interval '2 days',end_at=>now());
select is(public.read_voucher_workspace('p1232-edited')->'vouchers'->0->>'status','Expired','expiry is reflected in workspace');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000022","role":"authenticated"}';
select throws_ok($$select pg_temp.qa_quote('DEV-P1232-EDITED')$$,'22023','Voucher is unavailable','expiry is enforced in checkout');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select pg_temp.qa_save(pg_temp.qa_id('voucher'),code=>'DEV-P1232-EDITED',enabled=>true,
  start_at=>now()+interval '1 day',end_at=>now()+interval '2 days');
select is(public.read_voucher_workspace('p1232-edited')->'vouchers'->0->>'status','Scheduled','a future enabled voucher is scheduled');
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000022","role":"authenticated"}';
select throws_ok($$select pg_temp.qa_quote('DEV-P1232-EDITED')$$,'22023','Voucher is unavailable','checkout rejects a voucher before its start');
reset role;
select ok((select count(*) from kph_private.audit_log where target_id=pg_temp.qa_id('voucher') and action='voucher_saved')>=7,
  'creation, edits and activation changes are audited');

select * from finish();
rollback;
