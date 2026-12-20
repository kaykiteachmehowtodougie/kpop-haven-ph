-- Full schema for a BLANK Supabase project. Paste into SQL Editor and run once.
-- Generated from supabase/migrations, in order. Then run setup-starter.sql.


-- ===== 20261211000100_commerce_schema.sql =====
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


-- ===== 20261211000200_commerce_read_access.sql =====
-- Phase 5D draft: direct writes remain denied. Verify using role and JWT contexts.
begin;

create function kph_private.is_verified()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
  );
$$;

create function kph_private.is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select kph_private.is_verified() and exists (
    select from public.work_memberships m
    where m.user_id = auth.uid() and m.active and m.role = 'admin'
  );
$$;

create function kph_private.can_operate_branch(branch uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select kph_private.is_admin() or (kph_private.is_verified() and exists (
    select from public.work_memberships m
    join public.staff_branches b on b.user_id = m.user_id
    join public.branches location on location.id = b.branch_id
    where m.user_id = auth.uid() and m.active and m.role = 'staff'
      and b.branch_id = branch and location.active
  ));
$$;

create function kph_private.owns_customer(customer uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select kph_private.is_verified() and exists (
    select from public.customers c
    where c.id = customer and c.auth_user_id = auth.uid() and c.archived_at is null
  );
$$;

create function kph_private.owns_order(order_key uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.orders o where o.id = order_key
      and not o.walk_in and kph_private.owns_customer(o.customer_id)
  );
$$;

revoke execute on all functions in schema kph_private from public, anon, authenticated;
grant execute on function kph_private.is_verified(), kph_private.is_admin(),
  kph_private.can_operate_branch(uuid), kph_private.owns_customer(uuid),
  kph_private.owns_order(uuid) to authenticated;
-- Private schema is absent from the PostgREST exposed schemas and is not granted USAGE.
-- Policies and definer functions resolve their helper calls by object ID or as owner.

grant select on public.profiles, public.customers, public.customer_addresses, public.branches,
  public.work_memberships, public.staff_branches, public.categories, public.artists, public.suppliers,
  public.products, public.product_variants, public.product_images, public.inventory,
  public.orders, public.order_items, public.shipments, public.cancellation_requests, public.claims,
  public.claim_evidence, public.payment_proofs, public.order_events, public.payments, public.payment_events,
  public.refunds, public.vouchers, public.voucher_categories, public.voucher_redemptions,
  public.inventory_movements, public.inventory_reservations, public.notifications to authenticated;

create policy profile_read on public.profiles for select to authenticated
  using ((id = (select auth.uid()) and (select kph_private.is_verified())) or (select kph_private.is_admin()));
create policy customer_read on public.customers for select to authenticated
  using ((select kph_private.is_admin()) or kph_private.owns_customer(id));
create policy address_read on public.customer_addresses for select to authenticated
  using ((select kph_private.is_admin()) or kph_private.owns_customer(customer_id));
create policy branch_read on public.branches for select to authenticated
  using (kph_private.can_operate_branch(id));
create policy membership_read on public.work_memberships for select to authenticated
  using ((select kph_private.is_admin()));
create policy staff_branch_read on public.staff_branches for select to authenticated
  using ((select kph_private.is_admin()));

create policy catalog_admin_categories on public.categories for select to authenticated
  using ((select kph_private.is_admin()));
create policy catalog_admin_artists on public.artists for select to authenticated
  using ((select kph_private.is_admin()));
create policy catalog_admin_suppliers on public.suppliers for select to authenticated
  using ((select kph_private.is_admin()));
create policy catalog_admin_products on public.products for select to authenticated
  using ((select kph_private.is_admin()));
create policy catalog_admin_variants on public.product_variants for select to authenticated
  using ((select kph_private.is_admin()));
create policy catalog_admin_images on public.product_images for select to authenticated
  using ((select kph_private.is_admin()));

create policy inventory_branch_read on public.inventory for select to authenticated
  using (kph_private.can_operate_branch(branch_id));
create policy inventory_movements_admin on public.inventory_movements for select to authenticated
  using ((select kph_private.is_admin()));
create policy inventory_holds_admin on public.inventory_reservations for select to authenticated
  using ((select kph_private.is_admin()));
create policy order_read on public.orders for select to authenticated
  using ((select kph_private.is_admin()) or kph_private.owns_order(id));
create policy items_read on public.order_items for select to authenticated
  using ((select kph_private.is_admin()) or kph_private.owns_order(order_id));
create policy shipments_read on public.shipments for select to authenticated
  using ((select kph_private.is_admin()) or kph_private.owns_order(order_id));
create policy history_admin on public.order_events for select to authenticated
  using ((select kph_private.is_admin()));
create policy cancellation_read on public.cancellation_requests for select to authenticated
  using ((select kph_private.is_admin()) or kph_private.owns_order(order_id));
create policy claim_read on public.claims for select to authenticated
  using ((select kph_private.is_admin()) or kph_private.owns_order(order_id));
create policy claim_evidence_read on public.claim_evidence for select to authenticated
  using ((select kph_private.is_admin()) or exists (
    select from public.claims c where c.id = claim_id and kph_private.owns_order(c.order_id)
  ));
create policy payments_read on public.payments for select to authenticated
  using ((select kph_private.is_admin()) or kph_private.owns_order(order_id));
create policy proof_read on public.payment_proofs for select to authenticated
  using ((select kph_private.is_admin()) or exists (
    select from public.payments p where p.id = payment_id and kph_private.owns_order(p.order_id)
  ));
create policy payment_events_admin on public.payment_events for select to authenticated
  using ((select kph_private.is_admin()));
create policy refunds_admin on public.refunds for select to authenticated
  using ((select kph_private.is_admin()));
create policy vouchers_admin on public.vouchers for select to authenticated
  using ((select kph_private.is_admin()));
create policy voucher_categories_admin on public.voucher_categories for select to authenticated
  using ((select kph_private.is_admin()));
create policy voucher_redemptions_admin on public.voucher_redemptions for select to authenticated
  using ((select kph_private.is_admin()));
create policy notifications_read on public.notifications for select to authenticated
  using (kph_private.owns_customer(customer_id) and kph_private.owns_order(order_id));

create function public.read_catalog()
returns table (
  product_id uuid, slug text, name text, category text, artist text, description text,
  badge text, featured boolean, display_only boolean, variant_id uuid, label text,
  price_centavos bigint, compare_at_centavos bigint, is_default boolean,
  in_stock boolean, images jsonb
)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.slug, p.name, c.slug, a.name, p.description, p.badge, p.featured,
    c.display_only, v.id, v.label, v.price_centavos, v.compare_at_centavos, v.is_default,
    not c.display_only and exists (
      select from public.inventory i
      join public.branches b on b.id = i.branch_id
      where i.variant_id = v.id and i.available > 0 and b.active
    ),
    coalesce((
      select jsonb_agg(jsonb_build_object('path', m.asset_path, 'alt', m.alt) order by m.sort_order, m.id)
      from public.product_images m
      where m.product_id = p.id and (m.variant_id is null or m.variant_id = v.id)
    ), '[]'::jsonb)
  from public.products p
  join public.categories c on c.id = p.category_id
  join public.product_variants v on v.product_id = p.id and (v.sellable or c.display_only)
  left join public.artists a on a.id = p.artist_id
  where p.published and p.archived_at is null;
$$;

create function public.read_branch_orders(
  branch uuid, page_size integer default 50,
  before_date timestamptz default null, before_id uuid default null
)
returns table (
  id uuid, reference text, method public.fulfillment_method, fulfillment public.fulfillment_state,
  payment public.payment_state, placed_at timestamptz, total_centavos bigint,
  contact_snapshot jsonb, destination_snapshot jsonb
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not coalesce(kph_private.can_operate_branch(branch), false) then
    raise exception 'Branch access denied' using errcode = '42501';
  end if;

  if (before_date is null) <> (before_id is null) then
    raise exception 'Both cursor fields are required' using errcode = '22023';
  end if;

  return query
    select o.id, o.reference, o.method, o.fulfillment, o.payment, o.placed_at, o.total_centavos,
      o.contact_snapshot, o.destination_snapshot
    from public.orders o
    where o.branch_id = branch and (before_date is null or (o.placed_at, o.id) < (before_date, before_id))
    order by o.placed_at desc, o.id desc
    limit greatest(1, least(coalesce(page_size, 50), 100));
end;
$$;

revoke execute on function public.read_catalog() from public, anon, authenticated;
grant execute on function public.read_catalog() to anon, authenticated;
revoke execute on function public.read_branch_orders(uuid, integer, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.read_branch_orders(uuid, integer, timestamptz, uuid) to authenticated;

insert into storage.buckets (id, name, public) values
  ('payment-proofs', 'payment-proofs', false),
  ('claim-evidence', 'claim-evidence', false);

-- Clients cannot upload directly. A future authorized upload operation must bind the
-- object name to the customer's order, validate the file and register its metadata.
create policy registered_payment_proof_download on storage.objects for select to authenticated
  using (bucket_id = 'payment-proofs' and exists (
    select from public.payment_proofs proof where proof.object_name = objects.name
  ));
create policy registered_claim_evidence_download on storage.objects for select to authenticated
  using (bucket_id = 'claim-evidence' and exists (
    select from public.claim_evidence evidence where evidence.object_name = objects.name
  ));

commit;


-- ===== 20261211000300_inventory_adjustment.sql =====
-- Phase 5E starting point: branch-scoped adjustments with retry-safe movements.
begin;

alter table public.inventory_movements
  add column operation_key uuid,
  add constraint inventory_movement_operation unique (actor_id, operation_key);

create function public.adjust_inventory(
  p_branch_id uuid, p_variant_id uuid, p_delta integer, p_reason text, p_operation_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  movement public.inventory_movements%rowtype;
  reason_text text := btrim(p_reason);
begin
  if caller is null or not coalesce(kph_private.can_operate_branch(p_branch_id), false) then
    raise exception 'Branch access denied' using errcode = '42501';
  end if;
  if p_variant_id is null or p_delta is null or p_delta = 0
     or nullif(reason_text, '') is null or p_operation_key is null then
    raise exception 'Variant, nonzero delta, reason and operation key are required' using errcode = '22023';
  end if;

  -- The unique operation key serializes retries before any quantity changes.
  insert into public.inventory_movements (
    branch_id, variant_id, actor_id, reason, on_hand_delta, reserved_delta, operation_key
  )
  values (p_branch_id, p_variant_id, caller, reason_text, p_delta, 0, p_operation_key)
  on conflict (actor_id, operation_key) do nothing
  returning * into movement;

  if not found then
    select * into strict movement
    from public.inventory_movements m
    where m.actor_id = caller and m.operation_key = p_operation_key;

    if (movement.branch_id, movement.variant_id, movement.on_hand_delta, movement.reason)
       is distinct from (p_branch_id, p_variant_id, p_delta, reason_text) then
      raise exception 'Operation key was used for a different adjustment' using errcode = '22023';
    end if;
    return movement.id;
  end if;

  update public.inventory
  set on_hand = (on_hand::bigint + p_delta)::integer
  where branch_id = p_branch_id and variant_id = p_variant_id
    and on_hand::bigint + p_delta between reserved and 2147483647;
  if not found then
    raise exception 'Adjustment exceeds inventory limits' using errcode = '23514';
  end if;

  insert into kph_private.audit_log (actor_id, action, target_id)
  values (caller, 'inventory_adjusted', movement.id);

  return movement.id;
end;
$$;

revoke execute on function public.adjust_inventory(uuid, uuid, integer, text, uuid)
  from public, anon, authenticated;
grant execute on function public.adjust_inventory(uuid, uuid, integer, text, uuid)
  to authenticated;

commit;


-- ===== 20261211000400_order_placement.sql =====
begin;

create function kph_private.notify_order(
  p_order uuid, p_event uuid, p_kind text
) returns void
language sql set search_path = ''
as $$
  with inserted as (
    insert into public.notifications (customer_id, order_id, event_key, kind)
    select o.customer_id, o.id, p_event::text, p_kind
    from public.orders o
    where o.id = p_order and o.customer_id is not null and not o.walk_in
    on conflict (event_key) do nothing
    returning id
  )
  insert into kph_private.notification_outbox (notification_id, channel)
  select i.id, c.channel from inserted i
  cross join (values ('in_app'), ('email')) c(channel);
$$;

create function kph_private.record_order_event(
  p_order uuid, p_old_f public.fulfillment_state, p_new_f public.fulfillment_state,
  p_old_p public.payment_state, p_new_p public.payment_state, p_reason text, p_kind text
) returns void
language plpgsql set search_path = ''
as $$
declare
  event_id uuid;
begin
  insert into public.order_events (
    order_id, actor_id, old_fulfillment, new_fulfillment, old_payment, new_payment, reason
  ) values (p_order, auth.uid(), p_old_f, p_new_f, p_old_p, p_new_p, p_reason)
  returning id into event_id;
  insert into kph_private.audit_log(actor_id, action, target_id, details)
  values (auth.uid(), p_kind, p_order, jsonb_build_object('event_id', event_id));
  perform kph_private.notify_order(p_order, event_id, p_kind);
end;
$$;

create function public.place_order(
  p_key uuid,
  p_lines jsonb,
  p_method public.fulfillment_method,
  p_payment public.payment_method,
  p_contact jsonb,
  p_destination jsonb default null,
  p_zone uuid default null,
  p_branch uuid default null,
  p_pickup_date date default null,
  p_voucher text default null,
  p_walk_in boolean default false
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  customer_key uuid;
  payload jsonb;
  prior kph_private.order_request_keys%rowtype;
  cart jsonb;
  branch_key uuid;
  candidates uuid[];
  zone public.shipping_zones%rowtype;
  rules public.shipping_rules%rowtype;
  voucher public.vouchers%rowtype;
  voucher_code text := nullif(upper(btrim(p_voucher)), '');
  qualifying bigint;
  subtotal bigint;
  discount bigint := 0;
  shipping bigint := 0;
  order_key uuid;
  item_count integer;
  expires_at timestamptz;
  destination jsonb;
begin
  if caller is null or not kph_private.is_verified() then
    raise exception 'Verified sign-in required' using errcode = '42501';
  end if;
  if p_key is null or p_method is null or p_payment is null or p_walk_in is null
    or jsonb_typeof(p_lines) is distinct from 'array'
    or jsonb_typeof(p_contact) is distinct from 'object'
    or nullif(btrim(p_contact->>'name'), '') is null then
    raise exception 'Order details are incomplete' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception 'Order must have between 1 and 100 lines' using errcode = '22023';
  end if;
  if exists (
    select from jsonb_array_elements(p_lines) as l(line)
    where case when jsonb_typeof(l.line) <> 'object' then true
      else l.line - 'variant_id' - 'quantity' <> '{}'::jsonb
        or jsonb_typeof(l.line->'quantity') is distinct from 'number'
        or coalesce(l.line->>'quantity', '') !~ '^[1-9][0-9]{0,3}$'
        or jsonb_typeof(l.line->'variant_id') is distinct from 'string'
    end
  ) then
    raise exception 'Each line requires only a variant ID and integer quantity' using errcode = '22023';
  end if;
  if p_walk_in then
    if p_branch is null or not kph_private.can_operate_branch(p_branch) then
      raise exception 'Walk-in orders require an assigned branch' using errcode = '42501';
    end if;
  else
    select c.id into customer_key from public.customers c
    where c.auth_user_id = caller and c.archived_at is null;
    if not found then raise exception 'Linked customer required' using errcode = '42501'; end if;
  end if;

  payload := jsonb_build_array(
    p_lines, p_method, p_payment, p_contact, p_destination, p_zone, p_branch,
    p_pickup_date, voucher_code, p_walk_in
  );
  insert into kph_private.order_request_keys(actor_id, request_key, request_payload)
  values (caller, p_key, payload)
  on conflict (actor_id, request_key) do nothing;
  select * into strict prior from kph_private.order_request_keys k
  where k.actor_id = caller and k.request_key = p_key for update;
  if prior.request_payload <> payload then
    raise exception 'Order request key was used with different details' using errcode = '22023';
  end if;
  if prior.order_id is not null then return prior.order_id; end if;

  select jsonb_agg(to_jsonb(grouped) order by grouped.variant_id), count(*)
  into cart, item_count
  from (
    select l.variant_id, sum(l.quantity)::integer as quantity
    from jsonb_to_recordset(p_lines) as l(variant_id uuid, quantity integer)
    group by l.variant_id
  ) grouped;
  if exists (select from jsonb_to_recordset(cart) as l(variant_id uuid, quantity integer)
             where l.quantity not between 1 and 1000) then
    raise exception 'Variant quantity exceeds the order limit' using errcode = '22023';
  end if;

  -- Block concurrent edits to the exact pricing, catalog and policy rows read by checkout.
  perform v.id from jsonb_to_recordset(cart) as l(variant_id uuid, quantity integer)
  join public.product_variants v on v.id = l.variant_id
  join public.products p on p.id = v.product_id
  join public.categories c on c.id = p.category_id
  order by v.id for share of v, p, c;

  select jsonb_agg(to_jsonb(available) order by available.variant_id),
         sum(available.quantity * available.price_centavos), count(*)
  into cart, subtotal, item_count
  from (
    select v.id as variant_id, l.quantity, v.price_centavos, v.sku, v.label,
           p.name, p.category_id, a.name as artist
    from jsonb_to_recordset(cart) as l(variant_id uuid, quantity integer)
    left join public.product_variants v on v.id = l.variant_id and v.sellable
    left join public.products p on p.id = v.product_id and p.published and p.archived_at is null
    left join public.categories c on c.id = p.category_id and not c.display_only
    left join public.artists a on a.id = p.artist_id
    order by v.id
  ) available;
  if item_count = 0 or exists (
    select from jsonb_array_elements(cart) l where l->>'variant_id' is null or l->>'category_id' is null
  ) then
    raise exception 'A variant is unavailable' using errcode = '22023';
  end if;
  -- The category eligibility join above must reject display-only categories even with a sellable variant.
  if exists (select from jsonb_to_recordset(cart) as l(category_id uuid)
             join public.categories c on c.id = l.category_id where c.display_only) then
    raise exception 'A variant is unavailable' using errcode = '22023';
  end if;

  select * into strict rules from public.shipping_rules where active for share;
  if p_method = 'delivery' then
    if p_pickup_date is not null or (not p_walk_in and p_branch is not null)
      or jsonb_typeof(p_destination) is distinct from 'object'
      or p_payment = 'cash_pickup' then
      raise exception 'Invalid delivery or payment details' using errcode = '22023';
    end if;
    select * into zone from public.shipping_zones z where z.id = p_zone and z.enabled for share;
    if not found or (p_payment = 'cod' and (not zone.cod_enabled or subtotal > rules.cod_max_centavos)) then
      raise exception 'Delivery or payment method unavailable for this order' using errcode = '22023';
    end if;
    select array_agg(b.id order by b.delivery_priority) into candidates
    from (
      select br.id, br.delivery_priority
      from public.branches br join public.branch_shipping_zones bz on bz.branch_id = br.id
      where br.active and bz.zone_id = zone.id and (not p_walk_in or br.id = p_branch)
      order by br.id for share of br, bz
    ) b;
    destination := p_destination || jsonb_build_object('zone', zone.name);
  else
    if p_zone is not null or p_destination is not null or p_payment = 'cod' then
      raise exception 'Invalid pickup or payment details' using errcode = '22023';
    end if;
    select jsonb_build_object('branch', b.name, 'address', l.address, 'hours', l.hours)
    into destination
    from public.branches b join public.pickup_locations l on l.branch_id = b.id
    where b.id = p_branch and b.active and l.enabled and (p_payment <> 'cash_pickup' or l.cash_enabled)
    for share of b, l;
    if not found then raise exception 'Pickup or payment method unavailable' using errcode = '22023'; end if;
    candidates := array[p_branch];
  end if;

  if voucher_code is not null then
    select * into voucher from public.vouchers v where v.code = voucher_code for update;
    if not found or not voucher.enabled or statement_timestamp() < voucher.starts_at
       or statement_timestamp() >= voucher.expires_at then
      raise exception 'Voucher is unavailable' using errcode = '22023';
    end if;
    select coalesce(sum(l.quantity * l.price_centavos), 0) into qualifying
    from jsonb_to_recordset(cart) as l(category_id uuid, quantity integer, price_centavos bigint)
    where not exists (select from public.voucher_categories vc where vc.voucher_id = voucher.id)
       or exists (select from public.voucher_categories vc where vc.voucher_id = voucher.id and vc.category_id = l.category_id);
    if qualifying = 0 or qualifying < voucher.minimum_centavos
      or (voucher.kind = 'free_shipping' and p_method <> 'delivery')
      or (voucher.maximum_uses is not null and voucher.maximum_uses <= (
        select count(*) from public.voucher_redemptions r where r.voucher_id = voucher.id and r.state <> 'released'
      ))
      or (voucher.per_customer_uses is not null and (customer_key is null or voucher.per_customer_uses <= (
        select count(*) from public.voucher_redemptions r
        where r.voucher_id = voucher.id and r.customer_id = customer_key and r.state <> 'released'
      ))) then
      raise exception 'Order does not qualify for this voucher' using errcode = '22023';
    end if;
    discount := case voucher.kind
      when 'percentage' then ((qualifying * voucher.amount + 5000) / 10000)
      when 'fixed' then least(qualifying, voucher.amount)
      else 0
    end;
  end if;

  if p_method = 'delivery' and subtotal - discount < rules.free_threshold_centavos
    and voucher.kind is distinct from 'free_shipping' then
    shipping := rules.shipping_centavos;
  end if;

  -- All contenders lock candidate rows in the same global order, then check fresh availability.
  perform i.branch_id from public.inventory i
  join jsonb_to_recordset(cart) as l(variant_id uuid) on l.variant_id = i.variant_id
  where i.branch_id = any(candidates)
  order by i.branch_id, i.variant_id for no key update of i;
  select c.branch into branch_key
  from unnest(candidates) with ordinality c(branch, priority)
  where not exists (
    select from jsonb_to_recordset(cart) as l(variant_id uuid, quantity integer)
    left join public.inventory i on i.branch_id = c.branch and i.variant_id = l.variant_id
    where i.available is null or i.available < l.quantity
  )
  order by c.priority limit 1;
  if branch_key is null then
    raise exception 'No eligible branch can fulfill the entire order' using errcode = 'P0001';
  end if;
  if p_payment in ('gcash', 'maya', 'bank_transfer') then
    select statement_timestamp() + electronic_expiry into strict expires_at from public.business_settings;
  end if;

  insert into public.orders (
    customer_id, branch_id, placed_by, walk_in, method, contact_snapshot, destination_snapshot,
    shipping_zone_id, shipping_rule_version, preferred_pickup_date, unpaid_expires_at,
    subtotal_centavos, discount_centavos, shipping_centavos, voucher_snapshot
  ) values (
    customer_key, branch_key, caller, p_walk_in, p_method, p_contact, destination,
    p_zone, rules.version, p_pickup_date, expires_at, subtotal, discount, shipping,
    case when voucher.id is not null then jsonb_build_object(
      'code', voucher.code, 'kind', voucher.kind, 'amount', voucher.amount, 'discount_centavos', discount
    ) end
  ) returning id into order_key;
  insert into public.order_items (
    order_id, variant_id, name_snapshot, artist_snapshot, sku_snapshot, variant_snapshot, quantity, unit_price_centavos
  )
  select order_key, l.variant_id, l.name, l.artist, l.sku, l.label, l.quantity, l.price_centavos
  from jsonb_to_recordset(cart) as l(
    variant_id uuid, name text, artist text, sku text, label text, quantity integer, price_centavos bigint
  );

  update public.inventory i set reserved = i.reserved + l.quantity from public.order_items l
  where l.order_id = order_key and i.branch_id = branch_key and i.variant_id = l.variant_id;
  insert into public.inventory_reservations(order_id, branch_id, variant_id, quantity)
  select order_key, branch_key, l.variant_id, l.quantity from public.order_items l where l.order_id = order_key;
  insert into public.inventory_movements(branch_id, variant_id, order_id, actor_id, reason, on_hand_delta, reserved_delta)
  select branch_key, l.variant_id, order_key, caller, 'Order placed', 0, l.quantity
  from public.order_items l where l.order_id = order_key;
  if voucher.id is not null then
    insert into public.voucher_redemptions(order_id, voucher_id, customer_id) values (order_key, voucher.id, customer_key);
  end if;
  insert into public.payments(order_id, method, expected_centavos)
  values (order_key, p_payment, subtotal - discount + shipping);

  perform kph_private.record_order_event(order_key, null, 'placed', null, null, 'Order placed', 'order_placed');
  insert into public.order_events(order_id, actor_id, new_payment, reason)
  values (order_key, caller, 'unpaid', 'Initial payment state');
  update kph_private.order_request_keys k set order_id = order_key
  where k.actor_id = caller and k.request_key = p_key;
  return order_key;
end;
$$;

revoke execute on function public.place_order(uuid,jsonb,public.fulfillment_method,public.payment_method,jsonb,jsonb,uuid,uuid,date,text,boolean)
  from public, anon, authenticated;
grant execute on function public.place_order(uuid,jsonb,public.fulfillment_method,public.payment_method,jsonb,jsonb,uuid,uuid,date,text,boolean)
  to authenticated;
revoke execute on function kph_private.notify_order(uuid,uuid,text),
  kph_private.record_order_event(uuid,public.fulfillment_state,public.fulfillment_state,public.payment_state,public.payment_state,text,text)
  from public, anon, authenticated;

commit;


-- ===== 20261211000500_order_lifecycle.sql =====
begin;

create function kph_private.change_payment(
  p_order public.orders, p_next public.payment_state, p_reason text, p_kind text
) returns void
language plpgsql set search_path = ''
as $$
begin
  if p_order.payment = p_next then return; end if;
  update public.orders set payment = p_next where id = p_order.id;
  perform kph_private.record_order_event(p_order.id, null, null, p_order.payment, p_next, p_reason, p_kind);
end;
$$;

create function kph_private.close_reservations(
  p_order uuid, p_state public.hold_state, p_reason text
) returns void
language plpgsql set search_path = ''
as $$
declare
  hold public.inventory_reservations%rowtype;
  removal integer;
begin
  if p_state not in ('released', 'consumed') then raise exception 'Invalid reservation effect'; end if;

  -- Match checkout's voucher-before-inventory lock order. Locking the voucher makes
  -- redemption counts consistent with placement even when expiry races a new checkout.
  perform v.id from public.vouchers v
  join public.voucher_redemptions r on r.voucher_id = v.id
  where r.order_id = p_order and r.state = 'active' for update of v;

  for hold in
    select * from public.inventory_reservations r
    where r.order_id = p_order and r.state = 'active'
    order by r.branch_id, r.variant_id for update
  loop
    removal := case when p_state = 'consumed' then hold.quantity else 0 end;
    update public.inventory i set on_hand = i.on_hand - removal, reserved = i.reserved - hold.quantity
    where i.variant_id = hold.variant_id and i.branch_id = hold.branch_id;
    update public.inventory_reservations
    set state = p_state, changed_at = clock_timestamp()
    where order_id = p_order and variant_id = hold.variant_id;
    insert into public.inventory_movements(
      branch_id, variant_id, order_id, actor_id, reason, on_hand_delta, reserved_delta
    ) values (hold.branch_id, hold.variant_id, p_order, auth.uid(), p_reason, -removal, -hold.quantity);
  end loop;

  update public.voucher_redemptions set state = p_state, changed_at = clock_timestamp()
  where order_id = p_order and state = 'active';
end;
$$;

create function public.transition_fulfillment(
  p_order uuid, p_next public.fulfillment_state, p_reason text,
  p_courier text default null, p_tracking text default null
) returns public.fulfillment_state
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  method public.payment_method;
  event_kind text;
begin
  select * into target from public.orders o where o.id = p_order for update;
  if not found or not kph_private.can_operate_branch(target.branch_id) then
    raise exception 'Order access denied' using errcode = '42501';
  end if;
  if p_next is null or nullif(btrim(p_reason), '') is null then
    raise exception 'Transition and reason are required' using errcode = '22023';
  end if;
  if target.fulfillment = p_next then return p_next; end if;

  select p.method into strict method from public.payments p where p.order_id = p_order;
  case
    when target.fulfillment = 'placed' and p_next = 'processing' then
      if method in ('gcash', 'maya', 'bank_transfer') and target.payment <> 'paid' then
        raise exception 'Electronic payment must be verified first' using errcode = '22023';
      end if;
    when target.fulfillment = 'processing' and p_next = 'packed' then null;
    when target.fulfillment = 'packed' and p_next = 'shipped' and target.method = 'delivery' then
      if nullif(btrim(p_courier), '') is null then
        raise exception 'A courier is required for dispatch' using errcode = '22023';
      end if;
      insert into public.shipments(order_id, courier, tracking_reference, dispatched_at)
      values (p_order, btrim(p_courier), nullif(btrim(p_tracking), ''), clock_timestamp());
      perform kph_private.close_reservations(p_order, 'consumed', p_reason);
    when target.fulfillment = 'packed' and p_next = 'ready_for_pickup' and target.method = 'pickup' then
      update public.orders set ready_at = clock_timestamp() where id = p_order;
    when target.fulfillment in ('shipped', 'ready_for_pickup') and p_next = 'completed' then
      if target.payment <> 'paid' then
        raise exception 'Payment must be settled before completion' using errcode = '22023';
      end if;
      if target.method = 'pickup' then
        perform kph_private.close_reservations(p_order, 'consumed', p_reason);
      else
        update public.shipments set delivered_at = clock_timestamp() where order_id = p_order;
      end if;
    else
      raise exception 'Fulfillment transition not permitted' using errcode = '22023';
  end case;
  event_kind := case p_next when 'ready_for_pickup' then 'order_ready_for_pickup' else 'order_' || p_next::text end;
  update public.orders set fulfillment = p_next where id = p_order;
  perform kph_private.record_order_event(p_order, target.fulfillment, p_next, null, null, p_reason, event_kind);
  return p_next;
end;
$$;

create function kph_private.cancel_order_locked(p_order public.orders, p_reason text) returns void
language plpgsql set search_path = ''
as $$
begin
  perform kph_private.close_reservations(p_order.id, 'released', p_reason);
  update public.orders set fulfillment = 'cancelled' where id = p_order.id;
  perform kph_private.record_order_event(p_order.id, p_order.fulfillment, 'cancelled', null, null, p_reason, 'order_cancelled');
end;
$$;

create function public.request_cancellation(p_order uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  request_id uuid;
begin
  select * into target from public.orders o where o.id = p_order for update;
  if not found or not (kph_private.owns_order(p_order) or kph_private.can_operate_branch(target.branch_id)) then
    raise exception 'Order access denied' using errcode = '42501';
  end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'Reason is required' using errcode = '22023'; end if;
  if target.fulfillment in ('shipped', 'completed', 'cancelled') then
    raise exception 'Cancellation request is unavailable' using errcode = '22023';
  end if;

  insert into public.cancellation_requests(order_id, requested_by, reason)
  values (p_order, auth.uid(), p_reason)
  on conflict (order_id) where state = 'pending' do nothing returning id into request_id;
  if request_id is null then
    select id into strict request_id from public.cancellation_requests where order_id = p_order and state = 'pending';
  end if;
  return request_id;
end;
$$;

create function public.cancel_unpaid_order(p_order uuid, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
begin
  select * into target from public.orders o where o.id = p_order for update;
  if not found or not kph_private.owns_order(p_order) then
    raise exception 'Order access denied' using errcode = '42501';
  end if;
  if target.fulfillment = 'cancelled' then return; end if;
  if target.payment <> 'unpaid' or target.fulfillment <> 'placed' or nullif(btrim(p_reason), '') is null then
    raise exception 'Self-service cancellation is unavailable' using errcode = '22023';
  end if;
  perform kph_private.cancel_order_locked(target, p_reason);
  update public.cancellation_requests set state = 'completed' where order_id = p_order and state = 'pending';
end;
$$;

create function public.review_cancellation(p_request uuid, p_approve boolean, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  request public.cancellation_requests%rowtype;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_approve is null or nullif(btrim(p_reason), '') is null then
    raise exception 'Decision and reason are required' using errcode = '22023';
  end if;
  select o.* into target from public.orders o join public.cancellation_requests r on r.order_id = o.id
  where r.id = p_request for update of o;
  if not found then raise exception 'Unknown cancellation request' using errcode = '22023'; end if;
  select * into strict request from public.cancellation_requests where id = p_request for update;
  if request.state <> 'pending' then return; end if;

  if p_approve then
    if target.fulfillment in ('shipped', 'completed', 'cancelled') or target.payment = 'awaiting_verification' then
      raise exception 'Order is not ready for cancellation' using errcode = '22023';
    end if;
    perform kph_private.cancel_order_locked(target, p_reason);
  end if;
  update public.cancellation_requests
  set state = case when p_approve then 'approved'::public.request_state else 'declined'::public.request_state end
  where id = p_request;
  insert into kph_private.audit_log(actor_id, action, target_id, details)
  values (auth.uid(), 'review_cancellation', p_request, jsonb_build_object('approved', p_approve, 'reason', p_reason));
end;
$$;

create function public.expire_unpaid_orders(p_limit integer default 1) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  expired integer := 0;
begin
  -- One order per transaction avoids retaining locks across unrelated vouchers and branches.
  if p_limit is distinct from 1 then raise exception 'Run one expiry per transaction' using errcode = '22023'; end if;
  for target in
    select o.* from public.orders o
    where o.fulfillment = 'placed' and o.payment in ('unpaid', 'failed') and o.unpaid_expires_at <= now()
      and exists (select from public.payments p where p.order_id = o.id and p.method in ('gcash', 'maya', 'bank_transfer'))
    order by o.unpaid_expires_at, o.id limit 1 for update of o skip locked
  loop
    perform kph_private.cancel_order_locked(target, 'Electronic proof deadline expired');
    update public.cancellation_requests set state = 'completed' where order_id = target.id and state = 'pending';
    expired := expired + 1;
  end loop;
  return expired;
end;
$$;

revoke execute on function kph_private.change_payment(public.orders,public.payment_state,text,text),
  kph_private.close_reservations(uuid,public.hold_state,text), kph_private.cancel_order_locked(public.orders,text)
  from public, anon, authenticated;
revoke execute on function public.transition_fulfillment(uuid,public.fulfillment_state,text,text,text),
  public.request_cancellation(uuid,text), public.cancel_unpaid_order(uuid,text), public.review_cancellation(uuid,boolean,text),
  public.expire_unpaid_orders(integer) from public, anon, authenticated;
grant execute on function public.transition_fulfillment(uuid,public.fulfillment_state,text,text,text),
  public.request_cancellation(uuid,text), public.cancel_unpaid_order(uuid,text), public.review_cancellation(uuid,boolean,text)
  to authenticated;
grant execute on function public.expire_unpaid_orders(integer) to service_role;

commit;


-- ===== 20261211000600_payments_and_claims.sql =====
begin;

-- Phase 5 accepts manual proof plus authorized reconciliation, with one payment method per order.
alter table public.payments add constraint one_payment_per_order unique(order_id);

update storage.buckets
set file_size_limit = 5242880, allowed_mime_types = array['application/pdf','image/jpeg','image/png']
where id in ('payment-proofs', 'claim-evidence');

create function kph_private.can_upload_private_file(p_bucket text, p_name text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select split_part(p_name, '/', 1) = auth.uid()::text
     and array_length(string_to_array(p_name, '/'), 1) = 3
     and split_part(p_name, '/', 3) ~ '^[A-Za-z0-9_-]{1,90}\.(pdf|jpg|jpeg|png)$'
     and case p_bucket
       when 'payment-proofs' then exists (
         select from public.orders o join public.payments p on p.order_id = o.id
         where o.id::text = split_part(p_name, '/', 2) and kph_private.owns_order(o.id)
           and o.fulfillment = 'placed' and o.payment in ('unpaid', 'failed')
           and o.unpaid_expires_at > now() and p.method in ('gcash','maya','bank_transfer')
       )
       when 'claim-evidence' then exists (
         select from public.claims c where c.id::text = split_part(p_name, '/', 2)
           and c.state = 'pending' and kph_private.owns_order(c.order_id)
       )
       else false
     end;
$$;
revoke execute on function kph_private.can_upload_private_file(text,text) from public, anon, authenticated;
grant execute on function kph_private.can_upload_private_file(text,text) to authenticated;

create policy upload_owned_private_file on storage.objects for insert to authenticated
with check (bucket_id in ('payment-proofs', 'claim-evidence')
  and kph_private.can_upload_private_file(bucket_id, name));

create function public.submit_payment_proof(p_order uuid, p_object text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  payment_id uuid;
  proof_id uuid;
begin
  select * into target from public.orders o where o.id = p_order for update;
  if not found or not kph_private.owns_order(p_order) then
    raise exception 'Order access denied' using errcode = '42501';
  end if;
  select p.id into strict payment_id from public.payments p where p.order_id = p_order;
  select pp.id into proof_id from public.payment_proofs pp where pp.object_name = p_object and pp.payment_id = payment_id;
  if found then return proof_id; end if;
  if split_part(p_object, '/', 2) is distinct from p_order::text
    or not coalesce(kph_private.can_upload_private_file('payment-proofs', p_object), false)
    or not exists (
      select from storage.objects so where so.bucket_id = 'payment-proofs' and so.name = p_object
      and so.owner_id = auth.uid()::text and so.metadata->>'mimetype' in ('application/pdf','image/jpeg','image/png')
      and so.metadata->>'size' ~ '^[0-9]{1,7}$' and (so.metadata->>'size')::integer between 1 and 5242880
    ) then
    raise exception 'Use an uploaded proof for this payable order' using errcode = '22023';
  end if;
  insert into public.payment_proofs(payment_id, object_name) values (payment_id, p_object) returning id into proof_id;
  perform kph_private.change_payment(target, 'awaiting_verification', 'Private proof submitted', 'proof_submitted');
  return proof_id;
end;
$$;

create function public.review_payment_proof(
  p_proof uuid, p_accept boolean, p_reason text, p_received bigint default null, p_reference text default null
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  proof public.payment_proofs%rowtype;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_accept is null or nullif(btrim(p_reason), '') is null then raise exception 'Decision and reason required' using errcode = '22023'; end if;

  select o.* into target from public.orders o
  join public.payments p on p.order_id = o.id
  join public.payment_proofs pp on pp.payment_id = p.id
  where pp.id = p_proof and p.method in ('gcash','maya','bank_transfer') for update of o;
  if not found then raise exception 'Unknown electronic proof' using errcode = '22023'; end if;
  select * into strict proof from public.payment_proofs where id = p_proof for update;
  if proof.accepted = p_accept then return; end if;
  if proof.reviewed_at is not null or target.payment <> 'awaiting_verification' or target.fulfillment <> 'placed' then
    raise exception 'Proof cannot be reviewed in this state' using errcode = '22023';
  end if;
  if p_accept and (p_received is distinct from target.total_centavos or nullif(btrim(p_reference), '') is null) then
    raise exception 'Confirmed amount and reference must match the payable order' using errcode = '22023';
  end if;
  update public.payment_proofs
  set accepted = p_accept, reviewed_at = clock_timestamp(), reviewed_by = auth.uid(),
      rejection_reason = case when not p_accept then p_reason end
  where id = p_proof;
  if p_accept then
    insert into public.payment_events(payment_id, kind, amount_centavos, transaction_reference, recorded_by)
    values (proof.payment_id, 'verified', p_received, btrim(p_reference), auth.uid());
    perform kph_private.change_payment(target, 'paid', p_reason, 'payment_verified');
  else
    perform kph_private.change_payment(target, 'failed', p_reason, 'payment_rejected');
  end if;
end;
$$;

create function public.record_cash_settlement(p_order uuid, p_received bigint, p_reference text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  attempt public.payments%rowtype;
  receipt public.payment_events%rowtype;
begin
  select * into target from public.orders o where o.id = p_order for update;
  if not found or not kph_private.can_operate_branch(target.branch_id) then
    raise exception 'Order access denied' using errcode = '42501';
  end if;
  select * into strict attempt from public.payments p where p.order_id = p_order;
  select * into receipt from public.payment_events e where e.payment_id = attempt.id and e.kind = 'cash_settled';
  if found and receipt.amount_centavos = p_received and receipt.transaction_reference = btrim(p_reference) then return receipt.id; end if;
  if target.payment <> 'unpaid' or not (
      (attempt.method = 'cod' and target.fulfillment = 'shipped')
      or (attempt.method = 'cash_pickup' and target.fulfillment = 'ready_for_pickup')
    ) or p_received is distinct from attempt.expected_centavos or nullif(btrim(p_reference), '') is null then
    raise exception 'Cash settlement is unavailable or does not match the payable order' using errcode = '22023';
  end if;
  insert into public.payment_events(payment_id, kind, amount_centavos, transaction_reference, recorded_by)
  values (attempt.id, 'cash_settled', p_received, btrim(p_reference), auth.uid()) returning * into receipt;
  perform kph_private.change_payment(target, 'paid', 'Cash settlement recorded', 'cash_settled');
  return receipt.id;
end;
$$;

create function public.record_late_receipt(p_order uuid, p_received bigint, p_reference text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  attempt public.payments%rowtype;
  receipt public.payment_events%rowtype;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  select * into target from public.orders o where o.id = p_order for update;
  if not found or target.fulfillment <> 'cancelled' or p_received is null or p_received <= 0
     or nullif(btrim(p_reference), '') is null then
    raise exception 'Only confirmed late funds for a cancelled order can be recorded' using errcode = '22023';
  end if;
  select * into strict attempt from public.payments p where p.order_id = p_order;
  if attempt.method in ('cod', 'cash_pickup') then raise exception 'Electronic method required' using errcode = '22023'; end if;
  select * into receipt from public.payment_events where transaction_reference = btrim(p_reference);
  if found and receipt.payment_id = attempt.id and receipt.kind = 'late_receipt' and receipt.amount_centavos = p_received then return receipt.id; end if;

  insert into public.payment_events(payment_id, kind, amount_centavos, transaction_reference, recorded_by)
  values (attempt.id, 'late_receipt', p_received, btrim(p_reference), auth.uid()) returning * into receipt;
  insert into kph_private.audit_log(actor_id, action, target_id, details)
  values (auth.uid(), 'late_receipt', p_order, jsonb_build_object('receipt_id', receipt.id));
  return receipt.id;
end;
$$;

create function public.request_return(p_order uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  claim_key uuid;
begin
  select * into target from public.orders o where o.id = p_order for update;
  if not found or not (kph_private.owns_order(p_order) or kph_private.can_operate_branch(target.branch_id)) then
    raise exception 'Order access denied' using errcode = '42501';
  end if;
  if target.fulfillment not in ('shipped','completed') or nullif(btrim(p_reason), '') is null then
    raise exception 'Return requires dispatched or collected merchandise and a reason' using errcode = '22023';
  end if;
  select id into claim_key from public.claims where order_id = p_order and state in ('pending','approved') order by created_at limit 1;
  if found then return claim_key; end if;
  insert into public.claims(order_id, reason) values (p_order, p_reason) returning id into claim_key;
  return claim_key;
end;
$$;

create function public.attach_claim_evidence(p_claim uuid, p_object text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  evidence_key uuid;
begin
  if split_part(p_object, '/', 2) is distinct from p_claim::text
    or not coalesce(kph_private.can_upload_private_file('claim-evidence', p_object), false)
    or not exists (
      select from storage.objects so where so.bucket_id = 'claim-evidence' and so.name = p_object
      and so.owner_id = auth.uid()::text and so.metadata->>'mimetype' in ('application/pdf','image/jpeg','image/png')
      and so.metadata->>'size' ~ '^[0-9]{1,7}$' and (so.metadata->>'size')::integer between 1 and 5242880
    ) then
    raise exception 'Use uploaded evidence for this pending claim' using errcode = '22023';
  end if;
  insert into public.claim_evidence(claim_id, object_name) values (p_claim, p_object)
  on conflict (object_name) do nothing returning id into evidence_key;
  if evidence_key is null then
    select id into strict evidence_key from public.claim_evidence where claim_id = p_claim and object_name = p_object;
  end if;
  return evidence_key;
end;
$$;

alter table public.inventory_movements add column return_claim_id uuid references public.claims(id);

create function public.review_return(p_claim uuid, p_approve boolean, p_condition text, p_restock jsonb default '[]')
returns void language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  claim public.claims%rowtype;
  line record;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_approve is null or nullif(btrim(p_condition), '') is null or jsonb_typeof(p_restock) is distinct from 'array' then
    raise exception 'Decision, inspection and valid stock list are required' using errcode = '22023';
  end if;
  select o.* into target from public.orders o join public.claims c on c.order_id = o.id where c.id = p_claim for update of o;
  if not found then raise exception 'Unknown claim' using errcode = '22023'; end if;
  select * into strict claim from public.claims where id = p_claim for update;
  if claim.state <> 'pending' then return; end if;
  if not p_approve and jsonb_array_length(p_restock) > 0 then
    raise exception 'Declined claims cannot be restocked' using errcode = '22023';
  end if;

  for line in
    select r.variant_id, sum(r.quantity)::integer as quantity
    from jsonb_to_recordset(p_restock) r(variant_id uuid, quantity integer)
    group by r.variant_id order by r.variant_id
  loop
    if line.quantity is null or line.quantity <= 0 or not exists (
      select from public.inventory_reservations r
      where r.order_id = target.id and r.variant_id = line.variant_id and r.state = 'consumed'
      and r.quantity >= line.quantity + coalesce((
        select sum(m.on_hand_delta) from public.inventory_movements m
        where m.order_id = target.id and m.variant_id = line.variant_id and m.return_claim_id is not null
      ), 0)
    ) then
      raise exception 'Restock exceeds consumed and unreturned stock' using errcode = '22023';
    end if;
    update public.inventory set on_hand = on_hand + line.quantity
    where branch_id = target.branch_id and variant_id = line.variant_id;
    insert into public.inventory_movements(branch_id,variant_id,order_id,actor_id,reason,on_hand_delta,reserved_delta,return_claim_id)
    values (target.branch_id,line.variant_id,target.id,auth.uid(),p_condition,line.quantity,0,p_claim);
  end loop;

  update public.claims set state = case when p_approve then 'approved'::public.request_state else 'declined'::public.request_state end,
    inspected_by = auth.uid(), inspected_at = clock_timestamp(), inspection_result = p_condition where id = p_claim;
  insert into kph_private.audit_log(actor_id,action,target_id,details)
  values (auth.uid(),'return_inspection',p_claim,jsonb_build_object('approved',p_approve));
end;
$$;

alter table public.refunds add column operation_key uuid unique;

create function public.authorize_refund(p_receipt uuid, p_amount bigint, p_reason text, p_key uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  receipt public.payment_events%rowtype;
  existing public.refunds%rowtype;
  refund_key uuid;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_key is null or nullif(btrim(p_reason), '') is null then
    raise exception 'Refund amount, reason and operation key are required' using errcode = '22023';
  end if;
  select o.* into target from public.orders o join public.payments p on p.order_id = o.id
  join public.payment_events e on e.payment_id = p.id where e.id = p_receipt for update of o;
  if not found then raise exception 'Unknown collection record' using errcode = '22023'; end if;
  select * into strict receipt from public.payment_events where id = p_receipt;
  select * into existing from public.refunds where operation_key = p_key;
  if found then
    if (existing.payment_event_id, existing.amount_centavos, existing.reason) is distinct from (p_receipt, p_amount, p_reason) then
      raise exception 'Refund operation key has different details' using errcode = '22023';
    end if;
    return existing.id;
  end if;
  if target.fulfillment <> 'cancelled' and not exists (
    select from public.claims where order_id = target.id and state in ('approved','completed')
  ) then raise exception 'Cancellation or a reviewed claim is required' using errcode = '22023'; end if;
  if p_amount > receipt.amount_centavos - (
    select coalesce(sum(r.amount_centavos),0) from public.refunds r
    where r.payment_event_id = p_receipt and r.state <> 'declined'
  ) then raise exception 'Refund exceeds remaining verified funds' using errcode = '22023'; end if;

  insert into public.refunds(payment_event_id, amount_centavos, reason, state, recorded_by, operation_key)
  values (p_receipt,p_amount,p_reason,'approved',auth.uid(),p_key) returning id into refund_key;
  insert into kph_private.audit_log(actor_id, action, target_id) values (auth.uid(),'refund_authorized',refund_key);
  if receipt.kind <> 'late_receipt' then
    perform kph_private.change_payment(target, 'refund_pending', p_reason, 'refund_pending');
  end if;
  return refund_key;
end;
$$;

create function public.record_refund_outcome(p_refund uuid, p_completed boolean, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  refund public.refunds%rowtype;
  receipt public.payment_events%rowtype;
  refunded bigint;
  pending boolean;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_completed is null or nullif(btrim(p_reason), '') is null then raise exception 'Outcome and reason required' using errcode = '22023'; end if;
  select o.* into target from public.orders o join public.payments p on p.order_id = o.id
  join public.payment_events e on e.payment_id = p.id join public.refunds r on r.payment_event_id = e.id
  where r.id = p_refund for update of o;
  if not found then raise exception 'Unknown refund' using errcode = '22023'; end if;
  select * into strict refund from public.refunds where id = p_refund for update;
  if refund.state <> 'approved' then return; end if;
  select * into strict receipt from public.payment_events where id = refund.payment_event_id;
  update public.refunds set state = case when p_completed then 'completed'::public.request_state else 'declined'::public.request_state end,
    completed_at = case when p_completed then clock_timestamp() end where id = p_refund;
  insert into kph_private.audit_log(actor_id,action,target_id,details)
  values (auth.uid(),'refund_outcome',p_refund,jsonb_build_object('completed',p_completed,'reason',p_reason));
  if receipt.kind <> 'late_receipt' then
    select coalesce(sum(amount_centavos) filter (where state = 'completed'),0), coalesce(bool_or(state = 'approved'),false)
    into refunded,pending from public.refunds where payment_event_id = receipt.id;
    perform kph_private.change_payment(target,
      case when refunded = receipt.amount_centavos then 'refunded'::public.payment_state
           when pending then 'refund_pending'::public.payment_state else 'paid'::public.payment_state end,
      p_reason, 'refund_outcome');
  end if;
end;
$$;

revoke execute on function public.submit_payment_proof(uuid,text), public.review_payment_proof(uuid,boolean,text,bigint,text),
  public.record_cash_settlement(uuid,bigint,text), public.record_late_receipt(uuid,bigint,text),
  public.request_return(uuid,text), public.attach_claim_evidence(uuid,text), public.review_return(uuid,boolean,text,jsonb),
  public.authorize_refund(uuid,bigint,text,uuid), public.record_refund_outcome(uuid,boolean,text)
  from public, anon, authenticated;
grant execute on function public.submit_payment_proof(uuid,text), public.review_payment_proof(uuid,boolean,text,bigint,text),
  public.record_cash_settlement(uuid,bigint,text), public.record_late_receipt(uuid,bigint,text),
  public.request_return(uuid,text), public.attach_claim_evidence(uuid,text), public.review_return(uuid,boolean,text,jsonb),
  public.authorize_refund(uuid,bigint,text,uuid), public.record_refund_outcome(uuid,boolean,text)
  to authenticated;

commit;


-- ===== 20261211000700_reporting_and_outbox.sql =====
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


-- ===== 20261211000800_fix_proof_registration.sql =====
begin;

create or replace function public.submit_payment_proof(p_order uuid, p_object text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  attempt_key uuid;
  proof_id uuid;
begin
  select * into target from public.orders o where o.id = p_order for update;
  if not found or not kph_private.owns_order(p_order) then
    raise exception 'Order access denied' using errcode = '42501';
  end if;
  select p.id into strict attempt_key from public.payments p where p.order_id = p_order;
  select pp.id into proof_id from public.payment_proofs pp where pp.object_name = p_object and pp.payment_id = attempt_key;
  if found then return proof_id; end if;
  if split_part(p_object, '/', 2) is distinct from p_order::text
    or not coalesce(kph_private.can_upload_private_file('payment-proofs', p_object), false)
    or not exists (
      select from storage.objects so where so.bucket_id = 'payment-proofs' and so.name = p_object
      and so.owner_id = auth.uid()::text and so.metadata->>'mimetype' in ('application/pdf','image/jpeg','image/png')
      and so.metadata->>'size' ~ '^[0-9]{1,7}$' and (so.metadata->>'size')::integer between 1 and 5242880
    ) then
    raise exception 'Use an uploaded proof for this payable order' using errcode = '22023';
  end if;
  insert into public.payment_proofs(payment_id, object_name) values (attempt_key, p_object) returning id into proof_id;
  perform kph_private.change_payment(target, 'awaiting_verification', 'Private proof submitted', 'proof_submitted');
  return proof_id;
end;
$$;

commit;


-- ===== 20261211000900_catalog_and_account_operations.sql =====
begin;

create function public.save_catalog_product(
  p_product uuid, p_slug text, p_name text, p_category uuid,
  p_artist uuid default null, p_supplier uuid default null, p_description text default '',
  p_badge text default null, p_featured boolean default false, p_published boolean default false
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  product_key uuid := coalesce(p_product, gen_random_uuid());
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or nullif(btrim(p_name),'') is null then
    raise exception 'Product slug and name are required' using errcode = '22023';
  end if;
  if p_published and not exists (select from public.product_variants v where v.product_id = product_key) then
    raise exception 'Add a product variant before publishing' using errcode = '22023';
  end if;
  if p_product is null then
    insert into public.products(id,slug,name,category_id,artist_id,supplier_id,description,badge,featured,published)
    values (product_key,p_slug,btrim(p_name),p_category,p_artist,p_supplier,p_description,p_badge,p_featured,false);
  else
    update public.products set slug = p_slug,name = btrim(p_name),category_id = p_category,artist_id = p_artist,
      supplier_id = p_supplier,description = p_description,badge = p_badge,featured = p_featured,published = p_published
    where id = product_key and archived_at is null;
    if not found then raise exception 'Unknown active product' using errcode = '22023'; end if;
  end if;
  insert into kph_private.audit_log(actor_id,action,target_id) values (auth.uid(),'catalog_product_saved',product_key);
  return product_key;
end;
$$;

create function public.save_catalog_variant(
  p_variant uuid, p_product uuid, p_sku text, p_label text, p_price bigint,
  p_compare_at bigint default null, p_default boolean default false, p_sellable boolean default true
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  variant_key uuid := coalesce(p_variant,gen_random_uuid());
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if nullif(btrim(p_sku),'') is null or nullif(btrim(p_label),'') is null then
    raise exception 'SKU and label are required' using errcode = '22023';
  end if;
  if p_variant is null then
    perform from public.products where id = p_product and archived_at is null for share;
    if not found then raise exception 'Unknown active product' using errcode = '22023'; end if;
    insert into public.product_variants(id,product_id,sku,label,price_centavos,compare_at_centavos,is_default,sellable)
    values (variant_key,p_product,upper(btrim(p_sku)),btrim(p_label),p_price,p_compare_at,p_default,p_sellable);
    insert into public.inventory(branch_id,variant_id) select id,variant_key from public.branches;
  else
    update public.product_variants v set sku = upper(btrim(p_sku)),label = btrim(p_label),price_centavos = p_price,
      compare_at_centavos = p_compare_at,is_default = p_default,sellable = p_sellable
    from public.products p where p.id = p_product and p.archived_at is null
      and v.id = p_variant and v.product_id = p.id;
    if not found then raise exception 'Unknown variant for active product' using errcode = '22023'; end if;
  end if;
  insert into kph_private.audit_log(actor_id,action,target_id) values (auth.uid(),'catalog_variant_saved',variant_key);
  return variant_key;
end;
$$;

create function public.archive_catalog_product(p_product uuid,p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if nullif(btrim(p_reason),'') is null then raise exception 'An archive reason is required' using errcode = '22023'; end if;
  update public.products set published = false,archived_at = clock_timestamp()
  where id = p_product and archived_at is null;
  if found then
    insert into kph_private.audit_log(actor_id,action,target_id,details)
    values (auth.uid(),'catalog_product_archived',p_product,jsonb_build_object('reason',p_reason));
  end if;
end;
$$;

create function public.save_voucher(
  p_voucher uuid,p_code text,p_kind public.voucher_kind,p_amount bigint,
  p_minimum bigint,p_starts timestamptz,p_expires timestamptz,p_max integer,
  p_per_customer integer,p_categories uuid[],p_enabled boolean
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  voucher_key uuid := coalesce(p_voucher,gen_random_uuid());
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_voucher is null then
    insert into public.vouchers(id,code,kind,amount,minimum_centavos,starts_at,expires_at,maximum_uses,per_customer_uses,enabled)
    values (voucher_key,upper(btrim(p_code)),p_kind,p_amount,p_minimum,p_starts,p_expires,p_max,p_per_customer,p_enabled);
  else
    update public.vouchers set code = upper(btrim(p_code)),kind = p_kind,amount = p_amount,minimum_centavos = p_minimum,
      starts_at = p_starts,expires_at = p_expires,maximum_uses = p_max,per_customer_uses = p_per_customer,enabled = p_enabled
    where id = voucher_key;
    if not found then raise exception 'Unknown voucher' using errcode = '22023'; end if;
  end if;
  delete from public.voucher_categories v where v.voucher_id = voucher_key
    and not (v.category_id = any(coalesce(array_remove(p_categories,null),array[]::uuid[])));
  insert into public.voucher_categories(voucher_id,category_id)
  select voucher_key,id from unnest(array_remove(p_categories,null)) id
  on conflict do nothing;
  insert into kph_private.audit_log(actor_id,action,target_id) values (auth.uid(),'voucher_saved',voucher_key);
  return voucher_key;
end;
$$;

create function public.set_staff_branch_access(p_staff uuid,p_branch uuid,p_enabled boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  membership public.work_role;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_staff is null or p_branch is null or p_enabled is null then
    raise exception 'Staff identity, branch and decision required' using errcode = '22023';
  end if;
  if p_enabled then
    insert into public.work_memberships(user_id,role)
    values (p_staff,'staff') on conflict do nothing;
  end if;
  select role into membership from public.work_memberships where user_id = p_staff for update;
  if not found or membership <> 'staff' then
    raise exception 'Only staff memberships can receive branch assignments' using errcode = '22023';
  end if;
  if p_enabled then
    insert into public.staff_branches(user_id,branch_id) values (p_staff,p_branch) on conflict do nothing;
  else
    delete from public.staff_branches where user_id = p_staff and branch_id = p_branch;
  end if;
  insert into kph_private.audit_log(actor_id,action,target_id,details)
  values (auth.uid(),'staff_branch_access',p_staff,jsonb_build_object('branch',p_branch,'enabled',p_enabled));
end;
$$;

create function public.save_customer_profile(p_name text,p_phone text default null) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  customer_key uuid;
  verified_email text;
begin
  if caller is null or not kph_private.is_verified() then
    raise exception 'Verified sign-in required' using errcode = '42501';
  end if;
  if nullif(btrim(p_name),'') is null then raise exception 'Display name is required' using errcode = '22023'; end if;
  select email into verified_email from auth.users where id = caller;
  insert into public.profiles(id,display_name) values (caller,btrim(p_name))
  on conflict (id) do update set display_name = excluded.display_name;
  insert into public.customers(auth_user_id,display_name,email,phone)
  values (caller,btrim(p_name),verified_email,nullif(btrim(p_phone),''))
  on conflict (auth_user_id) do update set display_name = excluded.display_name,
    email = excluded.email,phone = excluded.phone where customers.archived_at is null returning id into customer_key;
  if not found then raise exception 'Customer profile is archived' using errcode = '42501'; end if;
  return customer_key;
end;
$$;

create function public.save_customer_address(p_address uuid,p_label text,p_fields jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  customer_key uuid;
  address_key uuid;
begin
  select id into customer_key from public.customers where auth_user_id = auth.uid() and archived_at is null;
  if not found or not kph_private.is_verified() then
    raise exception 'Verified customer profile required' using errcode = '42501';
  end if;
  if nullif(btrim(p_label),'') is null or jsonb_typeof(p_fields) is distinct from 'object' or p_fields = '{}'::jsonb then
    raise exception 'Address label and details required' using errcode = '22023';
  end if;
  if p_address is null then
    insert into public.customer_addresses(customer_id,label,address)
    values (customer_key,btrim(p_label),p_fields) returning id into address_key;
  else
    update public.customer_addresses set label = btrim(p_label),address = p_fields
    where id = p_address and customer_id = customer_key returning id into address_key;
    if not found then raise exception 'Address access denied' using errcode = '42501'; end if;
  end if;
  return address_key;
end;
$$;

revoke execute on function public.save_catalog_product(uuid,text,text,uuid,uuid,uuid,text,text,boolean,boolean),
  public.save_catalog_variant(uuid,uuid,text,text,bigint,bigint,boolean,boolean),public.archive_catalog_product(uuid,text),
  public.save_voucher(uuid,text,public.voucher_kind,bigint,bigint,timestamptz,timestamptz,integer,integer,uuid[],boolean),
  public.set_staff_branch_access(uuid,uuid,boolean),public.save_customer_profile(text,text),
  public.save_customer_address(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.save_catalog_product(uuid,text,text,uuid,uuid,uuid,text,text,boolean,boolean),
  public.save_catalog_variant(uuid,uuid,text,text,bigint,bigint,boolean,boolean),public.archive_catalog_product(uuid,text),
  public.save_voucher(uuid,text,public.voucher_kind,bigint,bigint,timestamptz,timestamptz,integer,integer,uuid[],boolean),
  public.set_staff_branch_access(uuid,uuid,boolean),public.save_customer_profile(text,text),
  public.save_customer_address(uuid,text,jsonb) to authenticated;

commit;


-- ===== 20261211001000_align_placement_time.sql =====
begin;

-- The checkout deadline uses the placement statement timestamp. Use the same
-- clock for placed_at even when a trusted caller opens a transaction earlier.
alter table public.orders alter column placed_at set default statement_timestamp();

commit;


-- ===== 20261211001100_customer_auth_access.sql =====
begin;

alter table public.customers add column favorite_artist text not null default '';
alter table public.customer_addresses add column is_default boolean not null default false;

update public.customer_addresses a
set is_default = true
from (
  select distinct on (customer_id) customer_id, id
  from public.customer_addresses
  order by customer_id, id
) picked
where a.id = picked.id;

create unique index one_default_customer_address
on public.customer_addresses(customer_id) where is_default;

create function public.read_account_access()
returns table (access_role text, customer_id uuid, branch_codes text[])
language plpgsql stable security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  member public.work_memberships%rowtype;
  branches text[];
begin
  if caller is null or not kph_private.is_verified() then
    return query select 'unverified'::text,null::uuid,array[]::text[];
    return;
  end if;
  select * into member from public.work_memberships w where w.user_id = caller;
  if found then
    if not member.active then
      return query select 'restricted'::text,null::uuid,array[]::text[];
      return;
    end if;
    select coalesce(array_agg(b.code order by b.delivery_priority),array[]::text[]) into branches
    from public.branches b
    where b.active and (member.role = 'admin' or exists (
      select from public.staff_branches s where s.user_id = caller and s.branch_id = b.id
    ));
    return query select case when member.role = 'staff' and cardinality(branches) = 0
      then 'restricted' else member.role::text end,null::uuid,branches;
    return;
  end if;
  if exists (select from public.customers c where c.auth_user_id = caller and c.archived_at is not null) then
    return query select 'restricted'::text,null::uuid,array[]::text[];
    return;
  end if;
  return query select 'customer'::text,
    (select c.id from public.customers c where c.auth_user_id = caller),array[]::text[];
end;
$$;

create function public.initialize_customer_account()
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  user_metadata jsonb;
  customer_key uuid;
begin
  if caller is null or not kph_private.is_verified() then
    raise exception 'Verified sign-in required' using errcode = '42501';
  end if;
  select u.raw_user_meta_data into strict user_metadata from auth.users u where u.id = caller for update;
  if not exists (select from public.read_account_access() a where a.access_role = 'customer') then
    raise exception 'Customer account access required' using errcode = '42501';
  end if;
  select c.id into customer_key from public.customers c where c.auth_user_id = caller and c.archived_at is null;
  if found then return customer_key; end if;

  -- Metadata supplies display preferences only. Staff roles and identity linkage stay database-owned.
  return public.save_customer_profile(
    coalesce(nullif(left(btrim(user_metadata->>'display_name'),100),''),'K-pop Haven customer'),
    nullif(left(btrim(user_metadata->>'phone'),30),'')
  );
end;
$$;

create function public.update_customer_profile(p_name text,p_phone text,p_favorite_artist text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  customer_key uuid;
begin
  customer_key := public.initialize_customer_account();
  perform public.save_customer_profile(left(p_name,100),left(p_phone,30));
  update public.customers set favorite_artist = coalesce(left(btrim(p_favorite_artist),100),'') where id = customer_key;
  return customer_key;
end;
$$;

create or replace function public.save_customer_address(p_address uuid,p_label text,p_fields jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  customer_key uuid;
  address_key uuid;
begin
  if not kph_private.is_verified() then raise exception 'Verified customer profile required' using errcode = '42501'; end if;
  select id into customer_key from public.customers where auth_user_id = auth.uid() and archived_at is null for update;
  if not found then raise exception 'Verified customer profile required' using errcode = '42501'; end if;
  if nullif(btrim(p_label),'') is null or jsonb_typeof(p_fields) is distinct from 'object' or p_fields = '{}'::jsonb
     or octet_length(p_fields::text) > 4096 then
    raise exception 'Address label and details required' using errcode = '22023';
  end if;
  if p_address is null then
    insert into public.customer_addresses(customer_id,label,address,is_default)
    values (customer_key,left(btrim(p_label),100),p_fields,
      not exists (select from public.customer_addresses a where a.customer_id = customer_key and a.is_default))
    returning id into address_key;
  else
    update public.customer_addresses set label = left(btrim(p_label),100),address = p_fields
    where id = p_address and customer_id = customer_key returning id into address_key;
    if not found then raise exception 'Address access denied' using errcode = '42501'; end if;
  end if;
  return address_key;
end;
$$;

create function public.set_default_customer_address(p_address uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  customer_key uuid;
begin
  if not kph_private.is_verified() then raise exception 'Verified customer profile required' using errcode = '42501'; end if;
  select id into customer_key from public.customers where auth_user_id = auth.uid() and archived_at is null for update;
  if not found or not exists (select from public.customer_addresses a where a.id = p_address and a.customer_id = customer_key) then
    raise exception 'Address access denied' using errcode = '42501';
  end if;
  update public.customer_addresses set is_default = false
  where customer_id = customer_key and is_default and id <> p_address;
  update public.customer_addresses set is_default = true where id = p_address and customer_id = customer_key;
end;
$$;

create function public.remove_customer_address(p_address uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  customer_key uuid;
  was_default boolean;
begin
  if not kph_private.is_verified() then raise exception 'Verified customer profile required' using errcode = '42501'; end if;
  select id into customer_key from public.customers where auth_user_id = auth.uid() and archived_at is null for update;
  if not found then raise exception 'Address access denied' using errcode = '42501'; end if;
  delete from public.customer_addresses where id = p_address and customer_id = customer_key returning is_default into was_default;
  if not found then raise exception 'Address access denied' using errcode = '42501'; end if;
  if was_default then
    update public.customer_addresses set is_default = true where id = (
      select a.id from public.customer_addresses a where a.customer_id = customer_key order by a.id limit 1
    );
  end if;
end;
$$;

revoke execute on function public.read_account_access(),public.initialize_customer_account(),
  public.update_customer_profile(text,text,text),public.set_default_customer_address(uuid),public.remove_customer_address(uuid)
  from public, anon, authenticated;
grant execute on function public.read_account_access(),public.initialize_customer_account(),
  public.update_customer_profile(text,text,text),public.set_default_customer_address(uuid),public.remove_customer_address(uuid)
  to authenticated;

commit;


-- ===== 20261211001200_catalog_workspace.sql =====
begin;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('catalog-images','catalog-images',false,5242880,array['image/jpeg','image/png','image/webp']);

create function kph_private.catalog_image_visible(p_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.product_images i join public.products p on p.id = i.product_id
    join public.categories c on c.id = p.category_id
    where i.asset_path = 'storage:' || p_path and p.published and p.archived_at is null
      and exists (
        select from public.product_variants v where v.product_id = p.id
          and (i.variant_id is null or i.variant_id = v.id) and (v.sellable or c.display_only)
      )
  );
$$;
revoke execute on function kph_private.catalog_image_visible(text) from public, anon, authenticated;
grant execute on function kph_private.catalog_image_visible(text) to anon, authenticated;

create policy catalog_image_upload on storage.objects for insert to authenticated
with check (
  bucket_id = 'catalog-images' and (select kph_private.is_admin())
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
);
create policy catalog_image_admin_read on storage.objects for select to authenticated
using (bucket_id = 'catalog-images' and (select kph_private.is_admin()));
create policy catalog_image_published_sign on storage.objects for select to anon, authenticated
using (
  bucket_id = 'catalog-images'
  and storage.allow_any_operation(array['object.sign', 'object.sign_many'])
  and kph_private.catalog_image_visible(name)
);

create function public.read_catalog_workspace()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  administrator boolean := kph_private.is_admin();
  branch_ids uuid[];
begin
  select array_agg(b.id) into branch_ids
  from public.branches b where b.active and kph_private.can_operate_branch(b.id);
  if not administrator and branch_ids is null then
    raise exception 'Catalog workspace access denied' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'slug',c.slug,'name',c.name,'display_only',c.display_only) order by c.name),'[]'::jsonb) from public.categories c),
    'branches', (select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'code',b.code) order by b.code),'[]'::jsonb) from public.branches b where b.id = any(branch_ids)),
    'products', (select coalesce(jsonb_agg(jsonb_build_object(
      'id',p.id,'name',p.name,'category_id',p.category_id,'artist',a.name,'supplier',s.name,
      'description',p.description,'badge',p.badge,'featured',p.featured,'published',p.published,'archived',p.archived_at is not null,
      'image',(select i.asset_path from public.product_images i where i.product_id = p.id and i.variant_id is null order by i.sort_order,i.id limit 1),
      'variants',(select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'label',v.label,'sku',v.sku,
        'price_centavos',v.price_centavos,'compare_at_centavos',v.compare_at_centavos,'is_default',v.is_default,'sellable',v.sellable)
        order by v.is_default desc,v.label,v.id),'[]'::jsonb) from public.product_variants v where v.product_id = p.id)
      ) order by p.name,p.id),'[]'::jsonb)
      from public.products p left join public.artists a on a.id = p.artist_id left join public.suppliers s on s.id = p.supplier_id),
    'stock', (select coalesce(jsonb_agg(jsonb_build_object(
      'product_id',v.product_id,'variant_id',i.variant_id,'branch_id',i.branch_id,
      'on_hand',i.on_hand,'reserved',i.reserved,'available',i.available
      )), '[]'::jsonb) from public.inventory i join public.product_variants v on v.id = i.variant_id where i.branch_id = any(branch_ids))
  );
end;
$$;

create function public.save_catalog_listing(
  p_id uuid, p_name text, p_category uuid, p_artist text, p_supplier text, p_description text,
  p_featured boolean, p_variants jsonb, p_image_path text default ''
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  listing public.products%rowtype;
  artist_key uuid;
  supplier_key uuid;
  variant_record record;
  variant_ids uuid[];
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_id is null or nullif(btrim(p_name),'') is null or jsonb_typeof(p_variants) is distinct from 'array'
    or jsonb_array_length(p_variants) = 0 then
    raise exception 'A name and at least one variant are required' using errcode = '22023';
  end if;
  select array_agg(v.id) into variant_ids from jsonb_to_recordset(p_variants) v(id uuid);
  if array_position(variant_ids, null::uuid) is not null or
    cardinality(variant_ids) <> (select count(distinct id) from unnest(variant_ids) as ids(id)) then
    raise exception 'Variant IDs must be unique' using errcode = '22023';
  end if;

  -- The UUID-based slug is stable after a rename. Existing product slugs are preserved.
  insert into public.products(id,slug,name,category_id)
    values (p_id,'product-' || p_id,btrim(p_name),p_category) on conflict (id) do nothing;
  select * into strict listing from public.products where id = p_id for update;
  if listing.archived_at is not null then raise exception 'Product is archived' using errcode = '22023'; end if;
  if exists (select from public.product_variants where product_id = p_id and not (id = any(variant_ids))) then
    raise exception 'Keep existing variants and mark unavailable variants as inactive' using errcode = '22023';
  end if;

  if nullif(btrim(p_artist),'') is not null then
    insert into public.artists(name) values (btrim(p_artist)) on conflict (name) do nothing;
    select id into strict artist_key from public.artists where name = btrim(p_artist);
  end if;
  if nullif(btrim(p_supplier),'') is not null then
    insert into public.suppliers(name) values (btrim(p_supplier)) on conflict (name) do nothing;
    select id into strict supplier_key from public.suppliers where name = btrim(p_supplier);
  end if;

  update public.product_variants set is_default = false where product_id = p_id and is_default;
  for variant_record in
    select * from jsonb_to_recordset(p_variants) v(id uuid,sku text,label text,price_centavos bigint,
      compare_at_centavos bigint,is_default boolean,sellable boolean)
  loop
    if nullif(btrim(variant_record.label),'') is null then
      raise exception 'Variant label is required' using errcode = '22023';
    end if;
    insert into public.product_variants(id,product_id,sku,label,price_centavos,compare_at_centavos,is_default,sellable)
    values (variant_record.id,p_id,upper(btrim(variant_record.sku)),btrim(variant_record.label),variant_record.price_centavos,
      variant_record.compare_at_centavos,variant_record.is_default,variant_record.sellable)
    on conflict (id) do update set sku = excluded.sku,label = excluded.label,price_centavos = excluded.price_centavos,
      compare_at_centavos = excluded.compare_at_centavos,is_default = excluded.is_default,sellable = excluded.sellable
    where product_variants.product_id = p_id;
    if not found then raise exception 'Variant belongs to another product' using errcode = '22023'; end if;
  end loop;
  insert into public.inventory(branch_id,variant_id)
    select b.id,v.id from public.branches b cross join unnest(variant_ids) v(id) on conflict do nothing;

  if listing.published and not exists (
    select from public.product_variants v join public.categories c on c.id = p_category
    where v.product_id = p_id and (v.sellable or c.display_only)
  ) then raise exception 'A published listing needs a visible variant' using errcode = '22023'; end if;

  perform public.save_catalog_product(p_id,listing.slug,p_name,p_category,artist_key,supplier_key,
    p_description,listing.badge,p_featured,listing.published);

  -- Empty means keep the existing images. A replacement applies only to the primary product image.
  if nullif(p_image_path,'') is not null then
    if split_part(p_image_path,'/',1) <> p_id::text or not exists (
      select from storage.objects o where o.bucket_id = 'catalog-images' and o.name = p_image_path
    ) then raise exception 'Upload the image before saving the listing' using errcode = '22023'; end if;
    update public.product_images set asset_path = 'storage:' || p_image_path,alt = btrim(p_name)
    where id = (select i.id from public.product_images i where i.product_id = p_id and i.variant_id is null
      order by i.sort_order,i.id limit 1);
    if not found then
      insert into public.product_images(product_id,asset_path,alt)
        values (p_id,'storage:' || p_image_path,btrim(p_name));
    end if;
  end if;
  return p_id;
end;
$$;

create function public.set_catalog_publication(p_id uuid,p_published boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  listing public.products%rowtype;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  select * into listing from public.products where id = p_id and archived_at is null for update;
  if not found then raise exception 'Unknown active product' using errcode = '22023'; end if;
  if p_published and not exists (
    select from public.product_variants v join public.categories c on c.id = listing.category_id
    where v.product_id = p_id and (v.sellable or c.display_only)
  ) then raise exception 'Add an available listing variant before publishing' using errcode = '22023'; end if;
  if listing.published is distinct from p_published then
    perform public.save_catalog_product(p_id,listing.slug,listing.name,listing.category_id,listing.artist_id,
      listing.supplier_id,listing.description,listing.badge,listing.featured,p_published);
  end if;
end;
$$;

create function public.read_inventory_history(p_branch uuid,p_variant uuid,p_offset integer default 0)
returns table(id uuid,created_at timestamptz,reason text,on_hand_delta integer,reserved_delta integer)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not coalesce(kph_private.can_operate_branch(p_branch),false) then
    raise exception 'Branch access denied' using errcode = '42501';
  end if;
  return query select m.id,m.created_at,m.reason,m.on_hand_delta,m.reserved_delta
    from public.inventory_movements m where m.branch_id = p_branch and m.variant_id = p_variant
    order by m.created_at desc,m.id desc limit 51 offset greatest(p_offset,0);
end;
$$;

revoke execute on function public.read_catalog_workspace(),public.save_catalog_listing(uuid,text,uuid,text,text,text,boolean,jsonb,text),
  public.set_catalog_publication(uuid,boolean),public.read_inventory_history(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.read_catalog_workspace(),public.save_catalog_listing(uuid,text,uuid,text,text,text,boolean,jsonb,text),
  public.set_catalog_publication(uuid,boolean),public.read_inventory_history(uuid,uuid,integer) to authenticated;

commit;


-- ===== 20261211001300_scope_stock_history_notes.sql =====
begin;

create or replace function public.read_inventory_history(p_branch uuid,p_variant uuid,p_offset integer default 0)
returns table(id uuid,created_at timestamptz,reason text,on_hand_delta integer,reserved_delta integer)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not coalesce(kph_private.can_operate_branch(p_branch),false) then
    raise exception 'Branch access denied' using errcode = '42501';
  end if;
  return query select m.id,m.created_at,
    case
      when m.return_claim_id is not null then 'Inspected return restocked'
      when m.order_id is not null and m.reserved_delta > 0 then 'Stock reserved'
      when m.order_id is not null and m.on_hand_delta < 0 then 'Reserved stock fulfilled'
      when m.order_id is not null and m.reserved_delta < 0 then 'Reservation released'
      when m.order_id is not null then 'Order stock movement'
      else m.reason
    end,
    m.on_hand_delta,m.reserved_delta
    from public.inventory_movements m where m.branch_id = p_branch and m.variant_id = p_variant
    order by m.created_at desc,m.id desc limit 51 offset greatest(p_offset,0);
end;
$$;

commit;


-- ===== 20261211001400_catalog_galleries.sql =====
begin;

create table kph_private.catalog_uploads (
  path text primary key,
  uploader uuid references auth.users(id) on delete set null,
  touched_at timestamptz not null default now(),
  retired boolean not null default false
);

create index catalog_image_asset on public.product_images(asset_path);
revoke all on kph_private.catalog_uploads from public, anon, authenticated;

create function public.stage_catalog_images(p_paths text[])
returns void language plpgsql security definer set search_path = ''
as $$
declare path_text text;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  foreach path_text in array p_paths loop
    if path_text is null or path_text !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$' then
      raise exception 'Invalid catalog upload path' using errcode = '22023';
    end if;
    insert into kph_private.catalog_uploads(path,uploader) values (path_text,auth.uid())
    on conflict (path) do update set touched_at = now()
      where not catalog_uploads.retired and catalog_uploads.uploader = auth.uid();
    if not found then raise exception 'This upload is no longer available. Select the image again.' using errcode = '22023'; end if;
  end loop;
end;
$$;

create function kph_private.catalog_can_upload(p_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select kph_private.is_admin() and exists (
    select from kph_private.catalog_uploads u where u.path = p_path and not u.retired and u.uploader = auth.uid()
  );
$$;

create function kph_private.catalog_can_delete(p_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select kph_private.is_admin() and exists (
    select from kph_private.catalog_uploads u where u.path = p_path and u.retired
  ) and not exists (select from public.product_images i where i.asset_path = 'storage:' || p_path);
$$;

revoke execute on function kph_private.catalog_can_upload(text),kph_private.catalog_can_delete(text) from public, anon, authenticated;
grant execute on function kph_private.catalog_can_upload(text),kph_private.catalog_can_delete(text) to authenticated;

alter policy catalog_image_upload on storage.objects
with check (bucket_id = 'catalog-images' and kph_private.catalog_can_upload(name));
create policy catalog_image_cleanup on storage.objects for delete to authenticated
using (bucket_id = 'catalog-images' and kph_private.catalog_can_delete(name));

-- Serializes attachment with retirement across all catalog writers, including the earlier listing RPC.
create function kph_private.guard_catalog_attachment()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare was_retired boolean;
begin
  if new.asset_path like 'storage:%' then
    perform pg_advisory_xact_lock(5202026,7);
    select u.retired into was_retired from kph_private.catalog_uploads u
      where u.path = substr(new.asset_path,9) for update;
    if was_retired then raise exception 'This image was removed. Select the image again.' using errcode = '22023'; end if;
  end if;
  return new;
end;
$$;
revoke execute on function kph_private.guard_catalog_attachment() from public, anon, authenticated;

create trigger catalog_attachment_guard before insert or update of asset_path on public.product_images
for each row execute function kph_private.guard_catalog_attachment();

create function public.claim_catalog_image_cleanup(p_discard text[] default '{}')
returns setof text language plpgsql security definer set search_path = ''
as $$
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(5202026,7);
  update kph_private.catalog_uploads u set retired = true
    where not u.retired
    and ((u.uploader = auth.uid() and u.path = any(p_discard)) or u.touched_at < now() - interval '1 day')
    and not exists (select from public.product_images i where i.asset_path = 'storage:' || u.path);
  return query select u.path from kph_private.catalog_uploads u join storage.objects o
    on o.bucket_id = 'catalog-images' and o.name = u.path
    where u.retired and not exists (select from public.product_images i where i.asset_path = 'storage:' || u.path)
    order by u.touched_at,u.path limit 1000;
end;
$$;

create function public.save_catalog_listing_gallery(
  p_id uuid,p_name text,p_category uuid,p_artist text,p_supplier text,p_description text,
  p_featured boolean,p_variants jsonb,p_previous jsonb,p_gallery jsonb
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  previous jsonb;
  desired jsonb;
  supplied jsonb;
  image_row record;
  removed_path text;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if jsonb_typeof(p_gallery) is distinct from 'array' or jsonb_typeof(p_previous) is distinct from 'array' then
    raise exception 'Invalid product gallery' using errcode = '22023';
  end if;
  -- The existing listing save takes the product row lock and creates all branch stock rows.
  -- Any image validation failure rolls back the product and variant changes.
  perform public.save_catalog_listing(p_id,p_name,p_category,p_artist,p_supplier,p_description,p_featured,p_variants);
  perform pg_advisory_xact_lock(5202026,7);

  select coalesce(jsonb_agg(to_jsonb(i) - 'product_id' order by i.id),'[]'::jsonb) into previous
  from public.product_images i where i.product_id = p_id;
  select coalesce(jsonb_agg(entry order by entry->>'id'),'[]'::jsonb) into supplied from jsonb_array_elements(p_previous) entry;
  select coalesce(jsonb_agg(entry order by entry->>'id'),'[]'::jsonb) into desired from jsonb_array_elements(p_gallery) entry;
  if previous is distinct from supplied and previous is distinct from desired then
    raise exception 'The gallery changed in another session. Reopen the listing to review it.' using errcode = '22023';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(desired) r(id uuid,variant_id uuid,asset_path text,alt text,sort_order smallint)
    group by r.id having r.id is null or count(*) > 1
  ) or exists (
    select 1 from jsonb_to_recordset(desired) r(id uuid,variant_id uuid,asset_path text,alt text,sort_order smallint)
    group by r.variant_id,r.sort_order having r.sort_order is null or r.sort_order < 0 or count(*) > 1
  ) then raise exception 'Each group needs distinct image IDs and positions.' using errcode = '22023'; end if;

  for image_row in select * from jsonb_to_recordset(desired)
    r(id uuid,variant_id uuid,asset_path text,alt text,sort_order smallint)
  loop
    if nullif(btrim(image_row.alt),'') is null then raise exception 'Image description is required.' using errcode = '22023'; end if;
    if not exists (select from jsonb_array_elements(previous) entry where entry->>'asset_path' = image_row.asset_path)
      and not exists (
        select from kph_private.catalog_uploads u join storage.objects o on o.bucket_id = 'catalog-images' and o.name = u.path
        where image_row.asset_path = 'storage:' || u.path and split_part(u.path,'/',1) = p_id::text
          and u.uploader = auth.uid() and not u.retired
      ) then
      raise exception 'Upload the new gallery images before saving.' using errcode = '22023';
    end if;

    insert into public.product_images(id,product_id,variant_id,asset_path,alt,sort_order)
      values (image_row.id,p_id,image_row.variant_id,image_row.asset_path,image_row.alt,image_row.sort_order)
    on conflict (id) do update set variant_id = excluded.variant_id,asset_path = excluded.asset_path,
      alt = excluded.alt,sort_order = excluded.sort_order
      where product_images.product_id = p_id;
    if not found then raise exception 'Image belongs to another listing.' using errcode = '22023'; end if;
  end loop;

  delete from public.product_images i where i.product_id = p_id
    and not exists (select from jsonb_array_elements(desired) entry where (entry->>'id')::uuid = i.id);

  for removed_path in
    select distinct substr(entry->>'asset_path',9) from jsonb_array_elements(previous) entry
      where entry->>'asset_path' like 'storage:%'
      and not exists (select from public.product_images i where i.asset_path = entry->>'asset_path')
  loop
    insert into kph_private.catalog_uploads(path,retired) values (removed_path,true)
    on conflict (path) do update set retired = true;
  end loop;
  return p_id;
end;
$$;

revoke execute on function public.stage_catalog_images(text[]),public.claim_catalog_image_cleanup(text[]),
  public.save_catalog_listing_gallery(uuid,text,uuid,text,text,text,boolean,jsonb,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.stage_catalog_images(text[]),public.claim_catalog_image_cleanup(text[]),
  public.save_catalog_listing_gallery(uuid,text,uuid,text,text,text,boolean,jsonb,jsonb,jsonb) to authenticated;

create or replace function public.read_catalog()
returns table (
  product_id uuid, slug text, name text, category text, artist text, description text,
  badge text, featured boolean, display_only boolean, variant_id uuid, label text,
  price_centavos bigint, compare_at_centavos bigint, is_default boolean,
  in_stock boolean, images jsonb
)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.slug, p.name, c.slug, a.name, p.description, p.badge, p.featured,
    c.display_only, v.id, v.label, v.price_centavos, v.compare_at_centavos, v.is_default,
    not c.display_only and exists (
      select from public.inventory i
      join public.branches b on b.id = i.branch_id
      where i.variant_id = v.id and i.available > 0 and b.active
    ),
    coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'path', m.asset_path, 'alt', m.alt, 'variant_id', m.variant_id)
        order by m.variant_id is not null, m.sort_order, m.id)
      from public.product_images m
      where m.product_id = p.id and (m.variant_id is null or m.variant_id = v.id)
    ), '[]'::jsonb)
  from public.products p
  join public.categories c on c.id = p.category_id
  join public.product_variants v on v.product_id = p.id and (v.sellable or c.display_only)
  left join public.artists a on a.id = p.artist_id
  where p.published and p.archived_at is null;
$$;

commit;


-- ===== 20261211001500_catalog_variant_skus.sql =====
begin;

-- Keep the original catalog RPC available to existing callers.
create function public.read_storefront_catalog()
returns table (
  product_id uuid, slug text, name text, category text, artist text, description text,
  badge text, featured boolean, display_only boolean, variant_id uuid, label text,
  price_centavos bigint, compare_at_centavos bigint, is_default boolean,
  in_stock boolean, images jsonb, sku text
)
language sql stable security definer set search_path = ''
as $$
  select c.*,v.sku from public.read_catalog() c
  join public.product_variants v on v.id = c.variant_id;
$$;

revoke execute on function public.read_storefront_catalog() from public, anon, authenticated;
grant execute on function public.read_storefront_catalog() to anon, authenticated;

commit;


-- ===== 20261211001600_shared_checkout_calculation.sql =====
begin;

-- The same calculation serves read-only previews and transactional placement.
create function kph_private.calculate_order(
  p_lines jsonb,p_method public.fulfillment_method,p_payment public.payment_method,
  p_destination jsonb,p_zone uuid,p_branch uuid,p_pickup_date date,p_voucher text,
  p_walk_in boolean,customer_key uuid,p_lock boolean
) returns jsonb language plpgsql set search_path = ''
as $$
declare
  cart jsonb;
  branch_key uuid;
  candidates uuid[];
  zone public.shipping_zones%rowtype;
  rules public.shipping_rules%rowtype;
  voucher public.vouchers%rowtype;
  voucher_code text := nullif(upper(btrim(p_voucher)), '');
  qualifying bigint;
  subtotal bigint;
  discount bigint := 0;
  shipping bigint := 0;
  item_count integer;
  destination jsonb;
  methods public.payment_method[];
begin
  select jsonb_agg(to_jsonb(grouped) order by grouped.variant_id), count(*)
  into cart, item_count
  from (
    select l.variant_id, sum(l.quantity)::integer as quantity
    from jsonb_to_recordset(p_lines) as l(variant_id uuid, quantity integer)
    group by l.variant_id
  ) grouped;
  if exists (select from jsonb_to_recordset(cart) as l(variant_id uuid, quantity integer)
             where l.quantity not between 1 and 1000) then
    raise exception 'Variant quantity exceeds the order limit' using errcode = '22023';
  end if;

  -- Block concurrent edits to the exact pricing, catalog and policy rows read by checkout.
  if p_lock then
    perform v.id from jsonb_to_recordset(cart) as l(variant_id uuid, quantity integer)
  join public.product_variants v on v.id = l.variant_id
  join public.products p on p.id = v.product_id
  join public.categories c on c.id = p.category_id
  order by v.id for share of v, p, c;
  end if;

  select jsonb_agg(to_jsonb(available) order by available.variant_id),
         sum(available.quantity * available.price_centavos), count(*)
  into cart, subtotal, item_count
  from (
    select v.id as variant_id, l.quantity, v.price_centavos, v.sku, v.label,
           p.name, p.category_id, a.name as artist
    from jsonb_to_recordset(cart) as l(variant_id uuid, quantity integer)
    left join public.product_variants v on v.id = l.variant_id and v.sellable
    left join public.products p on p.id = v.product_id and p.published and p.archived_at is null
    left join public.categories c on c.id = p.category_id and not c.display_only
    left join public.artists a on a.id = p.artist_id
    order by v.id
  ) available;
  if item_count = 0 or exists (
    select from jsonb_array_elements(cart) l where l->>'variant_id' is null or l->>'category_id' is null
  ) then
    raise exception 'A variant is unavailable' using errcode = '22023';
  end if;
  -- The category eligibility join above must reject display-only categories even with a sellable variant.
  if exists (select from jsonb_to_recordset(cart) as l(category_id uuid)
             join public.categories c on c.id = l.category_id where c.display_only) then
    raise exception 'A variant is unavailable' using errcode = '22023';
  end if;

  select * into strict rules from public.shipping_rules where active for share;
  if p_method = 'delivery' then
    if p_pickup_date is not null or (not p_walk_in and p_branch is not null)
      or jsonb_typeof(p_destination) is distinct from 'object'
      or p_payment = 'cash_pickup' then
      raise exception 'Invalid delivery or payment details' using errcode = '22023';
    end if;
    select * into zone from public.shipping_zones z where z.id = p_zone and z.enabled for share;
    if not found or (p_payment = 'cod' and (not zone.cod_enabled or subtotal > rules.cod_max_centavos)) then
      raise exception 'Delivery or payment method unavailable for this order' using errcode = '22023';
    end if;
    select array_agg(b.id order by b.delivery_priority) into candidates
    from (
      select br.id, br.delivery_priority
      from public.branches br join public.branch_shipping_zones bz on bz.branch_id = br.id
      where br.active and bz.zone_id = zone.id and (not p_walk_in or br.id = p_branch)
      order by br.id for share of br, bz
    ) b;
    destination := p_destination || jsonb_build_object('zone', zone.name);
  else
    if p_zone is not null or p_destination is not null or p_payment = 'cod' then
      raise exception 'Invalid pickup or payment details' using errcode = '22023';
    end if;
    select jsonb_build_object('branch', b.name, 'address', l.address, 'hours', l.hours)
    into destination
    from public.branches b join public.pickup_locations l on l.branch_id = b.id
    where b.id = p_branch and b.active and l.enabled and (p_payment <> 'cash_pickup' or l.cash_enabled)
    for share of b, l;
    if not found then raise exception 'Pickup or payment method unavailable' using errcode = '22023'; end if;
    candidates := array[p_branch];
  end if;

  if voucher_code is not null then
    if p_lock then perform from public.vouchers v where v.code = voucher_code for update; end if;
    select * into voucher from public.vouchers v where v.code = voucher_code;
    if not found or not voucher.enabled or statement_timestamp() < voucher.starts_at
       or statement_timestamp() >= voucher.expires_at then
      raise exception 'Voucher is unavailable' using errcode = '22023';
    end if;
    select coalesce(sum(l.quantity * l.price_centavos), 0) into qualifying
    from jsonb_to_recordset(cart) as l(category_id uuid, quantity integer, price_centavos bigint)
    where not exists (select from public.voucher_categories vc where vc.voucher_id = voucher.id)
       or exists (select from public.voucher_categories vc where vc.voucher_id = voucher.id and vc.category_id = l.category_id);
    if qualifying = 0 or qualifying < voucher.minimum_centavos
      or (voucher.kind = 'free_shipping' and p_method <> 'delivery')
      or (voucher.maximum_uses is not null and voucher.maximum_uses <= (
        select count(*) from public.voucher_redemptions r where r.voucher_id = voucher.id and r.state <> 'released'
      ))
      or (voucher.per_customer_uses is not null and (customer_key is null or voucher.per_customer_uses <= (
        select count(*) from public.voucher_redemptions r
        where r.voucher_id = voucher.id and r.customer_id = customer_key and r.state <> 'released'
      ))) then
      raise exception 'Order does not qualify for this voucher' using errcode = '22023';
    end if;
    discount := case voucher.kind
      when 'percentage' then ((qualifying * voucher.amount + 5000) / 10000)
      when 'fixed' then least(qualifying, voucher.amount)
      else 0
    end;
  end if;

  if p_method = 'delivery' and subtotal - discount < rules.free_threshold_centavos
    and voucher.kind is distinct from 'free_shipping' then
    shipping := rules.shipping_centavos;
  end if;

  -- All contenders lock candidate rows in the same global order, then check fresh availability.
  if p_lock then
    perform i.branch_id from public.inventory i
  join jsonb_to_recordset(cart) as l(variant_id uuid) on l.variant_id = i.variant_id
  where i.branch_id = any(candidates)
  order by i.branch_id, i.variant_id for no key update of i;
  end if;
  select c.branch into branch_key
  from unnest(candidates) with ordinality c(branch, priority)
  where not exists (
    select from jsonb_to_recordset(cart) as l(variant_id uuid, quantity integer)
    left join public.inventory i on i.branch_id = c.branch and i.variant_id = l.variant_id
    where i.available is null or i.available < l.quantity
  )
  order by c.priority limit 1;
  if branch_key is null then
    raise exception 'No eligible branch can fulfill the entire order' using errcode = 'P0001';
  end if;

  methods := case when p_method = 'delivery' then
    case when zone.cod_enabled and subtotal <= rules.cod_max_centavos then
      array['gcash','maya','bank_transfer','cod']::public.payment_method[]
    else array['gcash','maya','bank_transfer']::public.payment_method[] end
  else
    case when exists (select from public.pickup_locations l where l.branch_id = branch_key and l.cash_enabled) then
      array['gcash','maya','bank_transfer','cash_pickup']::public.payment_method[]
    else array['gcash','maya','bank_transfer']::public.payment_method[] end
  end;
  return jsonb_build_object(
    'cart',cart,'branch',branch_key,'destination',destination,'rules_version',rules.version,
    'voucher_id',voucher.id,'voucher_snapshot',case when voucher.id is not null then jsonb_build_object(
      'code',voucher.code,'kind',voucher.kind,'amount',voucher.amount,'discount_centavos',discount
    ) end,
    'subtotal',subtotal,'discount',discount,'shipping',shipping,'payment_methods',methods
  );
end;
$$;
revoke execute on function kph_private.calculate_order(jsonb,public.fulfillment_method,public.payment_method,jsonb,uuid,uuid,date,text,boolean,uuid,boolean)
from public,anon,authenticated;

create or replace function public.place_order(
  p_key uuid,
  p_lines jsonb,
  p_method public.fulfillment_method,
  p_payment public.payment_method,
  p_contact jsonb,
  p_destination jsonb default null,
  p_zone uuid default null,
  p_branch uuid default null,
  p_pickup_date date default null,
  p_voucher text default null,
  p_walk_in boolean default false
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  customer_key uuid;
  payload jsonb;
  prior kph_private.order_request_keys%rowtype;
  cart jsonb;
  branch_key uuid;
  calculated jsonb;
  voucher_code text := nullif(upper(btrim(p_voucher)), '');
  subtotal bigint;
  discount bigint := 0;
  shipping bigint := 0;
  order_key uuid;
  expires_at timestamptz;
  destination jsonb;
begin
  if caller is null or not kph_private.is_verified() then
    raise exception 'Verified sign-in required' using errcode = '42501';
  end if;
  if p_key is null or p_method is null or p_payment is null or p_walk_in is null
    or jsonb_typeof(p_lines) is distinct from 'array'
    or jsonb_typeof(p_contact) is distinct from 'object'
    or nullif(btrim(p_contact->>'name'), '') is null then
    raise exception 'Order details are incomplete' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception 'Order must have between 1 and 100 lines' using errcode = '22023';
  end if;
  if exists (
    select from jsonb_array_elements(p_lines) as l(line)
    where case when jsonb_typeof(l.line) <> 'object' then true
      else l.line - 'variant_id' - 'quantity' <> '{}'::jsonb
        or jsonb_typeof(l.line->'quantity') is distinct from 'number'
        or coalesce(l.line->>'quantity', '') !~ '^[1-9][0-9]{0,3}$'
        or jsonb_typeof(l.line->'variant_id') is distinct from 'string'
    end
  ) then
    raise exception 'Each line requires only a variant ID and integer quantity' using errcode = '22023';
  end if;
  if p_walk_in then
    if p_branch is null or not kph_private.can_operate_branch(p_branch) then
      raise exception 'Walk-in orders require an assigned branch' using errcode = '42501';
    end if;
  else
    select c.id into customer_key from public.customers c
    where c.auth_user_id = caller and c.archived_at is null;
    if not found then raise exception 'Linked customer required' using errcode = '42501'; end if;
  end if;

  payload := jsonb_build_array(
    p_lines, p_method, p_payment, p_contact, p_destination, p_zone, p_branch,
    p_pickup_date, voucher_code, p_walk_in
  );
  insert into kph_private.order_request_keys(actor_id, request_key, request_payload)
  values (caller, p_key, payload)
  on conflict (actor_id, request_key) do nothing;
  select * into strict prior from kph_private.order_request_keys k
  where k.actor_id = caller and k.request_key = p_key for update;
  if prior.request_payload <> payload then
    raise exception 'Order request key was used with different details' using errcode = '22023';
  end if;
  if prior.order_id is not null then return prior.order_id; end if;

  calculated := kph_private.calculate_order(p_lines,p_method,p_payment,p_destination,p_zone,p_branch,
    p_pickup_date,p_voucher,p_walk_in,customer_key,true);
  cart := calculated->'cart';
  branch_key := (calculated->>'branch')::uuid;
  destination := calculated->'destination';
  subtotal := (calculated->>'subtotal')::bigint;
  discount := (calculated->>'discount')::bigint;
  shipping := (calculated->>'shipping')::bigint;

  if p_payment in ('gcash', 'maya', 'bank_transfer') then
    select statement_timestamp() + electronic_expiry into strict expires_at from public.business_settings;
  end if;

  insert into public.orders (
    customer_id, branch_id, placed_by, walk_in, method, contact_snapshot, destination_snapshot,
    shipping_zone_id, shipping_rule_version, preferred_pickup_date, unpaid_expires_at,
    subtotal_centavos, discount_centavos, shipping_centavos, voucher_snapshot
  ) values (
    customer_key, branch_key, caller, p_walk_in, p_method, p_contact, destination,
    p_zone, (calculated->>'rules_version')::int, p_pickup_date, expires_at, subtotal, discount, shipping,
    nullif(calculated->'voucher_snapshot','null'::jsonb)
  ) returning id into order_key;
  insert into public.order_items (
    order_id, variant_id, name_snapshot, artist_snapshot, sku_snapshot, variant_snapshot, quantity, unit_price_centavos
  )
  select order_key, l.variant_id, l.name, l.artist, l.sku, l.label, l.quantity, l.price_centavos
  from jsonb_to_recordset(cart) as l(
    variant_id uuid, name text, artist text, sku text, label text, quantity integer, price_centavos bigint
  );

  update public.inventory i set reserved = i.reserved + l.quantity from public.order_items l
  where l.order_id = order_key and i.branch_id = branch_key and i.variant_id = l.variant_id;
  insert into public.inventory_reservations(order_id, branch_id, variant_id, quantity)
  select order_key, branch_key, l.variant_id, l.quantity from public.order_items l where l.order_id = order_key;
  insert into public.inventory_movements(branch_id, variant_id, order_id, actor_id, reason, on_hand_delta, reserved_delta)
  select branch_key, l.variant_id, order_key, caller, 'Order placed', 0, l.quantity
  from public.order_items l where l.order_id = order_key;
  if calculated->>'voucher_id' is not null then
    insert into public.voucher_redemptions(order_id, voucher_id, customer_id) values (order_key, (calculated->>'voucher_id')::uuid, customer_key);
  end if;
  insert into public.payments(order_id, method, expected_centavos)
  values (order_key, p_payment, subtotal - discount + shipping);

  perform kph_private.record_order_event(order_key, null, 'placed', null, null, 'Order placed', 'order_placed');
  insert into public.order_events(order_id, actor_id, new_payment, reason)
  values (order_key, caller, 'unpaid', 'Initial payment state');
  update kph_private.order_request_keys k set order_id = order_key
  where k.actor_id = caller and k.request_key = p_key;
  return order_key;
end;
$$;


commit;


-- ===== 20261211001700_customer_bags_and_checkout.sql =====
begin;

create table kph_private.customer_bags (
  customer_id uuid primary key references public.customers(id) on delete cascade,
  revision integer not null default 0,
  lines jsonb not null default '[]'
);

create table kph_private.checkout_submissions (
  customer_id uuid references public.customers(id) on delete cascade,
  request_id uuid,
  review_key text not null,
  order_id uuid unique references public.orders(id),
  primary key (customer_id, request_id)
);

-- Delivery matches approved address rules on the server. Only fictional mappings are seeded here.
create table kph_private.checkout_delivery_areas (
  city text not null,
  province text not null,
  postal_code text not null,
  zone_id uuid not null references public.shipping_zones(id),
  primary key (city, province, postal_code)
);
insert into kph_private.checkout_delivery_areas(city,province,postal_code,zone_id)
select case code when 'dev-cod' then 'fixture city' else 'fixture delivery city' end,
       'fixture province','0000',id
from public.shipping_zones where code in ('dev-cod','dev-delivery') and name like 'DEV ONLY %';

alter table kph_private.customer_bags enable row level security;
alter table kph_private.checkout_submissions enable row level security;
alter table kph_private.checkout_delivery_areas enable row level security;
revoke all on kph_private.customer_bags,kph_private.checkout_submissions,kph_private.checkout_delivery_areas
from public,anon,authenticated;

create function kph_private.checkout_customer()
returns uuid language plpgsql security definer set search_path = ''
as $$
declare customer uuid;
begin
  select customer_id into customer from public.read_account_access() where access_role='customer';
  if customer is null then raise exception 'A verified customer account is required' using errcode='42501'; end if;
  return customer;
end;
$$;

create function kph_private.valid_bag(p_lines jsonb)
returns void language plpgsql set search_path = ''
as $$
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) > 100 then
    raise exception 'A bag can have at most 100 variants' using errcode='22023';
  end if;
  if exists (
    select from jsonb_to_recordset(p_lines) l("variantId" uuid, quantity numeric)
    where l."variantId" is null or l.quantity is null or l.quantity <> trunc(l.quantity) or l.quantity not between 1 and 1000
  ) or exists (
    select from jsonb_to_recordset(p_lines) l("variantId" uuid) group by l."variantId" having count(*) > 1
  ) then raise exception 'Invalid bag variant or quantity' using errcode='22023'; end if;
end;
$$;

create function public.read_checkout_bag()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce((select jsonb_build_object('revision',b.revision,'lines',b.lines)
    from kph_private.customer_bags b where b.customer_id = c.id),
    jsonb_build_object('revision',0,'lines','[]'::jsonb))
  from kph_private.checkout_customer() c(id);
$$;

create function public.write_checkout_bag(p_lines jsonb,p_revision integer,p_merge boolean default false)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  customer uuid := kph_private.checkout_customer();
  bag kph_private.customer_bags%rowtype;
  next_lines jsonb;
begin
  perform kph_private.valid_bag(p_lines);
  insert into kph_private.customer_bags(customer_id) values (customer) on conflict do nothing;
  select * into strict bag from kph_private.customer_bags where customer_id=customer for update;
  if bag.revision is distinct from p_revision then
    raise exception 'Your bag changed in another tab. Review it and try again.' using errcode='40001';
  end if;
  with previous as (select * from jsonb_to_recordset(bag.lines) l("variantId" uuid,quantity integer,"priceAtAdd" bigint)),
  requested as (
    select l."variantId" as variant, l.quantity from jsonb_to_recordset(p_lines) l("variantId" uuid,quantity integer)
    union all select l."variantId",l.quantity from previous l where p_merge
  ), merged as (select variant,max(quantity) as quantity from requested group by variant)
  select coalesce(jsonb_agg(jsonb_build_object(
    'productId',v.product_id,'variantId',v.id,'quantity',m.quantity,
    'priceAtAdd',coalesce(old."priceAtAdd",v.price_centavos)) order by v.id),'[]'::jsonb)
  into next_lines from merged m join public.product_variants v on v.id=m.variant
  join public.products p on p.id=v.product_id join public.categories c on c.id=p.category_id
  left join previous old on old."variantId"=v.id
  where old."variantId" is not null or (v.sellable and p.published and p.archived_at is null and not c.display_only);

  perform kph_private.valid_bag(next_lines);
  if next_lines is distinct from bag.lines then
    update kph_private.customer_bags set lines=next_lines,revision=revision+1 where customer_id=customer returning * into bag;
  end if;
  return jsonb_build_object('revision',bag.revision,'lines',bag.lines);
end;
$$;

-- Public customers can ask if a quantity is possible, without seeing stock counts per branch.
create function public.review_storefront_bag(p_lines jsonb)
returns table(variant_id uuid, price_centavos bigint, availability text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform kph_private.valid_bag(p_lines);
  return query select l."variantId",
    case when p.id is not null and c.id is not null then v.price_centavos end,
    case when p.id is null or c.id is null then 'unavailable'
      when exists (select from public.inventory i join public.branches b on b.id=i.branch_id and b.active
                    where i.variant_id=v.id and i.available>=l.quantity) then 'available'
      when exists (select from public.inventory i join public.branches b on b.id=i.branch_id and b.active
                    where i.variant_id=v.id and i.available>0) then 'insufficient'
      else 'sold_out' end
  from jsonb_to_recordset(p_lines) l("variantId" uuid,quantity integer)
  left join public.product_variants v on v.id=l."variantId" and v.sellable
  left join public.products p on p.id=v.product_id and p.published and p.archived_at is null
  left join public.categories c on c.id=p.category_id and not c.display_only;
end;
$$;

create function public.read_checkout_options()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare customer uuid := kph_private.checkout_customer();
begin
  return jsonb_build_object(
    'pickup',coalesce((select jsonb_agg(jsonb_build_object('id', b.id,'name',b.name,'address',l.address) order by b.delivery_priority)
      from public.branches b join public.pickup_locations l on l.branch_id=b.id where b.active and l.enabled),'[]'::jsonb),
    'fixture_account',exists(select from public.customers c where c.id=customer and c.email in
      ('phase6-customer-a@example.invalid','phase6-customer-b@example.invalid','dev-customer-a@example.invalid','dev-customer-b@example.invalid')),
    'recipient',(select display_name from public.customers where id=customer),
    'phone',(select phone from public.customers where id=customer)
  );
end;
$$;

create function kph_private.checkout_details(
  p_customer uuid,p_method public.fulfillment_method,p_address uuid,p_branch uuid,
  p_name text,p_phone text,p_notes text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  address_fields jsonb;
  zone uuid;
begin
  if char_length(coalesce(p_notes,'')) > 500 then raise exception 'Keep order notes within 500 characters.' using errcode='22023'; end if;
  if p_method='delivery' then
    select a.address into address_fields from public.customer_addresses a
      where a.id=p_address and a.customer_id=p_customer for share;
    if not found then raise exception 'Select an address from your own address book.' using errcode='42501'; end if;
    if exists (select from unnest(array['recipient','phone','street','city','province','postalCode']) f(key)
               where nullif(btrim(address_fields->>f.key),'') is null) then
      raise exception 'Complete the recipient, phone and delivery address in your address book.' using errcode='22023';
    end if;
    select a.zone_id into zone from kph_private.checkout_delivery_areas a
      join public.shipping_zones z on z.id=a.zone_id and z.enabled
      where a.city=lower(btrim(address_fields->>'city')) and a.province=lower(btrim(address_fields->>'province'))
        and a.postal_code=btrim(address_fields->>'postalCode') for share of a,z;
    if not found then raise exception 'Delivery is unavailable for this address. Choose an approved test address or pickup.' using errcode='22023'; end if;
    p_name := address_fields->>'recipient';
    p_phone := address_fields->>'phone';
  elsif p_method='pickup' then
    if p_branch is null then raise exception 'Select a pickup branch.' using errcode='22023'; end if;
  else
    raise exception 'Select delivery or pickup.' using errcode='22023';
  end if;
  if nullif(btrim(p_name),'') is null or nullif(btrim(p_phone),'') is null then
    raise exception 'Enter the recipient name and phone number.' using errcode='22023';
  end if;
  return jsonb_build_object(
    'contact',jsonb_strip_nulls(jsonb_build_object('name',btrim(p_name),'phone',btrim(p_phone),'notes',nullif(btrim(p_notes),''))),
    'address',address_fields,'zone',zone
  );
end;
$$;

create function kph_private.order_review_key(
  p_items jsonb,p_branch uuid,p_method public.fulfillment_method,p_payment public.payment_method,
  p_contact jsonb,p_destination jsonb,p_date date,p_voucher jsonb,p_subtotal bigint,p_discount bigint,p_shipping bigint
) returns text language sql immutable set search_path = ''
as $$
  select md5(jsonb_build_array(
    (select jsonb_agg(jsonb_build_array(l.variant_id,l.quantity,l.price_centavos) order by l.variant_id)
     from jsonb_to_recordset(p_items) l(variant_id uuid,quantity integer,price_centavos bigint)),
    p_branch,p_method,p_payment,p_contact,p_destination,p_date,nullif(p_voucher,'null'::jsonb),
    p_subtotal,p_discount,p_shipping
  )::text);
$$;

create function public.review_checkout(
  p_revision integer,p_method public.fulfillment_method,p_payment public.payment_method,
  p_address uuid default null,p_branch uuid default null,p_date date default null,
  p_voucher text default null,p_name text default '',p_phone text default '',p_notes text default ''
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  customer uuid := kph_private.checkout_customer();
  bag kph_private.customer_bags%rowtype;
  order_lines jsonb;
  details jsonb;
  calculation jsonb;
  branch_name text;
begin
  select * into bag from kph_private.customer_bags where customer_id=customer;
  if not found or bag.lines='[]'::jsonb then raise exception 'Add items before checkout.' using errcode='22023'; end if;
  if bag.revision is distinct from p_revision then raise exception 'Your bag changed. Review the latest items.' using errcode='40001'; end if;
  if p_payment is null then raise exception 'Select a payment method.' using errcode='22023'; end if;
  details := kph_private.checkout_details(customer,p_method,p_address,p_branch,p_name,p_phone,p_notes);
  select jsonb_agg(jsonb_build_object('variant_id',l."variantId",'quantity',l.quantity) order by l."variantId")
  into order_lines from jsonb_to_recordset(bag.lines) l("variantId" uuid,quantity integer);
  calculation := kph_private.calculate_order(order_lines,p_method,p_payment,nullif(details->'address','null'::jsonb),
    (details->>'zone')::uuid,p_branch,p_date,p_voucher,false,customer,false);
  select name into branch_name from public.branches where id=(calculation->>'branch')::uuid;
  return (calculation - 'destination' - 'voucher_id' - 'rules_version') || jsonb_build_object(
    'branch_name',branch_name,
    'key',kph_private.order_review_key(calculation->'cart',(calculation->>'branch')::uuid,p_method,p_payment,
      details->'contact',calculation->'destination',p_date,calculation->'voucher_snapshot',
      (calculation->>'subtotal')::bigint,(calculation->>'discount')::bigint,(calculation->>'shipping')::bigint));
end;
$$;

create function public.submit_checkout(
  p_request uuid,p_expected text,p_revision integer,p_method public.fulfillment_method,p_payment public.payment_method,
  p_address uuid default null,p_branch uuid default null,p_date date default null,
  p_voucher text default null,p_name text default '',p_phone text default '',p_notes text default ''
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  customer uuid := kph_private.checkout_customer();
  submission kph_private.checkout_submissions%rowtype;
  bag kph_private.customer_bags%rowtype;
  order_lines jsonb;
  placed_lines jsonb;
  details jsonb;
  placed_order uuid;
  placed public.orders%rowtype;
begin
  -- Hosted placement is restricted to the existing fictional development customers.
  if not exists (select from public.customers c where c.id=customer and c.email in
    ('phase6-customer-a@example.invalid','phase6-customer-b@example.invalid','dev-customer-a@example.invalid','dev-customer-b@example.invalid')) then
    raise exception 'Order placement is enabled only for fictional development customers.' using errcode='42501';
  end if;
  if p_request is null or p_expected is null or p_expected !~ '^[a-f0-9]{32}$' then
    raise exception 'Review the current total before placing the order.' using errcode='22023';
  end if;
  insert into kph_private.checkout_submissions(customer_id,request_id,review_key)
    values (customer,p_request,p_expected) on conflict do nothing;
  select * into strict submission from kph_private.checkout_submissions
    where customer_id=customer and request_id=p_request for update;
  if submission.review_key is distinct from p_expected then
    raise exception 'This checkout request belongs to a different review.' using errcode='22023';
  end if;
  if submission.order_id is not null then return submission.order_id; end if;
  select * into bag from kph_private.customer_bags where customer_id=customer for update;
  if not found or bag.revision is distinct from p_revision then
    raise exception 'Your bag changed. Review the latest items.' using errcode='40001';
  end if;
  details := kph_private.checkout_details(customer,p_method,p_address,p_branch,p_name,p_phone,p_notes);
  select jsonb_agg(jsonb_build_object('variant_id',l."variantId",'quantity',l.quantity) order by l."variantId")
  into order_lines from jsonb_to_recordset(bag.lines) l("variantId" uuid,quantity integer);
  placed_order := public.place_order(p_request,order_lines,p_method,p_payment,details->'contact',
    nullif(details->'address','null'::jsonb),(details->>'zone')::uuid,p_branch,p_date,p_voucher,false);
  select * into strict placed from public.orders where id=placed_order and customer_id=customer;
  select jsonb_agg(jsonb_build_object('variant_id',i.variant_id,'quantity',i.quantity,'price_centavos',i.unit_price_centavos))
  into placed_lines from public.order_items i where i.order_id=placed_order;
  if kph_private.order_review_key(placed_lines,placed.branch_id,placed.method,p_payment,placed.contact_snapshot,
    placed.destination_snapshot,placed.preferred_pickup_date,placed.voucher_snapshot,placed.subtotal_centavos,
    placed.discount_centavos,placed.shipping_centavos) is distinct from p_expected then
    raise exception 'Prices, availability or checkout details changed. Review the updated order before confirming.' using errcode='22023';
  end if;
  update kph_private.checkout_submissions set order_id=placed_order where customer_id=customer and request_id=p_request;
  update kph_private.customer_bags set lines='[]',revision=revision+1 where customer_id=customer;
  return placed_order;
end;
$$;

create function public.find_checkout_order(p_request uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select s.order_id from kph_private.checkout_submissions s
  where s.customer_id=(select kph_private.checkout_customer()) and s.request_id=p_request;
$$;

revoke execute on function kph_private.checkout_customer(),kph_private.valid_bag(jsonb),
  kph_private.checkout_details(uuid,public.fulfillment_method,uuid,uuid,text,text,text),
  kph_private.order_review_key(jsonb,uuid,public.fulfillment_method,public.payment_method,jsonb,jsonb,date,jsonb,bigint,bigint,bigint)
from public,anon,authenticated;
revoke execute on function public.read_checkout_bag(),public.write_checkout_bag(jsonb,integer,boolean),
  public.review_storefront_bag(jsonb),public.read_checkout_options(),public.find_checkout_order(uuid),
  public.review_checkout(integer,public.fulfillment_method,public.payment_method,uuid,uuid,date,text,text,text,text),
  public.submit_checkout(uuid,text,integer,public.fulfillment_method,public.payment_method,uuid,uuid,date,text,text,text,text)
from public,anon,authenticated;
grant execute on function public.review_storefront_bag(jsonb) to anon,authenticated;
grant execute on function public.read_checkout_bag(),public.write_checkout_bag(jsonb,integer,boolean),
  public.read_checkout_options(),public.find_checkout_order(uuid),
  public.review_checkout(integer,public.fulfillment_method,public.payment_method,uuid,uuid,date,text,text,text,text),
  public.submit_checkout(uuid,text,integer,public.fulfillment_method,public.payment_method,uuid,uuid,date,text,text,text,text)
to authenticated;

commit;


-- ===== 20261211001800_require_verified_checkout_entry.sql =====
begin;

-- Keep the original transaction and lock ordering. Only the scoped checkout
-- entry point can derive a customer's delivery zone from an owned address.
alter function public.place_order(uuid,jsonb,public.fulfillment_method,public.payment_method,jsonb,jsonb,uuid,uuid,date,text,boolean)
  set schema kph_private;
revoke execute on function kph_private.place_order(uuid,jsonb,public.fulfillment_method,public.payment_method,jsonb,jsonb,uuid,uuid,date,text,boolean)
from public,anon,authenticated;

create function public.place_order(
  p_key uuid,p_lines jsonb,p_method public.fulfillment_method,p_payment public.payment_method,p_contact jsonb,
  p_destination jsonb default null,p_zone uuid default null,p_branch uuid default null,
  p_pickup_date date default null,p_voucher text default null,p_walk_in boolean default false
) returns uuid language plpgsql security definer set search_path = ''
as $$
begin
  if p_walk_in is distinct from true then
    raise exception 'Use the verified customer checkout to place online orders.' using errcode='42501';
  end if;
  return kph_private.place_order(p_key,p_lines,p_method,p_payment,p_contact,p_destination,p_zone,p_branch,p_pickup_date,p_voucher,true);
end;
$$;
revoke execute on function public.place_order(uuid,jsonb,public.fulfillment_method,public.payment_method,jsonb,jsonb,uuid,uuid,date,text,boolean)
from public,anon,authenticated;
grant execute on function public.place_order(uuid,jsonb,public.fulfillment_method,public.payment_method,jsonb,jsonb,uuid,uuid,date,text,boolean)
to authenticated;

create or replace function public.submit_checkout(
  p_request uuid,p_expected text,p_revision integer,p_method public.fulfillment_method,p_payment public.payment_method,
  p_address uuid default null,p_branch uuid default null,p_date date default null,
  p_voucher text default null,p_name text default '',p_phone text default '',p_notes text default ''
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  customer uuid := kph_private.checkout_customer();
  submission kph_private.checkout_submissions%rowtype;
  bag kph_private.customer_bags%rowtype;
  order_lines jsonb;
  placed_lines jsonb;
  details jsonb;
  placed_order uuid;
  placed public.orders%rowtype;
begin
  -- Hosted placement is restricted to the existing fictional development customers.
  if not exists (select from public.customers c where c.id=customer and c.email in
    ('phase6-customer-a@example.invalid','phase6-customer-b@example.invalid','dev-customer-a@example.invalid','dev-customer-b@example.invalid')) then
    raise exception 'Order placement is enabled only for fictional development customers.' using errcode='42501';
  end if;
  if p_request is null or p_expected is null or p_expected !~ '^[a-f0-9]{32}$' then
    raise exception 'Review the current total before placing the order.' using errcode='22023';
  end if;
  insert into kph_private.checkout_submissions(customer_id,request_id,review_key)
    values (customer,p_request,p_expected) on conflict do nothing;
  select * into strict submission from kph_private.checkout_submissions
    where customer_id=customer and request_id=p_request for update;
  if submission.review_key is distinct from p_expected then
    raise exception 'This checkout request belongs to a different review.' using errcode='22023';
  end if;
  if submission.order_id is not null then return submission.order_id; end if;
  select * into bag from kph_private.customer_bags where customer_id=customer for update;
  if not found or bag.revision is distinct from p_revision then
    raise exception 'Your bag changed. Review the latest items.' using errcode='40001';
  end if;
  details := kph_private.checkout_details(customer,p_method,p_address,p_branch,p_name,p_phone,p_notes);
  select jsonb_agg(jsonb_build_object('variant_id',l."variantId",'quantity',l.quantity) order by l."variantId")
  into order_lines from jsonb_to_recordset(bag.lines) l("variantId" uuid,quantity integer);
  placed_order := kph_private.place_order(p_request,order_lines,p_method,p_payment,details->'contact',
    nullif(details->'address','null'::jsonb),(details->>'zone')::uuid,p_branch,p_date,p_voucher,false);
  select * into strict placed from public.orders where id=placed_order and customer_id=customer;
  select jsonb_agg(jsonb_build_object('variant_id',i.variant_id,'quantity',i.quantity,'price_centavos',i.unit_price_centavos))
  into placed_lines from public.order_items i where i.order_id=placed_order;
  if kph_private.order_review_key(placed_lines,placed.branch_id,placed.method,p_payment,placed.contact_snapshot,
    placed.destination_snapshot,placed.preferred_pickup_date,placed.voucher_snapshot,placed.subtotal_centavos,
    placed.discount_centavos,placed.shipping_centavos) is distinct from p_expected then
    raise exception 'Prices, availability or checkout details changed. Review the updated order before confirming.' using errcode='22023';
  end if;
  update kph_private.checkout_submissions set order_id=placed_order where customer_id=customer and request_id=p_request;
  update kph_private.customer_bags set lines='[]',revision=revision+1 where customer_id=customer;
  return placed_order;
end;
$$;

commit;


-- ===== 20261211001900_order_workspace.sql =====
begin;

alter table public.payment_proofs add column submitted_reference text
  check (submitted_reference is null or char_length(btrim(submitted_reference)) between 1 and 200);

-- Keep compatibility with already registered proofs and the Phase 5 entry point.
create function public.register_payment_proof(p_order uuid, p_object text, p_reference text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  proof uuid;
  submitted text;
begin
  if p_reference is null or char_length(btrim(p_reference)) not between 1 and 200 then
    raise exception 'Enter the payment transaction reference' using errcode = '22023';
  end if;
  proof := public.submit_payment_proof(p_order, p_object);
  select submitted_reference into strict submitted from public.payment_proofs where id = proof;
  if submitted is null then
    update public.payment_proofs set submitted_reference = btrim(p_reference)
    where id = proof and reviewed_at is null;
  elsif submitted <> btrim(p_reference) then
    raise exception 'This proof already has a different reference' using errcode = '22023';
  end if;
  return proof;
end;
$$;

create function public.read_order_list(
  p_workspace boolean default false, p_query text default null, p_branch uuid default null,
  p_state public.fulfillment_state default null, p_limit integer default 30,
  p_before_date timestamptz default null, p_before_id uuid default null
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if (p_before_date is null) <> (p_before_id is null) then
    raise exception 'Both order cursor fields are required' using errcode = '22023';
  end if;
  if not coalesce(kph_private.is_verified(), false) or
    (p_workspace and p_branch is not null and not coalesce(kph_private.can_operate_branch(p_branch), false))
  then raise exception 'Order access denied' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(result) order by result.placed_at desc, result.id desc) from (
      select o.id, o.reference, o.placed_at, o.method, o.fulfillment, o.payment, o.total_centavos,
        b.name as branch, case when p_workspace then o.contact_snapshot->>'name' end as customer,
        (select string_agg(distinct li.name_snapshot, ', ' order by li.name_snapshot)
          from public.order_items li where li.order_id=o.id) as items,
        (select sum(li.quantity) from public.order_items li where li.order_id=o.id) as units
      from public.orders o join public.branches b on b.id=o.branch_id
      where (case when p_workspace then kph_private.can_operate_branch(o.branch_id) else kph_private.owns_order(o.id) end)
        and (p_branch is null or o.branch_id=p_branch)
        and (p_state is null or o.fulfillment=p_state)
        and (p_before_date is null or (o.placed_at,o.id)<(p_before_date,p_before_id))
        and (nullif(btrim(p_query),'') is null or strpos(lower(o.reference),lower(btrim(p_query)))>0
          or (p_workspace and strpos(lower(o.contact_snapshot->>'name'),lower(btrim(p_query)))>0)
          or exists (select from public.order_items li where li.order_id=o.id
            and strpos(lower(li.name_snapshot),lower(btrim(p_query)))>0))
      order by o.placed_at desc,o.id desc limit greatest(1,least(coalesce(p_limit,30),100))
    ) result
  ), '[]'::jsonb);
end;
$$;

create function public.read_order_detail(p_key text, p_workspace boolean default false)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  o public.orders%rowtype;
  pay public.payments%rowtype;
  admin_view boolean := p_workspace and coalesce(kph_private.is_admin(), false);
  private_view boolean := admin_view or not p_workspace;
begin
  select target.* into o from public.orders target
  where (target.id = case when p_key ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then p_key::uuid end
    or target.reference = upper(btrim(p_key)))
    and (case when p_workspace then kph_private.can_operate_branch(target.branch_id) else kph_private.owns_order(target.id) end);
  if not found then return null; end if;
  select * into strict pay from public.payments where order_id=o.id;
  return jsonb_build_object(
    'id',o.id,'reference',o.reference,'placed_at',o.placed_at,'method',o.method,'fulfillment',o.fulfillment,
    'payment',o.payment,'subtotal_centavos',o.subtotal_centavos,'discount_centavos',o.discount_centavos,
    'shipping_centavos',o.shipping_centavos,'total_centavos',o.total_centavos,'payment_method',pay.method,
    'deadline',o.unpaid_expires_at,'ready_notice_issued_at',o.ready_notice_issued_at,
    'branch',(select name from public.branches where id=o.branch_id),
    'contact',o.contact_snapshot,'destination',o.destination_snapshot,
    'lines',coalesce((select jsonb_agg(jsonb_build_object('variant_id',li.variant_id,'name',li.name_snapshot,
      'sku',li.sku_snapshot,'variant',li.variant_snapshot,'quantity',li.quantity,'unit_centavos',li.unit_price_centavos)
      order by li.name_snapshot,li.variant_id) from public.order_items li where li.order_id=o.id),'[]'::jsonb),
    'shipment',(select to_jsonb(s)-'order_id' from public.shipments s where s.order_id=o.id),
    'timeline',coalesce((select jsonb_agg(
      jsonb_build_object('id',e.id,'fulfillment',e.new_fulfillment,'payment',e.new_payment,'at',e.occurred_at)
      || case when admin_view then jsonb_build_object('actor',e.actor_id,'reason',e.reason) else '{}'::jsonb end
      order by e.occurred_at,e.id) from public.order_events e where e.order_id=o.id),'[]'::jsonb),
    'proofs',case when private_view then coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'object_name',p.object_name,
      'submitted_reference',p.submitted_reference,'submitted_at',p.submitted_at,'reviewed_at',p.reviewed_at,
      'accepted',p.accepted,'rejection_reason',p.rejection_reason)
      order by p.submitted_at desc,p.id desc) from public.payment_proofs p where p.payment_id=pay.id),'[]'::jsonb) else '[]'::jsonb end,
    'cancellations',case when private_view then coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'state',r.state,'reason',r.reason)
      order by r.created_at desc,r.id desc) from public.cancellation_requests r where r.order_id=o.id),'[]'::jsonb) else '[]'::jsonb end,
    'claims',case when private_view then coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'state',c.state,'reason',c.reason,
      'evidence',coalesce((select jsonb_agg(ev.object_name order by ev.created_at,ev.id) from public.claim_evidence ev where ev.claim_id=c.id),'[]'::jsonb))
      order by c.created_at desc,c.id desc) from public.claims c where c.order_id=o.id),'[]'::jsonb) else '[]'::jsonb end,
    'receipts',case when admin_view then coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,
      'amount_centavos',e.amount_centavos,'reference',e.transaction_reference,'at',e.occurred_at,'actor',e.recorded_by)
      order by e.occurred_at,e.id) from public.payment_events e where e.payment_id=pay.id),'[]'::jsonb) else '[]'::jsonb end,
    'refunds',case when private_view then coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'state',r.state,
      'amount_centavos',r.amount_centavos,'at',r.created_at,'completed_at',r.completed_at,
      'receipt_id',case when admin_view then r.payment_event_id end)
      order by r.created_at,r.id) from public.refunds r join public.payment_events e on e.id=r.payment_event_id
      where e.payment_id=pay.id),'[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

create function public.mark_order_notification_read(p_notification uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.notifications n set read_at=coalesce(n.read_at,clock_timestamp())
  where n.id=p_notification and kph_private.owns_customer(n.customer_id) and kph_private.owns_order(n.order_id);
  if not found then raise exception 'Notification access denied' using errcode = '42501'; end if;
end;
$$;

revoke execute on function public.register_payment_proof(uuid,text,text),
  public.read_order_list(boolean,text,uuid,public.fulfillment_state,integer,timestamptz,uuid),
  public.read_order_detail(text,boolean), public.mark_order_notification_read(uuid)
  from public, anon, authenticated;
grant execute on function public.register_payment_proof(uuid,text,text),
  public.read_order_list(boolean,text,uuid,public.fulfillment_state,integer,timestamptz,uuid),
  public.read_order_detail(text,boolean), public.mark_order_notification_read(uuid) to authenticated;

commit;


-- ===== 20261211002000_acknowledge_in_app_order_notice.sql =====
begin;

create or replace function public.mark_order_notification_read(p_notification uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  notice public.notifications%rowtype;
begin
  update public.notifications n set read_at=coalesce(n.read_at,clock_timestamp())
  where n.id=p_notification and kph_private.owns_customer(n.customer_id) and kph_private.owns_order(n.order_id)
  returning n.* into notice;
  if not found then raise exception 'Notification access denied' using errcode = '42501'; end if;

  -- A customer's explicit acknowledgment confirms only the in-app channel.
  update kph_private.notification_outbox
  set delivered_at=notice.read_at, delivery_reference='customer_acknowledged', leased_until=null, last_error=null
  where notification_id=notice.id and channel='in_app' and delivered_at is null;

  if notice.kind='order_ready_for_pickup' then
    update public.orders set ready_notice_issued_at=greatest(ready_at,notice.read_at)
    where id=notice.order_id and ready_at is not null and ready_notice_issued_at is null;
  end if;
end;
$$;

commit;


-- ===== 20261211002100_consistent_payment_review_replay.sql =====
begin;

create or replace function public.review_payment_proof(
  p_proof uuid, p_accept boolean, p_reason text, p_received bigint default null, p_reference text default null
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  proof public.payment_proofs%rowtype;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if p_accept is null or nullif(btrim(p_reason), '') is null then raise exception 'Decision and reason required' using errcode = '22023'; end if;

  select o.* into target from public.orders o
  join public.payments p on p.order_id = o.id
  join public.payment_proofs pp on pp.payment_id = p.id
  where pp.id = p_proof and p.method in ('gcash','maya','bank_transfer') for update of o;
  if not found then raise exception 'Unknown electronic proof' using errcode = '22023'; end if;
  select * into strict proof from public.payment_proofs where id = p_proof for update;
  if proof.accepted = p_accept then
    if p_accept and not exists (
      select from public.payment_events e where e.payment_id=proof.payment_id and e.kind='verified'
        and e.amount_centavos=p_received and e.transaction_reference=btrim(p_reference)
    ) then
      raise exception 'Proof already approved with a different amount or reference' using errcode = '22023';
    end if;
    return;
  end if;
  if proof.reviewed_at is not null or target.payment <> 'awaiting_verification' or target.fulfillment <> 'placed' then
    raise exception 'Proof cannot be reviewed in this state' using errcode = '22023';
  end if;
  if p_accept and (p_received is distinct from target.total_centavos or nullif(btrim(p_reference), '') is null) then
    raise exception 'Confirmed amount and reference must match the payable order' using errcode = '22023';
  end if;
  update public.payment_proofs
  set accepted = p_accept, reviewed_at = clock_timestamp(), reviewed_by = auth.uid(),
      rejection_reason = case when not p_accept then p_reason end
  where id = p_proof;
  if p_accept then
    insert into public.payment_events(payment_id, kind, amount_centavos, transaction_reference, recorded_by)
    values (proof.payment_id, 'verified', p_received, btrim(p_reference), auth.uid());
    perform kph_private.change_payment(target, 'paid', p_reason, 'payment_verified');
  else
    perform kph_private.change_payment(target, 'failed', p_reason, 'payment_rejected');
  end if;
end;
$$;

commit;


-- ===== 20261212000000_reporting_provenance.sql =====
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


-- ===== 20261212000100_inventory_report_movements.sql =====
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


-- ===== 20261212000200_business_reports.sql =====
begin;

create view kph_private.reportable_orders as
select o.* from public.orders o cross join kph_private.reporting_configuration config
where kph_private.report_includes(o.report_origin,config.environment);

-- One fact per received payment or completed refund. Order amounts belong to the first regular settlement only.
create view kph_private.report_payment_activity as
select e.id,e.occurred_at,o.id as order_id,o.branch_id,o.customer_id,p.method,e.kind,
  e.amount_centavos as amount,
  case when e.kind <> 'late_receipt' and e.id=(
    select first_event.id from public.payment_events first_event
    join public.payments attempt on attempt.id=first_event.payment_id
    where attempt.order_id=o.id and first_event.kind in ('verified','cash_settled')
    order by first_event.occurred_at,first_event.id limit 1
  ) then o.subtotal_centavos end as gross,
  o.discount_centavos as order_discount,o.shipping_centavos as order_shipping
from public.payment_events e join public.payments p on p.id=e.payment_id
join kph_private.reportable_orders o on o.id=p.order_id
union all
select r.id,r.completed_at,o.id,o.branch_id,o.customer_id,p.method,'refund',r.amount_centavos,null,0,0
from public.refunds r join public.payment_events e on e.id=r.payment_event_id
join public.payments p on p.id=e.payment_id join kph_private.reportable_orders o on o.id=p.order_id
where r.state='completed';

create function public.read_business_report(
  p_kind text, p_from date default null, p_to date default null, p_branch uuid default null,
  p_grain text default 'day', p_query text default null
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  environment text := kph_private.require_reporting_admin();
  starts timestamptz := p_from::timestamp at time zone 'Asia/Manila';
  ends timestamptz := (p_to+1)::timestamp at time zone 'Asia/Manila';
begin
  if p_from > p_to or p_kind is null or p_kind not in ('overview','sales','customers')
    or p_grain is null or p_grain not in ('day','month')
  then raise exception 'Invalid report selection' using errcode='22023'; end if;

  return (
    with events as materialized (
      select a.*, date_trunc(p_grain,a.occurred_at at time zone 'Asia/Manila')::date as bucket,
        case when a.kind='refund' then -a.amount else a.amount end as net
      from kph_private.report_payment_activity a
      where (p_branch is null or a.branch_id=p_branch)
        and (starts is null or a.occurred_at>=starts) and (ends is null or a.occurred_at<ends)
    ), totals as (
      select coalesce(sum(gross),0) as gross_merchandise,
        coalesce(sum(order_discount) filter (where gross is not null),0) as discounts,
        coalesce(sum(order_shipping) filter (where gross is not null),0) as shipping,
        coalesce(sum(amount) filter (where kind in ('verified','cash_settled')),0) as collections,
        coalesce(sum(amount) filter (where kind='late_receipt'),0) as late_receipts,
        coalesce(sum(amount) filter (where kind='refund'),0) as refunds,
        coalesce(sum(net),0) as net_collections,
        count(distinct order_id) filter (where kind in ('verified','cash_settled')) as settled_orders
      from events
    ), breakdown as (
      select branch_id,method,grouping(method) as by_branch,
        count(distinct order_id) filter (where kind in ('verified','cash_settled')) as settled_orders,
        coalesce(sum(gross),0) as gross_merchandise,
        coalesce(sum(order_discount) filter (where gross is not null),0) as discounts,
        coalesce(sum(order_shipping) filter (where gross is not null),0) as shipping,
        coalesce(sum(amount) filter (where kind in ('verified','cash_settled')),0) as collections,
        coalesce(sum(amount) filter (where kind='late_receipt'),0) as late_receipts,
        coalesce(sum(amount) filter (where kind='refund'),0) as refunds,
        sum(net) as net_collections
      from events group by grouping sets ((branch_id),(branch_id,method))
    ), buyers as (
      select customer_id, count(distinct order_id) filter (where kind in ('verified','cash_settled')) as settled_orders,
        coalesce(sum(amount) filter (where kind in ('verified','cash_settled')),0) as collections,
        coalesce(sum(amount) filter (where kind='late_receipt'),0) as late_receipts,
        coalesce(sum(amount) filter (where kind='refund'),0) as refunds, sum(net) as net_collections
      from events group by customer_id
    ), period_orders as (
      select count(*) as orders_placed,count(distinct o.customer_id) as linked_customers
      from kph_private.reportable_orders o where (p_branch is null or o.branch_id=p_branch)
        and (starts is null or o.placed_at>=starts) and (ends is null or o.placed_at<ends)
    ), trend as (
      select bucket,sum(net) as net_collections from events group by bucket
    ), recent as (
      select o.id,o.reference,o.placed_at,o.method,o.fulfillment,o.payment,o.total_centavos,b.name as branch,
        o.contact_snapshot->>'name' as customer,
        (select string_agg(distinct i.name_snapshot,', ' order by i.name_snapshot) from public.order_items i where i.order_id=o.id) as items,
        (select sum(i.quantity) from public.order_items i where i.order_id=o.id) as units
      from kph_private.reportable_orders o join public.branches b on b.id=o.branch_id
      where (p_branch is null or o.branch_id=p_branch) and (
        nullif(btrim(p_query),'') is null or strpos(lower(o.reference),lower(btrim(p_query)))>0
        or strpos(lower(o.contact_snapshot->>'name'),lower(btrim(p_query)))>0 or exists (
          select from public.order_items i where i.order_id=o.id and strpos(lower(i.name_snapshot),lower(btrim(p_query)))>0
        )
      ) order by o.placed_at desc,o.id desc limit 5
    )
    select jsonb_build_object('environment',environment,'totals',(select to_jsonb(t) from totals t)) ||
      case p_kind
        when 'sales' then jsonb_build_object('breakdown',coalesce((select jsonb_agg(
          to_jsonb(x)||jsonb_build_object('branch',b.name) order by b.delivery_priority,x.by_branch desc,x.method)
          from breakdown x join public.branches b on b.id=x.branch_id),'[]'::jsonb))
        when 'customers' then jsonb_build_object('buyers',coalesce((select jsonb_agg(
          to_jsonb(x)||jsonb_build_object('customer',coalesce(c.display_name,'Unlinked walk-ins'),'email',c.email)
          order by x.net_collections desc,x.customer_id) from buyers x left join public.customers c on c.id=x.customer_id),'[]'::jsonb))
        else jsonb_build_object('period_orders',(select to_jsonb(o) from period_orders o),
          'trend',coalesce((select jsonb_agg(to_jsonb(t) order by t.bucket) from trend t),'[]'::jsonb),
          'recent',coalesce((select jsonb_agg(to_jsonb(r) order by r.placed_at desc,r.id desc) from recent r),'[]'::jsonb))
      end
  );
end;
$$;

create function public.read_sales_report_activity(
  p_from date default null,p_to date default null,p_branch uuid default null,
  p_before_at timestamptz default null,p_before_id uuid default null,p_before_kind text default null
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  starts timestamptz := p_from::timestamp at time zone 'Asia/Manila';
  ends timestamptz := (p_to+1)::timestamp at time zone 'Asia/Manila';
begin
  perform kph_private.require_reporting_admin();
  if p_from > p_to or num_nonnulls(p_before_at,p_before_id,p_before_kind) not in (0,3) then
    raise exception 'Invalid sales report range or cursor' using errcode='22023';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.occurred_at desc,x.id desc,x.kind desc) from (
    select a.id,a.occurred_at,a.kind,a.method,o.reference,b.name as branch,
      coalesce(c.display_name,'Unlinked walk-in') as customer,o.fulfillment,
      (select string_agg(i.quantity::text || ' × ' || i.name_snapshot,', ' order by i.name_snapshot,i.variant_id)
        from public.order_items i where i.order_id=o.id) as items,
      coalesce(a.gross,0) as gross_merchandise,
      case when a.gross is null then 0 else a.order_discount end as discounts,
      case when a.gross is null then 0 else a.order_shipping end as shipping,
      case when a.kind in ('verified','cash_settled') then a.amount else 0 end as collections,
      case when a.kind='late_receipt' then a.amount else 0 end as late_receipts,
      case when a.kind='refund' then a.amount else 0 end as refunds,
      case when a.kind='refund' then -a.amount else a.amount end as net_collections
    from kph_private.report_payment_activity a join public.orders o on o.id=a.order_id
    join public.branches b on b.id=a.branch_id left join public.customers c on c.id=a.customer_id
    where (p_branch is null or a.branch_id=p_branch) and (starts is null or a.occurred_at>=starts)
      and (ends is null or a.occurred_at<ends)
      and (p_before_at is null or (a.occurred_at,a.id,a.kind)<(p_before_at,p_before_id,p_before_kind))
    order by a.occurred_at desc,a.id desc,a.kind desc limit 101
  ) x),'[]'::jsonb);
end;
$$;

create function public.read_best_sellers(p_from date default null,p_to date default null,p_branch uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  environment text := kph_private.require_reporting_admin();
  starts timestamptz := p_from::timestamp at time zone 'Asia/Manila';
  ends timestamptz := (p_to+1)::timestamp at time zone 'Asia/Manila';
begin
  if p_from > p_to then raise exception 'Invalid report range' using errcode='22023'; end if;
  return (
    with recognized as (
      select o.id,case when o.method='delivery' then s.dispatched_at else pickup.occurred_at end as fulfilled_at
      from kph_private.reportable_orders o left join public.shipments s on s.order_id=o.id
      left join lateral (
        select min(e.occurred_at) as occurred_at from public.order_events e
        where e.order_id=o.id and e.new_fulfillment='completed' and o.method='pickup'
      ) pickup on true
      where o.fulfillment<>'cancelled' and (p_branch is null or o.branch_id=p_branch) and exists (
        select from public.payments p join public.payment_events e on e.payment_id=p.id
        where p.order_id=o.id and e.kind in ('verified','cash_settled')
      )
    ), sold as (
      select i.variant_id,sum(i.quantity) as units,sum(i.quantity*i.unit_price_centavos) as gross
      from recognized f join public.inventory_reservations r on r.order_id=f.id and r.state='consumed'
      join public.order_items i using(order_id,variant_id)
      where f.fulfilled_at is not null and (starts is null or f.fulfilled_at>=starts) and (ends is null or f.fulfilled_at<ends)
      group by i.variant_id
    ), restocked as (
      select m.variant_id,sum(m.on_hand_delta) as restocks from kph_private.reportable_inventory_movements m
      join public.claims c on c.id=m.return_claim_id and c.state='approved' and c.inspected_at is not null
      where m.on_hand_delta>0 and (p_branch is null or m.branch_id=p_branch)
        and (starts is null or m.created_at>=starts) and (ends is null or m.created_at<ends)
      group by m.variant_id
    ), variants as (
      select v.id as variant_id,v.label as variant,v.sku,p.id as product_id,p.name as product,a.id as artist_id,a.name as artist,
        coalesce(s.units,0) as fulfilled_units,coalesce(s.gross,0) as gross_merchandise,coalesce(r.restocks,0) as restocked_units
      from sold s full join restocked r using(variant_id) join public.product_variants v on v.id=variant_id
      join public.products p on p.id=v.product_id left join public.artists a on a.id=p.artist_id
    ), products as (
      select product_id,product,sum(fulfilled_units) as fulfilled_units,sum(gross_merchandise) as gross_merchandise
      from variants where fulfilled_units>0 group by product_id,product
    ), artists as (
      select artist_id,coalesce(artist,'Unassigned') as artist,sum(fulfilled_units) as fulfilled_units,
        sum(gross_merchandise) as gross_merchandise from variants where fulfilled_units>0 group by artist_id,artist
    )
    select jsonb_build_object('environment',environment,
      'products',coalesce((select jsonb_agg(to_jsonb(p) order by p.fulfilled_units desc,p.gross_merchandise desc,p.product_id) from products p),'[]'::jsonb),
      'variants',coalesce((select jsonb_agg(to_jsonb(v) order by v.fulfilled_units desc,v.gross_merchandise desc,v.variant_id)
        from variants v where v.fulfilled_units>0),'[]'::jsonb),
      'artists',coalesce((select jsonb_agg(to_jsonb(a) order by a.fulfilled_units desc,a.gross_merchandise desc,a.artist_id) from artists a),'[]'::jsonb),
      'restocks',coalesce((select jsonb_agg(to_jsonb(v) order by v.restocked_units desc,v.variant_id)
        from variants v where v.restocked_units>0),'[]'::jsonb))
  );
end;
$$;

create function public.read_inventory_report_stock(p_branch uuid default null)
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
    )
    select jsonb_build_object('environment',environment,
      'low_stock_threshold',(select low_stock_threshold from public.business_settings),
      'rows',coalesce((select jsonb_agg(to_jsonb(s)||jsonb_build_object('available',s.on_hand-s.reserved)
        order by s.product,s.product_id,s.variant,s.variant_id,s.branch) from stock s),'[]'::jsonb))
  );
end;
$$;

revoke all on kph_private.reportable_orders,kph_private.report_payment_activity from public,anon,authenticated;
revoke execute on function public.read_business_report(text,date,date,uuid,text,text),
  public.read_sales_report_activity(date,date,uuid,timestamptz,uuid,text),public.read_best_sellers(date,date,uuid),
  public.read_inventory_report_stock(uuid) from public,anon,authenticated;
grant execute on function public.read_business_report(text,date,date,uuid,text,text),
  public.read_sales_report_activity(date,date,uuid,timestamptz,uuid,text),public.read_best_sellers(date,date,uuid),
  public.read_inventory_report_stock(uuid) to authenticated;

commit;


-- ===== 20261212000300_scope_legacy_reports.sql =====
begin;

create or replace function public.commerce_collections(p_from date,p_to date,p_branch uuid default null)
returns table (
  branch_id uuid, gross_merchandise_centavos bigint, merchandise_discounts_centavos bigint,
  net_merchandise_centavos bigint, shipping_collected_centavos bigint, collected_payments_centavos bigint,
  late_receipts_centavos bigint, completed_refunds_centavos bigint, net_collections_centavos bigint, pending_orders bigint
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  starts timestamptz := p_from::timestamp at time zone 'Asia/Manila';
  ends timestamptz := (p_to+1)::timestamp at time zone 'Asia/Manila';
begin
  perform kph_private.require_reporting_admin();
  if p_from is null or p_to is null or p_from>p_to then
    raise exception 'Valid inclusive Manila date range required' using errcode='22023';
  end if;
  return query
  with amounts as (
    select a.branch_id,sum(a.gross) as gross,sum(a.order_discount) filter (where a.gross is not null) as discount,
      sum(a.order_shipping) filter (where a.gross is not null) as shipping,
      sum(a.amount) filter (where a.kind in ('verified','cash_settled')) as collected,
      sum(a.amount) filter (where a.kind='late_receipt') as late,
      sum(a.amount) filter (where a.kind='refund') as refunds,
      sum(case when a.kind='refund' then -a.amount else a.amount end) as net
    from kph_private.report_payment_activity a
    where a.occurred_at>=starts and a.occurred_at<ends and (p_branch is null or a.branch_id=p_branch)
    group by a.branch_id
  ), pending as (
    select o.branch_id,count(*) as quantity from kph_private.reportable_orders o
    where o.placed_at>=starts and o.placed_at<ends and o.fulfillment not in ('completed','cancelled')
      and (p_branch is null or o.branch_id=p_branch) group by o.branch_id
  )
  select b.id,coalesce(a.gross,0)::bigint,coalesce(a.discount,0)::bigint,
    (coalesce(a.gross,0)-coalesce(a.discount,0))::bigint,coalesce(a.shipping,0)::bigint,coalesce(a.collected,0)::bigint,
    coalesce(a.late,0)::bigint,coalesce(a.refunds,0)::bigint,coalesce(a.net,0)::bigint,coalesce(p.quantity,0)
  from public.branches b left join amounts a on a.branch_id=b.id left join pending p on p.branch_id=b.id
  where p_branch is null or b.id=p_branch order by b.delivery_priority;
end;
$$;

create or replace function public.fulfilled_merchandise(p_from date,p_to date,p_branch uuid default null)
returns table (branch_id uuid,variant_id uuid,fulfilled_quantity bigint,gross_merchandise_centavos bigint)
language plpgsql stable security definer set search_path = ''
as $$
declare
  starts timestamptz := p_from::timestamp at time zone 'Asia/Manila';
  ends timestamptz := (p_to+1)::timestamp at time zone 'Asia/Manila';
begin
  perform kph_private.require_reporting_admin();
  if p_from is null or p_to is null or p_from>p_to then
    raise exception 'Valid inclusive Manila date range required' using errcode='22023';
  end if;
  return query
  select o.branch_id,i.variant_id,sum(i.quantity),sum(i.quantity*i.unit_price_centavos)::bigint
  from kph_private.reportable_orders o join public.inventory_reservations r on r.order_id=o.id and r.state='consumed'
  join public.order_items i on i.order_id=r.order_id and i.variant_id=r.variant_id
  where r.changed_at>=starts and r.changed_at<ends and (p_branch is null or o.branch_id=p_branch)
  group by o.branch_id,i.variant_id order by sum(i.quantity) desc,sum(i.quantity*i.unit_price_centavos) desc,i.variant_id,o.branch_id;
end;
$$;

commit;


-- ===== 20261212000400_financial_event_provenance.sql =====
begin;

alter table public.payment_events add column report_origin text
  check (report_origin in ('development','production','approved_import'));
alter table public.payment_events alter column report_origin set default kph_private.report_origin_for_write();
alter table public.refunds add column report_origin text
  check (report_origin in ('development','production','approved_import'));
alter table public.refunds alter column report_origin set default kph_private.report_origin_for_write();

create view kph_private.reportable_payment_events as
select e.* from public.payment_events e cross join kph_private.reporting_configuration config
where kph_private.report_includes(e.report_origin,config.environment);

create or replace view kph_private.report_payment_activity as
select e.id,e.occurred_at,o.id as order_id,o.branch_id,o.customer_id,p.method,e.kind,
  e.amount_centavos as amount,
  case when e.kind <> 'late_receipt' and e.id=(
    select first_event.id from kph_private.reportable_payment_events first_event
    join public.payments attempt on attempt.id=first_event.payment_id
    where attempt.order_id=o.id and first_event.kind in ('verified','cash_settled')
    order by first_event.occurred_at,first_event.id limit 1
  ) then o.subtotal_centavos end as gross,
  o.discount_centavos as order_discount,o.shipping_centavos as order_shipping
from kph_private.reportable_payment_events e join public.payments p on p.id=e.payment_id
join kph_private.reportable_orders o on o.id=p.order_id
union all
select r.id,r.completed_at,o.id,o.branch_id,o.customer_id,p.method,'refund',r.amount_centavos,null,0,0
from public.refunds r join kph_private.reportable_payment_events e on e.id=r.payment_event_id
join public.payments p on p.id=e.payment_id join kph_private.reportable_orders o on o.id=p.order_id
cross join kph_private.reporting_configuration config
where r.state='completed' and kph_private.report_includes(r.report_origin,config.environment);

-- Preserve the ranked report's function signature and use only settlements with eligible provenance.
create or replace function public.read_best_sellers(p_from date default null,p_to date default null,p_branch uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  environment text := kph_private.require_reporting_admin();
  starts timestamptz := p_from::timestamp at time zone 'Asia/Manila';
  ends timestamptz := (p_to+1)::timestamp at time zone 'Asia/Manila';
begin
  if p_from > p_to then raise exception 'Invalid report range' using errcode='22023'; end if;
  return (
    with recognized as (
      select o.id,case when o.method='delivery' then s.dispatched_at else pickup.occurred_at end as fulfilled_at
      from kph_private.reportable_orders o left join public.shipments s on s.order_id=o.id
      left join lateral (
        select min(e.occurred_at) as occurred_at from public.order_events e
        where e.order_id=o.id and e.new_fulfillment='completed' and o.method='pickup'
      ) pickup on true
      where o.fulfillment<>'cancelled' and (p_branch is null or o.branch_id=p_branch) and exists (
        select from public.payments p join kph_private.reportable_payment_events e on e.payment_id=p.id
        where p.order_id=o.id and e.kind in ('verified','cash_settled')
      )
    ), sold as (
      select i.variant_id,sum(i.quantity) as units,sum(i.quantity*i.unit_price_centavos) as gross
      from recognized f join public.inventory_reservations r on r.order_id=f.id and r.state='consumed'
      join public.order_items i using(order_id,variant_id)
      where f.fulfilled_at is not null and (starts is null or f.fulfilled_at>=starts) and (ends is null or f.fulfilled_at<ends)
      group by i.variant_id
    ), restocked as (
      select m.variant_id,sum(m.on_hand_delta) as restocks from kph_private.reportable_inventory_movements m
      join public.claims c on c.id=m.return_claim_id and c.state='approved' and c.inspected_at is not null
      where m.on_hand_delta>0 and (p_branch is null or m.branch_id=p_branch)
        and (starts is null or m.created_at>=starts) and (ends is null or m.created_at<ends)
      group by m.variant_id
    ), variants as (
      select v.id as variant_id,v.label as variant,v.sku,p.id as product_id,p.name as product,a.id as artist_id,a.name as artist,
        coalesce(s.units,0) as fulfilled_units,coalesce(s.gross,0) as gross_merchandise,coalesce(r.restocks,0) as restocked_units
      from sold s full join restocked r using(variant_id) join public.product_variants v on v.id=variant_id
      join public.products p on p.id=v.product_id left join public.artists a on a.id=p.artist_id
    ), products as (
      select product_id,product,sum(fulfilled_units) as fulfilled_units,sum(gross_merchandise) as gross_merchandise
      from variants where fulfilled_units>0 group by product_id,product
    ), artists as (
      select artist_id,coalesce(artist,'Unassigned') as artist,sum(fulfilled_units) as fulfilled_units,
        sum(gross_merchandise) as gross_merchandise from variants where fulfilled_units>0 group by artist_id,artist
    )
    select jsonb_build_object('environment',environment,
      'products',coalesce((select jsonb_agg(to_jsonb(p) order by p.fulfilled_units desc,p.gross_merchandise desc,p.product_id) from products p),'[]'::jsonb),
      'variants',coalesce((select jsonb_agg(to_jsonb(v) order by v.fulfilled_units desc,v.gross_merchandise desc,v.variant_id)
        from variants v where v.fulfilled_units>0),'[]'::jsonb),
      'artists',coalesce((select jsonb_agg(to_jsonb(a) order by a.fulfilled_units desc,a.gross_merchandise desc,a.artist_id) from artists a),'[]'::jsonb),
      'restocks',coalesce((select jsonb_agg(to_jsonb(v) order by v.restocked_units desc,v.variant_id)
        from variants v where v.restocked_units>0),'[]'::jsonb))
  );
end;
$$;

revoke all on kph_private.reportable_payment_events from public,anon,authenticated;

commit;


-- ===== 20261212000500_inventory_catalog_provenance.sql =====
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


-- ===== 20261212000600_customer_management.sql =====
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


-- ===== 20261212000700_voucher_management.sql =====
begin;

-- Retain the audited save entry point and synchronize cap validation with checkout's voucher lock.
create or replace function public.save_voucher(
  p_voucher uuid,p_code text,p_kind public.voucher_kind,p_amount bigint,
  p_minimum bigint,p_starts timestamptz,p_expires timestamptz,p_max integer,
  p_per_customer integer,p_categories uuid[],p_enabled boolean
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  voucher_key uuid := coalesce(p_voucher,gen_random_uuid());
  normalized_code text := upper(btrim(p_code));
  categories uuid[] := coalesce(array_remove(p_categories,null),array[]::uuid[]);
  previous_cap integer;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode='42501'; end if;
  if nullif(normalized_code,'') is null or p_kind is null or p_amount is null or p_minimum is null or p_minimum<0
    or (p_kind='percentage' and p_amount not between 1 and 10000)
    or (p_kind='fixed' and p_amount<=0) or (p_kind='free_shipping' and p_amount<>0)
    or p_starts is null or p_expires is null or p_starts>=p_expires
    or p_max<=0 or p_per_customer<=0 or p_enabled is null then
    raise exception 'Invalid voucher configuration' using errcode='22023';
  end if;
  if exists (select from unnest(categories) selected(id) where not exists (
    select from public.categories c where c.id=selected.id
  )) then raise exception 'Unknown voucher category' using errcode='22023'; end if;

  if p_voucher is null then
    insert into public.vouchers(id,code,kind,amount,minimum_centavos,starts_at,expires_at,maximum_uses,per_customer_uses,enabled)
    values (voucher_key,normalized_code,p_kind,p_amount,p_minimum,p_starts,p_expires,p_max,p_per_customer,p_enabled);
  else
    select v.maximum_uses into previous_cap from public.vouchers v where v.id=voucher_key for update;
    if not found then raise exception 'Unknown voucher' using errcode='22023'; end if;
    if p_max is distinct from previous_cap and p_max < (select count(*) from public.voucher_redemptions r
      where r.voucher_id=voucher_key and r.state<>'released') then
      raise exception 'Maximum uses cannot be below reserved and redeemed uses' using errcode='22023';
    end if;
    update public.vouchers set code=normalized_code,kind=p_kind,amount=p_amount,minimum_centavos=p_minimum,
      starts_at=p_starts,expires_at=p_expires,maximum_uses=p_max,per_customer_uses=p_per_customer,enabled=p_enabled
    where id=voucher_key;
  end if;
  delete from public.voucher_categories vc where vc.voucher_id=voucher_key and not (vc.category_id=any(categories));
  insert into public.voucher_categories(voucher_id,category_id)
  select voucher_key,id from unnest(categories) selected(id) on conflict do nothing;
  insert into kph_private.audit_log(actor_id,action,target_id) values (auth.uid(),'voucher_saved',voucher_key);
  return voucher_key;
end;
$$;

create function public.set_voucher_enabled(p_voucher uuid,p_enabled boolean)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare voucher public.vouchers%rowtype;
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode='42501'; end if;
  if p_voucher is null or p_enabled is null then raise exception 'Voucher and activation choice required' using errcode='22023'; end if;
  select * into voucher from public.vouchers v where v.id=p_voucher for update;
  if not found then raise exception 'Unknown voucher' using errcode='22023'; end if;
  if voucher.enabled=p_enabled then return voucher.id; end if;
  return public.save_voucher(voucher.id,voucher.code,voucher.kind,voucher.amount,voucher.minimum_centavos,
    voucher.starts_at,voucher.expires_at,voucher.maximum_uses,voucher.per_customer_uses,
    array(select vc.category_id from public.voucher_categories vc where vc.voucher_id=voucher.id),p_enabled);
end;
$$;

create function public.read_voucher_workspace(
  p_query text default null,p_status text default 'all',p_offset integer default 0,p_limit integer default 30
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare environment text := kph_private.require_reporting_admin();
begin
  if length(coalesce(p_query,''))>254 or p_status is null or p_status not in ('all','active','inactive')
    or p_offset is null or p_offset<0 or p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Invalid voucher workspace filters' using errcode='22023';
  end if;
  return (
    with tally as (
      select v.*,counts.* from public.vouchers v cross join lateral (
        select count(*) filter (where r.state='active') as reserved,
          count(*) filter (where r.state='consumed') as redeemed,
          count(*) filter (where r.state='released') as released
        from public.voucher_redemptions r where r.voucher_id=v.id
      ) counts
      where strpos(v.code,upper(btrim(coalesce(p_query,''))))>0
    ), status_rows as (
      select t.*,case when t.expires_at<=statement_timestamp() then 'Expired'
        when not t.enabled then 'Inactive'
        when t.starts_at>statement_timestamp() then 'Scheduled'
        when t.maximum_uses<=t.reserved+t.redeemed then 'Exhausted'
        else 'Active' end as status
      from tally t
    ), matching as (
      select * from status_rows where p_status='all' or (p_status='active')=(status='Active')
    ), page as (
      select m.*,array(select vc.category_id from public.voucher_categories vc where vc.voucher_id=m.id
        order by vc.category_id) as category_ids
      from matching m order by m.code,m.id limit p_limit offset p_offset
    )
    select jsonb_build_object('environment',environment,'total',(select count(*) from matching),
      'categories',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name) order by c.name,c.id)
        from public.categories c),'[]'::jsonb),
      'vouchers',coalesce((select jsonb_agg(to_jsonb(p) order by p.code,p.id) from page p),'[]'::jsonb))
  );
end;
$$;

revoke execute on function public.set_voucher_enabled(uuid,boolean),
  public.read_voucher_workspace(text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.set_voucher_enabled(uuid,boolean),
  public.read_voucher_workspace(text,text,integer,integer) to authenticated;

commit;


-- ===== 20261212000800_application_environment_and_checkout.sql =====
begin;

create table kph_private.application_configuration (
  singleton boolean primary key default true check (singleton),
  environment text not null check (environment in ('unconfigured','development','staging','production')),
  ordering_mode text not null check (
    ordering_mode='disabled'
    or (ordering_mode='fixtures' and environment in ('development','staging'))
    or (ordering_mode='live' and environment='production')
  )
);
insert into kph_private.application_configuration(environment,ordering_mode) values ('unconfigured','disabled');

create table kph_private.checkout_fixture_accounts (
  account_id uuid primary key references auth.users(id) on delete cascade,
  customer_checkout boolean not null default false,
  walk_in boolean not null default false,
  check (customer_checkout or walk_in)
);
revoke all on kph_private.application_configuration,kph_private.checkout_fixture_accounts from public,anon,authenticated;

create function kph_private.application_environment() returns text
language sql stable set search_path = ''
as $$
  select case
    when c.environment in ('development','staging') and r.environment='development' then c.environment
    when c.environment='production' and r.environment='production' then 'production'
    else 'unconfigured'
  end
  from kph_private.application_configuration c cross join kph_private.reporting_configuration r
  where c.singleton and r.singleton
$$;

create function public.read_application_environment() returns text
language sql stable security definer set search_path = ''
as $$ select coalesce(kph_private.application_environment(),'unconfigured') $$;

create function kph_private.ordering_allowed(p_walk_in boolean) returns boolean
language sql stable set search_path = ''
as $$
  select coalesce((
    select c.environment=kph_private.application_environment()
      and exists (select from public.read_account_access() a where
        case when p_walk_in then a.access_role in ('admin','staff')
          else a.access_role='customer' and a.customer_id is not null end)
      and (c.ordering_mode='live' or (c.ordering_mode='fixtures' and exists (
        select from kph_private.checkout_fixture_accounts f where f.account_id=auth.uid()
          and case when p_walk_in then f.walk_in else f.customer_checkout end
      )))
    from kph_private.application_configuration c where c.singleton
  ),false)
$$;

create function kph_private.require_ordering(p_walk_in boolean) returns void
language plpgsql set search_path = ''
as $$
begin
  -- Serialize new placements with operator changes to the environment or fixture grant.
  perform from kph_private.application_configuration where singleton for share;
  perform from kph_private.reporting_configuration where singleton for share;
  perform from kph_private.checkout_fixture_accounts where account_id=auth.uid() for share;
  if not kph_private.ordering_allowed(p_walk_in) then
    raise exception 'Ordering is unavailable for this account.' using errcode='42501';
  end if;
end;
$$;

create function public.read_walk_in_availability() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select from public.read_account_access() a where a.access_role in ('admin','staff')) then
    raise exception 'Workspace access required' using errcode='42501';
  end if;
  return jsonb_build_object('environment',kph_private.application_environment(),
    'placement_allowed',kph_private.ordering_allowed(true));
end;
$$;

create or replace function public.read_checkout_options()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare customer uuid := kph_private.checkout_customer();
begin
  return jsonb_build_object(
    'pickup',coalesce((select jsonb_agg(jsonb_build_object('id', b.id,'name',b.name,'address',l.address) order by b.delivery_priority)
      from public.branches b join public.pickup_locations l on l.branch_id=b.id where b.active and l.enabled),'[]'::jsonb),
    'environment',kph_private.application_environment(),
    'placement_allowed',kph_private.ordering_allowed(false),
    'recipient',(select display_name from public.customers where id=customer),
    'phone',(select phone from public.customers where id=customer)
  );
end;
$$;

create or replace function kph_private.checkout_details(
  p_customer uuid,p_method public.fulfillment_method,p_address uuid,p_branch uuid,
  p_name text,p_phone text,p_notes text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  address_fields jsonb;
  zone uuid;
begin
  if char_length(coalesce(p_notes,'')) > 500 then raise exception 'Keep order notes within 500 characters.' using errcode='22023'; end if;
  if p_method='delivery' then
    select a.address into address_fields from public.customer_addresses a
      where a.id=p_address and a.customer_id=p_customer for share;
    if not found then raise exception 'Select an address from your own address book.' using errcode='42501'; end if;
    if exists (select from unnest(array['recipient','phone','street','city','province','postalCode']) f(key)
               where nullif(btrim(address_fields->>f.key),'') is null) then
      raise exception 'Complete the recipient, phone and delivery address in your address book.' using errcode='22023';
    end if;
    select a.zone_id into zone from kph_private.checkout_delivery_areas a
      join public.shipping_zones z on z.id=a.zone_id and z.enabled
      where a.city=lower(btrim(address_fields->>'city')) and a.province=lower(btrim(address_fields->>'province'))
        and a.postal_code=btrim(address_fields->>'postalCode') for share of a,z;
    if not found then raise exception 'Delivery is unavailable for this address. Choose another eligible address or pickup.' using errcode='22023'; end if;
    p_name := address_fields->>'recipient';
    p_phone := address_fields->>'phone';
  elsif p_method='pickup' then
    if p_branch is null then raise exception 'Select a pickup branch.' using errcode='22023'; end if;
  else
    raise exception 'Select delivery or pickup.' using errcode='22023';
  end if;
  if nullif(btrim(p_name),'') is null or nullif(btrim(p_phone),'') is null then
    raise exception 'Enter the recipient name and phone number.' using errcode='22023';
  end if;
  return jsonb_build_object(
    'contact',jsonb_strip_nulls(jsonb_build_object('name',btrim(p_name),'phone',btrim(p_phone),'notes',nullif(btrim(p_notes),''))),
    'address',address_fields,'zone',zone
  );
end;
$$;

create or replace function public.place_order(
  p_key uuid,p_lines jsonb,p_method public.fulfillment_method,p_payment public.payment_method,p_contact jsonb,
  p_destination jsonb default null,p_zone uuid default null,p_branch uuid default null,
  p_pickup_date date default null,p_voucher text default null,p_walk_in boolean default false
) returns uuid language plpgsql security definer set search_path = ''
as $$
begin
  if p_walk_in is distinct from true then
    raise exception 'Use the verified customer checkout to place online orders.' using errcode='42501';
  end if;
  perform kph_private.require_ordering(true);
  return kph_private.place_order(p_key,p_lines,p_method,p_payment,p_contact,p_destination,p_zone,p_branch,p_pickup_date,p_voucher,true);
end;
$$;

create or replace function public.review_checkout(
  p_revision integer,p_method public.fulfillment_method,p_payment public.payment_method,
  p_address uuid default null,p_branch uuid default null,p_date date default null,
  p_voucher text default null,p_name text default '',p_phone text default '',p_notes text default ''
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  customer uuid := kph_private.checkout_customer();
  bag kph_private.customer_bags%rowtype;
  order_lines jsonb;
  details jsonb;
  calculation jsonb;
  branch_name text;
begin
  if not kph_private.ordering_allowed(false) then
    raise exception 'Ordering is unavailable for this account.' using errcode='42501';
  end if;
  select * into bag from kph_private.customer_bags where customer_id=customer;
  if not found or bag.lines='[]'::jsonb then raise exception 'Add items before checkout.' using errcode='22023'; end if;
  if bag.revision is distinct from p_revision then raise exception 'Your bag changed. Review the latest items.' using errcode='40001'; end if;
  if p_payment is null then raise exception 'Select a payment method.' using errcode='22023'; end if;
  details := kph_private.checkout_details(customer,p_method,p_address,p_branch,p_name,p_phone,p_notes);
  select jsonb_agg(jsonb_build_object('variant_id',l."variantId",'quantity',l.quantity) order by l."variantId")
  into order_lines from jsonb_to_recordset(bag.lines) l("variantId" uuid,quantity integer);
  calculation := kph_private.calculate_order(order_lines,p_method,p_payment,nullif(details->'address','null'::jsonb),
    (details->>'zone')::uuid,p_branch,p_date,p_voucher,false,customer,false);
  select name into branch_name from public.branches where id=(calculation->>'branch')::uuid;
  return (calculation - 'destination' - 'voucher_id' - 'rules_version') || jsonb_build_object(
    'branch_name',branch_name,
    'key',kph_private.order_review_key(calculation->'cart',(calculation->>'branch')::uuid,p_method,p_payment,
      details->'contact',calculation->'destination',p_date,calculation->'voucher_snapshot',
      (calculation->>'subtotal')::bigint,(calculation->>'discount')::bigint,(calculation->>'shipping')::bigint));
end;
$$;

create or replace function public.submit_checkout(
  p_request uuid,p_expected text,p_revision integer,p_method public.fulfillment_method,p_payment public.payment_method,
  p_address uuid default null,p_branch uuid default null,p_date date default null,
  p_voucher text default null,p_name text default '',p_phone text default '',p_notes text default ''
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  customer uuid := kph_private.checkout_customer();
  submission kph_private.checkout_submissions%rowtype;
  bag kph_private.customer_bags%rowtype;
  order_lines jsonb;
  placed_lines jsonb;
  details jsonb;
  placed_order uuid;
  placed public.orders%rowtype;
begin
  if p_request is null or p_expected is null or p_expected !~ '^[a-f0-9]{32}$' then
    raise exception 'Review the current total before placing the order.' using errcode='22023';
  end if;
  insert into kph_private.checkout_submissions(customer_id,request_id,review_key)
    values (customer,p_request,p_expected) on conflict do nothing;
  select * into strict submission from kph_private.checkout_submissions
    where customer_id=customer and request_id=p_request for update;
  if submission.review_key is distinct from p_expected then
    raise exception 'This checkout request belongs to a different review.' using errcode='22023';
  end if;
  if submission.order_id is not null then return submission.order_id; end if;
  perform kph_private.require_ordering(false);
  select * into bag from kph_private.customer_bags where customer_id=customer for update;
  if not found or bag.revision is distinct from p_revision then
    raise exception 'Your bag changed. Review the latest items.' using errcode='40001';
  end if;
  details := kph_private.checkout_details(customer,p_method,p_address,p_branch,p_name,p_phone,p_notes);
  select jsonb_agg(jsonb_build_object('variant_id',l."variantId",'quantity',l.quantity) order by l."variantId")
  into order_lines from jsonb_to_recordset(bag.lines) l("variantId" uuid,quantity integer);
  placed_order := kph_private.place_order(p_request,order_lines,p_method,p_payment,details->'contact',
    nullif(details->'address','null'::jsonb),(details->>'zone')::uuid,p_branch,p_date,p_voucher,false);
  select * into strict placed from public.orders where id=placed_order and customer_id=customer;
  select jsonb_agg(jsonb_build_object('variant_id',i.variant_id,'quantity',i.quantity,'price_centavos',i.unit_price_centavos))
  into placed_lines from public.order_items i where i.order_id=placed_order;
  if kph_private.order_review_key(placed_lines,placed.branch_id,placed.method,p_payment,placed.contact_snapshot,
    placed.destination_snapshot,placed.preferred_pickup_date,placed.voucher_snapshot,placed.subtotal_centavos,
    placed.discount_centavos,placed.shipping_centavos) is distinct from p_expected then
    raise exception 'Prices, availability or checkout details changed. Review the updated order before confirming.' using errcode='22023';
  end if;
  update kph_private.checkout_submissions set order_id=placed_order where customer_id=customer and request_id=p_request;
  update kph_private.customer_bags set lines='[]',revision=revision+1 where customer_id=customer;
  return placed_order;
end;
$$;

revoke execute on function kph_private.application_environment(),kph_private.ordering_allowed(boolean),
  kph_private.require_ordering(boolean),public.read_application_environment(),public.read_walk_in_availability()
  from public,anon,authenticated;
grant execute on function public.read_application_environment() to anon,authenticated;
grant execute on function public.read_walk_in_availability() to authenticated;

commit;


-- ===== 20261212000900_development_order_expiry.sql =====
begin;

create table kph_private.development_expiry_configuration (
  singleton boolean primary key default true check (singleton),
  paused boolean not null default true
);
insert into kph_private.development_expiry_configuration default values;

create table kph_private.development_expiry_orders (
  order_id uuid primary key references public.orders(id)
);

create table kph_private.development_expiry_runs (
  id bigint generated always as identity primary key,
  finished_at timestamptz not null default clock_timestamp(),
  outcome text not null check (outcome in ('expired', 'idle', 'failed')),
  error_code text check (error_code ~ '^[0-9A-Z]{5}$'),
  check ((outcome = 'failed') = (error_code is not null))
);

revoke all on kph_private.development_expiry_configuration,
  kph_private.development_expiry_orders, kph_private.development_expiry_runs
  from public, anon, authenticated, service_role;

create function kph_private.expire_unpaid_order(p_fixture_only boolean) returns integer
language plpgsql set search_path = ''
as $$
declare
  target public.orders%rowtype;
begin
  select o.* into target from public.orders o
  where o.fulfillment = 'placed' and o.payment in ('unpaid', 'failed') and o.unpaid_expires_at <= now()
    and exists (select from public.payments p where p.order_id = o.id and p.method in ('gcash', 'maya', 'bank_transfer'))
    and (not p_fixture_only or (o.report_origin = 'development' and not o.walk_in and exists (
      select from kph_private.development_expiry_orders f
      join public.customers c on c.id = o.customer_id and c.auth_user_id = o.placed_by
      join kph_private.checkout_fixture_accounts a on a.account_id = c.auth_user_id and a.customer_checkout
      where f.order_id = o.id for share of f, a
    )))
  order by o.unpaid_expires_at, o.id limit 1 for update of o skip locked;
  if not found then return 0; end if;

  perform kph_private.cancel_order_locked(target, 'Electronic proof deadline expired');
  update public.cancellation_requests set state = 'completed' where order_id = target.id and state = 'pending';
  return 1;
end;
$$;

-- Keep the existing trusted manual RPC and its one-order transaction contract.
create or replace function public.expire_unpaid_orders(p_limit integer default 1) returns integer
language plpgsql security definer set search_path = ''
as $$
begin
  if p_limit is distinct from 1 then raise exception 'Run one expiry per transaction' using errcode = '22023'; end if;
  return kph_private.expire_unpaid_order(false);
end;
$$;

-- Cron and authorized direct database operators use this private, argument-free entry point.
create function kph_private.run_development_order_expiry() returns text
language plpgsql set search_path = ''
as $$
declare
  run_paused boolean;
  run_outcome text;
  run_error text;
begin
  if kph_private.application_environment() is distinct from 'development' then return 'unavailable'; end if;

  select c.paused into run_paused from kph_private.development_expiry_configuration c
  where c.singleton for share;
  if run_paused is distinct from false then return 'paused'; end if;

  begin
    run_outcome := case kph_private.expire_unpaid_order(true) when 1 then 'expired' else 'idle' end;
  exception when others then
    -- The failed attempt rolls back before a sanitized outcome is recorded.
    run_outcome := 'failed';
    run_error := sqlstate;
  end;

  insert into kph_private.development_expiry_runs(outcome, error_code) values (run_outcome, run_error);
  return run_outcome;
end;
$$;

revoke execute on function kph_private.expire_unpaid_order(boolean),
  kph_private.run_development_order_expiry() from public, anon, authenticated, service_role;

-- No allowlist entries or recurring jobs are installed by this migration.
commit;


-- ===== 20261212001000_development_pickup_email.sql =====
begin;

create table kph_private.development_email_configuration (
  singleton boolean primary key default true check (singleton),
  paused boolean not null default true
);
insert into kph_private.development_email_configuration default values;

create table kph_private.development_email_orders (
  order_id uuid primary key references public.orders(id)
);

create table kph_private.development_email_dispatches (
  job_id uuid primary key references kph_private.notification_outbox(id),
  state text not null check (state in ('dispatching','retry','accepted','delivered','permanent_failure','ambiguous','exhausted')),
  first_attempt_at timestamptz not null,
  attempts integer not null check (attempts between 1 and 6)
);

create table kph_private.development_email_attempts (
  job_id uuid references kph_private.development_email_dispatches(job_id),
  attempt integer not null,
  started_at timestamptz not null,
  primary key (job_id,attempt)
);
create index development_email_attempt_time on kph_private.development_email_attempts(started_at);

create table kph_private.development_email_evidence (
  event_id uuid primary key,
  job_id uuid not null references kph_private.development_email_dispatches(job_id),
  evidence text not null check (evidence in ('delivered','permanent_failure')),
  recorded_at timestamptz not null default clock_timestamp()
);

revoke all on kph_private.development_email_configuration,kph_private.development_email_orders,
  kph_private.development_email_dispatches,kph_private.development_email_attempts,kph_private.development_email_evidence
  from public,anon,authenticated,service_role;

-- Dedicated pickup mail uses the new evidence path. Preserve the existing in-app RPC contract.
alter function public.lease_notification_jobs(text,integer) set schema kph_private;
alter function public.finish_notification_job(uuid,uuid,boolean,text,text) set schema kph_private;
revoke execute on function kph_private.lease_notification_jobs(text,integer),
  kph_private.finish_notification_job(uuid,uuid,boolean,text,text) from service_role;

create function public.lease_notification_jobs(p_channel text,p_limit integer default 10)
returns table(job_id uuid,lease_token uuid,notification_id uuid,event_kind text)
language plpgsql security definer set search_path = '' as $$
begin
  if p_channel is distinct from 'in_app' then return; end if;
  return query select * from kph_private.lease_notification_jobs('in_app',p_limit);
end;
$$;

create function public.finish_notification_job(p_job uuid,p_token uuid,p_confirmed boolean,
  p_reference text default null,p_failure text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select from kph_private.notification_outbox where id=p_job and channel='in_app') then return false; end if;
  if p_confirmed then
    return exists (select from kph_private.notification_outbox j join public.notifications n on n.id=j.notification_id
      where j.id=p_job and j.lease_token=p_token and j.delivered_at is not null and n.read_at is not null);
  end if;
  return kph_private.finish_notification_job(p_job,p_token,p_confirmed,p_reference,p_failure);
end;
$$;

create function public.claim_development_pickup_email()
returns table(job_id uuid,lease_token uuid)
language plpgsql security definer set search_path = '' as $$
declare
  job uuid;
  token uuid := gen_random_uuid();
  started timestamptz;
  attempt_number integer;
  day_start timestamptz;
  month_start timestamptz;
  is_paused boolean;
begin
  if kph_private.application_environment() is distinct from 'development' then return; end if;

  -- Serialize quota reservations, including failed and ambiguous submissions.
  select c.paused into is_paused from kph_private.development_email_configuration c where c.singleton for update;
  if is_paused is distinct from false then return; end if;
  started := clock_timestamp();
  day_start := date_trunc('day',started,'Asia/Manila');
  month_start := date_trunc('month',started,'Asia/Manila');

  -- Use the same outbox row lock as completion and evidence, and skip locked work.
  with stale as (
    select j.id from kph_private.notification_outbox j
    join kph_private.development_email_dispatches d on d.job_id=j.id
    where (d.state='dispatching' and j.leased_until <= started)
       or (d.state='retry' and (d.attempts>=6 or d.first_attempt_at+interval '20 hours'<=started))
    order by j.id limit 5 for update of j skip locked
  )
  update kph_private.development_email_dispatches d
    set state=case d.state when 'dispatching' then 'ambiguous' else 'exhausted' end
    from stale where d.job_id=stale.id;

  if (select count(*) from kph_private.development_email_attempts a where a.started_at>=day_start) >= 10
    or (select count(*) from kph_private.development_email_attempts a where a.started_at>=month_start) >= 100 then return; end if;

  select j.id into job from kph_private.notification_outbox j
  join public.notifications n on n.id=j.notification_id
  join public.orders o on o.id=n.order_id and o.customer_id=n.customer_id
  join kph_private.development_email_orders f on f.order_id=o.id
  join public.customers c on c.id=o.customer_id and c.auth_user_id=o.placed_by
  join kph_private.checkout_fixture_accounts a on a.account_id=c.auth_user_id and a.customer_checkout
  left join kph_private.development_email_dispatches d on d.job_id=j.id
  where j.channel='email' and n.kind='order_ready_for_pickup' and j.delivered_at is null
    and o.report_origin='development' and not o.walk_in and o.fulfillment='ready_for_pickup'
    and j.available_at<=started and (j.leased_until is null or j.leased_until<=started)
    and (d.job_id is null or (d.state='retry' and d.attempts<6 and d.first_attempt_at+interval '20 hours'>started))
  order by j.available_at,j.id limit 1 for update of j skip locked for share of f,a skip locked;
  if not found then return; end if;

  insert into kph_private.development_email_dispatches as d(job_id,state,first_attempt_at,attempts)
    values (job,'dispatching',started,1) on conflict on constraint development_email_dispatches_pkey
    do update set state='dispatching',attempts=d.attempts+1 returning attempts into attempt_number;
  insert into kph_private.development_email_attempts values(job,attempt_number,started);
  update kph_private.notification_outbox j set attempts=j.attempts+1,lease_token=token,
    leased_until=started+interval '5 minutes',last_error=null where j.id=job;
  return query select job,token;
end;
$$;

create function public.finish_development_pickup_send(p_job uuid,p_token uuid,p_outcome text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  target kph_private.notification_outbox%rowtype;
  dispatch kph_private.development_email_dispatches%rowtype;
  finished timestamptz;
  next_state text;
begin
  if kph_private.application_environment() is distinct from 'development'
    or p_outcome is null or p_outcome not in ('accepted','temporary_failure','permanent_failure','ambiguous') then return false; end if;
  select * into target from kph_private.notification_outbox where id=p_job for update;
  if not found or target.channel<>'email' or p_token is null or target.lease_token is distinct from p_token then return false; end if;
  select * into dispatch from kph_private.development_email_dispatches where job_id=p_job;
  finished := clock_timestamp();
  if not found or dispatch.state<>'dispatching' or target.leased_until<=finished then return false; end if;
  next_state := case when p_outcome<>'temporary_failure' then p_outcome
    when dispatch.attempts>=6 or dispatch.first_attempt_at+interval '20 hours'<=finished then 'exhausted' else 'retry' end;
  update kph_private.development_email_dispatches set state=next_state where job_id=p_job;
  update kph_private.notification_outbox set lease_token=null,leased_until=null,
    available_at=case when next_state='retry' then finished+make_interval(mins=>least(dispatch.attempts*5,60)) else available_at end,
    last_error=case when next_state<>'accepted' then next_state end where id=p_job;
  return true;
end;
$$;

-- The simulated provider's message ID is its stable idempotency key, the outbox job ID.
create function public.record_development_pickup_evidence(p_event uuid,p_message uuid,p_evidence text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  target kph_private.notification_outbox%rowtype;
  confirmed timestamptz;
begin
  if kph_private.application_environment() is distinct from 'development' or p_event is null
    or p_evidence is null or p_evidence not in ('delivered','permanent_failure') then return false; end if;
  select * into target from kph_private.notification_outbox where id=p_message for update;
  if not found or target.channel<>'email' or not exists (
    select from kph_private.development_email_dispatches where job_id=p_message
  ) then return false; end if;
  insert into kph_private.development_email_evidence(event_id,job_id,evidence) values(p_event,p_message,p_evidence)
    on conflict(event_id) do nothing;
  if not found then return exists (select from kph_private.development_email_evidence
    where event_id=p_event and job_id=p_message and evidence=p_evidence); end if;
  if target.delivered_at is not null then return true; end if;

  update kph_private.development_email_dispatches set state=p_evidence where job_id=p_message;
  confirmed := clock_timestamp();
  update kph_private.notification_outbox set lease_token=null,leased_until=null,
    delivered_at=case when p_evidence='delivered' then confirmed end,
    delivery_reference=case when p_evidence='delivered' then p_event::text end,
    last_error=case when p_evidence='permanent_failure' then p_evidence end where id=p_message;
  if p_evidence='delivered' then
    update public.orders o set ready_notice_issued_at=greatest(o.ready_at,confirmed)
    from public.notifications n where n.id=target.notification_id and n.order_id=o.id
      and n.kind='order_ready_for_pickup' and o.ready_at is not null and o.ready_notice_issued_at is null;
  end if;
  return true;
end;
$$;

-- Direct database operators may release an ambiguous job only if they confirmed no send occurred.
create function kph_private.retry_development_pickup_after_reconciliation(p_job uuid) returns boolean
language plpgsql set search_path = '' as $$
begin
  if kph_private.application_environment() is distinct from 'development' then return false; end if;
  perform from kph_private.notification_outbox where id=p_job for update;
  update kph_private.development_email_dispatches set state='retry'
  where job_id=p_job and state='ambiguous' and attempts<6 and first_attempt_at+interval '20 hours'>clock_timestamp();
  if not found then return false; end if;
  update kph_private.notification_outbox set lease_token=null,leased_until=null,available_at=clock_timestamp(),last_error=null
  where id=p_job;
  insert into kph_private.audit_log(action,target_id) values ('development_email_reconciled_not_sent',p_job);
  return true;
end;
$$;

revoke execute on function public.lease_notification_jobs(text,integer),
  public.finish_notification_job(uuid,uuid,boolean,text,text),public.claim_development_pickup_email(),
  public.finish_development_pickup_send(uuid,uuid,text),public.record_development_pickup_evidence(uuid,uuid,text)
  from public,anon,authenticated;
grant execute on function public.lease_notification_jobs(text,integer),
  public.finish_notification_job(uuid,uuid,boolean,text,text),public.claim_development_pickup_email(),
  public.finish_development_pickup_send(uuid,uuid,text),public.record_development_pickup_evidence(uuid,uuid,text) to service_role;
revoke execute on function kph_private.retry_development_pickup_after_reconciliation(uuid) from public,anon,authenticated,service_role;

-- No order enrolment, scheduled job, provider credentials or destinations are installed.
commit;


-- ===== 20261212001100_background_worker_operations.sql =====
begin;

alter table kph_private.development_expiry_configuration add column resumed_at timestamptz;
alter table kph_private.development_email_configuration add column resumed_at timestamptz;

create table kph_private.development_email_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  outcome text check (outcome in ('completed','failed')),
  processed integer check (processed between 0 and 5),
  check ((finished_at is null and outcome is null and processed is null)
    or (finished_at is not null and outcome is not null and processed is not null))
);
create index development_email_runs_recent on kph_private.development_email_runs(started_at desc);
create index development_expiry_runs_recent on kph_private.development_expiry_runs(finished_at desc);
revoke all on kph_private.development_email_runs from public,anon,authenticated,service_role;

create function public.begin_development_pickup_run() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  run_id uuid;
  is_paused boolean;
begin
  if kph_private.application_environment() is distinct from 'development' then return null; end if;
  select paused into is_paused from kph_private.development_email_configuration where singleton for share;
  if is_paused is distinct from false then return null; end if;
  insert into kph_private.development_email_runs default values returning id into run_id;
  return run_id;
end;
$$;

create function public.finish_development_pickup_run(p_run uuid,p_outcome text,p_processed integer) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if kph_private.application_environment() is distinct from 'development' or p_outcome is null
    or p_outcome not in ('completed','failed') or p_processed is null or p_processed not between 0 and 5 then return false; end if;
  -- A run that already started may report completion after an operator pauses claims.
  update kph_private.development_email_runs set finished_at=clock_timestamp(),outcome=p_outcome,processed=p_processed
  where id=p_run and finished_at is null;
  return found;
end;
$$;

revoke execute on function public.begin_development_pickup_run(),public.finish_development_pickup_run(uuid,text,integer)
  from public,anon,authenticated;
grant execute on function public.begin_development_pickup_run(),public.finish_development_pickup_run(uuid,text,integer) to service_role;

create function kph_private.set_development_worker_pause(p_worker text,p_paused boolean) returns boolean
language plpgsql set search_path = '' as $$
begin
  if kph_private.application_environment() is distinct from 'development' or p_paused is null then return false; end if;
  case p_worker
    when 'expiry' then update kph_private.development_expiry_configuration
      set paused=p_paused,resumed_at=case when not p_paused then clock_timestamp() end
      where singleton and paused is distinct from p_paused;
    when 'pickup_email' then update kph_private.development_email_configuration
      set paused=p_paused,resumed_at=case when not p_paused then clock_timestamp() end
      where singleton and paused is distinct from p_paused;
    else return false;
  end case;
  if not found then return false; end if;
  insert into kph_private.audit_log(action,details)
    values ('development_worker_pause_changed',jsonb_build_object('worker',p_worker,'paused',p_paused,'database_operator',session_user));
  return true;
end;
$$;

create function kph_private.reconcile_development_pickup_not_sent(p_job uuid) returns boolean
language plpgsql set search_path = '' as $$
declare
  lease_until timestamptz;
begin
  if kph_private.application_environment() is distinct from 'development' then return false; end if;
  select leased_until into lease_until from kph_private.notification_outbox where id=p_job and channel='email' for update;
  if not found then return false; end if;
  -- Recognize an abandoned claim even while dispatch is paused.
  update kph_private.development_email_dispatches set state='ambiguous'
  where job_id=p_job and state='dispatching' and lease_until<=clock_timestamp();
  return kph_private.retry_development_pickup_after_reconciliation(p_job);
end;
$$;

create function kph_private.development_background_snapshot(p_now timestamptz,p_expiry_schedule boolean,p_email_schedule boolean)
returns table(worker text,status text,schedule_active boolean,last_execution timestamptz,last_result text,last_processed integer,
  queued_work bigint,oldest_queued_at timestamptz,in_flight bigint,awaiting_evidence bigint,needs_reconciliation bigint,
  failed_work bigint,missed_runs bigint,alerts text[],test_sends_today bigint,test_sends_this_month bigint,
  daily_test_limit integer,monthly_test_limit integer)
language sql stable set search_path = '' as $$
  with expiry_queue as (
    select greatest(o.unpaid_expires_at,(select max(e.occurred_at) from public.order_events e
      where e.order_id=o.id and e.new_payment='failed')) as queued_at
    from kph_private.development_expiry_orders f join public.orders o on o.id=f.order_id
    join public.customers c on c.id=o.customer_id and c.auth_user_id=o.placed_by
    join kph_private.checkout_fixture_accounts a on a.account_id=c.auth_user_id and a.customer_checkout
    join public.payments p on p.order_id=o.id and p.method in ('gcash','maya','bank_transfer')
    where o.report_origin='development' and not o.walk_in and o.fulfillment='placed' and o.payment in ('unpaid','failed')
      and o.unpaid_expires_at<=p_now
  ), email_queue as (
    select n.created_at,j.leased_until,d.state
    from kph_private.development_email_orders f join public.orders o on o.id=f.order_id
    join public.customers c on c.id=o.customer_id and c.auth_user_id=o.placed_by
    join kph_private.checkout_fixture_accounts a on a.account_id=c.auth_user_id and a.customer_checkout
    join public.notifications n on n.order_id=o.id and n.customer_id=o.customer_id and n.kind='order_ready_for_pickup'
    join kph_private.notification_outbox j on j.notification_id=n.id and j.channel='email' and j.delivered_at is null
    left join kph_private.development_email_dispatches d on d.job_id=j.id
    where o.report_origin='development' and not o.walk_in and o.fulfillment='ready_for_pickup'
  ), email_counts as (
    select count(*) filter (where state is null or state='retry') as queued,
      min(created_at) filter (where state is null or state='retry') as oldest,
      count(*) filter (where state='dispatching' and leased_until>p_now) as in_progress,
      count(*) filter (where state='accepted') as awaiting,
      count(*) filter (where state='ambiguous' or (state='dispatching' and leased_until<=p_now)) as ambiguous,
      count(*) filter (where state in ('permanent_failure','exhausted')) as failures
    from email_queue
  ), quotas as (
    select count(*) filter (where started_at>=date_trunc('day',p_now,'Asia/Manila')) as today,
      count(*) as this_month from kph_private.development_email_attempts
    where started_at>=date_trunc('month',p_now,'Asia/Manila') and started_at<=p_now
  ), workers as (
    select 'expiry' as name,c.paused,c.resumed_at,p_expiry_schedule as scheduled,r.finished_at as last_at,r.outcome as result,
      case r.outcome when 'expired' then 1 when 'idle' then 0 end as processed,
      q.queued,q.oldest,0::bigint as in_progress,0::bigint as awaiting,0::bigint as ambiguous,
      case when r.outcome='failed' then 1::bigint else 0::bigint end as failures,
      interval '15 minutes' as threshold,null::bigint as today,null::bigint as this_month
    from kph_private.development_expiry_configuration c
    cross join lateral (select count(*) as queued,min(queued_at) as oldest from expiry_queue) q
    left join lateral (select finished_at,outcome from kph_private.development_expiry_runs
      where finished_at<=p_now order by finished_at desc,id desc limit 1) r on true
    union all
    select 'pickup_email',c.paused,c.resumed_at,p_email_schedule,r.started_at,
      case when r.outcome is not null then r.outcome when r.started_at<=p_now-interval '5 minutes' then 'interrupted'
        when r.started_at is not null then 'in_progress' end,
      r.processed,q.queued,q.oldest,q.in_progress,q.awaiting,q.ambiguous,q.failures,interval '30 minutes',a.today,a.this_month
    from kph_private.development_email_configuration c cross join email_counts q cross join quotas a
    left join lateral (select started_at,outcome,processed from kph_private.development_email_runs
      where started_at<=p_now order by started_at desc,id desc limit 1) r on true
  ), evaluated as (
    select *,case when not paused and scheduled then greatest(0,
      floor(extract(epoch from (p_now-greatest(last_at,resumed_at)))/300)::bigint) else 0 end as missed
    from workers
  )
  select e.name,case when e.paused then 'paused' when not e.scheduled then 'schedule_disabled'
      when e.missed>=3 then 'missed_runs' when e.result in ('failed','interrupted') then 'execution_failed' else 'active' end,
    e.scheduled,e.last_at,e.result,e.processed,e.queued,e.oldest,e.in_progress,e.awaiting,e.ambiguous,e.failures,e.missed,
    array_remove(array[case when e.missed>=3 then 'missed_scheduled_runs' end,
      case when e.oldest<p_now-e.threshold then 'queue_over_threshold' end,
      case when e.result in ('failed','interrupted') then 'last_execution_failed' end,
      case when e.ambiguous>0 then 'reconciliation_required' end,
      case when e.today>=10 or e.this_month>=100 then 'test_quota_reached' end],null),
    e.today,e.this_month,case when e.name='pickup_email' then 10 end,case when e.name='pickup_email' then 100 end
  from evaluated e where kph_private.application_environment()='development' order by e.name;
$$;

create function kph_private.development_background_status()
returns setof record language plpgsql stable set search_path = '' as $$
declare
  expiry_active boolean := false;
  email_active boolean := false;
begin
  if kph_private.application_environment() is distinct from 'development' then return; end if;
  if to_regclass('cron.job') is not null then
    execute 'select exists(select from cron.job where active and jobname=$1 and schedule=$2),
      exists(select from cron.job where active and jobname=$3 and schedule=$4)'
      into expiry_active,email_active using 'kph-development-expiry','*/5 * * * *',
        'kph-development-pickup-email','2-59/5 * * * *';
  end if;
  return query select * from kph_private.development_background_snapshot(statement_timestamp(),expiry_active,email_active);
end;
$$;

create view kph_private.development_background_monitor as
select * from kph_private.development_background_status() as status(
  worker text,status text,schedule_active boolean,last_execution timestamptz,last_result text,last_processed integer,
  queued_work bigint,oldest_queued_at timestamptz,in_flight bigint,awaiting_evidence bigint,needs_reconciliation bigint,
  failed_work bigint,missed_runs bigint,alerts text[],test_sends_today bigint,test_sends_this_month bigint,
  daily_test_limit integer,monthly_test_limit integer);

revoke all on kph_private.development_background_monitor from public,anon,authenticated,service_role;
revoke execute on function kph_private.set_development_worker_pause(text,boolean),
  kph_private.reconcile_development_pickup_not_sent(uuid),
  kph_private.development_background_snapshot(timestamptz,boolean,boolean),kph_private.development_background_status()
  from public,anon,authenticated,service_role;

-- Monitoring and pause controls create no cron job and do not modify either allowlist or pause setting.
commit;


-- ===== 20261212001200_internal_readonly_demo.sql =====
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


-- ===== 20261212001300_internal_demo_managed_api.sql =====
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


-- ===== 20261220000000_staff_accounts.sql =====
begin;

create function public.read_staff_accounts() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'branches', coalesce((select jsonb_agg(jsonb_build_object('code', b.code, 'name', b.name) order by b.delivery_priority)
      from public.branches b where b.active), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id, 'name', coalesce(p.display_name, ''), 'email', u.email, 'active', m.active,
        'branches', coalesce((select jsonb_agg(b.code order by b.delivery_priority)
          from public.staff_branches s join public.branches b on b.id = s.branch_id where s.user_id = m.user_id), '[]'::jsonb)
      ) order by p.display_name, u.email)
      from public.work_memberships m join auth.users u on u.id = m.user_id
      left join public.profiles p on p.id = m.user_id where m.role = 'staff'), '[]'::jsonb));
end;
$$;

-- Grants or changes an employee's access. Replaces their branches with the ones given.
create function kph_private.apply_staff_access(p_user uuid, p_active boolean, p_branches text[]) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(cardinality(p_branches), 0) = 0 or exists (
    select from unnest(p_branches) code where not exists (select from public.branches b where b.code = code.code and b.active)
  ) then raise exception 'Choose at least one branch' using errcode = '22023'; end if;
  insert into public.work_memberships (user_id, role, active) values (p_user, 'staff', p_active)
    on conflict (user_id) do update set active = excluded.active;
  delete from public.staff_branches where user_id = p_user;
  insert into public.staff_branches (user_id, branch_id) select p_user, b.id from public.branches b where b.code = any (p_branches);
  -- Allows walk-in sales.
  insert into kph_private.checkout_fixture_accounts (account_id, walk_in) values (p_user, true)
    on conflict (account_id) do update set walk_in = true;
  insert into kph_private.audit_log (actor_id, action, target_id, details)
    values (auth.uid(), 'staff_access', p_user, jsonb_build_object('active', p_active, 'branches', p_branches));
end;
$$;

-- p_user is the id returned by the sign-up the administrator just made. Signing up an address that
-- already has an account returns an unrelated id, so an existing account can never be taken over here.
create function public.create_staff_account(p_user uuid, p_email text, p_name text, p_branches text[]) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'Name is required' using errcode = '22023'; end if;
  perform from auth.users u where u.id = p_user and lower(u.email) = lower(btrim(p_email))
    and u.created_at > now() - interval '15 minutes' for update;
  if not found or exists (select from public.work_memberships m where m.user_id = p_user)
    or exists (select from public.customers c where c.auth_user_id = p_user)
  then raise exception 'This email already has an account' using errcode = '23505'; end if;
  update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = p_user;
  insert into public.profiles (id, display_name) values (p_user, btrim(p_name))
    on conflict (id) do update set display_name = excluded.display_name;
  perform kph_private.apply_staff_access(p_user, true, p_branches);
end;
$$;

create function public.update_staff_account(p_user uuid, p_active boolean, p_branches text[]) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  perform from public.work_memberships m where m.user_id = p_user and m.role = 'staff' for update;
  if not found or p_active is null then raise exception 'Employee not found' using errcode = '22023'; end if;
  perform kph_private.apply_staff_access(p_user, p_active, p_branches);
end;
$$;

revoke execute on function kph_private.apply_staff_access(uuid,boolean,text[]) from public, anon, authenticated;
revoke execute on function public.read_staff_accounts(), public.create_staff_account(uuid,text,text,text[]),
  public.update_staff_account(uuid,boolean,text[]) from public, anon, authenticated;
grant execute on function public.read_staff_accounts(), public.create_staff_account(uuid,text,text,text[]),
  public.update_staff_account(uuid,boolean,text[]) to authenticated;

commit;


-- ===== 20261220000100_staff_password_reset.sql =====
begin;

-- Administrators set a new password for an employee. Never applies to customers or other administrators.
create function public.reset_staff_password(p_user uuid, p_password text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  perform from public.work_memberships m where m.user_id = p_user and m.role = 'staff' for update;
  if not found then raise exception 'Employee not found' using errcode = '22023'; end if;
  if coalesce(char_length(p_password), 0) < 10 or octet_length(p_password) > 72 then
    raise exception 'Use a password of 10 to 72 characters' using errcode = '22023';
  end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now()
    where id = p_user;
  -- Signs the employee out of existing sessions.
  delete from auth.sessions where user_id = p_user;
  insert into kph_private.audit_log (actor_id, action, target_id) values (auth.uid(), 'staff_password_reset', p_user);
end;
$$;

revoke execute on function public.reset_staff_password(uuid,text) from public, anon, authenticated;
grant execute on function public.reset_staff_password(uuid,text) to authenticated;

commit;


-- ===== 20261220000200_create_employee.sql =====
begin;

-- Creates the employee's sign-in directly, so no confirmation email is needed. Supabase's built-in
-- mailer only delivers to the project's own team, which made browser sign-up fail for employees.
create function public.create_employee(p_email text, p_password text, p_name text, p_branches text[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  address text := lower(btrim(p_email));
  employee uuid := gen_random_uuid();
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'Name is required' using errcode = '22023'; end if;
  if coalesce(address, '') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'Enter a valid email address' using errcode = '22023';
  end if;
  if coalesce(char_length(p_password), 0) < 10 or octet_length(p_password) > 72 then
    raise exception 'Use a password of 10 to 72 characters' using errcode = '22023';
  end if;
  if exists (select from auth.users u where lower(u.email) = address) then
    raise exception 'This email already has an account' using errcode = '23505';
  end if;

  -- The token columns must be empty strings, not null, or sign-in fails.
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', employee, 'authenticated', 'authenticated', address,
    extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now(),
    '{"provider":"email","providers":["email"]}', jsonb_build_object('display_name', btrim(p_name)), now(), now(),
    '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at)
  values (gen_random_uuid(), employee, employee::text, 'email',
    jsonb_build_object('sub', employee::text, 'email', address, 'email_verified', true), now(), now());

  insert into public.profiles (id, display_name) values (employee, btrim(p_name))
    on conflict (id) do update set display_name = excluded.display_name;
  perform kph_private.apply_staff_access(employee, true, p_branches);
end;
$$;

drop function public.create_staff_account(uuid, text, text, text[]);
revoke execute on function public.create_employee(text,text,text,text[]) from public, anon, authenticated;
grant execute on function public.create_employee(text,text,text,text[]) to authenticated;

commit;

-- Staff flag low stock instead of adjusting it, and orders can only be cancelled up to processing.
begin;

create table public.low_stock_flags (
  branch_id uuid not null references public.branches(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  flagged_by uuid not null,
  flagged_at timestamptz not null default now(),
  primary key (branch_id, variant_id)
);
alter table public.low_stock_flags enable row level security;
revoke all on public.low_stock_flags from public, anon, authenticated;

create function public.read_low_stock_flags()
returns table (branch_id uuid, variant_id uuid, flagged_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select f.branch_id, f.variant_id, f.flagged_at from public.low_stock_flags f
  where coalesce(kph_private.can_operate_branch(f.branch_id), false);
$$;

create function public.set_low_stock_flag(p_branch uuid, p_variant uuid, p_flagged boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not coalesce(kph_private.can_operate_branch(p_branch), false) then
    raise exception 'Branch access denied' using errcode = '42501';
  end if;
  if p_flagged then
    insert into public.low_stock_flags (branch_id, variant_id, flagged_by) values (p_branch, p_variant, auth.uid())
    on conflict (branch_id, variant_id) do nothing;
  else
    delete from public.low_stock_flags where branch_id = p_branch and variant_id = p_variant;
  end if;
end;
$$;

revoke execute on function public.read_low_stock_flags(), public.set_low_stock_flag(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.read_low_stock_flags(), public.set_low_stock_flag(uuid, uuid, boolean)
  to authenticated;

-- Only administrators adjust stock. Restocking clears the flag.
create function kph_private.guard_stock_adjustment() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.operation_key is not null and not coalesce(kph_private.is_admin(), false) then
    raise exception 'Administrator required to adjust stock' using errcode = '42501';
  end if;
  if new.on_hand_delta > 0 then
    delete from public.low_stock_flags where branch_id = new.branch_id and variant_id = new.variant_id;
  end if;
  return new;
end;
$$;
create trigger guard_stock_adjustment before insert on public.inventory_movements
  for each row execute function kph_private.guard_stock_adjustment();

-- Cancellation is allowed only while an order is placed or processing.
create function kph_private.guard_cancellation() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.fulfillment = 'cancelled' and old.fulfillment not in ('placed', 'processing', 'cancelled') then
    raise exception 'Orders can only be cancelled until processing' using errcode = '22023';
  end if;
  if new.fulfillment = 'packed' and old.fulfillment = 'processing' and exists (
    select 1 from public.cancellation_requests r where r.order_id = new.id and r.state = 'pending') then
    raise exception 'Review the cancellation request first' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger guard_cancellation before update of fulfillment on public.orders
  for each row execute function kph_private.guard_cancellation();

create function kph_private.guard_cancellation_request() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.orders o where o.id = new.order_id and o.fulfillment in ('placed', 'processing')) then
    raise exception 'Orders can only be cancelled until processing' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger guard_cancellation_request before insert on public.cancellation_requests
  for each row execute function kph_private.guard_cancellation_request();

-- Only customers place orders, through checkout. Staff and administrators cannot create them.
revoke execute on function public.place_order(uuid,jsonb,public.fulfillment_method,public.payment_method,jsonb,jsonb,uuid,uuid,date,text,boolean)
  from public, anon, authenticated;

commit;

-- Delivery across Negros Occidental. Without these rows every delivery address is rejected.
begin;

insert into public.shipping_zones (code, name, enabled) values ('negros-occidental', 'Negros Occidental', true)
  on conflict (code) do update set enabled = true;

insert into public.branch_shipping_zones (zone_id, branch_id)
  select z.id, b.id from public.shipping_zones z cross join public.branches b where z.code = 'negros-occidental'
  on conflict do nothing;

-- Matching is on lower-case city and province plus the postal code.
insert into kph_private.checkout_delivery_areas (city, province, postal_code, zone_id)
  select lower(town.city), 'negros occidental', town.postal_code, z.id
  from (values
    ('Bacolod','6100'),
    ('Bago','6101'),
    ('Binalbagan','6107'),
    ('Cadiz','6121'),
    ('Calatrava','6126'),
    ('Candoni','6110'),
    ('Cauayan','6112'),
    ('Enrique B. Magalona','6118'),
    ('Escalante','6124'),
    ('Himamaylan','6108'),
    ('Hinigaran','6106'),
    ('Hinoba-an','6114'),
    ('Ilog','6109'),
    ('Isabela','6128'),
    ('Kabankalan','6111'),
    ('La Carlota','6130'),
    ('La Castellana','6131'),
    ('Manapla','6120'),
    ('Moises Padilla','6132'),
    ('Murcia','6129'),
    ('Pontevedra','6105'),
    ('Pulupandan','6102'),
    ('Sagay','6122'),
    ('Salvador Benedicto','6133'),
    ('San Carlos','6127'),
    ('San Enrique','6104'),
    ('Silay','6116'),
    ('Sipalay','6113'),
    ('Talisay','6115'),
    ('Toboso','6125'),
    ('Valladolid','6103'),
    ('Victorias','6119')
  ) town(city, postal_code)
  cross join public.shipping_zones z where z.code = 'negros-occidental'
  on conflict (city, province, postal_code) do update set zone_id = excluded.zone_id;

create function public.read_delivery_areas() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'city', replace(initcap(a.city), 'Hinoba-An', 'Hinoba-an'), 'province', initcap(a.province), 'postalCode', a.postal_code)
    order by a.city), '[]'::jsonb)
  from kph_private.checkout_delivery_areas a
  join public.shipping_zones z on z.id = a.zone_id and z.enabled
$$;
revoke execute on function public.read_delivery_areas() from public, anon, authenticated;
grant execute on function public.read_delivery_areas() to authenticated;

-- Refuse to save an address the store cannot deliver to.
create function kph_private.require_delivery_area() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select from kph_private.checkout_delivery_areas a
      join public.shipping_zones z on z.id = a.zone_id and z.enabled
      where a.city = lower(btrim(new.address->>'city')) and a.province = lower(btrim(new.address->>'province'))
        and a.postal_code = btrim(new.address->>'postalCode')) then
    raise exception 'Choose a city or town we deliver to.' using errcode = '22023';
  end if;
  return new;
end $$;
revoke execute on function kph_private.require_delivery_area() from public, anon, authenticated;
create trigger require_delivery_area before insert or update of address on public.customer_addresses
  for each row execute function kph_private.require_delivery_area();

commit;

-- Every registered customer may place orders, not only the accounts listed in setup-starter.sql.
begin;

create function kph_private.allow_customer_checkout() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.auth_user_id is not null then
    insert into kph_private.checkout_fixture_accounts (account_id, customer_checkout) values (new.auth_user_id, true)
      on conflict (account_id) do update set customer_checkout = true;
  end if;
  return new;
end $$;
revoke execute on function kph_private.allow_customer_checkout() from public, anon, authenticated;
create trigger allow_customer_checkout after insert or update of auth_user_id on public.customers
  for each row execute function kph_private.allow_customer_checkout();

insert into kph_private.checkout_fixture_accounts (account_id, customer_checkout)
  select auth_user_id, true from public.customers where auth_user_id is not null
  on conflict (account_id) do update set customer_checkout = true;

commit;

-- Delivery orders go to the nearest branch that has every item. Run after 20261220000400_delivery_areas.sql.
-- Distance is a straight line between town centres, not road distance.
begin;

alter table kph_private.checkout_delivery_areas add column latitude numeric, add column longitude numeric;
update kph_private.checkout_delivery_areas a set latitude = t.lat, longitude = t.lon
from (values
  ('bacolod', 10.677, 122.951),
  ('bago', 10.538, 122.838),
  ('binalbagan', 10.194, 122.862),
  ('cadiz', 10.951, 123.289),
  ('calatrava', 10.592, 123.479),
  ('candoni', 9.834, 122.648),
  ('cauayan', 9.975, 122.623),
  ('enrique b. magalona', 10.876, 122.983),
  ('escalante', 10.841, 123.499),
  ('himamaylan', 10.1, 122.87),
  ('hinigaran', 10.27, 122.85),
  ('hinoba-an', 9.6, 122.47),
  ('ilog', 10.025, 122.767),
  ('isabela', 10.2, 122.99),
  ('kabankalan', 9.99, 122.813),
  ('la carlota', 10.423, 122.921),
  ('la castellana', 10.323, 123.022),
  ('manapla', 10.958, 123.123),
  ('moises padilla', 10.271, 123.079),
  ('murcia', 10.606, 123.042),
  ('pontevedra', 10.37, 122.868),
  ('pulupandan', 10.519, 122.801),
  ('sagay', 10.897, 123.417),
  ('salvador benedicto', 10.541, 123.228),
  ('san carlos', 10.48, 123.418),
  ('san enrique', 10.415, 122.855),
  ('silay', 10.8, 122.976),
  ('sipalay', 9.752, 122.404),
  ('talisay', 10.737, 122.967),
  ('toboso', 10.715, 123.516),
  ('valladolid', 10.465, 122.828),
  ('victorias', 10.901, 123.071)
) t(city, lat, lon)
where a.city = t.city and a.province = 'negros occidental';

-- Each branch sits in the town it is named after.
create function kph_private.branch_distance(p_branch uuid, p_destination jsonb) returns numeric
language sql stable security definer set search_path = ''
as $$
  select (buyer.latitude - shop.latitude) ^ 2 + 0.967 * (buyer.longitude - shop.longitude) ^ 2
  from public.branches b
  join kph_private.checkout_delivery_areas shop on shop.city = b.code and shop.province = 'negros occidental'
  join kph_private.checkout_delivery_areas buyer
    on buyer.city = lower(btrim(p_destination->>'city'))
    and buyer.province = lower(btrim(p_destination->>'province'))
    and buyer.postal_code = btrim(p_destination->>'postalCode')
  where b.id = p_branch
$$;
revoke execute on function kph_private.branch_distance(uuid, jsonb) from public, anon, authenticated;

create or replace function kph_private.calculate_order(
  p_lines jsonb,p_method public.fulfillment_method,p_payment public.payment_method,
  p_destination jsonb,p_zone uuid,p_branch uuid,p_pickup_date date,p_voucher text,
  p_walk_in boolean,customer_key uuid,p_lock boolean
) returns jsonb language plpgsql set search_path = ''
as $$
declare
  cart jsonb;
  branch_key uuid;
  candidates uuid[];
  zone public.shipping_zones%rowtype;
  rules public.shipping_rules%rowtype;
  voucher public.vouchers%rowtype;
  voucher_code text := nullif(upper(btrim(p_voucher)), '');
  qualifying bigint;
  subtotal bigint;
  discount bigint := 0;
  shipping bigint := 0;
  item_count integer;
  destination jsonb;
  methods public.payment_method[];
begin
  select jsonb_agg(to_jsonb(grouped) order by grouped.variant_id), count(*)
  into cart, item_count
  from (
    select l.variant_id, sum(l.quantity)::integer as quantity
    from jsonb_to_recordset(p_lines) as l(variant_id uuid, quantity integer)
    group by l.variant_id
  ) grouped;
  if exists (select from jsonb_to_recordset(cart) as l(variant_id uuid, quantity integer)
             where l.quantity not between 1 and 1000) then
    raise exception 'Variant quantity exceeds the order limit' using errcode = '22023';
  end if;

  -- Block concurrent edits to the exact pricing, catalog and policy rows read by checkout.
  if p_lock then
    perform v.id from jsonb_to_recordset(cart) as l(variant_id uuid, quantity integer)
  join public.product_variants v on v.id = l.variant_id
  join public.products p on p.id = v.product_id
  join public.categories c on c.id = p.category_id
  order by v.id for share of v, p, c;
  end if;

  select jsonb_agg(to_jsonb(available) order by available.variant_id),
         sum(available.quantity * available.price_centavos), count(*)
  into cart, subtotal, item_count
  from (
    select v.id as variant_id, l.quantity, v.price_centavos, v.sku, v.label,
           p.name, p.category_id, a.name as artist
    from jsonb_to_recordset(cart) as l(variant_id uuid, quantity integer)
    left join public.product_variants v on v.id = l.variant_id and v.sellable
    left join public.products p on p.id = v.product_id and p.published and p.archived_at is null
    left join public.categories c on c.id = p.category_id and not c.display_only
    left join public.artists a on a.id = p.artist_id
    order by v.id
  ) available;
  if item_count = 0 or exists (
    select from jsonb_array_elements(cart) l where l->>'variant_id' is null or l->>'category_id' is null
  ) then
    raise exception 'A variant is unavailable' using errcode = '22023';
  end if;
  -- The category eligibility join above must reject display-only categories even with a sellable variant.
  if exists (select from jsonb_to_recordset(cart) as l(category_id uuid)
             join public.categories c on c.id = l.category_id where c.display_only) then
    raise exception 'A variant is unavailable' using errcode = '22023';
  end if;

  select * into strict rules from public.shipping_rules where active for share;
  if p_method = 'delivery' then
    if p_pickup_date is not null or (not p_walk_in and p_branch is not null)
      or jsonb_typeof(p_destination) is distinct from 'object'
      or p_payment = 'cash_pickup' then
      raise exception 'Invalid delivery or payment details' using errcode = '22023';
    end if;
    select * into zone from public.shipping_zones z where z.id = p_zone and z.enabled for share;
    if not found or (p_payment = 'cod' and (not zone.cod_enabled or subtotal > rules.cod_max_centavos)) then
      raise exception 'Delivery or payment method unavailable for this order' using errcode = '22023';
    end if;
    select array_agg(b.id order by b.distance nulls last, b.delivery_priority) into candidates
    from (
      select br.id, br.delivery_priority, kph_private.branch_distance(br.id, p_destination) as distance
      from public.branches br join public.branch_shipping_zones bz on bz.branch_id = br.id
      where br.active and bz.zone_id = zone.id and (not p_walk_in or br.id = p_branch)
      order by br.id for share of br, bz
    ) b;
    destination := p_destination || jsonb_build_object('zone', zone.name);
  else
    if p_zone is not null or p_destination is not null or p_payment = 'cod' then
      raise exception 'Invalid pickup or payment details' using errcode = '22023';
    end if;
    select jsonb_build_object('branch', b.name, 'address', l.address, 'hours', l.hours)
    into destination
    from public.branches b join public.pickup_locations l on l.branch_id = b.id
    where b.id = p_branch and b.active and l.enabled and (p_payment <> 'cash_pickup' or l.cash_enabled)
    for share of b, l;
    if not found then raise exception 'Pickup or payment method unavailable' using errcode = '22023'; end if;
    candidates := array[p_branch];
  end if;

  if voucher_code is not null then
    if p_lock then perform from public.vouchers v where v.code = voucher_code for update; end if;
    select * into voucher from public.vouchers v where v.code = voucher_code;
    if not found or not voucher.enabled or statement_timestamp() < voucher.starts_at
       or statement_timestamp() >= voucher.expires_at then
      raise exception 'Voucher is unavailable' using errcode = '22023';
    end if;
    select coalesce(sum(l.quantity * l.price_centavos), 0) into qualifying
    from jsonb_to_recordset(cart) as l(category_id uuid, quantity integer, price_centavos bigint)
    where not exists (select from public.voucher_categories vc where vc.voucher_id = voucher.id)
       or exists (select from public.voucher_categories vc where vc.voucher_id = voucher.id and vc.category_id = l.category_id);
    if qualifying = 0 or qualifying < voucher.minimum_centavos
      or (voucher.kind = 'free_shipping' and p_method <> 'delivery')
      or (voucher.maximum_uses is not null and voucher.maximum_uses <= (
        select count(*) from public.voucher_redemptions r where r.voucher_id = voucher.id and r.state <> 'released'
      ))
      or (voucher.per_customer_uses is not null and (customer_key is null or voucher.per_customer_uses <= (
        select count(*) from public.voucher_redemptions r
        where r.voucher_id = voucher.id and r.customer_id = customer_key and r.state <> 'released'
      ))) then
      raise exception 'Order does not qualify for this voucher' using errcode = '22023';
    end if;
    discount := case voucher.kind
      when 'percentage' then ((qualifying * voucher.amount + 5000) / 10000)
      when 'fixed' then least(qualifying, voucher.amount)
      else 0
    end;
  end if;

  if p_method = 'delivery' and subtotal - discount < rules.free_threshold_centavos
    and voucher.kind is distinct from 'free_shipping' then
    shipping := rules.shipping_centavos;
  end if;

  -- All contenders lock candidate rows in the same global order, then check fresh availability.
  if p_lock then
    perform i.branch_id from public.inventory i
  join jsonb_to_recordset(cart) as l(variant_id uuid) on l.variant_id = i.variant_id
  where i.branch_id = any(candidates)
  order by i.branch_id, i.variant_id for no key update of i;
  end if;
  select c.branch into branch_key
  from unnest(candidates) with ordinality c(branch, priority)
  where not exists (
    select from jsonb_to_recordset(cart) as l(variant_id uuid, quantity integer)
    left join public.inventory i on i.branch_id = c.branch and i.variant_id = l.variant_id
    where i.available is null or i.available < l.quantity
  )
  order by c.priority limit 1;
  if branch_key is null then
    raise exception 'No eligible branch can fulfill the entire order' using errcode = 'P0001';
  end if;

  methods := case when p_method = 'delivery' then
    case when zone.cod_enabled and subtotal <= rules.cod_max_centavos then
      array['gcash','maya','bank_transfer','cod']::public.payment_method[]
    else array['gcash','maya','bank_transfer']::public.payment_method[] end
  else
    case when exists (select from public.pickup_locations l where l.branch_id = branch_key and l.cash_enabled) then
      array['gcash','maya','bank_transfer','cash_pickup']::public.payment_method[]
    else array['gcash','maya','bank_transfer']::public.payment_method[] end
  end;
  return jsonb_build_object(
    'cart',cart,'branch',branch_key,'destination',destination,'rules_version',rules.version,
    'voucher_id',voucher.id,'voucher_snapshot',case when voucher.id is not null then jsonb_build_object(
      'code',voucher.code,'kind',voucher.kind,'amount',voucher.amount,'discount_centavos',discount
    ) end,
    'subtotal',subtotal,'discount',discount,'shipping',shipping,'payment_methods',methods
  );
end;
$$;

commit;

-- Online payment with a reference number, and pay on delivery across Negros Occidental.
-- No money is moved or checked: a reference of the right shape marks the order paid, so this
-- only works while the application environment is 'development'.
begin;

update public.shipping_zones set cod_enabled = true where code = 'negros-occidental';

create function public.submit_paid_checkout(
  p_request uuid,p_expected text,p_revision integer,p_method public.fulfillment_method,p_payment public.payment_method,
  p_reference text,p_address uuid default null,p_branch uuid default null,p_date date default null,
  p_voucher text default null,p_name text default '',p_phone text default '',p_notes text default ''
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  reference text := upper(btrim(coalesce(p_reference,'')));
  placed uuid;
  target public.orders%rowtype;
  attempt public.payments%rowtype;
begin
  if kph_private.application_environment() is distinct from 'development' then
    raise exception 'Online payment is unavailable.' using errcode='42501';
  end if;
  if p_payment is null or p_payment not in ('gcash','maya','bank_transfer') then
    raise exception 'Choose an online payment method.' using errcode='22023';
  end if;
  if reference !~ '^[A-Z0-9-]{8,30}$' then
    raise exception 'Enter the 8 to 30 character reference number from your receipt.' using errcode='22023';
  end if;
  -- Placing and paying share one transaction, so a refused reference places nothing.
  placed := public.submit_checkout(p_request,p_expected,p_revision,p_method,p_payment,
    p_address,p_branch,p_date,p_voucher,p_name,p_phone,p_notes);
  select * into strict target from public.orders o where o.id = placed for update;
  if target.payment = 'paid' then return placed; end if;
  select * into strict attempt from public.payments p where p.order_id = placed;
  if exists (select from public.payment_events e where e.transaction_reference = reference) then
    raise exception 'This reference number was already used for another payment.' using errcode='22023';
  end if;
  insert into public.payment_events(payment_id, kind, amount_centavos, transaction_reference, recorded_by)
  values (attempt.id, 'verified', attempt.expected_centavos, reference, auth.uid());
  perform kph_private.change_payment(target, 'paid', 'Paid at checkout', 'payment_verified');
  return placed;
end $$;
revoke execute on function public.submit_paid_checkout(uuid,text,integer,public.fulfillment_method,public.payment_method,
  text,uuid,uuid,date,text,text,text,text) from public, anon, authenticated;
grant execute on function public.submit_paid_checkout(uuid,text,integer,public.fulfillment_method,public.payment_method,
  text,uuid,uuid,date,text,text,text,text) to authenticated;

commit;

-- Cancellation requests are decided by staff of the order's branch, not by administrators.
begin;

create or replace function public.review_cancellation(p_request uuid, p_approve boolean, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.orders%rowtype;
  request public.cancellation_requests%rowtype;
begin
  if p_approve is null or nullif(btrim(p_reason), '') is null then
    raise exception 'Decision and reason are required' using errcode = '22023';
  end if;
  select o.* into target from public.orders o join public.cancellation_requests r on r.order_id = o.id
  where r.id = p_request for update of o;
  if not found then raise exception 'Unknown cancellation request' using errcode = '22023'; end if;
  if kph_private.is_admin() or not kph_private.can_operate_branch(target.branch_id) then
    raise exception 'Branch staff required' using errcode = '42501';
  end if;
  select * into strict request from public.cancellation_requests where id = p_request for update;
  if request.state <> 'pending' then return; end if;

  if p_approve then
    if target.fulfillment in ('shipped', 'completed', 'cancelled') or target.payment = 'awaiting_verification' then
      raise exception 'Order is not ready for cancellation' using errcode = '22023';
    end if;
    perform kph_private.cancel_order_locked(target, p_reason);
  end if;
  update public.cancellation_requests
  set state = case when p_approve then 'approved'::public.request_state else 'declined'::public.request_state end
  where id = p_request;
  insert into kph_private.audit_log(actor_id, action, target_id, details)
  values (auth.uid(), 'review_cancellation', p_request, jsonb_build_object('approved', p_approve, 'reason', p_reason));
end;
$$;

-- Staff need to see the request they are asked to decide.
create or replace function public.read_order_detail(p_key text, p_workspace boolean default false)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  o public.orders%rowtype;
  pay public.payments%rowtype;
  admin_view boolean := p_workspace and coalesce(kph_private.is_admin(), false);
  private_view boolean := admin_view or not p_workspace;
begin
  select target.* into o from public.orders target
  where (target.id = case when p_key ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then p_key::uuid end
    or target.reference = upper(btrim(p_key)))
    and (case when p_workspace then kph_private.can_operate_branch(target.branch_id) else kph_private.owns_order(target.id) end);
  if not found then return null; end if;
  select * into strict pay from public.payments where order_id=o.id;
  return jsonb_build_object(
    'id',o.id,'reference',o.reference,'placed_at',o.placed_at,'method',o.method,'fulfillment',o.fulfillment,
    'payment',o.payment,'subtotal_centavos',o.subtotal_centavos,'discount_centavos',o.discount_centavos,
    'shipping_centavos',o.shipping_centavos,'total_centavos',o.total_centavos,'payment_method',pay.method,
    'deadline',o.unpaid_expires_at,'ready_notice_issued_at',o.ready_notice_issued_at,
    'branch',(select name from public.branches where id=o.branch_id),
    'contact',o.contact_snapshot,'destination',o.destination_snapshot,
    'lines',coalesce((select jsonb_agg(jsonb_build_object('variant_id',li.variant_id,'name',li.name_snapshot,
      'sku',li.sku_snapshot,'variant',li.variant_snapshot,'quantity',li.quantity,'unit_centavos',li.unit_price_centavos)
      order by li.name_snapshot,li.variant_id) from public.order_items li where li.order_id=o.id),'[]'::jsonb),
    'shipment',(select to_jsonb(s)-'order_id' from public.shipments s where s.order_id=o.id),
    'timeline',coalesce((select jsonb_agg(
      jsonb_build_object('id',e.id,'fulfillment',e.new_fulfillment,'payment',e.new_payment,'at',e.occurred_at)
      || case when admin_view then jsonb_build_object('actor',e.actor_id,'reason',e.reason) else '{}'::jsonb end
      order by e.occurred_at,e.id) from public.order_events e where e.order_id=o.id),'[]'::jsonb),
    'proofs',case when private_view then coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'object_name',p.object_name,
      'submitted_reference',p.submitted_reference,'submitted_at',p.submitted_at,'reviewed_at',p.reviewed_at,
      'accepted',p.accepted,'rejection_reason',p.rejection_reason)
      order by p.submitted_at desc,p.id desc) from public.payment_proofs p where p.payment_id=pay.id),'[]'::jsonb) else '[]'::jsonb end,
    'cancellations',case when private_view or p_workspace then coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'state',r.state,'reason',r.reason)
      order by r.created_at desc,r.id desc) from public.cancellation_requests r where r.order_id=o.id),'[]'::jsonb) else '[]'::jsonb end,
    'claims',case when private_view then coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'state',c.state,'reason',c.reason,
      'evidence',coalesce((select jsonb_agg(ev.object_name order by ev.created_at,ev.id) from public.claim_evidence ev where ev.claim_id=c.id),'[]'::jsonb))
      order by c.created_at desc,c.id desc) from public.claims c where c.order_id=o.id),'[]'::jsonb) else '[]'::jsonb end,
    'receipts',case when admin_view then coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,
      'amount_centavos',e.amount_centavos,'reference',e.transaction_reference,'at',e.occurred_at,'actor',e.recorded_by)
      order by e.occurred_at,e.id) from public.payment_events e where e.payment_id=pay.id),'[]'::jsonb) else '[]'::jsonb end,
    'refunds',case when private_view then coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'state',r.state,
      'amount_centavos',r.amount_centavos,'at',r.created_at,'completed_at',r.completed_at,
      'receipt_id',case when admin_view then r.payment_event_id end)
      order by r.created_at,r.id) from public.refunds r join public.payment_events e on e.id=r.payment_event_id
      where e.payment_id=pay.id),'[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

commit;
