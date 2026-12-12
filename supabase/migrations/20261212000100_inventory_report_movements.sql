begin;

create function public.read_inventory_report_movements(
  p_branch uuid default null,
  p_from date default null,
  p_to date default null,
  p_before_at timestamptz default null,
  p_before_id uuid default null
)
returns table (
  id uuid, created_at timestamptz, branch text, product text, variant text, sku text,
  movement text, on_hand_delta integer, reserved_delta integer
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform kph_private.require_reporting_admin();
  if p_from > p_to or (p_before_at is null) <> (p_before_id is null) then
    raise exception 'Invalid inventory report range or cursor' using errcode = '22023';
  end if;

  return query
    select m.id, m.created_at, b.name, p.name, v.label, v.sku,
      case
        when m.return_claim_id is not null then 'Inspected return restocked'
        when m.order_id is not null and m.reserved_delta > 0 then 'Stock reserved'
        when m.order_id is not null and m.on_hand_delta < 0 then 'Reserved stock fulfilled'
        when m.order_id is not null and m.reserved_delta < 0 then 'Reservation released'
        when m.order_id is not null then 'Order stock movement'
        else 'Inventory adjustment'
      end,
      m.on_hand_delta, m.reserved_delta
    from kph_private.reportable_inventory_movements m
    join public.branches b on b.id = m.branch_id
    join public.product_variants v on v.id = m.variant_id
    join public.products p on p.id = v.product_id
    where (p_branch is null or m.branch_id = p_branch)
      and (p_from is null or m.created_at >= p_from::timestamp at time zone 'Asia/Manila')
      and (p_to is null or m.created_at < (p_to + 1)::timestamp at time zone 'Asia/Manila')
      and (p_before_at is null or (m.created_at, m.id) < (p_before_at, p_before_id))
    order by m.created_at desc, m.id desc
    limit 51;
end;
$$;

revoke execute on function public.read_inventory_report_movements(uuid,date,date,timestamptz,uuid)
  from public, anon, authenticated;
grant execute on function public.read_inventory_report_movements(uuid,date,date,timestamptz,uuid)
  to authenticated;

commit;
