begin;

create table kph_private.reporting_configuration (
  singleton boolean primary key default true check (singleton),
  environment text not null check (environment in ('unconfigured','development','production'))
);
insert into kph_private.reporting_configuration(environment) values ('unconfigured');
revoke all on kph_private.reporting_configuration from public, anon, authenticated;

create function kph_private.reporting_environment() returns text
language sql stable set search_path = ''
as $$ select environment from kph_private.reporting_configuration where singleton $$;

create function kph_private.report_origin_for_write() returns text
language sql stable security definer set search_path = ''
as $$
  select case kph_private.reporting_environment()
    when 'production' then 'production'
    when 'development' then 'development'
  end
$$;

alter table public.orders add column report_origin text
  check (report_origin in ('development','production','approved_import'));
alter table public.orders alter column report_origin set default kph_private.report_origin_for_write();
alter table public.inventory_movements add column report_origin text
  check (report_origin in ('development','production','approved_import'));
alter table public.inventory_movements alter column report_origin set default kph_private.report_origin_for_write();

create function kph_private.report_includes(p_origin text, p_environment text) returns boolean
language sql immutable set search_path = ''
as $$ select p_environment = 'development' or (p_environment = 'production' and p_origin in ('production','approved_import')) $$;

create function kph_private.require_reporting_admin() returns text
language plpgsql stable set search_path = ''
as $$
declare environment text := kph_private.reporting_environment();
begin
  if not coalesce(kph_private.is_admin(),false) then
    raise exception 'Administrator required' using errcode = '42501';
  end if;
  if environment is null or environment = 'unconfigured' then
    raise exception 'Reporting environment is unconfigured' using errcode = '55000';
  end if;
  return environment;
end;
$$;

create view kph_private.reportable_inventory_movements as
select m.* from public.inventory_movements m
left join public.orders o on o.id=m.order_id
cross join kph_private.reporting_configuration config
where kph_private.report_includes(m.report_origin,config.environment)
  and (m.order_id is null or kph_private.report_includes(o.report_origin,config.environment));

revoke all on kph_private.reportable_inventory_movements from public, anon, authenticated;
revoke execute on function kph_private.reporting_environment(), kph_private.report_origin_for_write(),
  kph_private.report_includes(text,text), kph_private.require_reporting_admin() from public, anon, authenticated;

commit;
