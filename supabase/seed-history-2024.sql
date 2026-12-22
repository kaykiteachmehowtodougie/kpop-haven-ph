-- Sample sales from 1 January 2024 up to the oldest order already loaded, so the data covers 2024 to 2026.
-- These are generated orders, not real sales. Run after seed-data.sql. Safe to run again: it loads once.
do $$
declare
  starts constant timestamptz := timestamptz '2024-01-01 00:00:00+08';
  ends timestamptz; total integer; per_day constant numeric := 2000 / 730.0;
  customer_ids uuid[]; branch_ids uuid[]; variant_ids uuid[]; zone_key uuid; order_key uuid; payment_key uuid; event_key uuid;
  n integer; subtotal bigint; shipping bigint; branch uuid; customer uuid; walk boolean;
  method public.fulfillment_method; pay public.payment_method; state public.fulfillment_state;
  money_state public.payment_state; hold public.hold_state; placed timestamptz; done_at timestamptz; paid_at timestamptz;
  roll double precision; refund boolean;
begin
  select min(placed_at) into ends from public.orders;
  if ends is null then raise exception 'Run seed-data.sql first.'; end if;
  if ends < starts + interval '6 months' then raise notice 'History from 2024 is already loaded.'; return; end if;
  perform setseed(0.24);
  total := round(extract(epoch from ends - starts) / 86400 * per_day);
  select array_agg(id order by delivery_priority) into branch_ids from public.branches where active;
  select array_agg(id order by email) into customer_ids from public.customers where email like '%@example.com' and phone like '0900%';
  select array_agg(id order by sku) into variant_ids from public.product_variants where sku ~ '^KPH-[0-9]+-[12]$';
  select id into zone_key from public.shipping_zones where code = 'bacolod-city';
  if customer_ids is null or variant_ids is null or zone_key is null then raise exception 'Run seed-data.sql first.'; end if;
  create temp table history_orders (id uuid primary key) on commit drop;

  for n in 1..total loop
    placed := starts + (ends - starts) * ((n - 1 + random()) / total);
    done_at := least(placed + interval '3 days', ends);
    walk := random() < 0.1;
    method := case when walk or random() < 0.45 then 'pickup' else 'delivery' end;
    pay := (case when method = 'delivery' then array['gcash','maya','bank_transfer','cod']
                 else array['gcash','maya','bank_transfer','cash_pickup'] end)[1 + floor(random() * 4)::int]::public.payment_method;
    branch := branch_ids[1 + floor(random() * array_length(branch_ids, 1))::int];
    customer := case when walk and random() < 0.6 then null else customer_ids[1 + floor(random() * array_length(customer_ids, 1))::int] end;
    if customer is null then walk := true; end if;
    roll := random();
    state := case when roll < 0.07 then 'cancelled' else 'completed' end;
    refund := roll > 0.97;
    money_state := case when state = 'cancelled' then 'unpaid' when refund then 'refunded' else 'paid' end;
    hold := case when state = 'cancelled' then 'released' else 'consumed' end;

    insert into public.orders (customer_id, branch_id, walk_in, method, fulfillment, payment, contact_snapshot, destination_snapshot,
      shipping_zone_id, shipping_rule_version, ready_at, ready_notice_issued_at, placed_at, subtotal_centavos)
    values (customer, branch, walk, method, state, money_state,
      coalesce((select jsonb_build_object('name', display_name, 'phone', phone) from public.customers where id = customer),
        jsonb_build_object('name', 'Walk-in buyer', 'phone', '')),
      case when method = 'delivery' then jsonb_build_object('line1', 'Lacson Street ' || n, 'city', 'Bacolod', 'province', 'Negros Occidental', 'zone', 'Bacolod City')
           else (select jsonb_build_object('branch', name) from public.branches where id = branch) end,
      case when method = 'delivery' then zone_key end, 1,
      case when method = 'pickup' and state = 'completed' then done_at end,
      case when method = 'pickup' and state = 'completed' then done_at end,
      placed, 0)
    returning id into order_key;
    insert into history_orders values (order_key);

    insert into public.order_items (order_id, variant_id, name_snapshot, artist_snapshot, sku_snapshot, variant_snapshot, quantity, unit_price_centavos)
    select order_key, v.id, p.name, a.name, v.sku, v.label, 1 + floor(random() * 2)::int, v.price_centavos
    from (select distinct variant_ids[1 + floor(random() * array_length(variant_ids, 1))::int] as id
          from generate_series(1, 1 + floor(random() * 3)::int)) pick
    join public.product_variants v on v.id = pick.id
    join public.products p on p.id = v.product_id
    left join public.artists a on a.id = p.artist_id;

    select sum(quantity * unit_price_centavos) into subtotal from public.order_items where order_id = order_key;
    shipping := case when method = 'delivery' and subtotal < 250000 then 18000 else 0 end;
    update public.orders set subtotal_centavos = subtotal, shipping_centavos = shipping where id = order_key;

    insert into public.inventory_reservations (order_id, variant_id, branch_id, quantity, state, changed_at)
    select order_key, variant_id, branch, quantity, hold, done_at from public.order_items where order_id = order_key;
    insert into public.inventory_movements (branch_id, variant_id, order_id, reason, on_hand_delta, reserved_delta, created_at)
    select branch, variant_id, order_key, 'Stock reservation', 0, quantity, placed from public.order_items where order_id = order_key;
    insert into public.inventory_movements (branch_id, variant_id, order_id, reason, on_hand_delta, reserved_delta, created_at)
    select branch, variant_id, order_key, case when hold = 'consumed' then 'Sale' else 'Order cancelled' end,
      case when hold = 'consumed' then -quantity else 0 end, -quantity, done_at
    from public.order_items where order_id = order_key;

    insert into public.payments (order_id, method, expected_centavos, created_at)
    values (order_key, pay, subtotal + shipping, placed) returning id into payment_key;
    if money_state <> 'unpaid' then
      paid_at := case when pay in ('cod', 'cash_pickup') then done_at else least(placed + interval '2 hours', ends) end;
      insert into public.payment_events (payment_id, kind, amount_centavos, transaction_reference, occurred_at)
      values (payment_key, case when pay in ('cod', 'cash_pickup') then 'cash_settled' else 'verified' end,
        subtotal + shipping, 'TXN-H' || lpad(n::text, 7, '0'), paid_at)
      returning id into event_key;
      insert into public.order_events (order_id, old_payment, new_payment, reason, occurred_at)
      values (order_key, 'unpaid', 'paid', 'Payment received', paid_at);
      if refund then
        insert into public.refunds (payment_event_id, amount_centavos, reason, state, created_at, completed_at)
        values (event_key, subtotal + shipping, 'Customer return', 'completed', done_at, least(done_at + interval '2 days', ends));
        insert into public.order_events (order_id, old_payment, new_payment, reason, occurred_at)
        values (order_key, 'paid', 'refunded', 'Refund issued', least(done_at + interval '2 days', ends));
      end if;
    end if;

    insert into public.order_events (order_id, new_fulfillment, reason, occurred_at) values (order_key, 'placed', 'Order placed', placed);
    insert into public.order_events (order_id, old_fulfillment, new_fulfillment, reason, occurred_at)
    values (order_key, 'placed', state, 'Order updated', done_at);
    if method = 'delivery' and state = 'completed' then
      insert into public.shipments (order_id, courier, tracking_reference, dispatched_at, delivered_at)
      values (order_key, 'Local Courier', 'KPH-TRK-H' || lpad(n::text, 6, '0'), done_at, done_at);
    end if;
  end loop;

  -- Stock received just before 2024 covers exactly what these orders sold, so today's stock does not change.
  insert into public.inventory_movements (branch_id, variant_id, reason, on_hand_delta, reserved_delta, created_at)
  select m.branch_id, m.variant_id, 'Opening stock', -sum(m.on_hand_delta), 0, starts - interval '1 day'
  from public.inventory_movements m join history_orders h on h.id = m.order_id
  group by m.branch_id, m.variant_id
  having sum(m.on_hand_delta) < 0;

  -- Marked as imported history so OmniSpace receives them.
  update public.orders o set report_origin = 'approved_import' from history_orders h where o.id = h.id;
end $$;

select extract(year from placed_at at time zone 'Asia/Manila')::int as year, report_origin, count(*) as orders
from public.orders group by 1, 2 order by 1, 2;
