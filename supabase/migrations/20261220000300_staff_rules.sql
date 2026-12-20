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
