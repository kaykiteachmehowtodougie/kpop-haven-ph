begin;

alter table public.products add column report_origin text
  check (report_origin in ('development','production','approved_import'));
alter table public.products alter column report_origin set default kph_private.report_origin_for_write();
alter table public.product_variants add column report_origin text
  check (report_origin in ('development','production','approved_import'));
alter table public.product_variants alter column report_origin set default kph_private.report_origin_for_write();

-- Catalog rows can produce low-stock alerts even without ledger entries.
create or replace function public.read_inventory_report_stock(p_branch uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare environment text := kph_private.require_reporting_admin();
begin
  return (
    with ledger as (
      select branch_id,variant_id,sum(on_hand_delta) as on_hand,sum(reserved_delta) as reserved
      from kph_private.reportable_inventory_movements
      where environment='production' and (p_branch is null or branch_id=p_branch)
      group by branch_id,variant_id
    ), stock as (
      select b.id as branch_id,b.name as branch,p.id as product_id,p.name as product,coalesce(a.name,'') as artist,
        c.name as category,coalesce(s.name,'') as supplier,v.id as variant_id,v.label as variant,v.sku,
        v.price_centavos,p.published and v.sellable and not c.display_only as counts_for_low_stock,
        case when environment='production' then coalesce(l.on_hand,0) else coalesce(i.on_hand,0) end as on_hand,
        case when environment='production' then coalesce(l.reserved,0) else coalesce(i.reserved,0) end as reserved
      from public.branches b cross join public.product_variants v join public.products p on p.id=v.product_id
      join public.categories c on c.id=p.category_id left join public.artists a on a.id=p.artist_id
      left join public.suppliers s on s.id=p.supplier_id
      left join public.inventory i on i.branch_id=b.id and i.variant_id=v.id
      left join ledger l on l.branch_id=b.id and l.variant_id=v.id
      where b.active and (p_branch is null or b.id=p_branch) and p.archived_at is null
        and kph_private.report_includes(p.report_origin,environment)
        and kph_private.report_includes(v.report_origin,environment)
    )
    select jsonb_build_object('environment',environment,
      'low_stock_threshold',(select low_stock_threshold from public.business_settings),
      'rows',coalesce((select jsonb_agg(to_jsonb(s)||jsonb_build_object('available',s.on_hand-s.reserved)
        order by s.product,s.product_id,s.variant,s.variant_id,s.branch) from stock s),'[]'::jsonb))
  );
end;
$$;

commit;
