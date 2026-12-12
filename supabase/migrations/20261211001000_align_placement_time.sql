begin;

-- The checkout deadline uses the placement statement timestamp. Use the same
-- clock for placed_at even when a trusted caller opens a transaction earlier.
alter table public.orders alter column placed_at set default statement_timestamp();

commit;
