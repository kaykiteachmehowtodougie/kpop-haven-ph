begin;

create function public.read_customer_directory(
  p_query text default null, p_activity text default 'all', p_offset integer default 0, p_limit integer default 30
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  environment text := kph_private.require_reporting_admin();
  query text := lower(btrim(coalesce(p_query,'')));
begin
  if length(query)>254 or p_activity is null or p_activity not in ('all','has_orders','no_orders')
    or p_offset is null or p_offset<0 or p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Invalid customer directory filters' using errcode='22023';
  end if;

  return (
    with matched as (
      select c.id,c.display_name,c.email
      from public.customers c
      where (query='' or strpos(lower(c.display_name),query)>0 or strpos(lower(c.email),query)>0)
        and (p_activity='all' or (p_activity='has_orders')=exists (
          select from kph_private.reportable_orders o where o.customer_id=c.id and o.fulfillment<>'cancelled'
        ))
    ), page as (
      select * from matched order by lower(display_name),id limit p_limit offset p_offset
    ), entries as (
      select p.*,
        (select count(*) from kph_private.reportable_orders o
          where o.customer_id=p.id and o.fulfillment<>'cancelled') as order_count,
        (select coalesce(sum(case a.kind when 'refund' then -a.amount else a.amount end),0)
          from kph_private.report_payment_activity a
          where a.customer_id=p.id and a.kind in ('verified','cash_settled','refund')) as lifetime_net_centavos
      from page p
    )
    select jsonb_build_object('environment',environment,'total',(select count(*) from matched),
      'customers',coalesce((select jsonb_agg(to_jsonb(e) order by lower(e.display_name),e.id) from entries e),'[]'::jsonb))
  );
end;
$$;

create function public.read_customer_management_detail(
  p_customer uuid, p_offset integer default 0, p_limit integer default 30
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform kph_private.require_reporting_admin();
  if p_customer is null or p_offset is null or p_offset<0 or p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Invalid customer selection' using errcode='22023';
  end if;

  return (
    select jsonb_build_object('customer',jsonb_build_object('id',c.id,'display_name',c.display_name,
      'email',c.email,'phone',c.phone,'favorite_artist',c.favorite_artist,'archived',c.archived_at is not null),
      'order_total',(select count(*) from kph_private.reportable_orders o where o.customer_id=c.id),
      'orders',coalesce((
        select jsonb_agg(to_jsonb(entry) order by entry.placed_at desc,entry.id desc) from (
          select o.id,o.reference,o.placed_at,o.method,o.fulfillment,o.payment,o.total_centavos,
            b.name as branch,c.display_name as customer,
            (select string_agg(distinct i.name_snapshot,', ' order by i.name_snapshot)
              from public.order_items i where i.order_id=o.id) as items,
            (select sum(i.quantity) from public.order_items i where i.order_id=o.id) as units
          from kph_private.reportable_orders o join public.branches b on b.id=o.branch_id
          where o.customer_id=c.id order by o.placed_at desc,o.id desc limit p_limit offset p_offset
        ) entry
      ),'[]'::jsonb))
    from public.customers c where c.id=p_customer
  );
end;
$$;

revoke execute on function public.read_customer_directory(text,text,integer,integer),
  public.read_customer_management_detail(uuid,integer,integer) from public, anon, authenticated;
grant execute on function public.read_customer_directory(text,text,integer,integer),
  public.read_customer_management_detail(uuid,integer,integer) to authenticated;

commit;
