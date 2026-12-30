# Bakery Business Management System — Database Design

Postgres database hosted on Supabase. The frontend talks to it with the
Supabase JS client using the **publishable (anon) key**; every table is
protected by Row Level Security (RLS), so the publishable key alone grants
nothing — a signed-in user's role decides what they can do. **Never** put a
secret / service-role key in the frontend or in this repo.

> Status: the SQL in `supabase/migrations/` is written and reviewed locally
> but has **not yet been applied to the live Supabase project** (no
> management access was available when it was authored). Apply it once,
> in order, as described below, then run the smoke checks.

## Applying the migrations

Run each file, in order, in the Supabase Dashboard → SQL Editor (or with the
Supabase CLI: `supabase db push` if the project is linked):

| Order | File | Contents |
|---|---|---|
| 1 | `supabase/migrations/0001_extensions_helpers.sql` | `pgcrypto`, document-number sequences, `updated_at` trigger function |
| 2 | `supabase/migrations/0002_tables.sql` | All 27 tables, constraints, indexes, totals triggers |
| 3 | `supabase/migrations/0003_rls_storage.sql` | Role helpers, auth→profile trigger, RLS policies, `bakery-images` storage bucket |
| 4 | `supabase/migrations/0004_functions_rpc.sql` | Business-logic RPCs + payment triggers |
| 5 | `supabase/migrations/0005_views.sql` | Reporting views |
| optional | `supabase/seed.sql` | Sample categories/products/ingredients/recipes (no transactions) |

The migrations are written to be safely re-runnable (`create table if not
exists`, `drop policy/trigger if exists` before create, `create or replace`
functions/views). Note that re-running will not alter columns of tables that
already exist — schema changes after first apply should go in a new
numbered migration.

## First-admin flow

1. Apply the migrations above.
2. Sign up the **first** user through the app (Supabase Auth). A trigger on
   `auth.users` creates their `profiles` row automatically. Because it is
   the first profile, its role is **`admin`**. `full_name`/`phone` are taken
   from sign-up metadata (`raw_user_meta_data.full_name`, `.phone`) if the
   frontend sends them, otherwise the name falls back to the email prefix.
3. Every later sign-up gets role **`staff`**; an admin promotes people by
   updating `profiles.role` (admin-only, enforced by RLS + a guard trigger).
4. Deactivating someone (`profiles.is_active = false`) removes all access
   immediately, whatever their role. The last active admin cannot demote or
   deactivate themselves.

Known accepted race: two people signing up at the exact same moment on a
brand-new project could both become admin. For a single bakery this is a
non-issue; demote the extra admin if it ever happens.

## Entity-relationship diagram

```mermaid
erDiagram
    profiles ||--o{ orders : "created_by"
    profiles ||--o{ payments : "received_by"
    profiles ||--o{ deliveries : "assigned_to"
    profiles ||--o{ notifications : "user_id (null = broadcast)"
    customers ||--o{ orders : places
    customers ||--o{ sales : buys
    customers ||--o{ payments : pays
    product_categories ||--o{ products : groups
    products ||--o{ recipes : "made by"
    recipes ||--o{ recipe_ingredients : contains
    ingredients ||--o{ recipe_ingredients : "used in"
    suppliers ||--o{ ingredients : "preferred for"
    suppliers ||--o{ purchases : supplies
    purchases ||--o{ purchase_items : contains
    ingredients ||--o{ purchase_items : "bought as"
    purchase_items ||--o{ raw_inventory_batches : "received into"
    ingredients ||--o{ raw_inventory_batches : "stocked as"
    products ||--o{ finished_inventory_batches : "stocked as"
    production_orders ||--o{ finished_inventory_batches : produces
    products ||--o{ production_orders : "produced by"
    recipes ||--o{ production_orders : "follows"
    orders ||--o{ production_orders : "may trigger"
    production_orders ||--o{ production_ingredients : consumes
    raw_inventory_batches ||--o{ production_ingredients : "deducted from"
    orders ||--o{ order_items : contains
    products ||--o{ order_items : "ordered as"
    orders ||--|| custom_cake_details : "custom details"
    orders ||--o{ order_status_history : "status changes"
    orders ||--o| sales : "fulfilled as (max one)"
    sales ||--o{ sale_items : contains
    products ||--o{ sale_items : "sold as"
    orders ||--o{ payments : "paid by"
    sales ||--o{ payments : "paid by"
    orders ||--o{ deliveries : "delivered via"
    ingredients ||--o{ waste_records : wasted
    products ||--o{ waste_records : wasted
    products ||--o{ costing_records : costed
    recipes ||--o{ costing_records : costed
```

`inventory_transactions` is a polymorphic audit log (it points at
ingredients/products/batches plus a `reference_type`/`reference_id` naming
the causing document), so it is not drawn above. `expenses` stands alone.

## Tables by area

Every table has `id uuid` (default `gen_random_uuid()`), `created_at` and
`updated_at` (maintained by trigger). Money is `numeric(12,2)`, quantities
`numeric(12,3)`. Amounts are currency-agnostic numbers; the seed data uses
INR-scale prices.

### People & master data
- **profiles** — one row per Auth user: `email`, `full_name`, `phone`,
  `role` (`admin|manager|baker|staff|delivery|viewer`), `is_active`.
- **customers** — `full_name`, `phone`, `email`, `address`, `notes`, `is_active`.
- **product_categories** — `name` (unique), `description`, `is_active`.
- **products** — sellable goods: `category_id`, `name`, `sku` (unique when
  set), `unit` (default `piece`), `selling_price`, `cost_price`,
  `min_stock_level`, `image_url`, `is_customizable`, `is_active`.
- **suppliers** — `name`, contact fields, `is_active`.
- **ingredients** — raw materials: `name`, `sku`, `unit` (default `kg`),
  `min_stock_level`, `default_unit_cost`, `preferred_supplier_id`,
  `storage_location`, `is_active`.
- **recipes / recipe_ingredients** — to make `yield_quantity yield_unit` of
  a product you need the listed ingredient quantities. Production scales
  them by `quantity produced / yield_quantity`. Keep `recipe_ingredients.unit`
  the same as the ingredient's unit; quantities are interpreted in the
  ingredient's unit.

### Orders & sales
- **orders** — `order_number` (auto `ORD-000001`…), `customer_id`,
  `order_type` (`standard|custom_cake|wholesale`), `status`
  (`pending → confirmed → in_production → ready → completed`, or
  `cancelled`), `payment_status` (derived, see below), `order_date`,
  `required_date/time`, `fulfilment_type` (`pickup|delivery`), money fields
  (`subtotal`, `discount_amount`, `delivery_charge`, `tax_amount`,
  `total_amount`, `amount_paid`, `balance_due`), `notes`, `created_by`.
- **order_items** — `product_id` (nullable for one-off custom lines),
  `product_name` snapshot, `quantity`, `unit_price`, `line_total` (derived).
- **custom_cake_details** — one per order (`order_id` unique): `flavour`,
  `weight_kg`, `shape`, `colour`, `filling`, `design_description`,
  `message_on_cake`, `reference_image_url`, `special_instructions`.
- **order_status_history** — every status change the RPCs make (the frontend
  should also insert a row when it changes status manually).
- **sales / sale_items** — the revenue record. `fulfil_order()` creates
  exactly one sale per order (enforced by a partial unique index); walk-in
  sales have `order_id = null`. **For order sales, `sales.subtotal`
  includes the delivery charge** (sales has no delivery column) so
  `sales.total_amount = orders.total_amount`.
- **payments** — money received, linked to `order_id` and/or `sale_id`
  (and optionally `customer_id`): `amount`, `payment_method` (free text:
  `cash|card|upi|bank_transfer|online|other`), `payment_date`,
  `reference_number`, `received_by`, `status`
  (`pending|completed|failed|refunded|cancelled`). Only `completed`
  payments count.
- **deliveries** — `order_id`, `fulfilment_type`, `status`
  (`pending → scheduled → out_for_delivery → delivered`, or
  `failed|cancelled`), `scheduled_date/time`, address/contact snapshot,
  `delivery_charge`, `assigned_to`, `delivered_at`.

### Inventory & production
Stock is **never** a number on products/ingredients — it is the sum of
batch quantities, so every unit has a cost and an expiry date.
- **raw_inventory_batches** — `ingredient_id`, `batch_number`, `quantity`,
  `unit_cost`, `received_date`, `expiry_date`, `supplier_id`,
  `purchase_item_id`.
- **finished_inventory_batches** — `product_id`, `batch_number`,
  `quantity`, `unit_cost`, `production_date`, `expiry_date`,
  `production_order_id`. Production output expires **+3 days** by default.
- **inventory_transactions** — append-only audit log of every movement:
  `item_type` (`raw|finished`), ingredient/product/batch links,
  `transaction_type` (`purchase|production_usage|production_output|sale|
  waste|adjustment|return|cancellation_restock|opening_stock`), signed
  `quantity_change`, `balance_after` (batch quantity after the movement),
  `reference_type`/`reference_id`, `created_by`.
- **production_orders** — `production_number` (auto `PROD-…`), `product_id`,
  `recipe_id`, `order_id` (optional link), `planned_quantity`,
  `finished_stock_at_planning`, `net_quantity` (= planned − stock on hand,
  set by the frontend at planning), `actual_quantity`, `status`
  (`draft → planned → approved → in_progress → completed`, or `cancelled`),
  `scheduled_date`, `deadline_at`, `started_at`, `completed_at`.
- **production_ingredients** — actual consumption written by
  `complete_production()`: **one row per raw batch deducted**, with the real
  batch `unit_cost`; for these rows
  `required_quantity = actual_quantity = quantity taken from that batch`,
  and `total_cost` is derived.

### Purchasing, waste, money, misc
- **purchases / purchase_items** — `purchase_number` (auto `PUR-…`),
  `supplier_id`, `status` (`draft → ordered → partially_received →
  received`, or `cancelled`), dates, money fields; items carry `quantity`,
  `unit_cost`, `received_quantity`, `expiry_date`, `batch_number`.
- **waste_records** — `item_type`, ingredient/product/batch links,
  `quantity`, `unit_cost`, `estimated_loss` (derived), `reason` (free text:
  `expired|damaged|spoiled|production_loss|quality|other`), `waste_date`,
  `stock_deducted`. Use the `record_waste()` RPC (below).
- **expenses** — operating costs: `category` (free text), `description`,
  `amount`, `expense_date`, `payment_method`, `vendor`, `reference_number`.
- **notifications** — `user_id` (null = broadcast), `type`, `title`,
  `message`, `severity` (`info|warning|critical`), `related_table/id`,
  `dedupe_key` (unique), `is_read`, `expires_at`.
- **costing_records** — batch cost calculations: component costs,
  `total_cost`/`cost_per_unit` derived; if only one of `margin_percent`
  (margin on selling price) / `suggested_price` is given, the other is
  derived.

Foreign-key delete behaviour: `RESTRICT` where deleting would destroy
history (products/ingredients/suppliers with transactions, orders/sales
with payments), `CASCADE` for owned line items, `SET NULL` for optional
references (`created_by`, category, preferred supplier…). Prefer
`is_active = false` soft-deletes for master data.

## Business rules the database enforces

### Totals are derived, never trusted
BEFORE triggers recompute, on every insert/update:
`line_total = quantity × unit_price` (order/sale items),
`quantity × unit_cost` (purchase items), production-ingredient `total_cost`,
waste `estimated_loss`, `orders.total_amount = subtotal − discount +
delivery_charge + tax`, `purchases.total_amount = subtotal + tax −
discount`, `sales.total_amount = subtotal − discount + tax`, costing
totals, plus `orders.balance_due = max(total − amount_paid, 0)` and
`orders.payment_status` from `amount_paid` vs `total_amount`
(`unpaid|partially_paid|paid`; a zero-total order is `paid`).

Frontend contract: send the components (`subtotal`, `discount_amount`, …);
you may also send totals (they will be corrected if inconsistent). **Never
write `orders.amount_paid` by hand** — it is maintained from payments.

### Payments
Inserting/updating/deleting a `payments` row recomputes
`orders.amount_paid` from `completed` payments (balance/status then derive
automatically) and syncs the linked sale's `payment_status`. A guard
trigger **rejects overpayment** beyond the order (or sale) total.
Refunds: set the payment's `status = 'refunded'` and totals recompute.
Cancelling an order does **not** touch payments — refunding is a human
money decision.

### Stock movements are atomic and FEFO
All stock changes go through RPCs (below) that lock batch rows, deduct
**first-expiry-first-out**, refuse to use expired batches for production or
sales, refuse to go negative, write `inventory_transactions`, and raise a
clear error (rolling back everything) on impossible transitions — so
double-clicks and two users acting at once cannot double-deduct.
Waste recording and negative stock adjustments may touch expired batches
(clearing them is usually the point).

### Document numbers
`order_number`/`purchase_number`/`production_number`/`sale_number` default
to `ORD-000001` / `PUR-…` / `PROD-…` / `SALE-…` from sequences and are
unique. The frontend may supply its own number instead; sequence gaps are
normal.

## RPC reference (call via `supabase.rpc(...)`)

All RPCs are `SECURITY DEFINER` with an internal role check, return `jsonb`
(unless noted), and raise an exception with a readable message on guard
failures — surface `error.message` in the UI.

| RPC | Who | Behaviour |
|---|---|---|
| `receive_purchase(p_purchase_id)` | can_write | `ordered`/`partially_received` → creates a raw batch per un-received item (remaining qty, item cost/expiry), audit rows, marks items + purchase `received`. Second call raises. |
| `check_production_availability(p_production_id)` → table | any active user | Per ingredient: `required_quantity` (recipe scaled by net/planned ÷ yield), `available_quantity` (non-expired), `shortage_quantity`. |
| `approve_production(p_production_id)` | can_write | `draft`/`planned` → `approved` only if no shortages; else raises listing them. |
| `complete_production(p_production_id, p_actual_usage = null)` | can_write | `approved`/`in_progress` → `completed`. Deducts ingredients FEFO (recipe scaled by actual produced qty, or exact `p_actual_usage = [{"ingredient_id":…,"quantity":…}]`), writes `production_ingredients` + audit rows, adds finished batch (expiry +3 days, unit cost = ingredient cost ÷ qty). Duplicate call raises. |
| `fulfil_order(p_order_id)` | can_write | `confirmed`/`in_production`/`ready` → `completed`: deducts finished stock FEFO per item (null-`product_id` lines skipped), creates sale + items if none, status history. Duplicate/cancelled raises. |
| `complete_delivery(p_delivery_id)` | can_write **or delivery** | Marks `delivered` + `delivered_at`, then fulfils the order if not completed (even from `pending`). |
| `cancel_order(p_order_id, p_reason = null)` | can_write | Cancels; if already `completed`, restocks from sale items as new batches (expiry +3 days, product `cost_price`) and voids the sale. Payments untouched. Already-cancelled raises. |
| `record_waste(p_item_type, p_ingredient_id, p_product_id, p_quantity, p_reason, p_waste_date = today)` → `uuid` | can_write | **Use instead of inserting into `waste_records`** when deducting stock: FEFO deduction (expired first), loss priced from real batch costs, audit rows, `stock_deducted = true`. Pass exactly one of ingredient/product. |
| `adjust_raw_stock(p_ingredient_id, p_quantity_change, p_reason)` | can_write | Positive: adds batch at `default_unit_cost`, no expiry. Negative: FEFO deduction across all batches; raises if it would go negative. Audit row either way. |
| `adjust_finished_stock(p_product_id, p_quantity_change, p_reason)` | can_write | Same for finished goods; positive batch at `cost_price`, expiry +3 days. |
| `refresh_notifications()` → `int` | can_write | Creates deduped broadcast alerts (below); returns how many were new. Safe to call on dashboard load. |

Example:

```js
const { data, error } = await supabase.rpc('complete_production', {
  p_production_id: productionId,
  // p_actual_usage: [{ ingredient_id, quantity }], // optional
})
if (error) showToast(error.message)
```

### Notifications
`refresh_notifications()` inserts broadcast (`user_id = null`) notifications
for: low raw/finished stock (available ≤ `min_stock_level`, when a minimum
is set), batches expiring within 3 days, expired batches still on the
books, orders required within 2 days, deliveries scheduled today/tomorrow,
and unpaid/partially-paid orders past their required date. Dedupe keys are
date-scoped, so each alert appears once per day while the condition holds.
Note: a broadcast row has one shared `is_read` flag — per-user read state
for broadcasts is a frontend concern (e.g. remember dismissed ids), or
create per-user rows instead.

## Views (query like tables)

All views are `security_invoker`, so table RLS applies as the caller.
"Available" always means non-expired stock.

| View | Contents |
|---|---|
| `raw_stock_summary` | Per ingredient: total/available/expired qty, batch count, nearest expiry, stock value, `is_low_stock` |
| `finished_stock_summary` | Same per product, with category and prices |
| `expiry_alerts` | Raw + finished batches expired or expiring within 7 days |
| `order_balances` | Orders with customer name, totals, balance, `is_payment_overdue` |
| `daily_sales_summary` | Completed sales per day: count, subtotal, discount, tax, revenue |
| `dashboard_metrics` | Single row: counts (products/customers/open orders/deliveries today/…), revenue today & this month, outstanding balance, low-stock/expiry counts, waste & expenses this month |

Day boundaries use the database timezone (Supabase defaults to UTC) — set
the database timezone to the bakery's local zone if "today" looks off.

## Roles & RLS matrix

Helpers: `can_write()` = admin/manager/baker/staff;
`can_manage()` = admin/manager. Inactive profiles get nothing. **Anon gets
nothing** on business tables.

| Data | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| Operational tables (customers, products, orders, inventory, production, purchases, sales, payments, waste, expenses, costing, …) | any active user | can_write | can_write | can_manage |
| deliveries | any active user | can_write | can_write **or delivery role** | can_manage |
| profiles | own row, or can_manage | own row or admin (forced to `staff` for non-admins) | own row or admin (role/`is_active` changes admin-only) | admin |
| notifications | broadcast or own (active users) | can_write | own, or can_manage | can_manage |
| `bakery-images` storage | **public read** | can_write | can_write | can_write |

Storage: bucket `bakery-images` is public-read (product photos, cake
reference images — nothing private). Store the public URL in
`products.image_url` / `custom_cake_details.reference_image_url`.

## Profit formula (avoid double-counting)

For a period (day/month):

```
Revenue        = sum(sales.total_amount)          where sales.status = 'completed'
COGS           = ingredient cost of what was produced/sold
                 = sum(production_ingredients.total_cost) for production
                   completed in the period   (real batch costs)
Waste loss     = sum(waste_records.estimated_loss) in the period
Gross profit   = Revenue − COGS − Waste loss
Operating exp. = sum(expenses.amount) in the period
Net profit     = Gross profit − Operating expenses
```

Key points:
- **Purchases are not an expense.** Buying flour converts cash into
  inventory (an asset). It only hits profit as COGS when the flour is used
  in production. Counting both purchases *and* production ingredient cost
  double-counts.
- **Payments are not revenue.** Revenue is recognised when the sale is
  completed (`fulfil_order`); payments only settle the balance. Counting
  payments as income would double-count and mis-time it.
- Labour/overhead/packaging: record them either in `expenses` (period
  costs) **or** inside `costing_records` for per-product pricing decisions —
  not both in the profit calculation.
- Delivery charges are inside revenue already (order total includes them,
  and the sale mirrors the order total). If a third-party rider is paid,
  record that fee in `expenses` (e.g. category `transport`).
- Tax collected (`tax_amount`) is technically money held for the government,
  not income; for a stricter view subtract `sum(sales.tax_amount)` from
  revenue and treat tax paid as a liability, not an expense.

## Known limitations & decisions

- Finished-goods shelf life is a flat **+3 days** from production/restock/
  positive adjustment (no per-product shelf-life column in the contract).
  Edit a batch's `expiry_date` if a product keeps differently.
- `cancel_order` restock creates fresh batches at `products.cost_price`
  with +3 day expiry; original batch identity/cost/expiry is not restored.
- Partial purchase receiving: `receive_purchase` receives the full
  remainder. For a partial delivery, update `purchase_items.received_quantity`
  and set the purchase `partially_received` manually first — batches for the
  hand-received part are then your responsibility; the RPC receives the rest.
- `production_ingredients.required_quantity` equals the per-batch deducted
  quantity (rows are per batch), so "planned vs actual" comparison should
  use `check_production_availability` before completing, or compare summed
  `actual_quantity` against the recipe-scaled requirement.
- Broadcast notifications share one `is_read` flag (see above).
- Manual status changes by the frontend (e.g. `pending → confirmed`) should
  also insert into `order_status_history`; only RPC-driven transitions do
  it automatically.
- Direct writes to batch `quantity` are possible for can_write users via
  RLS, but bypass the audit log — prefer the RPCs.

## Smoke checks after applying

1. Sign up the first user → `profiles` row exists with `role = 'admin'`.
2. Optionally run `seed.sql`, then `select * from dashboard_metrics;`
3. `select adjust_raw_stock('<flour id>', 20, 'Opening stock');` (as a
   signed-in can_write user via the app, or test RPCs from the SQL editor
   noting `auth.uid()` is null there, so role checks will refuse — test
   RPCs through the app/API with a real user token).
4. Create an order → confirm → `fulfil_order` → check stock deducted, sale
   created, second `fulfil_order` call errors.
5. Insert a payment → `orders.amount_paid`/`balance_due`/`payment_status`
   update; an overpayment is rejected.
6. `select refresh_notifications();` twice → second call returns 0 new
   (same day).
