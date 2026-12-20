-- Store data: 20 products with pictures, 200 customers and 2,000 orders over the last 2 years.
-- Run after setup.sql and setup-starter.sql. Safe to run again: it loads once, and
-- renames the rows of an earlier load instead of loading them twice.
do $$
declare
  order_total constant integer := 2000;
  product_names constant text[] := array['First Light Album','Midnight Tour Album','Summer Repackage Album','Debut Anniversary Album',
    'Official Lightstick','Mini Lightstick Keyring','Lightstick Ver. 2','Concert Lightstick',
    'Photocard Binder','Acrylic Stand Set','Poster Collection','Season Greetings Kit',
    'Tour Hoodie','Logo Tee','Varsity Jacket','Bucket Hat',
    'Comeback Album Pre-order','Fanmeet Kit Pre-order','Winter Box Pre-order','Encore Lightstick Pre-order'];
  artist_names constant text[] := array['NOVA9','LUMEN','ASTRA GIRLS','ECHOES','BLUEHOUR'];
  category_slugs constant text[] := array['albums','lightsticks','collectibles','apparel','pre-orders'];
  base_prices constant integer[] := array[95000,220000,65000,120000,35000];
  first_names constant text[] := array['Ana','Bea','Carlo','Dana','Eli','Faith','Gio','Hana','Ivan','Jade','Kyle','Lia','Migs','Nica','Owen','Pia','Rafa','Sam','Trina','Vince'];
  last_names constant text[] := array['Santos','Reyes','Cruz','Garcia','Lim','Tan','Ramos','Flores','Mendoza','Villanueva'];
  variant_ids uuid[]; customer_ids uuid[]; branch_ids uuid[];
  zone_key uuid; product_key uuid; order_key uuid; payment_key uuid; event_key uuid;
  n integer; k integer; cat integer; price bigint; qty integer; subtotal bigint; shipping bigint;
  branch uuid; customer uuid; walk boolean; method public.fulfillment_method; pay public.payment_method;
  state public.fulfillment_state; money_state public.payment_state; hold public.hold_state;
  placed timestamptz; paid_at timestamptz; done_at timestamptz; age interval;
  name_text text; lines integer; roll double precision; refund boolean;
begin
  if exists (select from public.products where slug like 'mock-%') then
    -- Rename an earlier load.
    update public.products set slug = trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g')),
      description = name || ', official store release.' where slug like 'mock-%';
    update public.product_variants set sku = 'KPH-' || substr(sku, 6) where sku like 'MOCK-%';
    update public.order_items set sku_snapshot = 'KPH-' || substr(sku_snapshot, 6) where sku_snapshot like 'MOCK-%';
    update public.customers set email = lower(replace(display_name, ' ', '.')) || substr(split_part(email, '@', 1), 5) || '@example.com'
      where email ~ '^mock[0-9]+@example\.com$';
    update public.shipping_zones set code = 'bacolod-city', name = 'Bacolod City' where code = 'mock-zone';
    update public.orders set destination_snapshot = destination_snapshot
        || jsonb_build_object('line1', replace(destination_snapshot->>'line1', 'Mock Street', 'Lacson Street'), 'zone', 'Bacolod City')
      where destination_snapshot->>'line1' like 'Mock Street%';
    update public.payment_events set transaction_reference = 'TXN-' || lpad(substr(transaction_reference, 6), 8, '0')
      where transaction_reference ~ '^MOCK-[0-9]+$';
    update public.shipments set courier = 'Local Courier', tracking_reference = 'KPH-TRK-' || lpad(substr(tracking_reference, 12), 6, '0')
      where courier = 'Mock Courier';
    update public.inventory_movements set reason = case reason when 'Mock reservation' then 'Stock reservation' when 'Mock sale' then 'Sale'
      when 'Mock cancellation' then 'Order cancelled' else 'Opening stock' end where reason like 'Mock %';
    update public.order_events set reason = case reason when 'Mock payment' then 'Payment received' when 'Mock refund' then 'Refund issued'
      else 'Order updated' end where reason like 'Mock %';
    update public.refunds set reason = 'Customer return' where reason = 'Mock refund';
  elsif not exists (select from public.products where slug = 'first-light-album') then
  perform setseed(0.42);
  select array_agg(id order by delivery_priority) into branch_ids from public.branches where active;

  insert into public.artists (name) select unnest(artist_names) on conflict (name) do nothing;
  insert into public.shipping_zones (code, name) values ('bacolod-city', 'Bacolod City') on conflict (code) do nothing;
  select id into zone_key from public.shipping_zones where code = 'bacolod-city';

  for n in 1..array_length(product_names, 1) loop
    cat := case when n > 16 then 5 else (n - 1) / 4 + 1 end;
    insert into public.products (slug, name, category_id, artist_id, description, featured, published)
    values (trim(both '-' from regexp_replace(lower(product_names[n]), '[^a-z0-9]+', '-', 'g')), product_names[n],
      (select id from public.categories where slug = category_slugs[cat]),
      (select id from public.artists where name = artist_names[(n - 1) % 5 + 1]),
      product_names[n] || ', official store release.', n % 5 = 0, true)
    returning id into product_key;
    for k in 1..2 loop
      price := base_prices[cat] + (n % 4) * 5000 + (k - 1) * 15000;
      insert into public.product_variants (product_id, sku, label, price_centavos, is_default)
      values (product_key, 'KPH-' || n || '-' || k, case k when 1 then 'Standard' else 'Deluxe' end, price, k = 1);
    end loop;
  end loop;
  select array_agg(v.id order by v.sku) into variant_ids from public.product_variants v where v.sku like 'KPH-%';
  insert into public.inventory (branch_id, variant_id) select b, v from unnest(branch_ids) b, unnest(variant_ids) v;

  for n in 1..200 loop
    name_text := first_names[(n - 1) % 20 + 1] || ' ' || last_names[(n - 1) / 20 % 10 + 1];
    insert into public.customers (display_name, email, phone)
    values (name_text, lower(replace(name_text, ' ', '.')) || n || '@example.com', '0900' || lpad(n::text, 7, '0'));
  end loop;
  select array_agg(id) into customer_ids from public.customers where email like '%@example.com' and phone like '0900%';

  for n in 1..order_total loop
    -- Evenly spread over 730 days, oldest first.
    placed := now() - interval '730 days' * ((order_total - n + random()) / order_total);
    age := now() - placed;
    walk := random() < 0.1;
    method := case when walk or random() < 0.45 then 'pickup' else 'delivery' end;
    pay := (case when method = 'delivery' then array['gcash','maya','bank_transfer','cod']
                 else array['gcash','maya','bank_transfer','cash_pickup'] end)[1 + floor(random() * 4)::int]::public.payment_method;
    branch := branch_ids[1 + floor(random() * array_length(branch_ids, 1))::int];
    customer := case when walk and random() < 0.6 then null else customer_ids[1 + floor(random() * 200)::int] end;
    if customer is null then walk := true; end if;

    roll := random();
    refund := false;
    if age > interval '14 days' then
      state := case when roll < 0.07 then 'cancelled' else 'completed' end;
      refund := roll > 0.97;
    else
      state := case when roll < 0.3 then 'placed' when roll < 0.55 then 'processing'
                    when roll < 0.7 then (case when method = 'delivery' then 'shipped' else 'ready_for_pickup' end)::public.fulfillment_state
                    else 'completed' end;
    end if;
    money_state := case
      when state in ('cancelled', 'placed') then 'unpaid'
      when pay in ('cod', 'cash_pickup') and state <> 'completed' then 'unpaid'
      when refund then 'refunded' else 'paid' end;
    hold := case when state = 'cancelled' then 'released' when state in ('completed', 'shipped') then 'consumed' else 'active' end;
    paid_at := least(placed + interval '2 hours', now());
    done_at := least(placed + interval '3 days', now());

    insert into public.orders (customer_id, branch_id, walk_in, method, fulfillment, payment, contact_snapshot, destination_snapshot,
      shipping_zone_id, shipping_rule_version, ready_at, ready_notice_issued_at, placed_at, subtotal_centavos)
    values (customer, branch, walk, method, state, money_state,
      coalesce((select jsonb_build_object('name', display_name, 'phone', phone) from public.customers where id = customer),
        jsonb_build_object('name', 'Walk-in buyer', 'phone', '')),
      case when method = 'delivery' then jsonb_build_object('line1', 'Lacson Street ' || n, 'city', 'Bacolod', 'province', 'Negros Occidental', 'zone', 'Bacolod City')
           else (select jsonb_build_object('branch', name) from public.branches where id = branch) end,
      case when method = 'delivery' then zone_key end, 1,
      case when method = 'pickup' and state in ('ready_for_pickup', 'completed') then done_at end,
      case when method = 'pickup' and state in ('ready_for_pickup', 'completed') then done_at end,
      placed, 0)
    returning id into order_key;

    lines := 1 + floor(random() * 3)::int;
    insert into public.order_items (order_id, variant_id, name_snapshot, artist_snapshot, sku_snapshot, variant_snapshot, quantity, unit_price_centavos)
    select order_key, v.id, p.name, a.name, v.sku, v.label, 1 + floor(random() * 2)::int, v.price_centavos
    from (select distinct variant_ids[1 + floor(random() * 40)::int] as id from generate_series(1, lines)) pick
    join public.product_variants v on v.id = pick.id
    join public.products p on p.id = v.product_id
    left join public.artists a on a.id = p.artist_id;

    select sum(quantity * unit_price_centavos) into subtotal from public.order_items where order_id = order_key;
    shipping := case when method = 'delivery' and subtotal < 250000 then 18000 else 0 end;
    update public.orders set subtotal_centavos = subtotal, shipping_centavos = shipping where id = order_key;

    insert into public.inventory_reservations (order_id, variant_id, branch_id, quantity, state, changed_at)
    select order_key, variant_id, branch, quantity, hold, case when hold = 'active' then placed else done_at end
    from public.order_items where order_id = order_key;
    insert into public.inventory_movements (branch_id, variant_id, order_id, reason, on_hand_delta, reserved_delta, created_at)
    select branch, variant_id, order_key, 'Stock reservation', 0, quantity, placed from public.order_items where order_id = order_key;
    if hold <> 'active' then
      insert into public.inventory_movements (branch_id, variant_id, order_id, reason, on_hand_delta, reserved_delta, created_at)
      select branch, variant_id, order_key, case when hold = 'consumed' then 'Sale' else 'Order cancelled' end,
        case when hold = 'consumed' then -quantity else 0 end, -quantity, done_at
      from public.order_items where order_id = order_key;
    end if;

    insert into public.payments (order_id, method, expected_centavos, created_at)
    values (order_key, pay, subtotal + shipping, placed) returning id into payment_key;
    if money_state <> 'unpaid' then
      if pay in ('cod', 'cash_pickup') then paid_at := done_at; end if;
      insert into public.payment_events (payment_id, kind, amount_centavos, transaction_reference, occurred_at)
      values (payment_key, case when pay in ('cod', 'cash_pickup') then 'cash_settled' else 'verified' end,
        subtotal + shipping, 'TXN-' || lpad(n::text, 8, '0'), paid_at)
      returning id into event_key;
      insert into public.order_events (order_id, old_payment, new_payment, reason, occurred_at)
      values (order_key, 'unpaid', 'paid', 'Payment received', paid_at);
      if refund then
        insert into public.refunds (payment_event_id, amount_centavos, reason, state, created_at, completed_at)
        values (event_key, subtotal + shipping, 'Customer return', 'completed', done_at, least(done_at + interval '2 days', now()));
        insert into public.order_events (order_id, old_payment, new_payment, reason, occurred_at)
        values (order_key, 'paid', 'refunded', 'Refund issued', least(done_at + interval '2 days', now()));
      end if;
    end if;

    insert into public.order_events (order_id, new_fulfillment, reason, occurred_at) values (order_key, 'placed', 'Order placed', placed);
    if state <> 'placed' then
      insert into public.order_events (order_id, old_fulfillment, new_fulfillment, reason, occurred_at)
      values (order_key, 'placed', state, 'Order updated', done_at);
    end if;
    if method = 'delivery' and state in ('shipped', 'completed') then
      insert into public.shipments (order_id, courier, tracking_reference, dispatched_at, delivered_at)
      values (order_key, 'Local Courier', 'KPH-TRK-' || lpad(n::text, 6, '0'), done_at, case when state = 'completed' then done_at end);
    end if;
  end loop;

  -- Opening stock = everything sold or held, plus a leftover (a few low on purpose).
  insert into public.inventory_movements (branch_id, variant_id, reason, on_hand_delta, reserved_delta, created_at)
  select i.branch_id, i.variant_id, 'Opening stock',
    coalesce(-sum(m.on_hand_delta), 0) + coalesce(sum(m.reserved_delta), 0)
      + case when random() < 0.1 then 2 else 10 + floor(random() * 40)::int end,
    0, now() - interval '731 days'
  from public.inventory i
  left join public.inventory_movements m on m.branch_id = i.branch_id and m.variant_id = i.variant_id
  where i.variant_id = any (variant_ids)
  group by i.branch_id, i.variant_id;

  update public.inventory i set on_hand = t.on_hand, reserved = t.reserved
  from (select branch_id, variant_id, sum(on_hand_delta) as on_hand, sum(reserved_delta) as reserved
        from public.inventory_movements where variant_id = any (variant_ids) group by branch_id, variant_id) t
  where i.branch_id = t.branch_id and i.variant_id = t.variant_id;
  end if;

  -- Pictures (files in public/storefront/products).
  insert into public.product_images (product_id, asset_path, alt)
  select p.id, '/storefront/products/p' || split_part(v.sku, '-', 2) || '.svg', p.name
  from public.products p join public.product_variants v on v.product_id = p.id and v.is_default
  where v.sku ~ '^KPH-([1-9]|1[0-9]|20)-1$'
    and not exists (select from public.product_images i where i.product_id = p.id);

  -- Branch addresses and database messages without placeholder wording.
  update public.pickup_locations set address = replace(address, ' branch (edit address)', ' Branch, Negros Occidental')
    where address like '%(edit address)';
  declare
    definition text;
  begin
    for definition in
      select pg_get_functiondef(f.oid) from pg_proc f join pg_namespace x on x.oid = f.pronamespace
      where x.nspname in ('public', 'kph_private') and f.prokind = 'f'
        and (f.prosrc like '%only for fictional development customers%' or f.prosrc like '%approved test address%')
    loop
      execute replace(replace(definition, 'only for fictional development customers', 'only for approved accounts'),
        'approved test address', 'supported address');
    end loop;
  end;
end $$;
