begin;

-- Administrators set a new password for an employee. Never applies to customers or other administrators.
create function public.reset_staff_password(p_user uuid, p_password text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  perform from public.work_memberships m where m.user_id = p_user and m.role = 'staff' for update;
  if not found then raise exception 'Employee not found' using errcode = '22023'; end if;
  if coalesce(char_length(p_password), 0) < 10 or octet_length(p_password) > 72 then
    raise exception 'Use a password of 10 to 72 characters' using errcode = '22023';
  end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now()
    where id = p_user;
  -- Signs the employee out of existing sessions.
  delete from auth.sessions where user_id = p_user;
  insert into kph_private.audit_log (actor_id, action, target_id) values (auth.uid(), 'staff_password_reset', p_user);
end;
$$;

revoke execute on function public.reset_staff_password(uuid,text) from public, anon, authenticated;
grant execute on function public.reset_staff_password(uuid,text) to authenticated;

commit;
