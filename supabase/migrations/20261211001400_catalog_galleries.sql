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
