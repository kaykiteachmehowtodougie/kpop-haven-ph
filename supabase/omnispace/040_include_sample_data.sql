-- Lets OmniSpace receive the sample orders, by relabelling development orders as approved imported history.
-- Run after 010, 020 and 030. Your own reports keep showing them. Undo with 040_include_sample_data_undo.sql,
-- but rows OmniSpace has already synced stay in their system until they remove them.
update public.orders set report_origin = 'approved_import' where report_origin = 'development';

select report_origin, count(*) as orders from public.orders group by 1 order by 1;
