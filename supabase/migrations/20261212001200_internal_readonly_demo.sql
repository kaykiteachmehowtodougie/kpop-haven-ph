begin;

create table kph_private.internal_demo_configuration (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  prior_ordering_mode text
);
insert into kph_private.internal_demo_configuration default values;

create table kph_private.internal_demo_accounts (id uuid primary key references auth.users(id));
create table kph_private.internal_demo_products (id uuid primary key references public.products(id));
create table kph_private.internal_demo_orders (id uuid primary key references public.orders(id));
create table kph_private.internal_demo_grants (restore_sql text primary key, revoke_sql text not null);
revoke all on kph_private.internal_demo_configuration,kph_private.internal_demo_accounts,
  kph_private.internal_demo_products,kph_private.internal_demo_orders,kph_private.internal_demo_grants
  from public,anon,authenticated,service_role;

create function kph_private.internal_demo_enabled() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select enabled from kph_private.internal_demo_configuration where singleton),false)
$$;
revoke execute on function kph_private.internal_demo_enabled() from public;
grant execute on function kph_private.internal_demo_enabled() to anon,authenticated;

create policy internal_demo_no_storage on storage.objects as restrictive for all to anon,authenticated
using (not kph_private.internal_demo_enabled()) with check (not kph_private.internal_demo_enabled());
create policy internal_demo_no_buckets on storage.buckets as restrictive for all to anon,authenticated
using (not kph_private.internal_demo_enabled()) with check (not kph_private.internal_demo_enabled());

create function kph_private.internal_demo_identity(p_user uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from kph_private.internal_demo_accounts a
    join kph_private.checkout_fixture_accounts f on f.account_id=a.id
    join auth.users u on u.id=a.id
    where a.id=p_user and u.email_confirmed_at is not null and u.email ~* '@example[.]invalid$')
$$;

-- Install only as a Supabase Auth Custom Access Token Hook. Existing JWTs are independently gated below.
create function public.internal_demo_access_token_hook(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if kph_private.internal_demo_enabled() and not kph_private.internal_demo_identity((event->>'user_id')::uuid) then
    return '{"error":{"http_code":403,"message":"Account unavailable during the internal demonstration"}}'::jsonb;
  end if;
  return jsonb_build_object('claims',event->'claims');
end;
$$;
revoke execute on function public.internal_demo_access_token_hook(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.internal_demo_access_token_hook(jsonb) to supabase_auth_admin;

create function public.read_internal_demo_access() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  access_role text;
begin
  if not kph_private.internal_demo_enabled() or not kph_private.internal_demo_identity(auth.uid()) then
    raise exception 'Demo access unavailable' using errcode='42501';
  end if;
  select a.access_role into access_role from public.read_account_access() a;
  if access_role not in ('admin','customer') or access_role is null then
    raise exception 'Demo access unavailable' using errcode='42501';
  end if;
  return jsonb_build_object('role',access_role);
end;
$$;

create function public.read_internal_demo_catalog()
returns table (product_id uuid,slug text,name text,category text,artist text,description text,badge text,featured boolean,
  display_only boolean,variant_id uuid,label text,price_centavos bigint,compare_at_centavos bigint,is_default boolean,
  in_stock boolean,images jsonb,sku text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not kph_private.internal_demo_enabled()
    or (auth.uid() is not null and not kph_private.internal_demo_identity(auth.uid())) then
    raise exception 'Demo catalog unavailable' using errcode='42501';
  end if;
  return query select c.product_id,c.slug,c.name,c.category,c.artist,c.description,c.badge,c.featured,c.display_only,
    c.variant_id,c.label,c.price_centavos,c.compare_at_centavos,c.is_default,c.in_stock,'[]'::jsonb,c.sku
  from public.read_storefront_catalog() c join kph_private.internal_demo_products p on p.id=c.product_id;
end;
$$;

create function public.read_internal_demo_orders(p_workspace boolean default false)
returns table (reference text,branch text,fulfillment text,payment text,total_centavos bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not kph_private.internal_demo_enabled() or not kph_private.internal_demo_identity(auth.uid())
    or (p_workspace and not coalesce(kph_private.is_admin(),false)) then
    raise exception 'Demo orders unavailable' using errcode='42501';
  end if;
  return query select o.reference,b.name,o.fulfillment::text,o.payment::text,o.total_centavos::bigint
  from kph_private.internal_demo_orders f join public.orders o on o.id=f.id join public.branches b on b.id=o.branch_id
  where (p_workspace or kph_private.owns_order(o.id)) order by o.placed_at desc,o.id;
end;
$$;

revoke execute on function public.read_internal_demo_access(),public.read_internal_demo_catalog(),
  public.read_internal_demo_orders(boolean) from public,anon,authenticated,service_role;
grant execute on function public.read_internal_demo_catalog() to anon,authenticated;
grant execute on function public.read_internal_demo_access(),public.read_internal_demo_orders(boolean) to authenticated;

-- Inspect exact grants, including PUBLIC defaults and column grants, for reversible API lockdown.
create view kph_private.internal_demo_api_grants as
with issued as (
  select format('TABLE %I.%I',n.nspname,c.relname) as target,''::text as column_scope,a.*,c.relowner as owner
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
  where n.nspname in ('public','graphql_public') and c.relkind in ('r','p','v','m','f')
  union all
  select format('TABLE %I.%I',n.nspname,c.relname),format(' (%I)',col.attname),a.*,c.relowner
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  join pg_attribute col on col.attrelid=c.oid and col.attnum>0 and not col.attisdropped
  cross join lateral aclexplode(col.attacl) a
  where n.nspname in ('public','graphql_public') and c.relkind in ('r','p','v','m','f')
  union all
  select format('ROUTINE %s',p.oid::regprocedure), '',a.*,p.proowner
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  where n.nspname in ('public','graphql_public') and p.prokind in ('f','p')
), entries as (
  select *,case grantee when 0 then 'PUBLIC' else quote_ident(pg_get_userbyid(grantee)) end as recipient
  from issued where grantee=0 or pg_get_userbyid(grantee) in ('anon','authenticated','service_role')
)
select distinct format('grant %s%s on %s to %s%s',privilege_type,column_scope,target,recipient,
    case when is_grantable then ' with grant option' else '' end) as restore_sql,
  format('revoke %s%s on %s from %s',privilege_type,column_scope,target,recipient) as revoke_sql
from entries;
revoke all on kph_private.internal_demo_api_grants from public,anon,authenticated,service_role;

-- Direct database operator only. Call inside a transaction and verify before committing.
create function kph_private.set_internal_demo(p_enabled boolean) returns void
language plpgsql set search_path = '' as $$
declare
  currently_enabled boolean;
  prior_mode text;
  statement text;
begin
  select enabled,prior_ordering_mode into currently_enabled,prior_mode from kph_private.internal_demo_configuration where singleton for update;
  if p_enabled is null or p_enabled=currently_enabled then return; end if;
  if p_enabled then
    if kph_private.application_environment() is distinct from 'development'
      or not exists (select from kph_private.internal_demo_accounts)
      or exists (select from kph_private.internal_demo_accounts where not kph_private.internal_demo_identity(id))
      or not exists (select from kph_private.development_expiry_configuration where singleton and paused)
      or not exists (select from kph_private.development_email_configuration where singleton and paused)
      or exists (select from kph_private.development_expiry_orders)
      or exists (select from kph_private.development_email_orders)
      or to_regclass('cron.job') is not null then
      raise exception 'Verify the isolated project, demo identities and paused workers before activation' using errcode='42501';
    end if;
    select ordering_mode into prior_mode from kph_private.application_configuration where singleton for update;
    update kph_private.application_configuration set ordering_mode='disabled' where singleton;
    insert into kph_private.internal_demo_grants select * from kph_private.internal_demo_api_grants;
    for statement in select distinct revoke_sql from kph_private.internal_demo_grants loop execute statement; end loop;
    grant execute on function public.read_application_environment(),public.read_internal_demo_catalog() to anon,authenticated;
    grant execute on function public.read_internal_demo_access(),public.read_internal_demo_orders(boolean) to authenticated;
    if exists (
      select from pg_class c join pg_namespace n on n.oid=c.relnamespace
      cross join unnest(array['anon','authenticated','service_role']) r(role_name)
      where n.nspname in ('public','graphql_public') and c.relkind in ('r','p','v','m','f')
        and (has_any_column_privilege(r.role_name::name,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
          or has_table_privilege(r.role_name::name,c.oid,'DELETE,TRUNCATE,TRIGGER'))
    ) or exists (
      select from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      cross join unnest(array['anon','authenticated','service_role']) r(role_name)
      where n.nspname in ('public','graphql_public') and p.prokind in ('f','p')
        and p.oid not in ('public.read_application_environment()'::regprocedure,'public.read_internal_demo_catalog()'::regprocedure,
          'public.read_internal_demo_access()'::regprocedure,'public.read_internal_demo_orders(boolean)'::regprocedure)
        and has_function_privilege(r.role_name::name,p.oid,'EXECUTE')
    ) then raise exception 'Unexpected inherited API access. Demo mode was not enabled.' using errcode='42501'; end if;
  else
    for statement in select distinct revoke_sql from kph_private.internal_demo_api_grants loop execute statement; end loop;
    for statement in select restore_sql from kph_private.internal_demo_grants loop execute statement; end loop;
    delete from kph_private.internal_demo_grants;
    update kph_private.application_configuration set ordering_mode=prior_mode where singleton;
    prior_mode := null;
  end if;
  update kph_private.internal_demo_configuration set enabled=p_enabled,prior_ordering_mode=prior_mode where singleton;
  notify pgrst,'reload schema';
end;
$$;

revoke execute on function kph_private.internal_demo_identity(uuid),kph_private.set_internal_demo(boolean)
  from public,anon,authenticated,service_role;
commit;
