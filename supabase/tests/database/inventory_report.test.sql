begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_catalog;
select plan(10);
update kph_private.reporting_configuration set environment='development' where singleton;

insert into public.inventory_movements(id,branch_id,variant_id,reason,on_hand_delta,reserved_delta,created_at)
select f.id::uuid,b.id,v.id,'Fictional inventory report fixture',f.delta,0,f.at::timestamptz
from (values
  ('76009012-0000-4000-8000-000000000001','talisay',1,'2034-01-01T15:59:59Z'),
  ('76009012-0000-4000-8000-000000000002','talisay',2,'2034-01-01T16:00:00Z'),
  ('76009012-0000-4000-8000-000000000003','talisay',3,'2034-01-01T16:00:00Z'),
  ('76009012-0000-4000-8000-000000000004','bacolod',4,'2034-01-01T16:00:00Z'),
  ('76009012-0000-4000-8000-000000000005','talisay',5,'2034-01-02T16:00:00Z')
) f(id,branch,delta,at)
join public.branches b on b.code=f.branch
join public.product_variants v on v.id='960f8c2d-d2a7-4642-a440-000000000011';

set local role anon;
select throws_ok($$select public.read_inventory_report_movements()$$,'42501',null,'anonymous cannot execute the movement report');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000021","role":"authenticated","user_metadata":{"role":"admin"}}';
select throws_ok($$select public.read_inventory_report_movements()$$,'42501',null,'customer metadata cannot elevate reporting privileges');
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000024","role":"authenticated"}';
select throws_ok($$select public.read_inventory_report_movements('351f8dc8-724e-4bc2-9a92-000000000002')$$,
  '42501',null,'staff cannot use the administrator report for an assigned branch');
set local request.jwt.claims = '{"sub":"960f8c2d-d2a7-4642-a440-000000000023","role":"authenticated"}';
select is((select count(*) from public.read_inventory_report_movements(null,'2034-01-02','2034-01-02')),3::bigint,
  'inclusive Manila dates include midnight and exclude the next midnight');
select is((select sum(on_hand_delta) from public.read_inventory_report_movements('351f8dc8-724e-4bc2-9a92-000000000002','2034-01-02','2034-01-02')),5::bigint,
  'branch stock movements sum only the matching rows');
select is((select count(distinct id) from public.read_inventory_report_movements(null,'2034-01-02','2034-01-02')),3::bigint,
  'each movement appears once');
select is((select array_agg(on_hand_delta) from public.read_inventory_report_movements(null,'2034-01-02','2034-01-02',
  '2034-01-01T16:00:00Z','76009012-0000-4000-8000-000000000003')),array[2],
  'cursor retains earlier IDs at a tied timestamp without repeating the last movement');
select is((select min(movement) from public.read_inventory_report_movements(null,'2034-01-02','2034-01-02')),'Inventory adjustment',
  'report exports a movement label without free-text notes');
select throws_ok($$select public.read_inventory_report_movements(null,'2034-01-03','2034-01-02')$$,
  '22023',null,'reversed dates are rejected');
select throws_ok($$select public.read_inventory_report_movements(p_before_at=>'2034-01-01T16:00:00Z')$$,
  '22023',null,'incomplete keyset cursors are rejected');
select * from finish();
rollback;
