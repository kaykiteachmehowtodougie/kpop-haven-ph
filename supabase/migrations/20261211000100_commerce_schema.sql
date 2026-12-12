-- Phase 5C offline draft. Verify against a clean Supabase stack before use.
begin;

create schema kph_private;
revoke all on schema kph_private from public, anon, authenticated;

create type public.work_role as enum ('staff', 'admin');
create type public.fulfillment_method as enum ('delivery', 'pickup');
create type public.fulfillment_state as enum (
  'placed', 'processing', 'packed', 'shipped', 'ready_for_pickup', 'completed', 'cancelled'
);
create type public.payment_method as enum ('gcash', 'maya', 'bank_transfer', 'cod', 'cash_pickup');
create type public.payment_state as enum (
  'unpaid', 'awaiting_verification', 'paid', 'failed', 'refund_pending', 'refunded'
);
create type public.hold_state as enum ('active', 'released', 'consumed');
create type public.voucher_kind as enum ('percentage', 'fixed', 'free_shipping');
create type public.request_state as enum ('pending', 'approved', 'declined', 'completed');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (btrim(display_name) <> '')
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  display_name text not null check (btrim(display_name) <> ''),
  email text,
  phone text,
  archived_at timestamptz
);

create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  label text not null,
  address jsonb not null check (jsonb_typeof(address) = 'object')
);
create index customer_addresses_owner on public.customer_addresses (customer_id);

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  delivery_priority smallint unique not null check (delivery_priority > 0),
  active boolean not null default true
);

create table public.work_memberships (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role public.work_role not null,
  active boolean not null default true
);

create table public.staff_branches (
  user_id uuid references public.work_memberships(user_id) on delete cascade,
  branch_id uuid references public.branches(id),
  primary key (user_id, branch_id)
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  display_only boolean not null default false
);

create table public.artists (
  id uuid primary key default gen_random_uuid(),
  name text unique not null
);

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text unique not null,
  contact jsonb check (jsonb_typeof(contact) = 'object')
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  category_id uuid not null references public.categories(id),
  artist_id uuid references public.artists(id),
  supplier_id uuid references public.suppliers(id),
  description text not null default '',
  badge text,
  featured boolean not null default false,
  published boolean not null default false,
  archived_at timestamptz,
  check (archived_at is null or not published)
);

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id),
  sku text unique not null check (sku <> '' and sku = upper(btrim(sku))),
  label text not null,
  price_centavos bigint not null check (price_centavos between 0 and 1000000000),
  compare_at_centavos bigint check (compare_at_centavos > price_centavos),
  is_default boolean not null default false,
  sellable boolean not null default true,
  unique (id, product_id)
);
create unique index product_default_variant on public.product_variants (product_id) where is_default;
create index product_variants_product on public.product_variants (product_id);

create table public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id),
  variant_id uuid,
  asset_path text not null,
  alt text not null,
  sort_order smallint not null default 0 check (sort_order >= 0),
  foreign key (variant_id, product_id) references public.product_variants(id, product_id)
);
create index product_images_product on public.product_images (product_id, sort_order);

create table public.inventory (
  branch_id uuid references public.branches(id),
  variant_id uuid references public.product_variants(id),
  on_hand integer not null default 0,
  reserved integer not null default 0 check (reserved >= 0),
  available integer generated always as (on_hand - reserved) stored,
  primary key (branch_id, variant_id),
  check (on_hand >= reserved)
);
create index inventory_variant on public.inventory (variant_id);

create table public.shipping_zones (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  enabled boolean not null default false,
  cod_enabled boolean not null default false,
  check (enabled or not cod_enabled)
);

create table public.branch_shipping_zones (
  zone_id uuid references public.shipping_zones(id),
  branch_id uuid references public.branches(id),
  primary key (zone_id, branch_id)
);

create table public.shipping_rules (
  version integer primary key check (version > 0),
  shipping_centavos bigint not null check (shipping_centavos >= 0),
  free_threshold_centavos bigint not null check (free_threshold_centavos >= 0),
  cod_max_centavos bigint not null check (cod_max_centavos >= 0),
  active boolean not null default false
);
create unique index one_active_shipping_rule on public.shipping_rules (active) where active;

create table public.pickup_locations (
  branch_id uuid primary key references public.branches(id),
  address text,
  hours jsonb check (jsonb_typeof(hours) = 'object'),
  enabled boolean not null default false,
  cash_enabled boolean not null default false,
  check (not enabled or (nullif(btrim(address), '') is not null and hours is not null)),
  check (enabled or not cash_enabled)
);

create table public.business_settings (
  singleton boolean primary key default true check (singleton),
  low_stock_threshold integer not null default 5 check (low_stock_threshold >= 0),
  electronic_expiry interval not null default interval '24 hours' check (electronic_expiry > interval '0'),
  pickup_hold interval not null default interval '3 days' check (pickup_hold > interval '0'),
  proof_review_sla interval check (proof_review_sla > interval '0'),
  cash_expiry interval check (cash_expiry > interval '0')
);

create table public.vouchers (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (code <> '' and code = upper(btrim(code))),
  kind public.voucher_kind not null,
  amount bigint not null,
  minimum_centavos bigint not null default 0 check (minimum_centavos >= 0),
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  maximum_uses integer check (maximum_uses > 0),
  per_customer_uses integer check (per_customer_uses > 0),
  enabled boolean not null default false,
  check (expires_at > starts_at),
  check (
    (kind = 'percentage' and amount between 1 and 10000)
    or (kind = 'fixed' and amount > 0)
    or (kind = 'free_shipping' and amount = 0)
  )
);

create table public.voucher_categories (
  voucher_id uuid references public.vouchers(id),
  category_id uuid references public.categories(id),
  primary key (voucher_id, category_id)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique default ('KPH-' || upper(replace(gen_random_uuid()::text, '-', ''))),
  customer_id uuid references public.customers(id),
  branch_id uuid not null references public.branches(id),
  placed_by uuid references auth.users(id) on delete set null,
  walk_in boolean not null default false,
  method public.fulfillment_method not null,
  fulfillment public.fulfillment_state not null default 'placed',
  payment public.payment_state not null default 'unpaid',
  contact_snapshot jsonb not null check (jsonb_typeof(contact_snapshot) = 'object'),
  destination_snapshot jsonb not null check (jsonb_typeof(destination_snapshot) = 'object'),
  shipping_zone_id uuid references public.shipping_zones(id),
  shipping_rule_version integer not null references public.shipping_rules(version),
  preferred_pickup_date date,
  ready_at timestamptz,
  ready_notice_issued_at timestamptz,
  placed_at timestamptz not null default now(),
  unpaid_expires_at timestamptz,
  subtotal_centavos bigint not null check (subtotal_centavos >= 0),
  discount_centavos bigint not null default 0 check (discount_centavos between 0 and subtotal_centavos),
  shipping_centavos bigint not null default 0 check (shipping_centavos >= 0),
  total_centavos bigint generated always as (subtotal_centavos - discount_centavos + shipping_centavos) stored,
  voucher_snapshot jsonb check (jsonb_typeof(voucher_snapshot) = 'object'),
  unique (id, branch_id),
  check (walk_in or customer_id is not null),
  check (
    (method = 'delivery' and shipping_zone_id is not null and preferred_pickup_date is null)
    or (method = 'pickup' and shipping_zone_id is null and shipping_centavos = 0)
  ),
  check (ready_notice_issued_at is null or (ready_at is not null and ready_notice_issued_at >= ready_at))
);
create index orders_by_customer on public.orders (customer_id, placed_at desc);
create index orders_by_branch on public.orders (branch_id, placed_at desc);
create index orders_expiry on public.orders (unpaid_expires_at) where fulfillment = 'placed';

create table public.order_items (
  order_id uuid references public.orders(id),
  variant_id uuid references public.product_variants(id),
  name_snapshot text not null,
  artist_snapshot text,
  sku_snapshot text not null,
  variant_snapshot text not null,
  quantity integer not null check (quantity between 1 and 1000),
  unit_price_centavos bigint not null check (unit_price_centavos between 0 and 1000000000),
  primary key (order_id, variant_id),
  unique (order_id, variant_id, quantity)
);

create table public.inventory_reservations (
  order_id uuid,
  variant_id uuid,
  branch_id uuid not null,
  quantity integer not null check (quantity > 0),
  state public.hold_state not null default 'active',
  changed_at timestamptz not null default now(),
  primary key (order_id, variant_id),
  foreign key (order_id, branch_id) references public.orders(id, branch_id),
  foreign key (order_id, variant_id, quantity) references public.order_items(order_id, variant_id, quantity),
  foreign key (branch_id, variant_id) references public.inventory(branch_id, variant_id)
);
create index reservations_by_inventory on public.inventory_reservations (branch_id, variant_id);

create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null,
  variant_id uuid not null,
  order_id uuid references public.orders(id),
  actor_id uuid references auth.users(id) on delete set null,
  reason text not null check (btrim(reason) <> ''),
  on_hand_delta integer not null,
  reserved_delta integer not null,
  created_at timestamptz not null default now(),
  foreign key (branch_id, variant_id) references public.inventory(branch_id, variant_id),
  check (on_hand_delta <> 0 or reserved_delta <> 0)
);
create index movements_by_inventory on public.inventory_movements (branch_id, variant_id, created_at);

create table public.order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  actor_id uuid references auth.users(id) on delete set null,
  old_fulfillment public.fulfillment_state,
  new_fulfillment public.fulfillment_state,
  old_payment public.payment_state,
  new_payment public.payment_state,
  reason text not null check (btrim(reason) <> ''),
  occurred_at timestamptz not null default now(),
  check (
    (new_fulfillment is not null and new_fulfillment is distinct from old_fulfillment
      and old_payment is null and new_payment is null)
    or
    (new_payment is not null and new_payment is distinct from old_payment
      and old_fulfillment is null and new_fulfillment is null)
  )
);
create index order_events_by_order on public.order_events (order_id, occurred_at);

create table public.shipments (
  order_id uuid primary key references public.orders(id),
  courier text not null,
  tracking_reference text,
  dispatched_at timestamptz not null,
  delivered_at timestamptz check (delivered_at >= dispatched_at)
);

create table public.cancellation_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  requested_by uuid references auth.users(id) on delete set null,
  reason text not null,
  state public.request_state not null default 'pending',
  created_at timestamptz not null default now()
);
create unique index one_pending_cancellation on public.cancellation_requests (order_id) where state = 'pending';

create table public.claims (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  reason text not null,
  state public.request_state not null default 'pending',
  inspected_by uuid references auth.users(id) on delete set null,
  inspected_at timestamptz,
  inspection_result text,
  created_at timestamptz not null default now()
);
create index claims_by_order on public.claims (order_id);

create table public.claim_evidence (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.claims(id),
  object_name text not null unique,
  created_at timestamptz not null default now()
);
create index claim_evidence_by_claim on public.claim_evidence (claim_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  method public.payment_method not null,
  expected_centavos bigint not null check (expected_centavos >= 0),
  created_at timestamptz not null default now()
);
create index payments_by_order on public.payments (order_id);

create table public.payment_proofs (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments(id),
  object_name text not null unique,
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  accepted boolean,
  rejection_reason text,
  check ((reviewed_at is null) = (accepted is null)),
  check (accepted is distinct from false or nullif(btrim(rejection_reason), '') is not null)
);
create unique index one_pending_proof on public.payment_proofs (payment_id) where reviewed_at is null;
create index payment_proofs_by_payment on public.payment_proofs (payment_id);

create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments(id),
  kind text not null check (kind in ('verified', 'cash_settled', 'late_receipt')),
  amount_centavos bigint not null check (amount_centavos >= 0),
  transaction_reference text not null unique check (btrim(transaction_reference) <> ''),
  recorded_by uuid references auth.users(id) on delete set null,
  occurred_at timestamptz not null default now()
);
create unique index one_settlement_per_attempt on public.payment_events (payment_id)
  where kind in ('verified', 'cash_settled');
create index payment_events_by_date on public.payment_events (occurred_at);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  payment_event_id uuid not null references public.payment_events(id),
  amount_centavos bigint not null check (amount_centavos > 0),
  reason text not null,
  state public.request_state not null default 'pending',
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check ((state = 'completed') = (completed_at is not null))
);
create index refunds_by_payment_event on public.refunds (payment_event_id);

create table public.voucher_redemptions (
  order_id uuid primary key references public.orders(id),
  voucher_id uuid not null references public.vouchers(id),
  customer_id uuid references public.customers(id),
  state public.hold_state not null default 'active',
  changed_at timestamptz not null default now()
);
create index voucher_redemptions_limit on public.voucher_redemptions (voucher_id, customer_id)
  where state <> 'released';

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id),
  order_id uuid not null references public.orders(id),
  event_key text not null unique,
  kind text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_by_customer on public.notifications (customer_id, created_at);

create table kph_private.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications(id),
  channel text not null check (channel in ('in_app', 'email')),
  attempts integer not null default 0 check (attempts >= 0),
  available_at timestamptz not null default now(),
  leased_until timestamptz,
  delivered_at timestamptz,
  last_error text,
  unique (notification_id, channel)
);
create index notification_outbox_pending on kph_private.notification_outbox (available_at)
  where delivered_at is null;

create table kph_private.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table kph_private.order_request_keys (
  actor_id uuid not null references auth.users(id),
  request_key uuid not null,
  request_payload jsonb not null,
  order_id uuid unique references public.orders(id),
  primary key (actor_id, request_key)
);

insert into public.branches (id, code, name, delivery_priority) values
  ('351f8dc8-724e-4bc2-9a92-000000000001', 'bacolod', 'Bacolod', 1),
  ('351f8dc8-724e-4bc2-9a92-000000000002', 'talisay', 'Talisay', 2),
  ('351f8dc8-724e-4bc2-9a92-000000000003', 'silay', 'Silay', 3);
insert into public.pickup_locations (branch_id) select id from public.branches;

insert into public.categories (id, slug, name, display_only) values
  ('351f8dc8-724e-4bc2-9a92-000000000011', 'albums', 'Albums', false),
  ('351f8dc8-724e-4bc2-9a92-000000000012', 'lightsticks', 'Lightsticks', false),
  ('351f8dc8-724e-4bc2-9a92-000000000013', 'collectibles', 'Collectibles', false),
  ('351f8dc8-724e-4bc2-9a92-000000000014', 'apparel', 'Apparel', false),
  ('351f8dc8-724e-4bc2-9a92-000000000015', 'pre-orders', 'Pre-orders', true);

insert into public.shipping_rules
  (version, shipping_centavos, free_threshold_centavos, cod_max_centavos, active)
values (1, 18000, 250000, 300000, true);
insert into public.business_settings default values;

-- Apply the deny baseline in the same transaction that creates the tables.
do $$
declare
  relation regclass;
begin
  for relation in
    select c.oid::regclass
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'kph_private')
      and c.relkind = 'r'
      and c.relname = any (array[
        'profiles', 'customers', 'customer_addresses', 'branches', 'work_memberships',
        'staff_branches', 'categories', 'artists', 'suppliers', 'products', 'product_variants',
        'product_images', 'inventory', 'shipping_zones', 'branch_shipping_zones',
        'shipping_rules', 'pickup_locations', 'business_settings', 'vouchers',
        'voucher_categories', 'orders', 'order_items', 'inventory_reservations',
        'inventory_movements', 'order_events', 'shipments', 'cancellation_requests',
        'claims', 'claim_evidence', 'payments', 'payment_proofs', 'payment_events',
        'refunds', 'voucher_redemptions', 'notifications', 'notification_outbox',
        'audit_log', 'order_request_keys'
      ])
  loop
    execute format('alter table %s enable row level security', relation);
    execute format('revoke all on %s from public, anon, authenticated', relation);
  end loop;
end;
$$;

commit;
