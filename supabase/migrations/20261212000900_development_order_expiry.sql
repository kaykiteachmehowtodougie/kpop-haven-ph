begin;

create table kph_private.development_expiry_configuration (
  singleton boolean primary key default true check (singleton),
  paused boolean not null default true
);
insert into kph_private.development_expiry_configuration default values;

create table kph_private.development_expiry_orders (
  order_id uuid primary key references public.orders(id)
);

create table kph_private.development_expiry_runs (
  id bigint generated always as identity primary key,
  finished_at timestamptz not null default clock_timestamp(),
  outcome text not null check (outcome in ('expired', 'idle', 'failed')),
  error_code text check (error_code ~ '^[0-9A-Z]{5}$'),
  check ((outcome = 'failed') = (error_code is not null))
);

revoke all on kph_private.development_expiry_configuration,
  kph_private.development_expiry_orders, kph_private.development_expiry_runs
  from public, anon, authenticated, service_role;

create function kph_private.expire_unpaid_order(p_fixture_only boolean) returns integer
language plpgsql set search_path = ''
as $$
declare
  target public.orders%rowtype;
begin
  select o.* into target from public.orders o
  where o.fulfillment = 'placed' and o.payment in ('unpaid', 'failed') and o.unpaid_expires_at <= now()
    and exists (select from public.payments p where p.order_id = o.id and p.method in ('gcash', 'maya', 'bank_transfer'))
    and (not p_fixture_only or (o.report_origin = 'development' and not o.walk_in and exists (
      select from kph_private.development_expiry_orders f
      join public.customers c on c.id = o.customer_id and c.auth_user_id = o.placed_by
      join kph_private.checkout_fixture_accounts a on a.account_id = c.auth_user_id and a.customer_checkout
      where f.order_id = o.id for share of f, a
    )))
  order by o.unpaid_expires_at, o.id limit 1 for update of o skip locked;
  if not found then return 0; end if;

  perform kph_private.cancel_order_locked(target, 'Electronic proof deadline expired');
  update public.cancellation_requests set state = 'completed' where order_id = target.id and state = 'pending';
  return 1;
end;
$$;

-- Keep the existing trusted manual RPC and its one-order transaction contract.
create or replace function public.expire_unpaid_orders(p_limit integer default 1) returns integer
language plpgsql security definer set search_path = ''
as $$
begin
  if p_limit is distinct from 1 then raise exception 'Run one expiry per transaction' using errcode = '22023'; end if;
  return kph_private.expire_unpaid_order(false);
end;
$$;

-- Cron and authorized direct database operators use this private, argument-free entry point.
create function kph_private.run_development_order_expiry() returns text
language plpgsql set search_path = ''
as $$
declare
  run_paused boolean;
  run_outcome text;
  run_error text;
begin
  if kph_private.application_environment() is distinct from 'development' then return 'unavailable'; end if;

  select c.paused into run_paused from kph_private.development_expiry_configuration c
  where c.singleton for share;
  if run_paused is distinct from false then return 'paused'; end if;

  begin
    run_outcome := case kph_private.expire_unpaid_order(true) when 1 then 'expired' else 'idle' end;
  exception when others then
    -- The failed attempt rolls back before a sanitized outcome is recorded.
    run_outcome := 'failed';
    run_error := sqlstate;
  end;

  insert into kph_private.development_expiry_runs(outcome, error_code) values (run_outcome, run_error);
  return run_outcome;
end;
$$;

revoke execute on function kph_private.expire_unpaid_order(boolean),
  kph_private.run_development_order_expiry() from public, anon, authenticated, service_role;

-- No allowlist entries or recurring jobs are installed by this migration.
commit;
