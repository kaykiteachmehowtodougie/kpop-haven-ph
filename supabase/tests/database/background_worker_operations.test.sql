begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions,pg_catalog;
select plan(49);

select is((select count(*) from kph_private.development_background_monitor where status='paused' and not schedule_active),
  2::bigint,'both hosted workers deliberately paused and schedules disabled');
select ok(not has_table_privilege('authenticated','kph_private.development_background_monitor','select'),'browser roles cannot monitor jobs');
select ok(not has_table_privilege('service_role','kph_private.development_background_monitor','select'),'service API cannot monitor jobs');
select ok(not has_function_privilege('authenticated','kph_private.set_development_worker_pause(text,boolean)','execute'),'browser cannot change pause');
select ok(not has_function_privilege('service_role','kph_private.set_development_worker_pause(text,boolean)','execute'),'service API cannot change pause');
select ok(not has_function_privilege('service_role','kph_private.reconcile_development_pickup_not_sent(uuid)','execute'),
  'service API cannot reconcile sends');
select ok(not has_function_privilege('authenticated','public.begin_development_pickup_run()','execute'),'browser cannot create run telemetry');
select ok(not has_table_privilege('service_role','kph_private.development_email_runs','update'),'service API cannot directly rewrite telemetry');
select ok(not exists (select from information_schema.columns where table_schema='kph_private'
  and table_name in ('development_background_monitor','development_email_runs')
  and column_name in ('order_id','customer_id','email','recipient','payload','error_message','lease_token')),'monitor contains no customer or private payload fields');
select is(public.begin_development_pickup_run(),null::uuid,'paused email creates no new run');

select ok(kph_private.set_development_worker_pause('expiry',false),'authorized operator can resume expiry for the rollback rehearsal');
select is((select status from kph_private.development_background_monitor where worker='pickup_email'),'paused','expiry control does not alter email');
select is((select status from kph_private.development_background_monitor where worker='expiry'),'schedule_disabled','resumed control does not create Cron');
select is((select missed_runs from kph_private.development_background_snapshot(clock_timestamp()+interval '14 minutes 59 seconds',true,false)
  where worker='expiry'),2::bigint,'two full slots are below the alert threshold');
select is((select status from kph_private.development_background_snapshot(clock_timestamp()+interval '15 minutes',true,false)
  where worker='expiry'),'missed_runs','third missed scheduled run raises an alert');
select ok((select 'missed_scheduled_runs'=any(alerts) from kph_private.development_background_snapshot(clock_timestamp()+interval '15 minutes',true,false)
  where worker='expiry'),'missed run alert is present');
select is((select missed_runs from kph_private.development_background_snapshot(clock_timestamp()+interval '1 hour',false,false)
  where worker='expiry'),0::bigint,'disabled schedule does not count as missed');
select ok(kph_private.set_development_worker_pause('expiry',true),'operator pauses expiry independently');
select is((select status from kph_private.development_background_snapshot(clock_timestamp()+interval '1 hour',true,false)
  where worker='expiry'),'paused','intentional pause overrides active schedule state');

create temporary table monitor_fixture(label text primary key,id uuid not null,job uuid,token uuid);
select set_config('request.jwt.claims','{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}',true);
insert into monitor_fixture(label,id) select label,kph_private.place_order(md5('monitor-fixture-'||label)::uuid,
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1}]','pickup',
  case when label='expiry' then 'gcash' else 'cash_pickup' end::public.payment_method,
  '{"name":"Fictional monitor rollback test"}',null,null,'351f8dc8-724e-4bc2-9a92-000000000001',null,
  case when label='expiry' then 'DEV-TEN' end)
from unnest(array['expiry','email','stale']) label;
reset request.jwt.claims;
insert into kph_private.development_expiry_orders select id from monitor_fixture where label='expiry';
update public.orders o set unpaid_expires_at=now()-interval '15 minutes' from monitor_fixture f where o.id=f.id and f.label='expiry';
select ok((select queued_work=1 and not ('queue_over_threshold'=any(alerts))
  from kph_private.development_background_snapshot(now(),false,false) where worker='expiry'),'exactly 15 minutes is below the expiry age alert');
update public.orders o set unpaid_expires_at=now()-interval '16 minutes' from monitor_fixture f where o.id=f.id and f.label='expiry';
select ok((select queued_work=1 and 'queue_over_threshold'=any(alerts) from kph_private.development_background_monitor where worker='expiry'),
  'overdue fixture is visible even while paused');
select is(kph_private.run_development_order_expiry(),'paused','paused expiry cannot claim the eligible fixture');
select ok(kph_private.set_development_worker_pause('expiry',false),'operator resumes for bounded manual retry');
select is(kph_private.run_development_order_expiry(),'expired','resumed expiry can finish eligible work');
select ok((select last_result='expired' and last_processed=1 and queued_work=0 from
  kph_private.development_background_snapshot(clock_timestamp(),false,false) where worker='expiry'),
  'monitor shows expiry result, processing count and empty queue');
select is(kph_private.run_development_order_expiry(),'idle','repeat cannot release the same inventory again');
select is((select count(*) from public.inventory_movements m join monitor_fixture f on f.id=m.order_id
  where f.label='expiry' and m.reserved_delta=-1 and m.on_hand_delta=0),1::bigint,'expiry replay leaves one inventory release');
select is((select r.state::text from public.voucher_redemptions r join monitor_fixture f on f.id=r.order_id
  where f.label='expiry'),'released','same expiry transaction releases the voucher');
select is((select count(*) from public.notifications n join monitor_fixture f on f.id=n.order_id
  where f.label='expiry' and n.kind='order_cancelled'),1::bigint,'same expiry transaction records a single customer cancellation notice');

update public.orders o set fulfillment='ready_for_pickup',ready_at=now() from monitor_fixture f where o.id=f.id and f.label<>'expiry';
select kph_private.notify_order(id,gen_random_uuid(),'order_ready_for_pickup') from monitor_fixture where label<>'expiry';
insert into kph_private.development_email_orders select id from monitor_fixture where label='email';
update public.notifications n set created_at=now()-interval '30 minutes' from monitor_fixture f
where n.order_id=f.id and n.kind='order_ready_for_pickup';
select ok((select queued_work=1 and not ('queue_over_threshold'=any(alerts))
  from kph_private.development_background_snapshot(now(),false,false) where worker='pickup_email'),'exactly 30 minutes is below the email age alert');
update public.notifications n set created_at=now()-interval '31 minutes' from monitor_fixture f
where n.order_id=f.id and n.kind='order_ready_for_pickup';
update monitor_fixture f set job=j.id from public.notifications n join kph_private.notification_outbox j
  on j.notification_id=n.id and j.channel='email' where f.id=n.order_id and n.kind='order_ready_for_pickup';
select ok((select queued_work=1 and 'queue_over_threshold'=any(alerts) from kph_private.development_background_monitor where worker='pickup_email'),
  '31-minute allowlisted queue is flagged and non-allowlisted queued mail is excluded');
select is((select count(*) from public.claim_development_pickup_email()),0::bigint,'paused worker cannot claim the fixture');
select ok(kph_private.set_development_worker_pause('pickup_email',false),'operator resumes only pickup email for rehearsal');
create temporary table monitor_run(id uuid);
insert into monitor_run select public.begin_development_pickup_run();
update monitor_fixture f set token=j.lease_token from public.claim_development_pickup_email() j where j.job_id=f.job;
select is((select in_flight from kph_private.development_background_monitor where worker='pickup_email'),1::bigint,'active lease is visible');
select ok(kph_private.set_development_worker_pause('pickup_email',true),'pause allows an already claimed job to finish');
select ok(public.finish_development_pickup_send(job,token,'accepted'),'paused worker can finish the in-flight claim') from monitor_fixture where label='email';
select ok(public.finish_development_pickup_run(id,'completed',1),'paused worker can finish its run telemetry') from monitor_run;
select ok(not public.finish_development_pickup_run(id,'failed',0),'finished run cannot be rewritten') from monitor_run;
select ok((select last_result='completed' and last_processed=1 and awaiting_evidence=1 and test_sends_today=1
  and test_sends_this_month=1 and daily_test_limit=10 and monthly_test_limit=100
  from kph_private.development_background_snapshot(clock_timestamp(),false,false) where worker='pickup_email'),
  'pickup monitor reports result, evidence backlog and Manila quotas');
select ok(public.record_development_pickup_evidence(gen_random_uuid(),job,'delivered'),'valid evidence can arrive while sending is paused')
from monitor_fixture where label='email';
select is((select count(*) from kph_private.development_email_dispatches d join kph_private.notification_outbox j on j.id=d.job_id
  join public.notifications n on n.id=j.notification_id join monitor_fixture f on f.id=n.order_id
  where f.label='expiry'),0::bigint,'the pickup-only email worker did not dispatch an expiry notice');

insert into kph_private.development_email_orders select id from monitor_fixture where label='stale';
select kph_private.set_development_worker_pause('pickup_email',false);
insert into monitor_run select public.begin_development_pickup_run();
update monitor_fixture f set token=j.lease_token from public.claim_development_pickup_email() j where j.job_id=f.job;
update kph_private.notification_outbox j set leased_until=now()-interval '1 minute' from monitor_fixture f where j.id=f.job and f.label='stale';
update kph_private.development_email_runs set started_at=clock_timestamp()-interval '6 minutes' where finished_at is null;
update kph_private.development_email_runs set started_at=clock_timestamp()-interval '7 minutes',
  finished_at=clock_timestamp()-interval '7 minutes' where finished_at is not null and id in (select id from monitor_run);
select is((select status from kph_private.development_background_snapshot(clock_timestamp(),false,true) where worker='pickup_email'),
  'execution_failed','abandoned run is classified separately from a missing or disabled schedule');
select is((select needs_reconciliation from kph_private.development_background_monitor where worker='pickup_email'),1::bigint,'stale lease is visible before a retry');
select kph_private.set_development_worker_pause('pickup_email',true);
select ok(kph_private.reconcile_development_pickup_not_sent(job),'operator can reconcile a stale lease without resuming it')
from monitor_fixture where label='stale';
select is((select count(*) from public.claim_development_pickup_email()),0::bigint,'reconciliation does not unpause or send');
select ok(not kph_private.reconcile_development_pickup_not_sent(job),'duplicate operator reconciliation cannot requeue work twice')
from monitor_fixture where label='stale';
select is((select count(*) from kph_private.audit_log where action='development_email_reconciled_not_sent'
  and target_id=(select job from monitor_fixture where label='stale')),1::bigint,'reconciliation writes a single audit record');
select ok((select count(*)>=4 from kph_private.audit_log where action='development_worker_pause_changed'
  and details ? 'database_operator'),'separate pause changes leave an operator audit trail');
update kph_private.application_configuration set environment='staging';
select is((select count(*) from kph_private.development_background_monitor),0::bigint,'no development operational rows outside development');

select * from finish();
rollback;
