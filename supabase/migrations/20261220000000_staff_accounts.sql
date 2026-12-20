begin;

create function public.read_staff_accounts() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'branches', coalesce((select jsonb_agg(jsonb_build_object('code', b.code, 'name', b.name) order by b.delivery_priority)
      from public.branches b where b.active), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id, 'name', coalesce(p.display_name, ''), 'email', u.email, 'active', m.active,
        'branches', coalesce((select jsonb_agg(b.code order by b.delivery_priority)
          from public.staff_branches s join public.branches b on b.id = s.branch_id where s.user_id = m.user_id), '[]'::jsonb)
      ) order by p.display_name, u.email)
      from public.work_memberships m join auth.users u on u.id = m.user_id
      left join public.profiles p on p.id = m.user_id where m.role = 'staff'), '[]'::jsonb));
end;
$$;

-- Grants or changes an employee's access. Replaces their branches with the ones given.
create function kph_private.apply_staff_access(p_user uuid, p_active boolean, p_branches text[]) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(cardinality(p_branches), 0) = 0 or exists (
    select from unnest(p_branches) code where not exists (select from public.branches b where b.code = code.code and b.active)
  ) then raise exception 'Choose at least one branch' using errcode = '22023'; end if;
  insert into public.work_memberships (user_id, role, active) values (p_user, 'staff', p_active)
    on conflict (user_id) do update set active = excluded.active;
  delete from public.staff_branches where user_id = p_user;
  insert into public.staff_branches (user_id, branch_id) select p_user, b.id from public.branches b where b.code = any (p_branches);
  -- Allows walk-in sales.
  insert into kph_private.checkout_fixture_accounts (account_id, walk_in) values (p_user, true)
    on conflict (account_id) do update set walk_in = true;
  insert into kph_private.audit_log (actor_id, action, target_id, details)
    values (auth.uid(), 'staff_access', p_user, jsonb_build_object('active', p_active, 'branches', p_branches));
end;
$$;

-- p_user is the id returned by the sign-up the administrator just made. Signing up an address that
-- already has an account returns an unrelated id, so an existing account can never be taken over here.
create function public.create_staff_account(p_user uuid, p_email text, p_name text, p_branches text[]) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'Name is required' using errcode = '22023'; end if;
  perform from auth.users u where u.id = p_user and lower(u.email) = lower(btrim(p_email))
    and u.created_at > now() - interval '15 minutes' for update;
  if not found or exists (select from public.work_memberships m where m.user_id = p_user)
    or exists (select from public.customers c where c.auth_user_id = p_user)
  then raise exception 'This email already has an account' using errcode = '23505'; end if;
  update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = p_user;
  insert into public.profiles (id, display_name) values (p_user, btrim(p_name))
    on conflict (id) do update set display_name = excluded.display_name;
  perform kph_private.apply_staff_access(p_user, true, p_branches);
end;
$$;

create function public.update_staff_account(p_user uuid, p_active boolean, p_branches text[]) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  perform from public.work_memberships m where m.user_id = p_user and m.role = 'staff' for update;
  if not found or p_active is null then raise exception 'Employee not found' using errcode = '22023'; end if;
  perform kph_private.apply_staff_access(p_user, p_active, p_branches);
end;
$$;

revoke execute on function kph_private.apply_staff_access(uuid,boolean,text[]) from public, anon, authenticated;
revoke execute on function public.read_staff_accounts(), public.create_staff_account(uuid,text,text,text[]),
  public.update_staff_account(uuid,boolean,text[]) from public, anon, authenticated;
grant execute on function public.read_staff_accounts(), public.create_staff_account(uuid,text,text,text[]),
  public.update_staff_account(uuid,boolean,text[]) to authenticated;

commit;
