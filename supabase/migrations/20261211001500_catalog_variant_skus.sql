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
