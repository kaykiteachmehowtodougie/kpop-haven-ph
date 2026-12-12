begin;

alter table kph_private.development_expiry_configuration add column resumed_at timestamptz;
alter table kph_private.development_email_configuration add column resumed_at timestamptz;

create table kph_private.development_email_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  outcome text check (outcome in ('completed','failed')),
  processed integer check (processed between 0 and 5),
  check ((finished_at is null and outcome is null and processed is null)
    or (finished_at is not null and outcome is not null and processed is not null))
);
create index development_email_runs_recent on kph_private.development_email_runs(started_at desc);
create index development_expiry_runs_recent on kph_private.development_expiry_runs(finished_at desc);
revoke all on kph_private.development_email_runs from public,anon,authenticated,service_role;

create function public.begin_development_pickup_run() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  run_id uuid;
  is_paused boolean;
begin
  if kph_private.application_environment() is distinct from 'development' then return null; end if;
  select paused into is_paused from kph_private.development_email_configuration where singleton for share;
  if is_paused is distinct from false then return null; end if;
  insert into kph_private.development_email_runs default values returning id into run_id;
  return run_id;
end;
$$;

create function public.finish_development_pickup_run(p_run uuid,p_outcome text,p_processed integer) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if kph_private.application_environment() is distinct from 'development' or p_outcome is null
    or p_outcome not in ('completed','failed') or p_processed is null or p_processed not between 0 and 5 then return false; end if;
  -- A run that already started may report completion after an operator pauses claims.
  update kph_private.development_email_runs set finished_at=clock_timestamp(),outcome=p_outcome,processed=p_processed
  where id=p_run and finished_at is null;
  return found;
end;
$$;

revoke execute on function public.begin_development_pickup_run(),public.finish_development_pickup_run(uuid,text,integer)
  from public,anon,authenticated;
grant execute on function public.begin_development_pickup_run(),public.finish_development_pickup_run(uuid,text,integer) to service_role;

create function kph_private.set_development_worker_pause(p_worker text,p_paused boolean) returns boolean
language plpgsql set search_path = '' as $$
begin
  if kph_private.application_environment() is distinct from 'development' or p_paused is null then return false; end if;
  case p_worker
    when 'expiry' then update kph_private.development_expiry_configuration
      set paused=p_paused,resumed_at=case when not p_paused then clock_timestamp() end
      where singleton and paused is distinct from p_paused;
    when 'pickup_email' then update kph_private.development_email_configuration
      set paused=p_paused,resumed_at=case when not p_paused then clock_timestamp() end
      where singleton and paused is distinct from p_paused;
    else return false;
  end case;
  if not found then return false; end if;
  insert into kph_private.audit_log(action,details)
    values ('development_worker_pause_changed',jsonb_build_object('worker',p_worker,'paused',p_paused,'database_operator',session_user));
  return true;
end;
$$;

create function kph_private.reconcile_development_pickup_not_sent(p_job uuid) returns boolean
language plpgsql set search_path = '' as $$
declare
  lease_until timestamptz;
begin
  if kph_private.application_environment() is distinct from 'development' then return false; end if;
  select leased_until into lease_until from kph_private.notification_outbox where id=p_job and channel='email' for update;
  if not found then return false; end if;
  -- Recognize an abandoned claim even while dispatch is paused.
  update kph_private.development_email_dispatches set state='ambiguous'
  where job_id=p_job and state='dispatching' and lease_until<=clock_timestamp();
  return kph_private.retry_development_pickup_after_reconciliation(p_job);
end;
$$;

create function kph_private.development_background_snapshot(p_now timestamptz,p_expiry_schedule boolean,p_email_schedule boolean)
returns table(worker text,status text,schedule_active boolean,last_execution timestamptz,last_result text,last_processed integer,
  queued_work bigint,oldest_queued_at timestamptz,in_flight bigint,awaiting_evidence bigint,needs_reconciliation bigint,
  failed_work bigint,missed_runs bigint,alerts text[],test_sends_today bigint,test_sends_this_month bigint,
  daily_test_limit integer,monthly_test_limit integer)
language sql stable set search_path = '' as $$
  with expiry_queue as (
    select greatest(o.unpaid_expires_at,(select max(e.occurred_at) from public.order_events e
      where e.order_id=o.id and e.new_payment='failed')) as queued_at
    from kph_private.development_expiry_orders f join public.orders o on o.id=f.order_id
    join public.customers c on c.id=o.customer_id and c.auth_user_id=o.placed_by
    join kph_private.checkout_fixture_accounts a on a.account_id=c.auth_user_id and a.customer_checkout
    join public.payments p on p.order_id=o.id and p.method in ('gcash','maya','bank_transfer')
    where o.report_origin='development' and not o.walk_in and o.fulfillment='placed' and o.payment in ('unpaid','failed')
      and o.unpaid_expires_at<=p_now
  ), email_queue as (
    select n.created_at,j.leased_until,d.state
    from kph_private.development_email_orders f join public.orders o on o.id=f.order_id
    join public.customers c on c.id=o.customer_id and c.auth_user_id=o.placed_by
    join kph_private.checkout_fixture_accounts a on a.account_id=c.auth_user_id and a.customer_checkout
    join public.notifications n on n.order_id=o.id and n.customer_id=o.customer_id and n.kind='order_ready_for_pickup'
    join kph_private.notification_outbox j on j.notification_id=n.id and j.channel='email' and j.delivered_at is null
    left join kph_private.development_email_dispatches d on d.job_id=j.id
    where o.report_origin='development' and not o.walk_in and o.fulfillment='ready_for_pickup'
  ), email_counts as (
    select count(*) filter (where state is null or state='retry') as queued,
      min(created_at) filter (where state is null or state='retry') as oldest,
      count(*) filter (where state='dispatching' and leased_until>p_now) as in_progress,
      count(*) filter (where state='accepted') as awaiting,
      count(*) filter (where state='ambiguous' or (state='dispatching' and leased_until<=p_now)) as ambiguous,
      count(*) filter (where state in ('permanent_failure','exhausted')) as failures
    from email_queue
  ), quotas as (
    select count(*) filter (where started_at>=date_trunc('day',p_now,'Asia/Manila')) as today,
      count(*) as this_month from kph_private.development_email_attempts
    where started_at>=date_trunc('month',p_now,'Asia/Manila') and started_at<=p_now
  ), workers as (
    select 'expiry' as name,c.paused,c.resumed_at,p_expiry_schedule as scheduled,r.finished_at as last_at,r.outcome as result,
      case r.outcome when 'expired' then 1 when 'idle' then 0 end as processed,
      q.queued,q.oldest,0::bigint as in_progress,0::bigint as awaiting,0::bigint as ambiguous,
      case when r.outcome='failed' then 1::bigint else 0::bigint end as failures,
      interval '15 minutes' as threshold,null::bigint as today,null::bigint as this_month
    from kph_private.development_expiry_configuration c
    cross join lateral (select count(*) as queued,min(queued_at) as oldest from expiry_queue) q
    left join lateral (select finished_at,outcome from kph_private.development_expiry_runs
      where finished_at<=p_now order by finished_at desc,id desc limit 1) r on true
    union all
    select 'pickup_email',c.paused,c.resumed_at,p_email_schedule,r.started_at,
      case when r.outcome is not null then r.outcome when r.started_at<=p_now-interval '5 minutes' then 'interrupted'
        when r.started_at is not null then 'in_progress' end,
      r.processed,q.queued,q.oldest,q.in_progress,q.awaiting,q.ambiguous,q.failures,interval '30 minutes',a.today,a.this_month
    from kph_private.development_email_configuration c cross join email_counts q cross join quotas a
    left join lateral (select started_at,outcome,processed from kph_private.development_email_runs
      where started_at<=p_now order by started_at desc,id desc limit 1) r on true
  ), evaluated as (
    select *,case when not paused and scheduled then greatest(0,
      floor(extract(epoch from (p_now-greatest(last_at,resumed_at)))/300)::bigint) else 0 end as missed
    from workers
  )
  select e.name,case when e.paused then 'paused' when not e.scheduled then 'schedule_disabled'
      when e.missed>=3 then 'missed_runs' when e.result in ('failed','interrupted') then 'execution_failed' else 'active' end,
    e.scheduled,e.last_at,e.result,e.processed,e.queued,e.oldest,e.in_progress,e.awaiting,e.ambiguous,e.failures,e.missed,
    array_remove(array[case when e.missed>=3 then 'missed_scheduled_runs' end,
      case when e.oldest<p_now-e.threshold then 'queue_over_threshold' end,
      case when e.result in ('failed','interrupted') then 'last_execution_failed' end,
      case when e.ambiguous>0 then 'reconciliation_required' end,
      case when e.today>=10 or e.this_month>=100 then 'test_quota_reached' end],null),
    e.today,e.this_month,case when e.name='pickup_email' then 10 end,case when e.name='pickup_email' then 100 end
  from evaluated e where kph_private.application_environment()='development' order by e.name;
$$;

create function kph_private.development_background_status()
returns setof record language plpgsql stable set search_path = '' as $$
declare
  expiry_active boolean := false;
  email_active boolean := false;
begin
  if kph_private.application_environment() is distinct from 'development' then return; end if;
  if to_regclass('cron.job') is not null then
    execute 'select exists(select from cron.job where active and jobname=$1 and schedule=$2),
      exists(select from cron.job where active and jobname=$3 and schedule=$4)'
      into expiry_active,email_active using 'kph-development-expiry','*/5 * * * *',
        'kph-development-pickup-email','2-59/5 * * * *';
  end if;
  return query select * from kph_private.development_background_snapshot(statement_timestamp(),expiry_active,email_active);
end;
$$;

create view kph_private.development_background_monitor as
select * from kph_private.development_background_status() as status(
  worker text,status text,schedule_active boolean,last_execution timestamptz,last_result text,last_processed integer,
  queued_work bigint,oldest_queued_at timestamptz,in_flight bigint,awaiting_evidence bigint,needs_reconciliation bigint,
  failed_work bigint,missed_runs bigint,alerts text[],test_sends_today bigint,test_sends_this_month bigint,
  daily_test_limit integer,monthly_test_limit integer);

revoke all on kph_private.development_background_monitor from public,anon,authenticated,service_role;
revoke execute on function kph_private.set_development_worker_pause(text,boolean),
  kph_private.reconcile_development_pickup_not_sent(uuid),
  kph_private.development_background_snapshot(timestamptz,boolean,boolean),kph_private.development_background_status()
  from public,anon,authenticated,service_role;

-- Monitoring and pause controls create no cron job and do not modify either allowlist or pause setting.
commit;
