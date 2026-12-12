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
