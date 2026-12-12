begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_catalog;
select plan(35);
select set_config('kph.expiry.run_baseline',coalesce((select max(id)::text from kph_private.development_expiry_runs),'0'),true);

select ok((select paused from kph_private.development_expiry_configuration),'worker starts paused');
select is((select count(*) from kph_private.development_expiry_orders),0::bigint,'migration has no order allowlist entries');
select is(kph_private.run_development_order_expiry(),'paused','paused worker leaves the queue untouched');
select is((select count(*) from kph_private.development_expiry_runs where id > current_setting('kph.expiry.run_baseline')::bigint),
  0::bigint,'paused invocation adds no run record');
select ok(not has_function_privilege('anon','kph_private.run_development_order_expiry()','execute'),'anonymous cannot execute');
select ok(not has_function_privilege('authenticated','kph_private.run_development_order_expiry()','execute'),'all browser identities are denied');
select ok(not has_function_privilege('service_role','kph_private.run_development_order_expiry()','execute'),'service API cannot execute scheduler operation');
select ok(not has_table_privilege('authenticated','kph_private.development_expiry_orders','insert'),'browser roles cannot grant fixture access');
select ok(not has_table_privilege('service_role','kph_private.development_expiry_configuration','update'),'service API cannot unpause scheduler');
select ok(not has_table_privilege('authenticated','kph_private.development_expiry_runs','select'),'browser roles cannot read private run records');

update kph_private.application_configuration set environment='development',ordering_mode='fixtures' where singleton;
update kph_private.reporting_configuration set environment='development' where singleton;
update kph_private.development_expiry_configuration set paused=false;
select is(kph_private.run_development_order_expiry(),'idle','no work without explicit fixture enrolment');

create temporary table expiry_fixture(label text primary key, id uuid not null);
grant select,insert on expiry_fixture to authenticated;
select set_config('kph.expiry.zone',(select id::text from public.shipping_zones where code='dev-cod'),true);
create function pg_temp.expiry_order(p_label text, p_payment public.payment_method default 'gcash', p_voucher text default null)
returns uuid language sql security definer set search_path = '' as $$
  select kph_private.place_order(md5('phase-12.4.2 expiry test ' || p_label)::uuid,
    '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1}]',
    case when p_payment='cash_pickup' then 'pickup' else 'delivery' end::public.fulfillment_method, p_payment,
    '{"name":"Fictional expiry test"}',
    case when p_payment<>'cash_pickup' then '{"locality":"Fictional expiry test"}'::jsonb end,
    case when p_payment<>'cash_pickup' then current_setting('kph.expiry.zone')::uuid end,
    case when p_payment='cash_pickup' then '351f8dc8-724e-4bc2-9a92-000000000001'::uuid end,null,p_voucher);
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
insert into expiry_fixture values ('due',pg_temp.expiry_order('due',p_voucher=>'DEV-TEN')),
  ('outside',pg_temp.expiry_order('outside')), ('future',pg_temp.expiry_order('future')),
  ('proof',pg_temp.expiry_order('proof','maya')), ('cash',pg_temp.expiry_order('cash','cash_pickup')),
  ('wrong_origin',pg_temp.expiry_order('wrong_origin'));
reset role;
reset request.jwt.claims;

select is((select unpaid_expires_at - placed_at from public.orders where id=(select id from expiry_fixture where label='due')),
  interval '24 hours','checkout retained the original 24-hour electronic deadline');
insert into storage.objects(bucket_id,name,owner_id,metadata)
select 'payment-proofs','960f8c2d-d2a7-4642-a440-000000000021/' || id || '/fictional-expiry.pdf',
  '960f8c2d-d2a7-4642-a440-000000000021','{"mimetype":"application/pdf","size":20}' from expiry_fixture where label='proof';
set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select public.submit_payment_proof(id,'960f8c2d-d2a7-4642-a440-000000000021/' || id || '/fictional-expiry.pdf')
from expiry_fixture where label='proof';
reset role;
reset request.jwt.claims;

insert into kph_private.development_expiry_orders select id from expiry_fixture where label <> 'outside';
update public.orders o set unpaid_expires_at=case f.label when 'due' then now() else now()-interval '1 minute' end
from expiry_fixture f where o.id=f.id and f.label <> 'future';
update public.orders o set report_origin='approved_import' from expiry_fixture f where o.id=f.id and f.label='wrong_origin';
update kph_private.application_configuration set environment='staging' where singleton;
select is(kph_private.run_development_order_expiry(),'unavailable','staging cannot process even an allowlisted order');
update kph_private.application_configuration set environment='production',ordering_mode='disabled' where singleton;
update kph_private.reporting_configuration set environment='production' where singleton;
select is(kph_private.run_development_order_expiry(),'unavailable','production cannot invoke fixture expiry');
update kph_private.application_configuration set environment='development',ordering_mode='fixtures' where singleton;
update kph_private.reporting_configuration set environment='development' where singleton;

update kph_private.checkout_fixture_accounts set customer_checkout=false,walk_in=true
where account_id='960f8c2d-d2a7-4642-a440-000000000021';
select is(kph_private.run_development_order_expiry(),'idle','order allowlist alone cannot authorize a non-fixture customer');
update kph_private.checkout_fixture_accounts set customer_checkout=true,walk_in=false
where account_id='960f8c2d-d2a7-4642-a440-000000000021';

create function pg_temp.interrupt_expiry() returns trigger language plpgsql as $$
begin
  if new.order_id=(select id from expiry_fixture where label='due') and new.reserved_delta < 0 then
    raise exception 'Synthetic private text must never be logged' using errcode='P0001';
  end if;
  return new;
end;
$$;
create trigger interrupt_expiry before insert on public.inventory_movements
for each row execute function pg_temp.interrupt_expiry();
select is(kph_private.run_development_order_expiry(),'failed','interrupted expiry surfaces a failed run');
select is((select error_code from kph_private.development_expiry_runs order by id desc limit 1),'P0001','failure log stores only SQLSTATE');
select is((select fulfillment::text from public.orders join expiry_fixture using(id) where label='due'),'placed','failed expiry preserves order');
select is((select state::text from public.inventory_reservations where order_id=(select id from expiry_fixture where label='due')),
  'active','failed expiry preserves stock hold');
select is((select state::text from public.voucher_redemptions where order_id=(select id from expiry_fixture where label='due')),
  'active','failed expiry preserves voucher hold');
drop trigger interrupt_expiry on public.inventory_movements;

savepoint abandoned_run;
select is(kph_private.run_development_order_expiry(),'expired','order is eligible at the exact deadline');
rollback to abandoned_run;
select is((select fulfillment::text from public.orders join expiry_fixture using(id) where label='due'),'placed','interrupted transaction rolls back work');
select is(kph_private.run_development_order_expiry(),'expired','next run safely recovers the order');
select is(kph_private.run_development_order_expiry(),'idle','repeat run does not process it again');
select is((select state::text from public.inventory_reservations where order_id=(select id from expiry_fixture where label='due')),
  'released','stock hold released');
select is((select state::text from public.voucher_redemptions where order_id=(select id from expiry_fixture where label='due')),
  'released','voucher hold released');
select is((select count(*) from public.inventory_movements where order_id=(select id from expiry_fixture where label='due')
  and reserved_delta=-1 and on_hand_delta=0),1::bigint,'one stock release without physical deduction');
select is((select count(*) from public.order_events where order_id=(select id from expiry_fixture where label='due')
  and new_fulfillment='cancelled'),1::bigint,'one lifecycle cancellation event');
select is((select count(*) from kph_private.audit_log where target_id=(select id from expiry_fixture where label='due')
  and action='order_cancelled'),1::bigint,'one cancellation audit record');
select is((select count(*) from public.orders join expiry_fixture using(id) where label<>'due' and fulfillment='placed'),
  5::bigint,'out-of-scope, future, pending-proof, cash and imported orders stay placed');
select is((select count(*) from kph_private.development_expiry_runs where outcome='expired'
  and id > current_setting('kph.expiry.run_baseline')::bigint),1::bigint,'run telemetry reflects only committed work');
select ok((select bool_and((to_jsonb(r) - 'id' - 'finished_at' - 'outcome' - 'error_code') = '{}'::jsonb)
  from kph_private.development_expiry_runs r),'run log has no order identifiers, messages or customer fields');

set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select public.review_payment_proof(pp.id,true,'Fictional verification after expiry poll',o.total_centavos,'DEV-EXPIRY-ROLLBACK')
from expiry_fixture f join public.orders o on o.id=f.id join public.payments p on p.order_id=o.id
join public.payment_proofs pp on pp.payment_id=p.id where f.label='proof';
reset role;
reset request.jwt.claims;
select is(kph_private.run_development_order_expiry(),'idle','successful payment review still excludes the overdue order');
select is((select payment::text from public.orders join expiry_fixture using(id) where label='proof'),'paid','expiry preserves verified payment');
select is((select count(*) from public.payment_events where transaction_reference='DEV-EXPIRY-ROLLBACK'),1::bigint,
  'review and expiry leave a single verified collection record');

select * from finish();
rollback;
