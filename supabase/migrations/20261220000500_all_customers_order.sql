-- Every registered customer may place orders, not only the accounts listed in setup-starter.sql.
begin;

create function kph_private.allow_customer_checkout() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.auth_user_id is not null then
    insert into kph_private.checkout_fixture_accounts (account_id, customer_checkout) values (new.auth_user_id, true)
      on conflict (account_id) do update set customer_checkout = true;
  end if;
  return new;
end $$;
revoke execute on function kph_private.allow_customer_checkout() from public, anon, authenticated;
create trigger allow_customer_checkout after insert or update of auth_user_id on public.customers
  for each row execute function kph_private.allow_customer_checkout();

insert into kph_private.checkout_fixture_accounts (account_id, customer_checkout)
  select auth_user_id, true from public.customers where auth_user_id is not null
  on conflict (account_id) do update set customer_checkout = true;

commit;
