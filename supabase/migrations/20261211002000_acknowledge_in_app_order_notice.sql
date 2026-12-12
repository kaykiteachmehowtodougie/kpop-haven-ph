begin;

create or replace function public.mark_order_notification_read(p_notification uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  notice public.notifications%rowtype;
begin
  update public.notifications n set read_at=coalesce(n.read_at,clock_timestamp())
  where n.id=p_notification and kph_private.owns_customer(n.customer_id) and kph_private.owns_order(n.order_id)
  returning n.* into notice;
  if not found then raise exception 'Notification access denied' using errcode = '42501'; end if;

  -- A customer's explicit acknowledgment confirms only the in-app channel.
  update kph_private.notification_outbox
  set delivered_at=notice.read_at, delivery_reference='customer_acknowledged', leased_until=null, last_error=null
  where notification_id=notice.id and channel='in_app' and delivered_at is null;

  if notice.kind='order_ready_for_pickup' then
    update public.orders set ready_notice_issued_at=greatest(ready_at,notice.read_at)
    where id=notice.order_id and ready_at is not null and ready_notice_issued_at is null;
  end if;
end;
$$;

commit;
