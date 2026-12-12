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
