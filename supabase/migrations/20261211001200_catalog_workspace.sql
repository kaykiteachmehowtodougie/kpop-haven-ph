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
