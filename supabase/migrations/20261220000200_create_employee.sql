begin;

-- Creates the employee's sign-in directly, so no confirmation email is needed. Supabase's built-in
-- mailer only delivers to the project's own team, which made browser sign-up fail for employees.
create function public.create_employee(p_email text, p_password text, p_name text, p_branches text[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  address text := lower(btrim(p_email));
  employee uuid := gen_random_uuid();
begin
  if not kph_private.is_admin() then raise exception 'Administrator required' using errcode = '42501'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'Name is required' using errcode = '22023'; end if;
  if coalesce(address, '') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'Enter a valid email address' using errcode = '22023';
  end if;
  if coalesce(char_length(p_password), 0) < 10 or octet_length(p_password) > 72 then
    raise exception 'Use a password of 10 to 72 characters' using errcode = '22023';
  end if;
  if exists (select from auth.users u where lower(u.email) = address) then
    raise exception 'This email already has an account' using errcode = '23505';
  end if;

  -- The token columns must be empty strings, not null, or sign-in fails.
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', employee, 'authenticated', 'authenticated', address,
    extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now(),
    '{"provider":"email","providers":["email"]}', jsonb_build_object('display_name', btrim(p_name)), now(), now(),
    '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at)
  values (gen_random_uuid(), employee, employee::text, 'email',
    jsonb_build_object('sub', employee::text, 'email', address, 'email_verified', true), now(), now());

  insert into public.profiles (id, display_name) values (employee, btrim(p_name))
    on conflict (id) do update set display_name = excluded.display_name;
  perform kph_private.apply_staff_access(employee, true, p_branches);
end;
$$;

drop function public.create_staff_account(uuid, text, text, text[]);
revoke execute on function public.create_employee(text,text,text,text[]) from public, anon, authenticated;
grant execute on function public.create_employee(text,text,text,text[]) to authenticated;

commit;
