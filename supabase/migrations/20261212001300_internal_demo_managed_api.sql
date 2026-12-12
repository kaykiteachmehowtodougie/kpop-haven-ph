begin;

create or replace function kph_private.set_internal_demo(p_enabled boolean) returns void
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
      or to_regclass('cron.job') is not null
      or exists (select from storage.buckets where public)
      or not (select bool_and(relrowsecurity) from pg_class
        where oid in ('storage.objects'::regclass,'storage.buckets'::regclass)) then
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
        -- The managed GraphQL gateway is security invoker. Its backing relations still
        -- must pass the privilege check above, and the targeted test probes its direct query.
        and not (p.oid=coalesce(to_regprocedure('graphql_public.graphql(text,text,jsonb,jsonb)')::oid,0)
          and not p.prosecdef)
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

commit;
