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
