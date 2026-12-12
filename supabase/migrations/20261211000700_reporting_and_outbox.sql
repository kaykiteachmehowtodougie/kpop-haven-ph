begin;

create function public.branch_operations(p_branch uuid)
returns table (open_orders bigint, ready_orders bigint, low_stock_products bigint, inventory_retail_centavos bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_branch is null or not kph_private.can_operate_branch(p_branch) then
    raise exception 'Branch access denied' using errcode = '42501';
  end if;
  return query
  with item_stock as (
    select v.product_id, sum(coalesce(i.available,0)) as available,
      sum(coalesce(i.on_hand,0) * v.price_centavos) as retail
    from public.product_variants v
    join public.products p on p.id = v.product_id
    join public.categories c on c.id = p.category_id
    left join public.inventory i on i.variant_id = v.id and i.branch_id = p_branch
    where p.published and p.archived_at is null and v.sellable and not c.display_only group by v.product_id
  )
  select
    (select count(*) from public.orders o where o.branch_id = p_branch and o.fulfillment not in ('completed','cancelled')),
    (select count(*) from public.orders o where o.branch_id = p_branch and o.fulfillment = 'ready_for_pickup'),
    (select count(*) from item_stock i cross join public.business_settings s where i.available <= s.low_stock_threshold),
    (select coalesce(sum(retail),0)::bigint from item_stock);
end;
$$;

create function public.commerce_collections(p_from date, p_to date, p_branch uuid default null)
returns table (
  branch_id uuid, gross_merchandise_centavos bigint, merchandise_discounts_centavos bigint,
  net_merchandise_centavos bigint, shipping_collected_centavos bigint, collected_payments_centavos bigint,
  late_receipts_centavos bigint, completed_refunds_centavos bigint, net_collections_centavos bigint, pending_orders bigint
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  starts timestamptz := p_from::timestamp at time zone 'Asia/Manila';
  ends timestamptz := (p_to + 1)::timestamp at time zone 'Asia/Manila';
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Valid inclusive Manila date range required' using errcode = '22023';
  end if;

  return query
  with collected as (
    select o.branch_id,
      sum(o.subtotal_centavos) filter (where e.kind <> 'late_receipt') as gross,
      sum(o.discount_centavos) filter (where e.kind <> 'late_receipt') as discounts,
      sum(o.shipping_centavos) filter (where e.kind <> 'late_receipt') as shipping,
      sum(e.amount_centavos) filter (where e.kind <> 'late_receipt') as receipts,
      sum(e.amount_centavos) filter (where e.kind = 'late_receipt') as late
    from public.payment_events e join public.payments p on p.id = e.payment_id
    join public.orders o on o.id = p.order_id
    where e.occurred_at >= starts and e.occurred_at < ends and (p_branch is null or o.branch_id = p_branch)
    group by o.branch_id
  ), returned as (
    select o.branch_id,sum(r.amount_centavos) as refunded
    from public.refunds r join public.payment_events e on e.id = r.payment_event_id
    join public.payments p on p.id = e.payment_id join public.orders o on o.id = p.order_id
    where r.state = 'completed' and r.completed_at >= starts and r.completed_at < ends
      and (p_branch is null or o.branch_id = p_branch)
    group by o.branch_id
  ), pending as (
    select o.branch_id,count(*) as quantity from public.orders o
    where o.placed_at >= starts and o.placed_at < ends and o.fulfillment not in ('completed','cancelled')
      and (p_branch is null or o.branch_id = p_branch)
    group by o.branch_id
  )
  select b.id,coalesce(c.gross,0)::bigint,coalesce(c.discounts,0)::bigint,
    (coalesce(c.gross,0)-coalesce(c.discounts,0))::bigint,coalesce(c.shipping,0)::bigint,
    coalesce(c.receipts,0)::bigint,coalesce(c.late,0)::bigint,coalesce(r.refunded,0)::bigint,
    (coalesce(c.receipts,0)+coalesce(c.late,0)-coalesce(r.refunded,0))::bigint,coalesce(p.quantity,0)
  from public.branches b left join collected c on c.branch_id = b.id
  left join returned r on r.branch_id = b.id left join pending p on p.branch_id = b.id
  where p_branch is null or b.id = p_branch order by b.delivery_priority;
end;
$$;

create function public.fulfilled_merchandise(p_from date, p_to date, p_branch uuid default null)
returns table (branch_id uuid, variant_id uuid, fulfilled_quantity bigint, gross_merchandise_centavos bigint)
language plpgsql stable security definer set search_path = ''
as $$
declare
  starts timestamptz := p_from::timestamp at time zone 'Asia/Manila';
  ends timestamptz := (p_to + 1)::timestamp at time zone 'Asia/Manila';
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Valid inclusive Manila date range required' using errcode = '22023';
  end if;
  return query
  select o.branch_id, i.variant_id, sum(i.quantity), sum(i.quantity * i.unit_price_centavos)::bigint
  from public.orders o join public.inventory_reservations r on r.order_id = o.id and r.state = 'consumed'
  join public.order_items i on i.order_id = r.order_id and i.variant_id = r.variant_id
  where r.changed_at >= starts and r.changed_at < ends and (p_branch is null or o.branch_id = p_branch)
  group by o.branch_id,i.variant_id order by sum(i.quantity) desc,sum(i.quantity * i.unit_price_centavos) desc,i.variant_id,o.branch_id;
end;
$$;

-- Phase 5 prepares a leased worker contract. No scheduler or email sender is installed.
alter table kph_private.notification_outbox add column lease_token uuid, add column delivery_reference text;

create function public.lease_notification_jobs(p_channel text, p_limit integer default 10)
returns table (job_id uuid, lease_token uuid, notification_id uuid, event_kind text)
language sql security definer set search_path = ''
as $$
  with candidates as (
    select j.id from kph_private.notification_outbox j
    where j.channel = p_channel and j.delivered_at is null and j.available_at <= now()
      and (j.leased_until is null or j.leased_until <= now())
    order by j.available_at, j.id limit greatest(1,least(coalesce(p_limit,10),50)) for update skip locked
  ), leased as (
    update kph_private.notification_outbox j
    set attempts = j.attempts + 1, leased_until = clock_timestamp() + interval '5 minutes', lease_token = gen_random_uuid()
    from candidates c where c.id = j.id returning j.id,j.lease_token,j.notification_id
  )
  select l.id,l.lease_token,l.notification_id,n.kind from leased l join public.notifications n on n.id = l.notification_id;
$$;

create function public.finish_notification_job(
  p_job uuid, p_token uuid, p_confirmed boolean, p_reference text default null, p_failure text default null
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  job kph_private.notification_outbox%rowtype;
begin
  select * into job from kph_private.notification_outbox j where j.id = p_job for update;
  if not found or p_token is null or job.lease_token is distinct from p_token then return false; end if;
  if job.delivered_at is not null then return true; end if;
  if job.leased_until <= clock_timestamp() or p_confirmed is null then return false; end if;
  if p_confirmed and nullif(btrim(p_reference),'') is null then
    raise exception 'Delivery confirmation reference required' using errcode = '22023';
  end if;

  if p_confirmed then
    update kph_private.notification_outbox set delivered_at = clock_timestamp(), delivery_reference = p_reference,
      last_error = null, leased_until = null where id = p_job;
    update public.orders o set ready_notice_issued_at = greatest(o.ready_at,clock_timestamp())
    from public.notifications n
    where n.id = job.notification_id and n.order_id = o.id and n.kind = 'order_ready_for_pickup'
      and o.ready_at is not null and o.ready_notice_issued_at is null;
  else
    update kph_private.notification_outbox set lease_token = null, leased_until = null,
      available_at = clock_timestamp() + make_interval(mins => least(job.attempts * 5,60)),
      last_error = left(coalesce(p_failure,'delivery unconfirmed'),300) where id = p_job;
  end if;
  return true;
end;
$$;

revoke execute on function public.branch_operations(uuid),public.commerce_collections(date,date,uuid),
  public.fulfilled_merchandise(date,date,uuid),public.lease_notification_jobs(text,integer),
  public.finish_notification_job(uuid,uuid,boolean,text,text) from public, anon, authenticated;
grant execute on function public.branch_operations(uuid),public.commerce_collections(date,date,uuid),
  public.fulfilled_merchandise(date,date,uuid) to authenticated;
grant execute on function public.lease_notification_jobs(text,integer),
  public.finish_notification_job(uuid,uuid,boolean,text,text) to service_role;

commit;
