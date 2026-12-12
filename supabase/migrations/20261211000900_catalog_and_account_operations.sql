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
