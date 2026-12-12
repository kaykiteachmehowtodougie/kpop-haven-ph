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
