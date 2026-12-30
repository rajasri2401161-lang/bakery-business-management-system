-- ============================================================================
-- 0002_tables.sql
-- Bakery Business Management System — all tables, constraints, indexes and
-- totals triggers.
--
-- Conventions used throughout:
--   * Every table: id uuid PK default gen_random_uuid(),
--     created_at / updated_at timestamptz not null default now()
--     (updated_at maintained by trigger, see bottom of this file).
--   * Money: numeric(12,2). Quantities: numeric(12,3) (so 0.250 kg works).
--   * Status/workflow columns are text with CHECK constraints listing the
--     allowed values (documented in docs/database-design.md). Free-form
--     columns such as unit / payment_method / expense category are plain
--     text with a sensible default, so the frontend is not blocked by an
--     over-strict list.
--   * Foreign keys: RESTRICT where deleting would destroy history
--     (e.g. a product that has been sold/produced), CASCADE for true
--     line-items owned by a parent (order_items, sale_items, ...),
--     SET NULL for optional references (created_by, preferred supplier...).
--   * Soft delete: master data (customers, products, ...) has is_active;
--     prefer flipping that over DELETE so history stays intact.
--
-- TOTALS STRATEGY (important for the frontend):
--   Line totals and document totals are recomputed by BEFORE INSERT/UPDATE
--   triggers from their components, whatever value was sent:
--     order_items.line_total        = quantity * unit_price
--     purchase_items.line_total     = quantity * unit_cost
--     sale_items.line_total         = quantity * unit_price
--     production_ingredients.total_cost = coalesce(actual, required) * unit_cost
--     waste_records.estimated_loss  = quantity * unit_cost
--     orders.total_amount   = subtotal - discount + delivery_charge + tax
--     orders.balance_due    = greatest(total_amount - amount_paid, 0)
--     orders.payment_status = derived from amount_paid vs total_amount
--     purchases.total_amount = subtotal + tax - discount
--     sales.total_amount     = subtotal - discount + tax
--     costing_records.total_cost / cost_per_unit derived from components
--   So the frontend SHOULD send subtotal/discount/tax/etc. and MAY send the
--   totals (they will be corrected if inconsistent), but must NOT try to
--   maintain orders.amount_paid / balance_due / payment_status by hand:
--   amount_paid is maintained by the payments trigger in 0004, and the
--   other two are derived here on every orders write.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- profiles: one row per Supabase Auth user. Created automatically by the
-- auth trigger in 0003 (first user becomes admin, later users staff).
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text not null unique,
  full_name  text,
  phone      text,
  role       text not null default 'staff'
             check (role in ('admin', 'manager', 'baker', 'staff', 'delivery', 'viewer')),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- customers
-- ----------------------------------------------------------------------------
create table if not exists public.customers (
  id         uuid primary key default gen_random_uuid(),
  full_name  text not null,
  phone      text,
  email      text,
  address    text,
  notes      text,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- product_categories / products (finished goods the bakery sells)
-- ----------------------------------------------------------------------------
create table if not exists public.product_categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  description text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.products (
  id              uuid primary key default gen_random_uuid(),
  category_id     uuid references public.product_categories (id) on delete set null,
  name            text not null,
  sku             text,
  description     text,
  unit            text not null default 'piece',
  selling_price   numeric(12,2) not null default 0 check (selling_price >= 0),
  cost_price      numeric(12,2) not null default 0 check (cost_price >= 0),
  min_stock_level numeric(12,3) not null default 0 check (min_stock_level >= 0),
  image_url       text,
  is_customizable boolean not null default false,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create unique index if not exists products_sku_unique
  on public.products (sku) where sku is not null and sku <> '';

-- ----------------------------------------------------------------------------
-- suppliers / ingredients (raw materials)
-- ----------------------------------------------------------------------------
create table if not exists public.suppliers (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  contact_person text,
  phone          text,
  email          text,
  address        text,
  notes          text,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table if not exists public.ingredients (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null,
  sku                   text,
  unit                  text not null default 'kg',
  min_stock_level       numeric(12,3) not null default 0 check (min_stock_level >= 0),
  default_unit_cost     numeric(12,2) not null default 0 check (default_unit_cost >= 0),
  preferred_supplier_id uuid references public.suppliers (id) on delete set null,
  storage_location      text,
  is_active             boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create unique index if not exists ingredients_sku_unique
  on public.ingredients (sku) where sku is not null and sku <> '';

-- ----------------------------------------------------------------------------
-- recipes / recipe_ingredients
-- A recipe says: to make yield_quantity yield_unit of product_id you need
-- recipe_ingredients.quantity of each ingredient. Production scales these
-- quantities by (quantity being produced / yield_quantity).
-- ----------------------------------------------------------------------------
create table if not exists public.recipes (
  id                       uuid primary key default gen_random_uuid(),
  product_id               uuid not null references public.products (id) on delete restrict,
  name                     text not null,
  yield_quantity           numeric(12,3) not null default 1 check (yield_quantity > 0),
  yield_unit               text not null default 'piece',
  preparation_time_minutes integer check (preparation_time_minutes is null or preparation_time_minutes >= 0),
  instructions             text,
  is_active                boolean not null default true,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

create table if not exists public.recipe_ingredients (
  id            uuid primary key default gen_random_uuid(),
  recipe_id     uuid not null references public.recipes (id) on delete cascade,
  ingredient_id uuid not null references public.ingredients (id) on delete restrict,
  quantity      numeric(12,3) not null check (quantity > 0),
  unit          text,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (recipe_id, ingredient_id)
);

-- ----------------------------------------------------------------------------
-- orders / order_items / custom_cake_details / order_status_history
-- status:         pending -> confirmed -> in_production -> ready -> completed
--                 (cancelled is reachable from any non-completed state, and
--                  from completed via cancel_order() which restocks)
-- payment_status: unpaid / partially_paid / paid — DERIVED, see header.
-- order_type:     standard / custom_cake / wholesale
-- fulfilment_type: pickup / delivery
-- ----------------------------------------------------------------------------
create table if not exists public.orders (
  id              uuid primary key default gen_random_uuid(),
  order_number    text not null unique
                  default ('ORD-' || lpad(nextval('public.order_number_seq')::text, 6, '0')),
  customer_id     uuid references public.customers (id) on delete set null,
  order_type      text not null default 'standard'
                  check (order_type in ('standard', 'custom_cake', 'wholesale')),
  status          text not null default 'pending'
                  check (status in ('pending', 'confirmed', 'in_production', 'ready', 'completed', 'cancelled')),
  payment_status  text not null default 'unpaid'
                  check (payment_status in ('unpaid', 'partially_paid', 'paid')),
  order_date      timestamptz not null default now(),
  required_date   date,
  required_time   time,
  fulfilment_type text not null default 'pickup'
                  check (fulfilment_type in ('pickup', 'delivery')),
  subtotal        numeric(12,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  delivery_charge numeric(12,2) not null default 0 check (delivery_charge >= 0),
  tax_amount      numeric(12,2) not null default 0 check (tax_amount >= 0),
  total_amount    numeric(12,2) not null default 0 check (total_amount >= 0),
  amount_paid     numeric(12,2) not null default 0 check (amount_paid >= 0),
  balance_due     numeric(12,2) not null default 0 check (balance_due >= 0),
  notes           text,
  created_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.order_items (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.orders (id) on delete cascade,
  -- product_id is nullable so one-off / fully custom lines can exist;
  -- product_name is always stored as a snapshot for history/invoices.
  product_id   uuid references public.products (id) on delete set null,
  product_name text not null,
  quantity     numeric(12,3) not null check (quantity > 0),
  unit_price   numeric(12,2) not null default 0 check (unit_price >= 0),
  line_total   numeric(12,2) not null default 0 check (line_total >= 0),
  notes        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.custom_cake_details (
  id                   uuid primary key default gen_random_uuid(),
  order_id             uuid not null unique references public.orders (id) on delete cascade,
  flavour              text,
  weight_kg            numeric(8,3) check (weight_kg is null or weight_kg > 0),
  shape                text,
  colour               text,
  filling              text,
  design_description   text,
  message_on_cake      text,
  reference_image_url  text,
  special_instructions text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create table if not exists public.order_status_history (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders (id) on delete cascade,
  old_status  text check (old_status is null or old_status in
                ('pending', 'confirmed', 'in_production', 'ready', 'completed', 'cancelled')),
  new_status  text not null check (new_status in
                ('pending', 'confirmed', 'in_production', 'ready', 'completed', 'cancelled')),
  notes       text,
  changed_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- production_orders / production_ingredients
-- status: draft -> planned -> approved -> in_progress -> completed
--         (cancelled from any non-completed state)
-- net_quantity = planned_quantity - finished_stock_at_planning, i.e. how
-- many actually need to be baked. The frontend sets these at planning time;
-- check_production_availability() scales the recipe by net_quantity
-- (falling back to planned_quantity when net_quantity is 0).
-- production_ingredients rows are written by complete_production(), one row
-- per raw batch actually deducted (FEFO), so unit_cost is the real batch
-- cost. For those rows required_quantity = actual_quantity = the quantity
-- taken from that batch.
-- ----------------------------------------------------------------------------
create table if not exists public.production_orders (
  id                          uuid primary key default gen_random_uuid(),
  production_number           text not null unique
                              default ('PROD-' || lpad(nextval('public.production_number_seq')::text, 6, '0')),
  product_id                  uuid not null references public.products (id) on delete restrict,
  recipe_id                   uuid references public.recipes (id) on delete set null,
  order_id                    uuid references public.orders (id) on delete set null,
  planned_quantity            numeric(12,3) not null check (planned_quantity > 0),
  finished_stock_at_planning  numeric(12,3) not null default 0 check (finished_stock_at_planning >= 0),
  net_quantity                numeric(12,3) not null default 0 check (net_quantity >= 0),
  actual_quantity             numeric(12,3) check (actual_quantity is null or actual_quantity >= 0),
  status                      text not null default 'draft'
                              check (status in ('draft', 'planned', 'approved', 'in_progress', 'completed', 'cancelled')),
  scheduled_date              date,
  deadline_at                 timestamptz,
  started_at                  timestamptz,
  completed_at                timestamptz,
  notes                       text,
  created_by                  uuid references public.profiles (id) on delete set null,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- purchases / purchase_items (buying raw materials from suppliers)
-- status: draft -> ordered -> partially_received -> received (or cancelled)
-- receive_purchase() in 0004 turns un-received items into raw batches.
-- ----------------------------------------------------------------------------
create table if not exists public.purchases (
  id              uuid primary key default gen_random_uuid(),
  purchase_number text not null unique
                  default ('PUR-' || lpad(nextval('public.purchase_number_seq')::text, 6, '0')),
  supplier_id     uuid not null references public.suppliers (id) on delete restrict,
  status          text not null default 'draft'
                  check (status in ('draft', 'ordered', 'partially_received', 'received', 'cancelled')),
  order_date      date not null default current_date,
  expected_date   date,
  received_date   date,
  subtotal        numeric(12,2) not null default 0 check (subtotal >= 0),
  tax_amount      numeric(12,2) not null default 0 check (tax_amount >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  total_amount    numeric(12,2) not null default 0 check (total_amount >= 0),
  notes           text,
  created_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.purchase_items (
  id                uuid primary key default gen_random_uuid(),
  purchase_id       uuid not null references public.purchases (id) on delete cascade,
  ingredient_id     uuid not null references public.ingredients (id) on delete restrict,
  quantity          numeric(12,3) not null check (quantity > 0),
  unit_cost         numeric(12,2) not null default 0 check (unit_cost >= 0),
  line_total        numeric(12,2) not null default 0 check (line_total >= 0),
  received_quantity numeric(12,3) not null default 0
                    check (received_quantity >= 0 and received_quantity <= quantity),
  expiry_date       date,
  batch_number      text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- Inventory batches. Stock is NEVER a single number on products/ingredients;
-- it is the sum of batch quantities. Batches carry cost + expiry, which is
-- what makes FEFO (first-expiry-first-out) deduction and waste costing
-- possible. quantity only ever changes through the RPCs in 0004 (or a
-- deliberate manual correction by a manager).
-- ----------------------------------------------------------------------------
create table if not exists public.raw_inventory_batches (
  id               uuid primary key default gen_random_uuid(),
  ingredient_id    uuid not null references public.ingredients (id) on delete restrict,
  batch_number     text,
  quantity         numeric(12,3) not null default 0 check (quantity >= 0),
  unit_cost        numeric(12,2) not null default 0 check (unit_cost >= 0),
  received_date    date not null default current_date,
  expiry_date      date,
  supplier_id      uuid references public.suppliers (id) on delete set null,
  purchase_item_id uuid references public.purchase_items (id) on delete set null,
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table if not exists public.finished_inventory_batches (
  id                  uuid primary key default gen_random_uuid(),
  product_id          uuid not null references public.products (id) on delete restrict,
  batch_number        text,
  quantity            numeric(12,3) not null default 0 check (quantity >= 0),
  unit_cost           numeric(12,2) not null default 0 check (unit_cost >= 0),
  production_date     date not null default current_date,
  expiry_date         date,
  production_order_id uuid references public.production_orders (id) on delete set null,
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- inventory_transactions: append-only audit log of every stock movement.
-- quantity_change is signed (+ in, - out); balance_after is the batch
-- quantity immediately after the movement. reference_type/reference_id
-- point at the causing document ('purchase', 'production_order', 'order',
-- 'waste_record', 'adjustment', ...) — polymorphic, so no FK.
-- transaction_type: purchase / production_usage / production_output / sale /
--                   waste / adjustment / return / cancellation_restock /
--                   opening_stock
-- ----------------------------------------------------------------------------
create table if not exists public.inventory_transactions (
  id                uuid primary key default gen_random_uuid(),
  item_type         text not null check (item_type in ('raw', 'finished')),
  ingredient_id     uuid references public.ingredients (id) on delete set null,
  product_id        uuid references public.products (id) on delete set null,
  raw_batch_id      uuid references public.raw_inventory_batches (id) on delete set null,
  finished_batch_id uuid references public.finished_inventory_batches (id) on delete set null,
  transaction_type  text not null check (transaction_type in
                      ('purchase', 'production_usage', 'production_output', 'sale',
                       'waste', 'adjustment', 'return', 'cancellation_restock', 'opening_stock')),
  quantity_change   numeric(12,3) not null check (quantity_change <> 0),
  balance_after     numeric(12,3),
  reference_type    text,
  reference_id      uuid,
  notes             text,
  created_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table if not exists public.production_ingredients (
  id                  uuid primary key default gen_random_uuid(),
  production_order_id uuid not null references public.production_orders (id) on delete cascade,
  ingredient_id       uuid not null references public.ingredients (id) on delete restrict,
  raw_batch_id        uuid references public.raw_inventory_batches (id) on delete set null,
  required_quantity   numeric(12,3) not null default 0 check (required_quantity >= 0),
  actual_quantity     numeric(12,3) check (actual_quantity is null or actual_quantity >= 0),
  unit_cost           numeric(12,2) not null default 0 check (unit_cost >= 0),
  total_cost          numeric(12,2) not null default 0 check (total_cost >= 0),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- sales / sale_items
-- A sale is the revenue record. fulfil_order() creates exactly one sale per
-- order (partial unique index below); walk-in counter sales have order_id
-- null. NOTE: for order sales, sales.subtotal INCLUDES the order's
-- delivery_charge (sales has no delivery_charge column), so that
-- sales.total_amount always equals orders.total_amount. See 0004.
-- status: completed / void (voided by cancel_order) / cancelled
-- ----------------------------------------------------------------------------
create table if not exists public.sales (
  id              uuid primary key default gen_random_uuid(),
  sale_number     text not null unique
                  default ('SALE-' || lpad(nextval('public.sale_number_seq')::text, 6, '0')),
  order_id        uuid references public.orders (id) on delete set null,
  customer_id     uuid references public.customers (id) on delete set null,
  sale_date       timestamptz not null default now(),
  subtotal        numeric(12,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  tax_amount      numeric(12,2) not null default 0 check (tax_amount >= 0),
  total_amount    numeric(12,2) not null default 0 check (total_amount >= 0),
  payment_status  text not null default 'unpaid'
                  check (payment_status in ('unpaid', 'partially_paid', 'paid')),
  status          text not null default 'completed'
                  check (status in ('completed', 'void', 'cancelled')),
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create unique index if not exists sales_one_per_order
  on public.sales (order_id) where order_id is not null;

create table if not exists public.sale_items (
  id           uuid primary key default gen_random_uuid(),
  sale_id      uuid not null references public.sales (id) on delete cascade,
  product_id   uuid references public.products (id) on delete set null,
  product_name text not null,
  quantity     numeric(12,3) not null check (quantity > 0),
  unit_price   numeric(12,2) not null default 0 check (unit_price >= 0),
  line_total   numeric(12,2) not null default 0 check (line_total >= 0),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- payments: money received. Link to an order (normal case), a sale, and/or
-- a customer. Only status='completed' payments count towards
-- orders.amount_paid (trigger in 0004). Overpayment beyond the order total
-- is rejected by a BEFORE trigger in 0004.
-- payment_method is free text; expected values: cash / card / upi /
-- bank_transfer / online / other.
-- ----------------------------------------------------------------------------
create table if not exists public.payments (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid references public.orders (id) on delete restrict,
  sale_id          uuid references public.sales (id) on delete restrict,
  customer_id      uuid references public.customers (id) on delete set null,
  amount           numeric(12,2) not null check (amount > 0),
  payment_method   text not null default 'cash',
  payment_date     timestamptz not null default now(),
  reference_number text,
  notes            text,
  received_by      uuid references public.profiles (id) on delete set null,
  status           text not null default 'completed'
                   check (status in ('pending', 'completed', 'failed', 'refunded', 'cancelled')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- deliveries
-- status: pending -> scheduled -> out_for_delivery -> delivered
--         (failed / cancelled are terminal alternatives)
-- complete_delivery() in 0004 marks delivered and fulfils the order.
-- ----------------------------------------------------------------------------
create table if not exists public.deliveries (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null references public.orders (id) on delete cascade,
  fulfilment_type text not null default 'delivery'
                  check (fulfilment_type in ('pickup', 'delivery')),
  status          text not null default 'pending'
                  check (status in ('pending', 'scheduled', 'out_for_delivery', 'delivered', 'picked_up', 'failed', 'cancelled')),
  scheduled_date  date,
  scheduled_time  time,
  address         text,
  contact_name    text,
  contact_phone   text,
  delivery_charge numeric(12,2) not null default 0 check (delivery_charge >= 0),
  assigned_to     uuid references public.profiles (id) on delete set null,
  delivered_at    timestamptz,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- waste_records: spoiled/expired/damaged stock. The frontend must call
-- record_waste() (0004) instead of inserting directly when the wasted stock
-- should be deducted — the RPC deducts FEFO, prices the loss from real
-- batch costs and sets stock_deducted = true. Direct inserts are still
-- possible (stock_deducted stays false) for recording historical waste.
-- reason is free text; expected: expired / damaged / spoiled /
-- production_loss / quality / other.
-- ----------------------------------------------------------------------------
create table if not exists public.waste_records (
  id                uuid primary key default gen_random_uuid(),
  item_type         text not null check (item_type in ('raw', 'finished')),
  ingredient_id     uuid references public.ingredients (id) on delete set null,
  product_id        uuid references public.products (id) on delete set null,
  raw_batch_id      uuid references public.raw_inventory_batches (id) on delete set null,
  finished_batch_id uuid references public.finished_inventory_batches (id) on delete set null,
  quantity          numeric(12,3) not null check (quantity > 0),
  unit_cost         numeric(12,2) not null default 0 check (unit_cost >= 0),
  estimated_loss    numeric(12,2) not null default 0 check (estimated_loss >= 0),
  reason            text,
  waste_date        date not null default current_date,
  notes             text,
  created_by        uuid references public.profiles (id) on delete set null,
  stock_deducted    boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- expenses: operating costs (rent, electricity, salaries, packaging bought
-- as a consumable, ...). Ingredient PURCHASES are not expenses — they are
-- inventory until used in production (see profit formula in the docs).
-- category is free text; expected values include rent / utilities /
-- salaries / packaging / marketing / maintenance / transport / other.
-- ----------------------------------------------------------------------------
create table if not exists public.expenses (
  id               uuid primary key default gen_random_uuid(),
  category         text not null,
  description      text,
  amount           numeric(12,2) not null check (amount >= 0),
  expense_date     date not null default current_date,
  payment_method   text not null default 'cash',
  vendor           text,
  reference_number text,
  notes            text,
  created_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- notifications: user_id null = broadcast to everyone (what
-- refresh_notifications() creates). dedupe_key is unique so the refresh job
-- can run repeatedly without creating duplicates (keys are date-scoped, so
-- a still-true alert re-appears the next day).
-- severity: info / warning / critical. type is free text
-- (low_stock, expiring, expired, order_due, delivery_due, payment_overdue).
-- ----------------------------------------------------------------------------
create table if not exists public.notifications (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references public.profiles (id) on delete cascade,
  type          text not null,
  title         text not null,
  message       text,
  severity      text not null default 'info'
                check (severity in ('info', 'warning', 'critical')),
  related_table text,
  related_id    uuid,
  dedupe_key    text unique,
  is_read       boolean not null default false,
  expires_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- costing_records: what-if / recorded cost calculations for a product batch.
-- total_cost and cost_per_unit are derived by trigger. If only one of
-- margin_percent / suggested_price is supplied, the trigger derives the
-- other (margin is margin on selling price: (price - cost) / price).
-- ----------------------------------------------------------------------------
create table if not exists public.costing_records (
  id              uuid primary key default gen_random_uuid(),
  product_id      uuid references public.products (id) on delete set null,
  recipe_id       uuid references public.recipes (id) on delete set null,
  batch_quantity  numeric(12,3) not null default 1 check (batch_quantity > 0),
  ingredient_cost numeric(12,2) not null default 0 check (ingredient_cost >= 0),
  labour_cost     numeric(12,2) not null default 0 check (labour_cost >= 0),
  overhead_cost   numeric(12,2) not null default 0 check (overhead_cost >= 0),
  packaging_cost  numeric(12,2) not null default 0 check (packaging_cost >= 0),
  total_cost      numeric(12,2) not null default 0 check (total_cost >= 0),
  cost_per_unit   numeric(12,2) not null default 0 check (cost_per_unit >= 0),
  margin_percent  numeric(6,2) check (margin_percent is null or margin_percent < 100),
  suggested_price numeric(12,2) check (suggested_price is null or suggested_price >= 0),
  notes           text,
  created_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ============================================================================
-- Indexes: every FK, plus status/date/expiry columns used by list screens,
-- the views in 0005 and refresh_notifications() in 0004.
-- ============================================================================
create index if not exists idx_profiles_role            on public.profiles (role);
create index if not exists idx_customers_phone          on public.customers (phone);
create index if not exists idx_products_category        on public.products (category_id);
create index if not exists idx_products_active          on public.products (is_active);
create index if not exists idx_ingredients_supplier     on public.ingredients (preferred_supplier_id);
create index if not exists idx_recipes_product          on public.recipes (product_id);
create index if not exists idx_recipe_ingredients_ing   on public.recipe_ingredients (ingredient_id);

create index if not exists idx_orders_customer          on public.orders (customer_id);
create index if not exists idx_orders_status            on public.orders (status);
create index if not exists idx_orders_payment_status    on public.orders (payment_status);
create index if not exists idx_orders_required_date     on public.orders (required_date);
create index if not exists idx_orders_order_date        on public.orders (order_date);
create index if not exists idx_orders_created_by        on public.orders (created_by);
create index if not exists idx_order_items_order        on public.order_items (order_id);
create index if not exists idx_order_items_product      on public.order_items (product_id);
create index if not exists idx_order_history_order      on public.order_status_history (order_id, created_at);
create index if not exists idx_order_history_changed_by on public.order_status_history (changed_by);

create index if not exists idx_production_product       on public.production_orders (product_id);
create index if not exists idx_production_recipe        on public.production_orders (recipe_id);
create index if not exists idx_production_order         on public.production_orders (order_id);
create index if not exists idx_production_status        on public.production_orders (status);
create index if not exists idx_production_scheduled     on public.production_orders (scheduled_date);
create index if not exists idx_production_created_by    on public.production_orders (created_by);
create index if not exists idx_prod_ingredients_prod    on public.production_ingredients (production_order_id);
create index if not exists idx_prod_ingredients_ing     on public.production_ingredients (ingredient_id);
create index if not exists idx_prod_ingredients_batch   on public.production_ingredients (raw_batch_id);

create index if not exists idx_purchases_supplier       on public.purchases (supplier_id);
create index if not exists idx_purchases_status         on public.purchases (status);
create index if not exists idx_purchases_order_date     on public.purchases (order_date);
create index if not exists idx_purchases_created_by     on public.purchases (created_by);
create index if not exists idx_purchase_items_purchase  on public.purchase_items (purchase_id);
create index if not exists idx_purchase_items_ing       on public.purchase_items (ingredient_id);

-- Batch lookups are almost always "batches of X with stock, soonest expiry
-- first" (FEFO), hence the composite + partial indexes.
create index if not exists idx_raw_batches_ingredient   on public.raw_inventory_batches (ingredient_id);
create index if not exists idx_raw_batches_fefo         on public.raw_inventory_batches (ingredient_id, expiry_date)
  where quantity > 0;
create index if not exists idx_raw_batches_expiry       on public.raw_inventory_batches (expiry_date)
  where quantity > 0;
create index if not exists idx_raw_batches_supplier     on public.raw_inventory_batches (supplier_id);
create index if not exists idx_raw_batches_purchase_item on public.raw_inventory_batches (purchase_item_id);
create index if not exists idx_finished_batches_product on public.finished_inventory_batches (product_id);
create index if not exists idx_finished_batches_fefo    on public.finished_inventory_batches (product_id, expiry_date)
  where quantity > 0;
create index if not exists idx_finished_batches_expiry  on public.finished_inventory_batches (expiry_date)
  where quantity > 0;
create index if not exists idx_finished_batches_prod_order on public.finished_inventory_batches (production_order_id);

create index if not exists idx_inv_tx_ingredient        on public.inventory_transactions (ingredient_id);
create index if not exists idx_inv_tx_product           on public.inventory_transactions (product_id);
create index if not exists idx_inv_tx_raw_batch         on public.inventory_transactions (raw_batch_id);
create index if not exists idx_inv_tx_finished_batch    on public.inventory_transactions (finished_batch_id);
create index if not exists idx_inv_tx_type_date         on public.inventory_transactions (transaction_type, created_at);
create index if not exists idx_inv_tx_reference         on public.inventory_transactions (reference_type, reference_id);
create index if not exists idx_inv_tx_created_by        on public.inventory_transactions (created_by);

create index if not exists idx_sales_order              on public.sales (order_id);
create index if not exists idx_sales_customer           on public.sales (customer_id);
create index if not exists idx_sales_date               on public.sales (sale_date);
create index if not exists idx_sales_status             on public.sales (status);
create index if not exists idx_sale_items_sale          on public.sale_items (sale_id);
create index if not exists idx_sale_items_product       on public.sale_items (product_id);

create index if not exists idx_payments_order           on public.payments (order_id);
create index if not exists idx_payments_sale            on public.payments (sale_id);
create index if not exists idx_payments_customer        on public.payments (customer_id);
create index if not exists idx_payments_date            on public.payments (payment_date);
create index if not exists idx_payments_status          on public.payments (status);
create index if not exists idx_payments_received_by     on public.payments (received_by);

create index if not exists idx_deliveries_order         on public.deliveries (order_id);
create index if not exists idx_deliveries_status_date   on public.deliveries (status, scheduled_date);
create index if not exists idx_deliveries_assigned      on public.deliveries (assigned_to);

create index if not exists idx_waste_ingredient         on public.waste_records (ingredient_id);
create index if not exists idx_waste_product            on public.waste_records (product_id);
create index if not exists idx_waste_raw_batch          on public.waste_records (raw_batch_id);
create index if not exists idx_waste_finished_batch     on public.waste_records (finished_batch_id);
create index if not exists idx_waste_date               on public.waste_records (waste_date);
create index if not exists idx_waste_created_by         on public.waste_records (created_by);

create index if not exists idx_expenses_date            on public.expenses (expense_date);
create index if not exists idx_expenses_category        on public.expenses (category);
create index if not exists idx_expenses_created_by      on public.expenses (created_by);

create index if not exists idx_notifications_user_read  on public.notifications (user_id, is_read);
create index if not exists idx_notifications_created    on public.notifications (created_at);

create index if not exists idx_costing_product          on public.costing_records (product_id);
create index if not exists idx_costing_recipe           on public.costing_records (recipe_id);
create index if not exists idx_costing_created_by       on public.costing_records (created_by);

-- ============================================================================
-- Totals triggers (see the strategy note at the top of this file).
-- Each function is attached BEFORE INSERT OR UPDATE, so CHECK constraints
-- (e.g. total_amount >= 0) are evaluated against the corrected values.
-- ============================================================================

-- order_items / sale_items share the same shape (quantity * unit_price).
create or replace function public.compute_line_total()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.line_total := round(new.quantity * new.unit_price, 2);
  return new;
end;
$$;

create or replace function public.compute_purchase_item_total()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.line_total := round(new.quantity * new.unit_cost, 2);
  return new;
end;
$$;

create or replace function public.compute_production_ingredient_cost()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.total_cost := round(coalesce(new.actual_quantity, new.required_quantity) * new.unit_cost, 2);
  return new;
end;
$$;

create or replace function public.compute_waste_loss()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.estimated_loss := round(new.quantity * new.unit_cost, 2);
  return new;
end;
$$;

-- Orders: total, balance and payment_status are always derived. amount_paid
-- itself is maintained by the payments trigger (0004); this trigger only
-- reads it. A zero-total order counts as 'paid' (nothing to collect).
create or replace function public.compute_order_totals()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.total_amount := round(
    new.subtotal - new.discount_amount + new.delivery_charge + new.tax_amount, 2);
  new.balance_due := greatest(round(new.total_amount - new.amount_paid, 2), 0);
  new.payment_status := case
    when new.amount_paid >= new.total_amount then 'paid'
    when new.amount_paid > 0 then 'partially_paid'
    else 'unpaid'
  end;
  return new;
end;
$$;

create or replace function public.compute_purchase_totals()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.total_amount := round(new.subtotal + new.tax_amount - new.discount_amount, 2);
  return new;
end;
$$;

create or replace function public.compute_sale_totals()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.total_amount := round(new.subtotal - new.discount_amount + new.tax_amount, 2);
  return new;
end;
$$;

create or replace function public.compute_costing_totals()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.total_cost := round(
    new.ingredient_cost + new.labour_cost + new.overhead_cost + new.packaging_cost, 2);
  new.cost_per_unit := round(new.total_cost / new.batch_quantity, 2);
  -- Derive whichever of margin / suggested price was not supplied.
  if (new.suggested_price is null or new.suggested_price = 0)
     and new.margin_percent is not null and new.margin_percent > 0 then
    new.suggested_price := round(new.cost_per_unit / (1 - new.margin_percent / 100), 2);
  elsif new.suggested_price is not null and new.suggested_price > 0
        and new.margin_percent is null then
    new.margin_percent := round(
      (new.suggested_price - new.cost_per_unit) / new.suggested_price * 100, 2);
  end if;
  return new;
end;
$$;

-- Attach totals triggers (drop-if-exists first so re-running is safe).
drop trigger if exists trg_order_items_line_total on public.order_items;
create trigger trg_order_items_line_total
  before insert or update on public.order_items
  for each row execute function public.compute_line_total();

drop trigger if exists trg_sale_items_line_total on public.sale_items;
create trigger trg_sale_items_line_total
  before insert or update on public.sale_items
  for each row execute function public.compute_line_total();

drop trigger if exists trg_purchase_items_line_total on public.purchase_items;
create trigger trg_purchase_items_line_total
  before insert or update on public.purchase_items
  for each row execute function public.compute_purchase_item_total();

drop trigger if exists trg_production_ingredients_cost on public.production_ingredients;
create trigger trg_production_ingredients_cost
  before insert or update on public.production_ingredients
  for each row execute function public.compute_production_ingredient_cost();

drop trigger if exists trg_waste_records_loss on public.waste_records;
create trigger trg_waste_records_loss
  before insert or update on public.waste_records
  for each row execute function public.compute_waste_loss();

drop trigger if exists trg_orders_totals on public.orders;
create trigger trg_orders_totals
  before insert or update on public.orders
  for each row execute function public.compute_order_totals();

drop trigger if exists trg_purchases_totals on public.purchases;
create trigger trg_purchases_totals
  before insert or update on public.purchases
  for each row execute function public.compute_purchase_totals();

drop trigger if exists trg_sales_totals on public.sales;
create trigger trg_sales_totals
  before insert or update on public.sales
  for each row execute function public.compute_sale_totals();

drop trigger if exists trg_costing_records_totals on public.costing_records;
create trigger trg_costing_records_totals
  before insert or update on public.costing_records
  for each row execute function public.compute_costing_totals();

revoke all on function public.compute_line_total() from public, anon, authenticated;
revoke all on function public.compute_purchase_item_total() from public, anon, authenticated;
revoke all on function public.compute_production_ingredient_cost() from public, anon, authenticated;
revoke all on function public.compute_waste_loss() from public, anon, authenticated;
revoke all on function public.compute_order_totals() from public, anon, authenticated;
revoke all on function public.compute_purchase_totals() from public, anon, authenticated;
revoke all on function public.compute_sale_totals() from public, anon, authenticated;
revoke all on function public.compute_costing_totals() from public, anon, authenticated;

-- ============================================================================
-- updated_at trigger on every table.
-- ============================================================================
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'customers', 'product_categories', 'products', 'suppliers',
    'ingredients', 'recipes', 'recipe_ingredients', 'orders', 'order_items',
    'custom_cake_details', 'order_status_history', 'production_orders',
    'purchases', 'purchase_items', 'raw_inventory_batches',
    'finished_inventory_batches', 'inventory_transactions',
    'production_ingredients', 'sales', 'sale_items', 'payments',
    'deliveries', 'waste_records', 'expenses', 'notifications',
    'costing_records'
  ]
  loop
    execute format('drop trigger if exists trg_%I_updated_at on public.%I', t, t);
    execute format(
      'create trigger trg_%I_updated_at before update on public.%I '
      'for each row execute function public.set_updated_at()', t, t);
  end loop;
end;
$$;
