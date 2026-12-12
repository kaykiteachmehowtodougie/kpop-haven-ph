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
