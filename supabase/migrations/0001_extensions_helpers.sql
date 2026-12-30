-- ============================================================================
-- 0001_extensions_helpers.sql
-- Bakery Business Management System — extensions, sequences, shared helpers
--
-- Apply order: 0001 -> 0002 -> 0003 -> 0004 -> 0005, then optionally seed.sql.
-- Run these in the Supabase SQL Editor (or via the Supabase CLI) against the
-- project's Postgres database. They are written to be safely re-runnable
-- (IF NOT EXISTS / CREATE OR REPLACE) where that is sensible.
-- ============================================================================

-- gen_random_uuid() for UUID primary keys.
create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- Document-number sequences.
-- Human-readable numbers (ORD-000001, PUR-000001, PROD-000001, SALE-000001)
-- are produced by column DEFAULTs in 0002 that read from these sequences.
-- The frontend may also supply its own number; the UNIQUE constraint on each
-- number column is what guarantees no duplicates either way. Gaps in the
-- sequence are normal (e.g. a rolled-back insert still consumes a value).
-- ----------------------------------------------------------------------------
create sequence if not exists public.order_number_seq      start with 1;
create sequence if not exists public.purchase_number_seq   start with 1;
create sequence if not exists public.production_number_seq start with 1;
create sequence if not exists public.sale_number_seq       start with 1;

-- ----------------------------------------------------------------------------
-- Shared updated_at trigger function.
-- Attached to every table in 0002. SECURITY INVOKER (the default) is fine:
-- it only touches the row being written.
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Trigger functions never need to be callable directly by API roles.
revoke all on function public.set_updated_at() from public, anon, authenticated;
