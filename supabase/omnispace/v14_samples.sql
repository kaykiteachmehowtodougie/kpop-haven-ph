-- OmniSpace Contract v1.4 samples. Read-only: run in the Supabase SQL Editor and copy the one JSON result.
-- No customer, staff, address or payment fields are selected. Timestamps are UTC.
with variants as (
  select p.id as source_product_id, v.id as source_variant_id, v.sku, p.name as product_name, c.name as category,
    a.name as artist_or_group, v.label as album_version, null::date as release_date,
    round(v.price_centavos / 100.0, 2) as price_php,
    -- Filled once OmniSpace script 010 has added change tracking; null before that.
    to_char(greatest((to_jsonb(p)->>'omnispace_updated_at')::timestamptz, (to_jsonb(v)->>'omnispace_updated_at')::timestamptz)
      at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as source_updated_at
  from public.product_variants v
  join public.products p on p.id = v.product_id
  join public.categories c on c.id = p.category_id
  left join public.artists a on a.id = p.artist_id
  order by p.name, v.sku limit 20
), movements as (
  select m.id as source_movement_id, m.variant_id as source_variant_id,
    case when m.return_claim_id is not null then 'return_restock'
      when m.order_id is not null and m.on_hand_delta < 0 then 'sale'
      when m.order_id is not null and m.reserved_delta > 0 then 'reservation'
      when m.order_id is not null then 'reservation_release'
      else 'adjustment' end as movement_type,
    m.on_hand_delta as quantity_delta,
    to_char(m.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as movement_timestamp,
    -- Units on hand at that branch just before this movement.
    i.on_hand - (select coalesce(sum(n.on_hand_delta), 0) from public.inventory_movements n
      where n.branch_id = m.branch_id and n.variant_id = m.variant_id
        and (n.created_at, n.id) >= (m.created_at, m.id)) as opening_units,
    null::uuid as receipt_id, null::date as stock_receipt_date
  from public.inventory_movements m
  join public.inventory i on i.branch_id = m.branch_id and i.variant_id = m.variant_id
  order by m.created_at desc, m.id desc limit 20
), promotions as (
  select id as promotion_id, code as promotion_name, null::numeric as promo_baseline,
    to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as starts_at,
    to_char(expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as ends_at
  from public.vouchers order by starts_at desc limit 20
)
select json_build_object(
  'v14_product_variants', coalesce((select json_agg(variants) from variants), '[]'::json),
  'v14_purchase_receipts', '[]'::json,
  'v14_inventory_movements', coalesce((select json_agg(movements) from movements), '[]'::json),
  'v14_promotions', coalesce((select json_agg(promotions) from promotions), '[]'::json)
) as sample_json;
