begin;

create table kph_private.development_email_configuration (
  singleton boolean primary key default true check (singleton),
  paused boolean not null default true
);
insert into kph_private.development_email_configuration default values;

create table kph_private.development_email_orders (
  order_id uuid primary key references public.orders(id)
);

create table kph_private.development_email_dispatches (
  job_id uuid primary key references kph_private.notification_outbox(id),
  state text not null check (state in ('dispatching','retry','accepted','delivered','permanent_failure','ambiguous','exhausted')),
  first_attempt_at timestamptz not null,
  attempts integer not null check (attempts between 1 and 6)
);

create table kph_private.development_email_attempts (
  job_id uuid references kph_private.development_email_dispatches(job_id),
  attempt integer not null,
  started_at timestamptz not null,
  primary key (job_id,attempt)
);
create index development_email_attempt_time on kph_private.development_email_attempts(started_at);

create table kph_private.development_email_evidence (
  event_id uuid primary key,
  job_id uuid not null references kph_private.development_email_dispatches(job_id),
  evidence text not null check (evidence in ('delivered','permanent_failure')),
  recorded_at timestamptz not null default clock_timestamp()
);

revoke all on kph_private.development_email_configuration,kph_private.development_email_orders,
  kph_private.development_email_dispatches,kph_private.development_email_attempts,kph_private.development_email_evidence
  from public,anon,authenticated,service_role;

-- Dedicated pickup mail uses the new evidence path. Preserve the existing in-app RPC contract.
alter function public.lease_notification_jobs(text,integer) set schema kph_private;
alter function public.finish_notification_job(uuid,uuid,boolean,text,text) set schema kph_private;
revoke execute on function kph_private.lease_notification_jobs(text,integer),
  kph_private.finish_notification_job(uuid,uuid,boolean,text,text) from service_role;

create function public.lease_notification_jobs(p_channel text,p_limit integer default 10)
returns table(job_id uuid,lease_token uuid,notification_id uuid,event_kind text)
language plpgsql security definer set search_path = '' as $$
begin
  if p_channel is distinct from 'in_app' then return; end if;
  return query select * from kph_private.lease_notification_jobs('in_app',p_limit);
end;
$$;

create function public.finish_notification_job(p_job uuid,p_token uuid,p_confirmed boolean,
  p_reference text default null,p_failure text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select from kph_private.notification_outbox where id=p_job and channel='in_app') then return false; end if;
  if p_confirmed then
    return exists (select from kph_private.notification_outbox j join public.notifications n on n.id=j.notification_id
      where j.id=p_job and j.lease_token=p_token and j.delivered_at is not null and n.read_at is not null);
  end if;
  return kph_private.finish_notification_job(p_job,p_token,p_confirmed,p_reference,p_failure);
end;
$$;

create function public.claim_development_pickup_email()
returns table(job_id uuid,lease_token uuid)
language plpgsql security definer set search_path = '' as $$
declare
  job uuid;
  token uuid := gen_random_uuid();
  started timestamptz;
  attempt_number integer;
  day_start timestamptz;
  month_start timestamptz;
  is_paused boolean;
begin
  if kph_private.application_environment() is distinct from 'development' then return; end if;

  -- Serialize quota reservations, including failed and ambiguous submissions.
  select c.paused into is_paused from kph_private.development_email_configuration c where c.singleton for update;
  if is_paused is distinct from false then return; end if;
  started := clock_timestamp();
  day_start := date_trunc('day',started,'Asia/Manila');
  month_start := date_trunc('month',started,'Asia/Manila');

  -- Use the same outbox row lock as completion and evidence, and skip locked work.
  with stale as (
    select j.id from kph_private.notification_outbox j
    join kph_private.development_email_dispatches d on d.job_id=j.id
    where (d.state='dispatching' and j.leased_until <= started)
       or (d.state='retry' and (d.attempts>=6 or d.first_attempt_at+interval '20 hours'<=started))
    order by j.id limit 5 for update of j skip locked
  )
  update kph_private.development_email_dispatches d
    set state=case d.state when 'dispatching' then 'ambiguous' else 'exhausted' end
    from stale where d.job_id=stale.id;

  if (select count(*) from kph_private.development_email_attempts a where a.started_at>=day_start) >= 10
    or (select count(*) from kph_private.development_email_attempts a where a.started_at>=month_start) >= 100 then return; end if;

  select j.id into job from kph_private.notification_outbox j
  join public.notifications n on n.id=j.notification_id
  join public.orders o on o.id=n.order_id and o.customer_id=n.customer_id
  join kph_private.development_email_orders f on f.order_id=o.id
  join public.customers c on c.id=o.customer_id and c.auth_user_id=o.placed_by
  join kph_private.checkout_fixture_accounts a on a.account_id=c.auth_user_id and a.customer_checkout
  left join kph_private.development_email_dispatches d on d.job_id=j.id
  where j.channel='email' and n.kind='order_ready_for_pickup' and j.delivered_at is null
    and o.report_origin='development' and not o.walk_in and o.fulfillment='ready_for_pickup'
    and j.available_at<=started and (j.leased_until is null or j.leased_until<=started)
    and (d.job_id is null or (d.state='retry' and d.attempts<6 and d.first_attempt_at+interval '20 hours'>started))
  order by j.available_at,j.id limit 1 for update of j skip locked for share of f,a skip locked;
  if not found then return; end if;

  insert into kph_private.development_email_dispatches as d(job_id,state,first_attempt_at,attempts)
    values (job,'dispatching',started,1) on conflict on constraint development_email_dispatches_pkey
    do update set state='dispatching',attempts=d.attempts+1 returning attempts into attempt_number;
  insert into kph_private.development_email_attempts values(job,attempt_number,started);
  update kph_private.notification_outbox j set attempts=j.attempts+1,lease_token=token,
    leased_until=started+interval '5 minutes',last_error=null where j.id=job;
  return query select job,token;
end;
$$;

create function public.finish_development_pickup_send(p_job uuid,p_token uuid,p_outcome text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  target kph_private.notification_outbox%rowtype;
  dispatch kph_private.development_email_dispatches%rowtype;
  finished timestamptz;
  next_state text;
begin
  if kph_private.application_environment() is distinct from 'development'
    or p_outcome is null or p_outcome not in ('accepted','temporary_failure','permanent_failure','ambiguous') then return false; end if;
  select * into target from kph_private.notification_outbox where id=p_job for update;
  if not found or target.channel<>'email' or p_token is null or target.lease_token is distinct from p_token then return false; end if;
  select * into dispatch from kph_private.development_email_dispatches where job_id=p_job;
  finished := clock_timestamp();
  if not found or dispatch.state<>'dispatching' or target.leased_until<=finished then return false; end if;
  next_state := case when p_outcome<>'temporary_failure' then p_outcome
    when dispatch.attempts>=6 or dispatch.first_attempt_at+interval '20 hours'<=finished then 'exhausted' else 'retry' end;
  update kph_private.development_email_dispatches set state=next_state where job_id=p_job;
  update kph_private.notification_outbox set lease_token=null,leased_until=null,
    available_at=case when next_state='retry' then finished+make_interval(mins=>least(dispatch.attempts*5,60)) else available_at end,
    last_error=case when next_state<>'accepted' then next_state end where id=p_job;
  return true;
end;
$$;

-- The simulated provider's message ID is its stable idempotency key, the outbox job ID.
create function public.record_development_pickup_evidence(p_event uuid,p_message uuid,p_evidence text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  target kph_private.notification_outbox%rowtype;
  confirmed timestamptz;
begin
  if kph_private.application_environment() is distinct from 'development' or p_event is null
    or p_evidence is null or p_evidence not in ('delivered','permanent_failure') then return false; end if;
  select * into target from kph_private.notification_outbox where id=p_message for update;
  if not found or target.channel<>'email' or not exists (
    select from kph_private.development_email_dispatches where job_id=p_message
  ) then return false; end if;
  insert into kph_private.development_email_evidence(event_id,job_id,evidence) values(p_event,p_message,p_evidence)
    on conflict(event_id) do nothing;
  if not found then return exists (select from kph_private.development_email_evidence
    where event_id=p_event and job_id=p_message and evidence=p_evidence); end if;
  if target.delivered_at is not null then return true; end if;

  update kph_private.development_email_dispatches set state=p_evidence where job_id=p_message;
  confirmed := clock_timestamp();
  update kph_private.notification_outbox set lease_token=null,leased_until=null,
    delivered_at=case when p_evidence='delivered' then confirmed end,
    delivery_reference=case when p_evidence='delivered' then p_event::text end,
    last_error=case when p_evidence='permanent_failure' then p_evidence end where id=p_message;
  if p_evidence='delivered' then
    update public.orders o set ready_notice_issued_at=greatest(o.ready_at,confirmed)
    from public.notifications n where n.id=target.notification_id and n.order_id=o.id
      and n.kind='order_ready_for_pickup' and o.ready_at is not null and o.ready_notice_issued_at is null;
  end if;
  return true;
end;
$$;

-- Direct database operators may release an ambiguous job only if they confirmed no send occurred.
create function kph_private.retry_development_pickup_after_reconciliation(p_job uuid) returns boolean
language plpgsql set search_path = '' as $$
begin
  if kph_private.application_environment() is distinct from 'development' then return false; end if;
  perform from kph_private.notification_outbox where id=p_job for update;
  update kph_private.development_email_dispatches set state='retry'
  where job_id=p_job and state='ambiguous' and attempts<6 and first_attempt_at+interval '20 hours'>clock_timestamp();
  if not found then return false; end if;
  update kph_private.notification_outbox set lease_token=null,leased_until=null,available_at=clock_timestamp(),last_error=null
  where id=p_job;
  insert into kph_private.audit_log(action,target_id) values ('development_email_reconciled_not_sent',p_job);
  return true;
end;
$$;

revoke execute on function public.lease_notification_jobs(text,integer),
  public.finish_notification_job(uuid,uuid,boolean,text,text),public.claim_development_pickup_email(),
  public.finish_development_pickup_send(uuid,uuid,text),public.record_development_pickup_evidence(uuid,uuid,text)
  from public,anon,authenticated;
grant execute on function public.lease_notification_jobs(text,integer),
  public.finish_notification_job(uuid,uuid,boolean,text,text),public.claim_development_pickup_email(),
  public.finish_development_pickup_send(uuid,uuid,text),public.record_development_pickup_evidence(uuid,uuid,text) to service_role;
revoke execute on function kph_private.retry_development_pickup_after_reconciliation(uuid) from public,anon,authenticated,service_role;

-- No order enrolment, scheduled job, provider credentials or destinations are installed.
commit;
