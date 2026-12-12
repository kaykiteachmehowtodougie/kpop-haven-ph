begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions,pg_catalog;
select plan(43);

select is((select paused from kph_private.development_email_configuration),true,'pilot starts paused');
select is((select count(*) from kph_private.development_email_orders),0::bigint,'pilot has no approved order IDs by default');
select ok(not has_function_privilege('anon','public.claim_development_pickup_email()','execute'),'anonymous cannot run worker');
select ok(not has_function_privilege('authenticated','public.finish_development_pickup_send(uuid,uuid,text)','execute'),'browser cannot record a send');
select ok(not has_function_privilege('authenticated','public.record_development_pickup_evidence(uuid,uuid,text)','execute'),'browser cannot record evidence');
select ok(not has_table_privilege('service_role','kph_private.development_email_orders','insert'),'service API cannot add orders to the pilot');
select ok(not has_function_privilege('service_role','kph_private.retry_development_pickup_after_reconciliation(uuid)','execute'),'service API cannot reconcile an ambiguous send');
select ok((select paused from kph_private.development_expiry_configuration),'expiry stays paused');

update kph_private.application_configuration set environment='development',ordering_mode='fixtures';
update kph_private.reporting_configuration set environment='development';
select set_config('request.jwt.claims','{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}',true);
create temporary table mail_fixture(label text primary key,order_id uuid not null,notified uuid,job uuid,token uuid);
insert into mail_fixture(label,order_id)
select label,kph_private.place_order(md5('phase-12.4.3 pickup '||label)::uuid,
  '[{"variant_id":"960f8c2d-d2a7-4642-a440-000000000011","quantity":1}]','pickup','cash_pickup',
  '{"name":"Fictional pickup email fixture"}',null,null,'351f8dc8-724e-4bc2-9a92-000000000001',null,null)
from unnest(array['test','other','failure','interruption']) label;
reset request.jwt.claims;
update public.orders o set fulfillment='ready_for_pickup',ready_at=now() from mail_fixture f where f.order_id=o.id;
select kph_private.notify_order(order_id,gen_random_uuid(),'order_ready_for_pickup') from mail_fixture;
update mail_fixture f set notified=n.id,job=j.id from public.notifications n
join kph_private.notification_outbox j on j.notification_id=n.id and j.channel='email'
where f.order_id=n.order_id and n.kind='order_ready_for_pickup';

insert into kph_private.development_email_orders select order_id from mail_fixture where label='test';
select is((select count(*) from public.claim_development_pickup_email()),0::bigint,'paused worker cannot claim enrolled mail');
update kph_private.development_email_configuration set paused=false;
update kph_private.application_configuration set environment='staging';
select is((select count(*) from public.claim_development_pickup_email()),0::bigint,'staging cannot claim pilot mail');
update kph_private.application_configuration set environment='development';
select is((select count(*) from public.lease_notification_jobs('email')),0::bigint,'legacy worker cannot lease email');
select ok(not public.record_development_pickup_evidence(gen_random_uuid(),job,'delivered'),'unclaimed job cannot receive evidence')
from mail_fixture where label='test';

update mail_fixture f set token=l.lease_token from public.claim_development_pickup_email() l where f.job=l.job_id;
select ok((select token is not null from mail_fixture where label='test'),'ready and enrolled fixture is claimed');
select is((select count(*) from public.claim_development_pickup_email()),0::bigint,'active lease and non-enrollment prevent additional claims');
select ok(not public.finish_notification_job(job,token,true,'fictional'),'legacy worker cannot confirm this email') from mail_fixture where label='test';
select ok(not public.finish_development_pickup_send(job,gen_random_uuid(),'accepted'),'wrong lease token cannot record acceptance')
from mail_fixture where label='test';
select ok(public.finish_development_pickup_send(job,token,'accepted'),'provider acceptance recorded') from mail_fixture where label='test';
select is((select o.ready_notice_issued_at from public.orders o join mail_fixture f on f.order_id=o.id where f.label='test'),
  null::timestamptz,'provider acceptance does not start hold');
select is((select count(*) from public.claim_development_pickup_email()),0::bigint,'accepted email is never retried');
select set_config('kph.mail.fixture_event',gen_random_uuid()::text,true);
select ok(public.record_development_pickup_evidence(current_setting('kph.mail.fixture_event')::uuid,job,'delivered'),
  'verified evidence confirms recognized email') from mail_fixture where label='test';
select set_config('kph.mail.first_confirmation',(select o.ready_notice_issued_at::text from public.orders o
  join mail_fixture f on f.order_id=o.id where f.label='test'),true);
select ok(current_setting('kph.mail.first_confirmation')::timestamptz>=now(),'delivery starts the hold');
select ok(public.record_development_pickup_evidence(current_setting('kph.mail.fixture_event')::uuid,job,'delivered'),
  'identical delivery replay succeeds safely') from mail_fixture where label='test';
select ok(not public.record_development_pickup_evidence(current_setting('kph.mail.fixture_event')::uuid,job,'permanent_failure'),
  'same event ID cannot overwrite its evidence') from mail_fixture where label='test';
select ok(public.record_development_pickup_evidence(gen_random_uuid(),job,'permanent_failure'),
  'late failure retained as history without undoing delivery') from mail_fixture where label='test';
grant select on mail_fixture to authenticated;
set local role authenticated;
set local request.jwt.claims='{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated"}';
select public.mark_order_notification_read(notified) from mail_fixture where label in ('test','other');
select public.mark_order_notification_read(notified) from mail_fixture where label='other';
reset role;
reset request.jwt.claims;
select is((select o.ready_notice_issued_at from public.orders o join mail_fixture f on f.order_id=o.id where f.label='test'),
  current_setting('kph.mail.first_confirmation')::timestamptz,'later customer acknowledgement cannot extend the email hold');
select ok((select o.ready_notice_issued_at is not null from public.orders o join mail_fixture f on f.order_id=o.id where f.label='other'),
  'valid customer acknowledgement still starts the hold independently');
select ok((select o.ready_notice_issued_at=n.read_at from public.orders o join mail_fixture f on f.order_id=o.id
  join public.notifications n on n.id=f.notified where f.label='other'),'repeated in-app acknowledgement retains the original hold start');

insert into kph_private.development_email_orders select order_id from mail_fixture where label='failure';
update mail_fixture f set token=l.lease_token from public.claim_development_pickup_email() l where f.job=l.job_id;
select ok(public.finish_development_pickup_send(job,token,'temporary_failure'),'temporary failure sets the bounded retry')
from mail_fixture where label='failure';
select is((select count(*) from public.claim_development_pickup_email()),0::bigint,'retry respects backoff');
update kph_private.notification_outbox j set available_at=now() from mail_fixture f where j.id=f.job and f.label='failure';
select is((select job_id from public.claim_development_pickup_email()),(select job from mail_fixture where label='failure'),
  'retry uses identical job and idempotency key');
select ok(public.finish_development_pickup_send(d.job_id,j.lease_token,'permanent_failure'),'permanent failure recorded')
from kph_private.development_email_dispatches d join kph_private.notification_outbox j on j.id=d.job_id
join mail_fixture f on f.job=d.job_id where f.label='failure';
select is((select o.ready_notice_issued_at from public.orders o join mail_fixture f on f.order_id=o.id where f.label='failure'),
  null::timestamptz,'permanent failure does not start the hold');

insert into kph_private.development_email_orders select order_id from mail_fixture where label='interruption';
update mail_fixture f set token=l.lease_token from public.claim_development_pickup_email() l where f.job=l.job_id;
update kph_private.notification_outbox j set leased_until=now()-interval '1 second' from mail_fixture f
where j.id=f.job and f.label='interruption';
select is((select count(*) from public.claim_development_pickup_email()),0::bigint,'expired in-flight lease is never automatically resent');
select is((select d.state from kph_private.development_email_dispatches d join mail_fixture f on f.job=d.job_id where f.label='interruption'),
  'ambiguous','interrupted dispatch routed to operator reconciliation');
select ok(kph_private.retry_development_pickup_after_reconciliation(job),'operator records confirmed no-send')
from mail_fixture where label='interruption';
update mail_fixture f set token=l.lease_token from public.claim_development_pickup_email() l where f.job=l.job_id;
select ok(public.record_development_pickup_evidence(gen_random_uuid(),job,'delivered'),'early signed evidence can arrive before send completion')
from mail_fixture where label='interruption';
select ok(not public.finish_development_pickup_send(job,token,'accepted'),'late acceptance cannot overwrite recorded delivery')
from mail_fixture where label='interruption';

update kph_private.development_email_dispatches d set state='retry',attempts=6 from mail_fixture f where f.job=d.job_id and f.label='failure';
select is((select count(*) from public.claim_development_pickup_email()),0::bigint,'six attempts stops retries');
update kph_private.development_email_dispatches d set state='retry',attempts=2,first_attempt_at=now()-interval '20 hours'
from mail_fixture f where f.job=d.job_id and f.label='failure';
select is((select count(*) from public.claim_development_pickup_email()),0::bigint,'20 hours stops retries even below six attempts');

-- Add synthetic quota history without contacting a provider or changing the clock.
insert into public.notifications(customer_id,order_id,event_key,kind)
select o.customer_id,o.id,'dev-email-quota-'||n,'order_ready_for_pickup' from generate_series(1,100) n
cross join mail_fixture f join public.orders o on o.id=f.order_id where f.label='test';
insert into kph_private.notification_outbox(notification_id,channel)
select id,'email' from public.notifications where event_key like 'dev-email-quota-%';
insert into kph_private.development_email_dispatches select j.id,'delivered',now(),1 from kph_private.notification_outbox j
join public.notifications n on n.id=j.notification_id where n.event_key like 'dev-email-quota-%';
insert into kph_private.development_email_attempts select d.job_id,1,
  case when split_part(n.event_key,'-',4)::int<=10 then now() else date_trunc('month',now(),'Asia/Manila') end
from kph_private.development_email_dispatches d join kph_private.notification_outbox j on j.id=d.job_id
join public.notifications n on n.id=j.notification_id where n.event_key like 'dev-email-quota-%';
insert into kph_private.development_email_orders select order_id from mail_fixture where label='other';
select is((select count(*) from public.claim_development_pickup_email()),0::bigint,'10 attempts today prevents claiming more email');
update kph_private.development_email_attempts set started_at=date_trunc('month',now(),'Asia/Manila');
select is((select count(*) from public.claim_development_pickup_email()),0::bigint,'100 attempts this month prevents more email');
select ok(not exists (select from information_schema.columns where table_schema='kph_private' and table_name like 'development_email_%'
  and column_name in ('email','recipient','payload','error_message')),'pilot history stores no address, message or raw error');
select is((select count(*) from kph_private.development_expiry_orders),0::bigint,'expiry order allowlist remains empty');
select * from finish();
rollback;
