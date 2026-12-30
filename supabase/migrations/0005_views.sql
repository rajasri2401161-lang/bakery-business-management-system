-- ============================================================================
-- 0005_views.sql
-- Bakery Business Management System — reporting views.
--
-- All views use security_invoker = true (Postgres 15+, which Supabase
-- runs), meaning the underlying tables' RLS policies apply as the CALLING
-- user: an active signed-in user sees the data, anon sees nothing, and the
-- views cannot be used to bypass RLS. The frontend can query them with
-- supabase.from('raw_stock_summary').select('*') like tables.
--
-- "Available" stock everywhere below means non-expired batches only;
-- expired quantity is reported separately so it can be wasted/cleared.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- raw_stock_summary: one row per ingredient with stock position.
-- ----------------------------------------------------------------------------
create or replace view public.raw_stock_summary
with (security_invoker = true) as
select
  i.id as ingredient_id,
  i.name as ingredient_name,
  i.sku,
  i.unit,
  i.min_stock_level,
  i.is_active,
  coalesce(sum(b.quantity), 0) as total_quantity,
  coalesce(sum(b.quantity) filter (
    where b.expiry_date is null or b.expiry_date >= current_date), 0) as available_quantity,
  coalesce(sum(b.quantity) filter (
    where b.expiry_date < current_date), 0) as expired_quantity,
  count(b.id) filter (where b.quantity > 0) as batch_count,
  min(b.expiry_date) filter (where b.quantity > 0 and b.expiry_date >= current_date)
    as nearest_expiry_date,
  coalesce(sum(b.quantity * b.unit_cost) filter (
    where b.expiry_date is null or b.expiry_date >= current_date), 0) as stock_value,
  (i.min_stock_level > 0
   and coalesce(sum(b.quantity) filter (
     where b.expiry_date is null or b.expiry_date >= current_date), 0)
     <= i.min_stock_level) as is_low_stock
from public.ingredients i
left join public.raw_inventory_batches b on b.ingredient_id = i.id
group by i.id, i.name, i.sku, i.unit, i.min_stock_level, i.is_active;

-- ----------------------------------------------------------------------------
-- finished_stock_summary: one row per product with stock position.
-- ----------------------------------------------------------------------------
create or replace view public.finished_stock_summary
with (security_invoker = true) as
select
  p.id as product_id,
  p.name as product_name,
  p.sku,
  p.unit,
  p.category_id,
  c.name as category_name,
  p.selling_price,
  p.cost_price,
  p.min_stock_level,
  p.is_active,
  coalesce(sum(b.quantity), 0) as total_quantity,
  coalesce(sum(b.quantity) filter (
    where b.expiry_date is null or b.expiry_date >= current_date), 0) as available_quantity,
  coalesce(sum(b.quantity) filter (
    where b.expiry_date < current_date), 0) as expired_quantity,
  count(b.id) filter (where b.quantity > 0) as batch_count,
  min(b.expiry_date) filter (where b.quantity > 0 and b.expiry_date >= current_date)
    as nearest_expiry_date,
  coalesce(sum(b.quantity * b.unit_cost) filter (
    where b.expiry_date is null or b.expiry_date >= current_date), 0) as stock_value,
  (p.min_stock_level > 0
   and coalesce(sum(b.quantity) filter (
     where b.expiry_date is null or b.expiry_date >= current_date), 0)
     <= p.min_stock_level) as is_low_stock
from public.products p
left join public.product_categories c on c.id = p.category_id
left join public.finished_inventory_batches b on b.product_id = p.id
group by p.id, p.name, p.sku, p.unit, p.category_id, c.name,
         p.selling_price, p.cost_price, p.min_stock_level, p.is_active;

-- ----------------------------------------------------------------------------
-- expiry_alerts: batches with stock that are expired or expire within
-- 7 days, raw and finished together, soonest expiry first when ordered.
-- ----------------------------------------------------------------------------
create or replace view public.expiry_alerts
with (security_invoker = true) as
select
  'raw'::text as item_type,
  i.id as item_id,
  i.name as item_name,
  i.unit,
  b.id as batch_id,
  b.batch_number,
  b.quantity,
  b.unit_cost,
  b.expiry_date,
  (b.expiry_date - current_date) as days_until_expiry,
  case when b.expiry_date < current_date then 'expired' else 'expiring_soon' end as alert_status
from public.raw_inventory_batches b
join public.ingredients i on i.id = b.ingredient_id
where b.quantity > 0
  and b.expiry_date is not null
  and b.expiry_date <= current_date + 7
union all
select
  'finished'::text as item_type,
  p.id as item_id,
  p.name as item_name,
  p.unit,
  b.id as batch_id,
  b.batch_number,
  b.quantity,
  b.unit_cost,
  b.expiry_date,
  (b.expiry_date - current_date) as days_until_expiry,
  case when b.expiry_date < current_date then 'expired' else 'expiring_soon' end as alert_status
from public.finished_inventory_batches b
join public.products p on p.id = b.product_id
where b.quantity > 0
  and b.expiry_date is not null
  and b.expiry_date <= current_date + 7;

-- ----------------------------------------------------------------------------
-- order_balances: orders with customer name and money position.
-- ----------------------------------------------------------------------------
create or replace view public.order_balances
with (security_invoker = true) as
select
  o.id as order_id,
  o.order_number,
  o.customer_id,
  cu.full_name as customer_name,
  o.order_type,
  o.status,
  o.payment_status,
  o.order_date,
  o.required_date,
  o.required_time,
  o.fulfilment_type,
  o.total_amount,
  o.amount_paid,
  o.balance_due,
  (o.status <> 'cancelled'
   and o.payment_status in ('unpaid', 'partially_paid')
   and o.required_date < current_date) as is_payment_overdue
from public.orders o
left join public.customers cu on cu.id = o.customer_id;

-- ----------------------------------------------------------------------------
-- daily_sales_summary: completed sales grouped by day (revenue reporting).
-- Void/cancelled sales are excluded. Note sale subtotal for order sales
-- includes the delivery charge (see 0002/0004), so total_revenue matches
-- order totals.
-- ----------------------------------------------------------------------------
create or replace view public.daily_sales_summary
with (security_invoker = true) as
select
  (s.sale_date)::date as sale_day,
  count(*) as sales_count,
  coalesce(sum(s.subtotal), 0) as gross_subtotal,
  coalesce(sum(s.discount_amount), 0) as total_discount,
  coalesce(sum(s.tax_amount), 0) as total_tax,
  coalesce(sum(s.total_amount), 0) as total_revenue
from public.sales s
where s.status = 'completed'
group by (s.sale_date)::date;

-- ----------------------------------------------------------------------------
-- dashboard_metrics: single-row headline numbers for the dashboard.
-- "Today"/"this month" use the database server's current_date (Supabase
-- default timezone is UTC — set the project/database timezone if day
-- boundaries look off for the bakery's local time).
-- ----------------------------------------------------------------------------
create or replace view public.dashboard_metrics
with (security_invoker = true) as
select
  (select count(*) from public.products where is_active) as total_products,
  (select count(*) from public.customers where is_active) as total_customers,
  (select count(*) from public.ingredients where is_active) as total_ingredients,
  (select count(*) from public.orders
    where status in ('pending', 'confirmed', 'in_production', 'ready')) as open_orders,
  (select count(*) from public.orders
    where status not in ('completed', 'cancelled')
      and required_date = current_date) as orders_due_today,
  (select count(*) from public.production_orders
    where status in ('approved', 'in_progress')) as production_in_progress,
  (select count(*) from public.deliveries
    where status in ('pending', 'scheduled', 'out_for_delivery')
      and scheduled_date = current_date) as deliveries_today,
  (select coalesce(sum(total_amount), 0) from public.sales
    where status = 'completed' and (sale_date)::date = current_date) as revenue_today,
  (select coalesce(sum(total_amount), 0) from public.sales
    where status = 'completed'
      and date_trunc('month', sale_date) = date_trunc('month', now())) as revenue_this_month,
  (select count(*) from public.orders
    where status <> 'cancelled'
      and payment_status in ('unpaid', 'partially_paid')) as unpaid_orders,
  (select coalesce(sum(balance_due), 0) from public.orders
    where status <> 'cancelled') as outstanding_balance,
  (select count(*) from public.raw_stock_summary where is_low_stock and is_active)
    + (select count(*) from public.finished_stock_summary where is_low_stock and is_active)
    as low_stock_items,
  (select count(*) from public.expiry_alerts where alert_status = 'expiring_soon')
    as expiring_soon_batches,
  (select count(*) from public.expiry_alerts where alert_status = 'expired')
    as expired_batches,
  (select coalesce(sum(estimated_loss), 0) from public.waste_records
    where date_trunc('month', waste_date) = date_trunc('month', current_date))
    as waste_loss_this_month,
  (select coalesce(sum(amount), 0) from public.expenses
    where date_trunc('month', expense_date) = date_trunc('month', current_date))
    as expenses_this_month;

-- Views are read-only for API roles; RLS on the base tables does the rest.
revoke all on public.raw_stock_summary from public, anon;
revoke all on public.finished_stock_summary from public, anon;
revoke all on public.expiry_alerts from public, anon;
revoke all on public.order_balances from public, anon;
revoke all on public.daily_sales_summary from public, anon;
revoke all on public.dashboard_metrics from public, anon;

grant select on public.raw_stock_summary to authenticated;
grant select on public.finished_stock_summary to authenticated;
grant select on public.expiry_alerts to authenticated;
grant select on public.order_balances to authenticated;
grant select on public.daily_sales_summary to authenticated;
grant select on public.dashboard_metrics to authenticated;
