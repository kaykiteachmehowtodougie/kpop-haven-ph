-- =====================================================================
-- K-POP HAVEN PH -> OmniSpace: read-only adapter (020), contract v1.3 (schema revision 1.3-rev1)
-- Version 2.1, 13 December 2026: a deleted line now re-stamps the other lines of its order (see CHANGES below).
-- Version 2, 13 December 2026. REPLACES the earlier 020, which was written for the old schema
-- (orders.order_no, orders.order_date, order_items.id) and cannot run on the final schema.
--
-- Written for KPOP_HAVEN_PH_FINAL_SCHEMA_CORRECTED.sql (SHA-256 d87cc3f0...eeb3).
-- Requires 010_kpop_change_tracking.sql version 2 (omnispace_updated_at on nine tables + omnispace_api.deleted_row).
-- Then 030_omnispace_sync_access.sql opens it to the allow-listed sync user only.
--
-- STATUS: proposed, for K-POP HAVEN PH's review. Tested only on a LOCAL PostgreSQL 16 copy of the corrected schema
-- with fictional rows. Run it in a real project only after K-POP HAVEN PH and the OmniSpace owner both approve.
--
-- OWNER DECISIONS APPLIED (agreed 13 December 2026)
--   D1 Row-level sharing: contract fields only. No names, contact or destination snapshots, payment references,
--      evidence or free text. One extra field, report_origin, lets OmniSpace label demonstration rows.
--   D2 Which rows: orders whose report_origin is 'production' or 'approved_import'. 'development' and unclassified
--      (null) orders are never sent, nor are orders listed in kph_private.internal_demo_orders.
--   D3 VAT: tax_basis not_tracked, tax_amount "0.00".
--   D4 Line ID: 43-character unpadded base64url of the 32 bytes of order_id then variant_id. Used as
--      source_order_line_id, as the paging key and in tombstones.
--   D5 customer_ref: null.
--   D6 Stock: current Manila date, per variant, summed over all branches; inventory_history false.
--   D7 Shipping: the stored orders.shipping_centavos, split over the order's lines by the contract 7.3 largest-
--      remainder rule (weights = line gross; line quantity when the whole order's gross is zero), NOT capped at a
--      line's value. The order discount is split by the same rule and IS capped (contract 7.3).
--   D8 Net sales: completed lines, by Manila date of placed_at, gross - discount, excluding tax and shipping.
--      This is not the store's cash-basis "net collections" report and is not reconciled against it.
--   D9 Returns: not supported (claims have no lines). Cost: not_tracked. Expenses and targets: not supported.
--
-- STATUS MAPPING (contract 7.5; Appendix A): placed -> Pending; processing, packed, shipped, ready_for_pickup ->
--   Processing; completed -> Completed; cancelled -> Cancelled. source_status carries the raw fulfillment value.
-- CHANNEL (7.6): walk_in true -> Walk-in, false -> Online.
-- PAYMENT METHOD: payments.method (one per order, written once at checkout) -> GCash, Maya, Bank transfer, COD,
--   Cash on pickup.
--
-- WHAT IT CREATES (schema omnispace_api only; nothing in public or kph_private changes):
--   tables config, status_map (RLS on, no policies, no API grants); views v_*; functions meta(), get_page(), helpers.
--   meta() and get_page() are SECURITY DEFINER with an empty search_path and are executable by their owner only.
--   030 wraps them for the sync user. omnispace_api is never added to the Data API's exposed schemas.
--
-- CHANGES IN 2.1: when a line is removed from an order, the order's remaining lines are renumbered and their discount
--   and shipping shares are re-split, but their stamps used to stay old, so an incremental sync never saw it. Each
--   line's stamp now also includes the order's latest line deletion from omnispace_api.deleted_row (010).
--
-- KNOWN LIMITS (also in the test report):
--   * An eligible order later reclassified to 'development' is not tombstoned (the adapter keeps no record of what
--     it sent). Its date's control total drops at once, so OmniSpace's daily reconciliation flags the difference.
--   * A deleted line or variant is tombstoned from omnispace_api.deleted_row (010). A change to
--     business_settings.low_stock_threshold reaches inventory snapshots at the next Manila midnight.
--   * Transactions that commit more than 60 seconds after they stamp a row can be missed by a window that has
--     already passed; OmniSpace should start each sync a few minutes before the previous updated_until.
--
-- Safe to run more than once. One transaction.
-- =====================================================================
begin;

do $$ begin
  if to_regclass('omnispace_api.deleted_row') is null
     or not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'order_items' and column_name = 'omnispace_updated_at') then
    raise exception 'Run 010_kpop_change_tracking.sql (version 2) before this script.';
  end if;
end $$;

-- Views are rebuilt from scratch on every run (they hold no data).
drop view if exists omnispace_api.v_order_lines, omnispace_api.v_products, omnispace_api.v_inventory_snapshots,
  omnispace_api.v_control_totals, omnispace_api.v_returns, omnispace_api.v_expenses, omnispace_api.v_targets,
  omnispace_api.v_withheld, omnispace_api.v_line_calc, omnispace_api.v_product_scope, omnispace_api.v_line_base;

-- ---------- settings ----------
create table if not exists omnispace_api.config (key text primary key, value text not null);
insert into omnispace_api.config values ('organization_code', 'KPOP'), ('currency_code', 'PHP')
on conflict (key) do nothing;
alter table omnispace_api.config enable row level security;

create table if not exists omnispace_api.status_map (
  source_status text primary key,
  order_status  text not null check (order_status in ('Pending','Processing','Completed','Cancelled'))
);
delete from omnispace_api.status_map;   -- the mapping below is the agreed one; rebuild it exactly
insert into omnispace_api.status_map values
  ('placed','Pending'), ('processing','Processing'), ('packed','Processing'), ('shipped','Processing'),
  ('ready_for_pickup','Processing'), ('completed','Completed'), ('cancelled','Cancelled');
alter table omnispace_api.status_map enable row level security;

-- ---------- helpers ----------
create or replace function omnispace_api.ms(ts timestamptz) returns timestamptz
language sql immutable set search_path = '' as $$ select date_trunc('milliseconds', ts) $$;
create or replace function omnispace_api.iso(ts timestamptz) returns text
language sql immutable set search_path = '' as $$
  select to_char(date_trunc('milliseconds', ts) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;
create or replace function omnispace_api.money_c(c numeric) returns text   -- centavos -> "1234.50"
language sql immutable set search_path = '' as $$ select to_char(c / 100.0, 'FM999999999990.00') $$;
create or replace function omnispace_api.line_key(p_order uuid, p_variant uuid) returns text   -- D4: 43 characters
language sql immutable set search_path = '' as $$
  select rtrim(translate(encode(uuid_send(p_order) || uuid_send(p_variant), 'base64'), '+/', '-_'), '=') $$;
create or replace function omnispace_api.manila_date(ts timestamptz) returns date
language sql immutable set search_path = '' as $$ select (ts at time zone 'Asia/Manila')::date $$;
create or replace function omnispace_api.manila_day_start() returns timestamptz
language sql stable set search_path = '' as $$
  select (date_trunc('day', now() at time zone 'Asia/Manila')) at time zone 'Asia/Manila' $$;
create or replace function omnispace_api.payment_label(m text) returns text
language sql immutable set search_path = '' as $$
  select case m when 'gcash' then 'GCash' when 'maya' then 'Maya' when 'bank_transfer' then 'Bank transfer'
                when 'cod' then 'COD' when 'cash_pickup' then 'Cash on pickup' end $$;

-- ---------- order lines: amounts per line (contract 7.1, 7.3; D7) ----------
create view omnispace_api.v_line_calc as
with l as (
  select i.order_id, i.variant_id, i.quantity, i.unit_price_centavos,
         i.quantity::numeric * i.unit_price_centavos                          as gross_c,
         o.placed_at, o.fulfillment::text as fulfillment, o.walk_in, o.report_origin,
         o.discount_centavos::numeric as disc_c, o.shipping_centavos::numeric as ship_c,
         (o.report_origin in ('production','approved_import')
          and not exists (select 1 from kph_private.internal_demo_orders d where d.id = o.id)) as eligible,
         -- a line's amounts depend on every line of its order, so every line carries the order's latest change,
         -- including the deletion of a sibling line (its line_no, discount and shipping share change with it)
         greatest(o.omnispace_updated_at, max(i.omnispace_updated_at) over w, dl.deleted_at) as stamp,
         row_number() over (partition by i.order_id order by i.variant_id)   as line_no,
         sum(i.quantity::numeric * i.unit_price_centavos) over w              as base_gross,
         sum(i.quantity::numeric) over w                                       as base_qty
  from public.order_items i
  join public.orders o on o.id = i.order_id
  left join (select split_part(d.row_key, ':', 1) as order_id, max(d.deleted_at) as deleted_at
             from omnispace_api.deleted_row d where d.table_name = 'order_items'
             group by split_part(d.row_key, ':', 1)) dl on dl.order_id = o.id::text
  window w as (partition by i.order_id)
), s as (
  select l.*,
         (disc_c > 0 and (base_gross = 0 or disc_c > base_gross)) as disc_refused,
         case when disc_c = 0 or base_gross = 0 or disc_c > base_gross then 0 else div(disc_c * gross_c, base_gross) end as d_floor,
         case when disc_c = 0 or base_gross = 0 or disc_c > base_gross then 0 else mod(disc_c * gross_c, base_gross) end as d_rem,
         case when ship_c = 0 then 0 when base_gross > 0 then div(ship_c * gross_c, base_gross)
              else div(ship_c * quantity, base_qty) end as s_floor,
         case when ship_c = 0 then 0 when base_gross > 0 then mod(ship_c * gross_c, base_gross)
              else mod(ship_c * quantity, base_qty) end as s_rem
  from l
), r as (
  select s.*,
         case when disc_refused then 0 else disc_c - sum(d_floor) over (partition by order_id) end as d_left,
         row_number() over (partition by order_id order by d_rem desc, line_no) as d_rank,
         ship_c - sum(s_floor) over (partition by order_id) as s_left,
         row_number() over (partition by order_id order by s_rem desc, line_no) as s_rank
  from s
)
select order_id, variant_id, omnispace_api.line_key(order_id, variant_id) as line_key, line_no,
       quantity, unit_price_centavos, gross_c, placed_at, fulfillment, walk_in, report_origin, eligible, stamp,
       disc_c, ship_c, base_gross, disc_refused,
       case when disc_refused then null else d_floor + case when d_rank <= d_left then 1 else 0 end end as discount_c,
       s_floor + case when s_rank <= s_left then 1 else 0 end as shipping_c
from r;

create view omnispace_api.v_order_lines as
select omnispace_api.ms(c.stamp) as source_updated_at,
       c.line_key as record_key,
       jsonb_build_object(
         'source_order_id',      c.order_id::text,
         'source_order_line_id', c.line_key,
         'line_no',              c.line_no,
         'order_ts',             omnispace_api.iso(c.placed_at),
         'order_status',         m.order_status,
         'source_status',        c.fulfillment,
         'channel_type',         case when c.walk_in then 'Walk-in' else 'Online' end,
         'platform', null, 'region', null, 'province', null, 'city', null,
         'payment_method',       omnispace_api.payment_label(p.method::text),
         'customer_ref',         null,                                   -- D5
         'source_product_id',    c.variant_id::text,
         'product_identity',     'known',
         'quantity',             c.quantity,
         'unit_price',           omnispace_api.money_c(c.unit_price_centavos),
         'discount_amount',      omnispace_api.money_c(c.discount_c),
         'discount_basis',       'tracked',
         'tax_amount',           '0.00',                                 -- D3
         'shipping_fee',         omnispace_api.money_c(c.shipping_c),    -- D7
         'unit_cost',            null,
         'cost_basis',           'not_tracked',                          -- D9
         'currency_code',        'PHP',
         'source_updated_at',    omnispace_api.iso(c.stamp),
         'is_deleted',           false,
         'report_origin',        c.report_origin                         -- D1: demonstration label
       ) as record
from omnispace_api.v_line_calc c
join omnispace_api.status_map m on m.source_status = c.fulfillment
left join public.payments p on p.order_id = c.order_id
where c.eligible and not c.disc_refused
union all
-- tombstones (contract 7.9): lines removed from public.order_items, logged by 010's deletion trigger.
-- The original values are gone, so the record carries the key and neutral placeholders; OmniSpace removes the line.
select omnispace_api.ms(t.deleted_at), t.line_key,
       jsonb_build_object(
         'source_order_id', t.order_id::text, 'source_order_line_id', t.line_key, 'line_no', 1,
         'order_ts', omnispace_api.iso(t.deleted_at), 'order_status', 'Cancelled', 'source_status', 'deleted',
         'channel_type', null, 'payment_method', null, 'customer_ref', null,
         'source_product_id', t.variant_id::text, 'product_identity', 'known',
         'quantity', 1, 'unit_price', '0.00', 'discount_amount', '0.00', 'discount_basis', 'tracked',
         'tax_amount', '0.00', 'shipping_fee', '0.00', 'unit_cost', null, 'cost_basis', 'not_tracked',
         'currency_code', 'PHP', 'source_updated_at', omnispace_api.iso(t.deleted_at), 'is_deleted', true)
from (
  select split_part(d.row_key, ':', 1)::uuid as order_id, split_part(d.row_key, ':', 2)::uuid as variant_id,
         omnispace_api.line_key(split_part(d.row_key, ':', 1)::uuid, split_part(d.row_key, ':', 2)::uuid) as line_key,
         max(d.deleted_at) as deleted_at
  from omnispace_api.deleted_row d
  where d.table_name = 'order_items'
  group by d.row_key
) t
where not exists (select 1 from public.order_items i where i.order_id = t.order_id and i.variant_id = t.variant_id);

-- lines that are eligible but not sent, for K-POP HAVEN PH to fix (never exposed)
create view omnispace_api.v_withheld as
select 'order_lines'::text as entity, c.line_key as record_key, c.order_id, c.variant_id,
       case when m.order_status is null then 'UNMAPPED_STATUS:' || c.fulfillment
            else 'DISCOUNT_ALLOCATION_REFUSED' end as reason
from omnispace_api.v_line_calc c
left join omnispace_api.status_map m on m.source_status = c.fulfillment
where c.eligible and (c.disc_refused or m.order_status is null);

-- ---------- products: one per variant (the unit order lines reference) ----------
create view omnispace_api.v_product_scope as
with ref as (   -- variants sold on eligible lines must be sent even if the catalog row is classified otherwise
  select i.variant_id, max(greatest(o.omnispace_updated_at, i.omnispace_updated_at)) as ref_stamp
  from public.order_items i join public.orders o on o.id = i.order_id
  where o.report_origin in ('production','approved_import')
    and not exists (select 1 from kph_private.internal_demo_orders d where d.id = o.id)
  group by i.variant_id
)
select pv.id as variant_id, p.id as product_id, pv.sku, pv.label, pv.is_default, pv.price_centavos,
       p.name as product_name, c.name as category_name, a.name as artist_name,
       (pv.sellable and p.published and p.archived_at is null) as is_active,
       coalesce(pv.report_origin, p.report_origin) as report_origin,
       greatest(pv.omnispace_updated_at, p.omnispace_updated_at, c.omnispace_updated_at, a.omnispace_updated_at,
                case when coalesce(pv.report_origin, p.report_origin) in ('production','approved_import')
                      and not exists (select 1 from kph_private.internal_demo_products x where x.id = p.id)
                     then null else ref.ref_stamp end) as stamp
from public.product_variants pv
join public.products p on p.id = pv.product_id
join public.categories c on c.id = p.category_id
left join public.artists a on a.id = p.artist_id
left join ref on ref.variant_id = pv.id
where (coalesce(pv.report_origin, p.report_origin) in ('production','approved_import')
       and not exists (select 1 from kph_private.internal_demo_products x where x.id = p.id))
   or ref.variant_id is not null;

create view omnispace_api.v_products as
select omnispace_api.ms(s.stamp) as source_updated_at, s.variant_id::text as record_key,
       jsonb_build_object(
         'source_product_id', s.variant_id::text,
         'sku',               case when length(s.sku) between 1 and 64 then s.sku end,
         'product_name',      left(case when s.is_default or s.label = '' or s.label = s.product_name then s.product_name
                                        else s.product_name || ' - ' || s.label end, 200),
         'category',          left(s.category_name, 100),
         'subcategory',       null,
         'brand',             left(s.artist_name, 100),
         'list_price',        omnispace_api.money_c(s.price_centavos),
         'unit_cost',         null,
         'cost_basis',        'not_tracked',
         'is_active',         s.is_active,
         'currency_code',     'PHP',
         'source_updated_at', omnispace_api.iso(s.stamp),
         'is_deleted',        false,
         'report_origin',     s.report_origin
       ) as record
from omnispace_api.v_product_scope s
union all
select omnispace_api.ms(t.deleted_at), t.row_key,
       jsonb_build_object(
         'source_product_id', t.row_key, 'sku', null, 'product_name', '(deleted)', 'category', null,
         'subcategory', null, 'brand', null, 'list_price', '0.00', 'unit_cost', null, 'cost_basis', 'not_tracked',
         'is_active', false, 'currency_code', 'PHP', 'source_updated_at', omnispace_api.iso(t.deleted_at),
         'is_deleted', true)
from (select d.row_key, max(d.deleted_at) as deleted_at from omnispace_api.deleted_row d
      where d.table_name = 'product_variants' group by d.row_key) t
where not exists (select 1 from public.product_variants pv where pv.id::text = t.row_key);

-- ---------- inventory: current Manila date, summed over branches (D6) ----------
-- source_updated_at is at least the start of the current Manila day, so each day's new snapshot keys are picked
-- up by the first sync after midnight even when no stock moved.
create view omnispace_api.v_inventory_snapshots as
select omnispace_api.ms(greatest(max(i.omnispace_updated_at), omnispace_api.manila_day_start())) as source_updated_at,
       omnispace_api.manila_date(now())::text || '|' || i.variant_id::text as record_key,
       jsonb_build_object(
         'snapshot_date',     omnispace_api.manila_date(now())::text,
         'source_product_id', i.variant_id::text,
         'quantity_on_hand',  sum(i.on_hand),
         'quantity_reserved', sum(i.reserved),
         'reorder_level',     (select b.low_stock_threshold from public.business_settings b
                               where b.low_stock_threshold >= 0 limit 1),
         'unit_cost',         null,
         'cost_basis',        'not_tracked',
         'currency_code',     'PHP',
         'source_updated_at', omnispace_api.iso(greatest(max(i.omnispace_updated_at), omnispace_api.manila_day_start()))
       ) as record
from public.inventory i
join omnispace_api.v_product_scope s on s.variant_id = i.variant_id
group by i.variant_id;

-- ---------- control totals (contract 6.7; D8) ----------
-- Computed from the orders themselves (sum of line gross minus the order discount), independent of the per-line
-- split, so a line that is withheld or lost shows up as a reconciliation difference. Every date with any order
-- appears; source_updated_at is the latest change of any line of that date (any status, any origin) and of any
-- logged order deletion.
create view omnispace_api.v_control_totals as
with o as (
  select omnispace_api.manila_date(c.placed_at) as d, c.order_id, bool_and(c.eligible) as eligible,
         min(m.order_status) as order_status, count(*) as n, max(c.base_gross) as gross, max(c.disc_c) as disc,
         max(c.stamp) as stamp
  from omnispace_api.v_line_calc c
  left join omnispace_api.status_map m on m.source_status = c.fulfillment
  group by 1, 2
), dl as (
  select max(deleted_at) as t from omnispace_api.deleted_row where table_name in ('orders','order_items')
), t as (
  select o.d,
         coalesce(sum(o.n) filter (where o.eligible and o.order_status = 'Completed'), 0) as lines,
         coalesce(sum(greatest(o.gross - o.disc, 0)) filter (where o.eligible and o.order_status = 'Completed'), 0) as net_c,
         greatest(max(o.stamp), (select t from dl)) as stamp
  from o group by o.d
)
select omnispace_api.ms(t.stamp) as source_updated_at, t.d::text as record_key,
       jsonb_build_object(
         'control_date',      t.d::text,
         'order_lines',       t.lines,
         'net_sales',         omnispace_api.money_c(t.net_c),
         'currency_code',     'PHP',
         'source_updated_at', omnispace_api.iso(t.stamp)
       ) as record
from t;

-- ---------- not supported by this source (declared false in meta) ----------
create view omnispace_api.v_returns as
  select null::timestamptz as source_updated_at, null::text as record_key, null::jsonb as record where false;
create view omnispace_api.v_expenses as
  select null::timestamptz as source_updated_at, null::text as record_key, null::jsonb as record where false;
create view omnispace_api.v_targets as
  select null::timestamptz as source_updated_at, null::text as record_key, null::jsonb as record where false;

-- ---------- the API ----------
create or replace function omnispace_api.meta() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'organization_code',    (select value from omnispace_api.config where key = 'organization_code'),
    'contract_version',     '1.3',
    'timezone',             'Asia/Manila',
    'currency_code',        (select value from omnispace_api.config where key = 'currency_code'),
    'order_time_precision', 'datetime',
    'tax_basis',            'not_tracked',
    'supports', jsonb_build_object('returns', false, 'expenses', false, 'targets', false,
                                   'inventory_history', false, 'channel', true))
$$;

create or replace function omnispace_api.get_page(
  p_entity text, p_updated_since text, p_after_key text default null,
  p_updated_until text default null, p_limit integer default 500
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c_ts constant text := '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$';
  v_view  text;
  v_since timestamptz;
  v_until timestamptz;
  v_data  jsonb := '[]'::jsonb;
  v_count integer := 0;
  v_next  jsonb := null;
  v_last_t text;
  v_last_k text;
  r record;
begin
  v_view := case p_entity
    when 'order_lines'         then 'v_order_lines'
    when 'returns'             then 'v_returns'
    when 'products'            then 'v_products'
    when 'inventory_snapshots' then 'v_inventory_snapshots'
    when 'expenses'            then 'v_expenses'
    when 'targets'             then 'v_targets'
    when 'control_totals'      then 'v_control_totals' end;
  if v_view is null then
    raise exception 'UNKNOWN_ENTITY' using errcode = 'PT400';
  end if;
  if p_updated_since is null or p_updated_since !~ c_ts then
    raise exception 'BAD_UPDATED_SINCE' using errcode = 'PT400';
  end if;
  if p_updated_until is not null and p_updated_until !~ c_ts then
    raise exception 'BAD_UPDATED_UNTIL' using errcode = 'PT400';
  end if;
  if p_after_key is not null and (p_after_key = '' or p_after_key <> btrim(p_after_key) or p_after_key ~ '^\s|\s$'
                                  or length(p_after_key) > 64) then
    raise exception 'BAD_AFTER_KEY' using errcode = 'PT400';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'BAD_LIMIT' using errcode = 'PT400';
  end if;
  begin
    v_since := p_updated_since::timestamptz;
    v_until := coalesce(p_updated_until::timestamptz, date_trunc('milliseconds', now() - interval '60 seconds'));
  exception when others then
    raise exception 'IMPOSSIBLE_DATE' using errcode = 'PT400';
  end;
  -- PostgreSQL accepts hour 24 (rolls to the next day); the contract does not. Round-trip to reject it.
  if omnispace_api.iso(v_since) <> p_updated_since
     or (p_updated_until is not null and omnispace_api.iso(v_until) <> p_updated_until) then
    raise exception 'IMPOSSIBLE_DATE' using errcode = 'PT400';
  end if;
  if v_until < v_since then
    raise exception 'UPDATED_UNTIL_BEFORE_SINCE' using errcode = 'PT400';
  end if;

  for r in execute format(
    'select source_updated_at, record_key, record from omnispace_api.%I
      where source_updated_at <= $3
        and case when $2 is null then source_updated_at >= $1
                 else (source_updated_at, record_key collate "C") > ($1, $2 collate "C") end
      order by source_updated_at, record_key collate "C"
      limit $4 + 1', v_view)
    using v_since, p_after_key, v_until, p_limit
  loop
    if v_count = p_limit then
      v_next := jsonb_build_object('updated_at', v_last_t, 'key', v_last_k);
      exit;
    end if;
    v_data := v_data || jsonb_build_array(r.record);
    v_count := v_count + 1;
    v_last_t := omnispace_api.iso(r.source_updated_at);
    v_last_k := r.record_key;
  end loop;

  return jsonb_build_object(
    'contract_version', '1.3', 'entity', p_entity,
    'generated_at',  omnispace_api.iso(now()),
    'updated_since', omnispace_api.iso(v_since),
    'after_key',     p_after_key,
    'updated_until', omnispace_api.iso(v_until),
    'count', v_count, 'next', v_next, 'data', v_data);
end $$;

-- ---------- access: nothing is granted to any API role; 030 calls meta() and get_page() as their owner ----------
revoke all on schema omnispace_api from public, anon, authenticated, service_role;
revoke all on all tables in schema omnispace_api from public, anon, authenticated, service_role;
revoke all on all functions in schema omnispace_api from public, anon, authenticated, service_role;

commit;
