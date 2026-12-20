-- Stops sending the sample orders to OmniSpace. Does not remove rows they already synced.
update public.orders set report_origin = 'development' where report_origin = 'approved_import';

select report_origin, count(*) as orders from public.orders group by 1 order by 1;
