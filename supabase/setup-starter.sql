-- Run AFTER setup.sql, and after creating the accounts in
-- Supabase dashboard -> Authentication -> Users -> Add user (tick "Auto Confirm User").
-- Edit the two emails below first. Safe to run again.
-- One single block, so it also works when the editor runs statements separately.
do $$
declare
  admin_email text := 'admin@example.com';
  customer_email text := 'customer@example.com';
  admin_id uuid;
  customer_id uuid;
begin
  select id into admin_id from auth.users where lower(email) = lower(admin_email);
  if admin_id is null then
    raise exception 'No auth user with the admin email %. Create it first, then edit the email in this file.', admin_email;
  end if;
  select id into customer_id from auth.users where lower(email) = lower(customer_email);

  -- Only the accounts listed here can place orders.
  update kph_private.reporting_configuration set environment = 'development' where singleton;
  update kph_private.application_configuration set environment = 'development', ordering_mode = 'fixtures' where singleton;

  -- Administrator (also allowed to record walk-in sales).
  insert into public.profiles (id, display_name) values (admin_id, 'Administrator')
    on conflict (id) do nothing;
  insert into public.work_memberships (user_id, role) values (admin_id, 'admin')
    on conflict (user_id) do update set role = 'admin', active = true;
  insert into kph_private.checkout_fixture_accounts (account_id, walk_in) values (admin_id, true)
    on conflict (account_id) do update set walk_in = true;

  -- Customer (skipped if that user does not exist yet).
  if customer_id is not null then
    insert into kph_private.checkout_fixture_accounts (account_id, customer_checkout) values (customer_id, true)
      on conflict (account_id) do update set customer_checkout = true;
  end if;

  -- Store pickup. Set the real street address and hours here.
  update public.pickup_locations p
    set address = b.name || ' Branch, Negros Occidental', hours = '{"daily":"10:00-18:00"}', enabled = true, cash_enabled = true
    from public.branches b where b.id = p.branch_id and not p.enabled;
end $$;
