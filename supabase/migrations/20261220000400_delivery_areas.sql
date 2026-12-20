-- Delivery across Negros Occidental. Without these rows every delivery address is rejected.
begin;

insert into public.shipping_zones (code, name, enabled) values ('negros-occidental', 'Negros Occidental', true)
  on conflict (code) do update set enabled = true;

insert into public.branch_shipping_zones (zone_id, branch_id)
  select z.id, b.id from public.shipping_zones z cross join public.branches b where z.code = 'negros-occidental'
  on conflict do nothing;

-- Matching is on lower-case city and province plus the postal code.
insert into kph_private.checkout_delivery_areas (city, province, postal_code, zone_id)
  select lower(town.city), 'negros occidental', town.postal_code, z.id
  from (values
    ('Bacolod','6100'),
    ('Bago','6101'),
    ('Binalbagan','6107'),
    ('Cadiz','6121'),
    ('Calatrava','6126'),
    ('Candoni','6110'),
    ('Cauayan','6112'),
    ('Enrique B. Magalona','6118'),
    ('Escalante','6124'),
    ('Himamaylan','6108'),
    ('Hinigaran','6106'),
    ('Hinoba-an','6114'),
    ('Ilog','6109'),
    ('Isabela','6128'),
    ('Kabankalan','6111'),
    ('La Carlota','6130'),
    ('La Castellana','6131'),
    ('Manapla','6120'),
    ('Moises Padilla','6132'),
    ('Murcia','6129'),
    ('Pontevedra','6105'),
    ('Pulupandan','6102'),
    ('Sagay','6122'),
    ('Salvador Benedicto','6133'),
    ('San Carlos','6127'),
    ('San Enrique','6104'),
    ('Silay','6116'),
    ('Sipalay','6113'),
    ('Talisay','6115'),
    ('Toboso','6125'),
    ('Valladolid','6103'),
    ('Victorias','6119')
  ) town(city, postal_code)
  cross join public.shipping_zones z where z.code = 'negros-occidental'
  on conflict (city, province, postal_code) do update set zone_id = excluded.zone_id;

create function public.read_delivery_areas() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'city', replace(initcap(a.city), 'Hinoba-An', 'Hinoba-an'), 'province', initcap(a.province), 'postalCode', a.postal_code)
    order by a.city), '[]'::jsonb)
  from kph_private.checkout_delivery_areas a
  join public.shipping_zones z on z.id = a.zone_id and z.enabled
$$;
revoke execute on function public.read_delivery_areas() from public, anon, authenticated;
grant execute on function public.read_delivery_areas() to authenticated;

-- Refuse to save an address the store cannot deliver to.
create function kph_private.require_delivery_area() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select from kph_private.checkout_delivery_areas a
      join public.shipping_zones z on z.id = a.zone_id and z.enabled
      where a.city = lower(btrim(new.address->>'city')) and a.province = lower(btrim(new.address->>'province'))
        and a.postal_code = btrim(new.address->>'postalCode')) then
    raise exception 'Choose a city or town we deliver to.' using errcode = '22023';
  end if;
  return new;
end $$;
revoke execute on function kph_private.require_delivery_area() from public, anon, authenticated;
create trigger require_delivery_area before insert or update of address on public.customer_addresses
  for each row execute function kph_private.require_delivery_area();

commit;
