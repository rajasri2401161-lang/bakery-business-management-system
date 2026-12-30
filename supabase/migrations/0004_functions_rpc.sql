-- ============================================================================
-- 0004_functions_rpc.sql
-- Bakery Business Management System — business-logic RPCs and payment
-- triggers.
--
-- WHY RPCS: stock movements must be atomic (deduct batches + write audit
-- rows + update the document, all or nothing), must lock rows so two users
-- or a double-click cannot deduct twice, and must refuse impossible
-- transitions (completing production twice, fulfilling a cancelled order).
-- The frontend calls these with supabase.rpc('name', { ... }) instead of
-- updating batch quantities directly.
--
-- All public RPCs are SECURITY DEFINER (they run with the function owner's
-- rights so they can write audit/history rows regardless of table RLS) and
-- therefore each one checks the caller's role FIRST via can_write() /
-- is_active_user() from 0003. search_path is pinned to public everywhere.
-- Internal helpers are prefixed with _ and are not executable by API roles.
--
-- FEFO: stock is always deducted first-expiry-first-out (earliest
-- expiry_date first, batches without an expiry last, then oldest received/
-- produced first). Expired batches are never used for production or sales;
-- waste recording and stock-out adjustments may touch expired batches
-- (that is usually the point of recording waste).
--
-- Finished goods produced by complete_production() get an expiry of
-- production_date + 3 days. There is no per-product shelf-life column in
-- the schema contract; adjust the batch expiry afterwards if a product
-- keeps longer/shorter.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Internal: deduct raw stock FEFO. Returns one row per batch touched.
-- Raises (rolling back the caller's whole transaction) if there is not
-- enough usable stock, so partial deductions can never persist.
-- ----------------------------------------------------------------------------
create or replace function public._deduct_raw_fefo(
  p_ingredient_id   uuid,
  p_quantity        numeric,
  p_allow_expired   boolean,
  p_transaction_type text,
  p_reference_type  text,
  p_reference_id    uuid,
  p_notes           text
)
returns table (raw_batch_id uuid, deducted_quantity numeric, batch_unit_cost numeric)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_remaining numeric := p_quantity;
  v_name      text;
  r           record;
  v_take      numeric;
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Deduction quantity must be greater than zero';
  end if;

  select i.name into v_name from public.ingredients i where i.id = p_ingredient_id;
  if not found then
    raise exception 'Ingredient % not found', p_ingredient_id;
  end if;

  for r in
    select b.*
    from public.raw_inventory_batches b
    where b.ingredient_id = p_ingredient_id
      and b.quantity > 0
      and (p_allow_expired or b.expiry_date is null or b.expiry_date >= current_date)
    order by b.expiry_date nulls last, b.received_date, b.created_at
    for update
  loop
    exit when v_remaining <= 0;
    v_take := least(r.quantity, v_remaining);

    update public.raw_inventory_batches
       set quantity = quantity - v_take
     where id = r.id;

    insert into public.inventory_transactions (
      item_type, ingredient_id, raw_batch_id, transaction_type,
      quantity_change, balance_after, reference_type, reference_id,
      notes, created_by)
    values (
      'raw', p_ingredient_id, r.id, p_transaction_type,
      -v_take, r.quantity - v_take, p_reference_type, p_reference_id,
      p_notes, auth.uid());

    raw_batch_id := r.id;
    deducted_quantity := v_take;
    batch_unit_cost := r.unit_cost;
    return next;

    v_remaining := v_remaining - v_take;
  end loop;

  if v_remaining > 0 then
    raise exception 'Insufficient raw stock for %: short by %', v_name, v_remaining;
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- Internal: deduct finished stock FEFO. Same contract as above.
-- ----------------------------------------------------------------------------
create or replace function public._deduct_finished_fefo(
  p_product_id       uuid,
  p_quantity         numeric,
  p_allow_expired    boolean,
  p_transaction_type text,
  p_reference_type   text,
  p_reference_id     uuid,
  p_notes            text
)
returns table (finished_batch_id uuid, deducted_quantity numeric, batch_unit_cost numeric)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_remaining numeric := p_quantity;
  v_name      text;
  r           record;
  v_take      numeric;
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Deduction quantity must be greater than zero';
  end if;

  select p.name into v_name from public.products p where p.id = p_product_id;
  if not found then
    raise exception 'Product % not found', p_product_id;
  end if;

  for r in
    select b.*
    from public.finished_inventory_batches b
    where b.product_id = p_product_id
      and b.quantity > 0
      and (p_allow_expired or b.expiry_date is null or b.expiry_date >= current_date)
    order by b.expiry_date nulls last, b.production_date, b.created_at
    for update
  loop
    exit when v_remaining <= 0;
    v_take := least(r.quantity, v_remaining);

    update public.finished_inventory_batches
       set quantity = quantity - v_take
     where id = r.id;

    insert into public.inventory_transactions (
      item_type, product_id, finished_batch_id, transaction_type,
      quantity_change, balance_after, reference_type, reference_id,
      notes, created_by)
    values (
      'finished', p_product_id, r.id, p_transaction_type,
      -v_take, r.quantity - v_take, p_reference_type, p_reference_id,
      p_notes, auth.uid());

    finished_batch_id := r.id;
    deducted_quantity := v_take;
    batch_unit_cost := r.unit_cost;
    return next;

    v_remaining := v_remaining - v_take;
  end loop;

  if v_remaining > 0 then
    raise exception 'Insufficient finished stock for %: short by %', v_name, v_remaining;
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- Internal: add a raw batch + its audit transaction. Returns batch id.
-- ----------------------------------------------------------------------------
create or replace function public._add_raw_batch(
  p_ingredient_id    uuid,
  p_batch_number     text,
  p_quantity         numeric,
  p_unit_cost        numeric,
  p_received_date    date,
  p_expiry_date      date,
  p_supplier_id      uuid,
  p_purchase_item_id uuid,
  p_transaction_type text,
  p_reference_type   text,
  p_reference_id     uuid,
  p_notes            text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch_id uuid;
begin
  insert into public.raw_inventory_batches (
    ingredient_id, batch_number, quantity, unit_cost, received_date,
    expiry_date, supplier_id, purchase_item_id, notes)
  values (
    p_ingredient_id, p_batch_number, p_quantity, coalesce(p_unit_cost, 0),
    coalesce(p_received_date, current_date), p_expiry_date,
    p_supplier_id, p_purchase_item_id, p_notes)
  returning id into v_batch_id;

  insert into public.inventory_transactions (
    item_type, ingredient_id, raw_batch_id, transaction_type,
    quantity_change, balance_after, reference_type, reference_id,
    notes, created_by)
  values (
    'raw', p_ingredient_id, v_batch_id, p_transaction_type,
    p_quantity, p_quantity, p_reference_type, p_reference_id,
    p_notes, auth.uid());

  return v_batch_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- Internal: add a finished batch + its audit transaction. Returns batch id.
-- ----------------------------------------------------------------------------
create or replace function public._add_finished_batch(
  p_product_id          uuid,
  p_batch_number        text,
  p_quantity            numeric,
  p_unit_cost           numeric,
  p_production_date     date,
  p_expiry_date         date,
  p_production_order_id uuid,
  p_transaction_type    text,
  p_reference_type      text,
  p_reference_id        uuid,
  p_notes               text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch_id uuid;
begin
  insert into public.finished_inventory_batches (
    product_id, batch_number, quantity, unit_cost, production_date,
    expiry_date, production_order_id, notes)
  values (
    p_product_id, p_batch_number, p_quantity, coalesce(p_unit_cost, 0),
    coalesce(p_production_date, current_date), p_expiry_date,
    p_production_order_id, p_notes)
  returning id into v_batch_id;

  insert into public.inventory_transactions (
    item_type, product_id, finished_batch_id, transaction_type,
    quantity_change, balance_after, reference_type, reference_id,
    notes, created_by)
  values (
    'finished', p_product_id, v_batch_id, p_transaction_type,
    p_quantity, p_quantity, p_reference_type, p_reference_id,
    p_notes, auth.uid());

  return v_batch_id;
end;
$$;

revoke all on function public._deduct_raw_fefo(uuid, numeric, boolean, text, text, uuid, text)
  from public, anon, authenticated;
revoke all on function public._deduct_finished_fefo(uuid, numeric, boolean, text, text, uuid, text)
  from public, anon, authenticated;
revoke all on function public._add_raw_batch(uuid, text, numeric, numeric, date, date, uuid, uuid, text, text, uuid, text)
  from public, anon, authenticated;
revoke all on function public._add_finished_batch(uuid, text, numeric, numeric, date, date, uuid, text, text, uuid, text)
  from public, anon, authenticated;

-- ============================================================================
-- Payments: keep orders.amount_paid / balance_due / payment_status and
-- sales.payment_status consistent, and reject overpayment.
--
--   * BEFORE insert/update guard: completed payments for an order may not
--     exceed the order total (same for a sale-only payment). The order row
--     is locked so two simultaneous payments cannot both slip through.
--   * AFTER insert/update/delete: recompute amount_paid from completed
--     payments; the orders totals trigger (0002) then derives balance_due
--     and payment_status. Linked sales get their payment_status synced
--     (payments counted once even if linked by both order_id and sale_id).
-- The frontend therefore just inserts/edits payment rows and never writes
-- amount_paid itself. Refunds: mark the payment status='refunded' (or
-- insert a refund workflow of your own) — it stops counting automatically.
-- ============================================================================
create or replace function public.guard_payment_amount()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total numeric;
  v_other numeric;
begin
  if new.status = 'completed' and new.order_id is not null then
    select o.total_amount into v_total
    from public.orders o where o.id = new.order_id for update;
    if not found then
      raise exception 'Order % not found', new.order_id;
    end if;
    select coalesce(sum(p.amount), 0) into v_other
    from public.payments p
    where p.order_id = new.order_id and p.status = 'completed' and p.id <> new.id;
    if v_other + new.amount > v_total + 0.01 then
      raise exception
        'Payment of % exceeds the order balance (order total %, already paid %)',
        new.amount, v_total, v_other;
    end if;
  elsif new.status = 'completed' and new.sale_id is not null then
    select s.total_amount into v_total
    from public.sales s where s.id = new.sale_id for update;
    if not found then
      raise exception 'Sale % not found', new.sale_id;
    end if;
    select coalesce(sum(p.amount), 0) into v_other
    from public.payments p
    where p.sale_id = new.sale_id and p.status = 'completed' and p.id <> new.id;
    if v_other + new.amount > v_total + 0.01 then
      raise exception
        'Payment of % exceeds the sale balance (sale total %, already paid %)',
        new.amount, v_total, v_other;
    end if;
  end if;
  return new;
end;
$$;

create or replace function public._sync_sale_payment_status(p_sale_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_sale_id is null then
    return;
  end if;
  update public.sales s
     set payment_status = case
       when coalesce(paid.total, 0) >= s.total_amount then 'paid'
       when coalesce(paid.total, 0) > 0 then 'partially_paid'
       else 'unpaid'
     end
    from (
      select coalesce(sum(p.amount), 0) as total
      from public.payments p
      join public.sales s2 on s2.id = p_sale_id
      where p.status = 'completed'
        and (p.sale_id = s2.id
             or (s2.order_id is not null and p.order_id = s2.order_id))
    ) paid
   where s.id = p_sale_id;
end;
$$;

create or replace function public._recompute_order_payment(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_paid numeric;
  r      record;
begin
  if p_order_id is null then
    return;
  end if;
  select coalesce(sum(p.amount), 0) into v_paid
  from public.payments p
  where p.order_id = p_order_id and p.status = 'completed';

  -- balance_due / payment_status are derived by the orders totals trigger.
  update public.orders set amount_paid = v_paid where id = p_order_id;

  for r in select s.id from public.sales s where s.order_id = p_order_id loop
    perform public._sync_sale_payment_status(r.id);
  end loop;
end;
$$;

create or replace function public.sync_payment_totals()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform public._recompute_order_payment(old.order_id);
    perform public._sync_sale_payment_status(old.sale_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform public._recompute_order_payment(new.order_id);
    perform public._sync_sale_payment_status(new.sale_id);
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_payment_amount() from public, anon, authenticated;
revoke all on function public._sync_sale_payment_status(uuid) from public, anon, authenticated;
revoke all on function public._recompute_order_payment(uuid) from public, anon, authenticated;
revoke all on function public.sync_payment_totals() from public, anon, authenticated;

drop trigger if exists trg_payments_guard_amount on public.payments;
create trigger trg_payments_guard_amount
  before insert or update on public.payments
  for each row execute function public.guard_payment_amount();

drop trigger if exists trg_payments_sync_totals on public.payments;
create trigger trg_payments_sync_totals
  after insert or update or delete on public.payments
  for each row execute function public.sync_payment_totals();

-- ============================================================================
-- receive_purchase(p_purchase_id) -> jsonb
-- Receives everything not yet received on an ordered / partially_received
-- purchase: creates one raw batch per item (remaining quantity, item cost,
-- item expiry), writes purchase inventory transactions, marks items fully
-- received and the purchase received. Calling it again (double-click, or
-- on a draft/cancelled purchase) raises a clear error and changes nothing.
-- For partial deliveries, update purchase_items.received_quantity by hand
-- first (and set status='partially_received'); this RPC then receives only
-- the remainder — batches for the hand-received part are your
-- responsibility in that manual flow.
-- ============================================================================
create or replace function public.receive_purchase(p_purchase_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchase  record;
  r           record;
  v_batches   integer := 0;
  v_total_qty numeric := 0;
begin
  if not public.can_write() then
    raise exception 'Permission denied: your role cannot receive purchases'
      using errcode = '42501';
  end if;

  select * into v_purchase
  from public.purchases where id = p_purchase_id for update;
  if not found then
    raise exception 'Purchase % not found', p_purchase_id;
  end if;
  if v_purchase.status not in ('ordered', 'partially_received') then
    raise exception 'Purchase % cannot be received from status "%" (must be ordered or partially_received)',
      v_purchase.purchase_number, v_purchase.status;
  end if;
  if not exists (select 1 from public.purchase_items where purchase_id = p_purchase_id) then
    raise exception 'Purchase % has no items to receive', v_purchase.purchase_number;
  end if;

  for r in
    select pi.*
    from public.purchase_items pi
    where pi.purchase_id = p_purchase_id
      and pi.received_quantity < pi.quantity
    order by pi.created_at
    for update
  loop
    perform public._add_raw_batch(
      r.ingredient_id,
      coalesce(nullif(r.batch_number, ''),
               v_purchase.purchase_number || '-' || left(r.id::text, 8)),
      r.quantity - r.received_quantity,
      r.unit_cost,
      current_date,
      r.expiry_date,
      v_purchase.supplier_id,
      r.id,
      'purchase',
      'purchase',
      p_purchase_id,
      'Received against purchase ' || v_purchase.purchase_number);

    update public.purchase_items
       set received_quantity = quantity
     where id = r.id;

    v_batches := v_batches + 1;
    v_total_qty := v_total_qty + (r.quantity - r.received_quantity);
  end loop;

  update public.purchases
     set status = 'received', received_date = current_date
   where id = p_purchase_id;

  return jsonb_build_object(
    'purchase_id', p_purchase_id,
    'purchase_number', v_purchase.purchase_number,
    'status', 'received',
    'batches_created', v_batches,
    'quantity_received', v_total_qty);
end;
$$;

-- ============================================================================
-- check_production_availability(p_production_id)
--   -> table(ingredient_id, ingredient_name, unit, required_quantity,
--            available_quantity, shortage_quantity)
-- Required = recipe quantities scaled by (net_quantity, or planned_quantity
-- if net is 0) / recipe yield. Available = non-expired raw batch stock.
-- Read-only: any active user (including viewer) may call it.
-- ============================================================================
create or replace function public.check_production_availability(p_production_id uuid)
returns table (
  ingredient_id      uuid,
  ingredient_name    text,
  unit               text,
  required_quantity  numeric,
  available_quantity numeric,
  shortage_quantity  numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prod   record;
  v_recipe record;
  v_qty    numeric;
begin
  if not public.is_active_user() then
    raise exception 'Permission denied' using errcode = '42501';
  end if;

  select * into v_prod
  from public.production_orders where id = p_production_id;
  if not found then
    raise exception 'Production order % not found', p_production_id;
  end if;

  if v_prod.recipe_id is not null then
    select * into v_recipe from public.recipes where id = v_prod.recipe_id;
  else
    select * into v_recipe
    from public.recipes
    where product_id = v_prod.product_id and is_active
    order by created_at
    limit 1;
  end if;
  if v_recipe.id is null then
    raise exception 'No recipe found for this production order; add a recipe for the product first';
  end if;

  v_qty := coalesce(nullif(v_prod.net_quantity, 0), v_prod.planned_quantity);

  return query
  select
    ri.ingredient_id,
    i.name,
    i.unit,
    round(sum(ri.quantity) * v_qty / v_recipe.yield_quantity, 3),
    coalesce(stock.available, 0),
    greatest(round(sum(ri.quantity) * v_qty / v_recipe.yield_quantity, 3)
             - coalesce(stock.available, 0), 0)
  from public.recipe_ingredients ri
  join public.ingredients i on i.id = ri.ingredient_id
  left join lateral (
    select sum(b.quantity) as available
    from public.raw_inventory_batches b
    where b.ingredient_id = ri.ingredient_id
      and b.quantity > 0
      and (b.expiry_date is null or b.expiry_date >= current_date)
  ) stock on true
  where ri.recipe_id = v_recipe.id
  group by ri.ingredient_id, i.name, i.unit, stock.available
  order by i.name;
end;
$$;

-- ============================================================================
-- approve_production(p_production_id) -> jsonb
-- draft/planned -> approved, but only if every ingredient is available in
-- non-expired stock; otherwise raises listing the shortages.
-- ============================================================================
create or replace function public.approve_production(p_production_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prod     record;
  v_shortage text;
begin
  if not public.can_write() then
    raise exception 'Permission denied: your role cannot approve production'
      using errcode = '42501';
  end if;

  select * into v_prod
  from public.production_orders where id = p_production_id for update;
  if not found then
    raise exception 'Production order % not found', p_production_id;
  end if;
  if v_prod.status not in ('draft', 'planned') then
    raise exception 'Production % cannot be approved from status "%" (must be draft or planned)',
      v_prod.production_number, v_prod.status;
  end if;

  select string_agg(
           a.ingredient_name || ' short by ' || a.shortage_quantity || ' ' || a.unit,
           ', ')
    into v_shortage
  from public.check_production_availability(p_production_id) a
  where a.shortage_quantity > 0;

  if v_shortage is not null then
    raise exception 'Cannot approve production %: insufficient ingredients (%). Purchase or adjust stock first.',
      v_prod.production_number, v_shortage;
  end if;

  update public.production_orders set status = 'approved' where id = p_production_id;

  return jsonb_build_object(
    'production_order_id', p_production_id,
    'production_number', v_prod.production_number,
    'status', 'approved');
end;
$$;

-- ============================================================================
-- complete_production(p_production_id, p_actual_usage jsonb = null) -> jsonb
-- approved/in_progress -> completed.
--   * Quantity produced = actual_quantity if the frontend set it, else
--     net_quantity (or planned_quantity if net is 0).
--   * Ingredient usage: if p_actual_usage is a non-empty JSON array of
--     {"ingredient_id": "...", "quantity": n} (actual_quantity is also
--     accepted as the key), those exact quantities are deducted.
--     Otherwise usage is the recipe scaled by produced quantity / yield.
--   * Deduction is FEFO from non-expired batches only; insufficient or
--     expired-only stock raises and NOTHING is deducted (atomic).
--   * Writes production_ingredients (one row per batch touched, real batch
--     costs), inventory transactions, and one finished batch expiring in
--     3 days whose unit_cost = total ingredient cost / quantity produced.
--   * A second call raises (status is already completed) — double-click safe.
-- ============================================================================
create or replace function public.complete_production(
  p_production_id uuid,
  p_actual_usage  jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prod         record;
  v_recipe       record;
  v_actual_qty   numeric;
  v_total_cost   numeric := 0;
  v_usage_lines  integer := 0;
  v_finished_id  uuid;
  v_elem         jsonb;
  v_ing_id       uuid;
  v_ing_qty      numeric;
  r              record;
  d              record;
begin
  if not public.can_write() then
    raise exception 'Permission denied: your role cannot complete production'
      using errcode = '42501';
  end if;

  select * into v_prod
  from public.production_orders where id = p_production_id for update;
  if not found then
    raise exception 'Production order % not found', p_production_id;
  end if;
  if v_prod.status not in ('approved', 'in_progress') then
    raise exception 'Production % cannot be completed from status "%" (must be approved or in_progress)',
      v_prod.production_number, v_prod.status;
  end if;

  v_actual_qty := coalesce(v_prod.actual_quantity,
                           nullif(v_prod.net_quantity, 0),
                           v_prod.planned_quantity);
  if v_actual_qty is null or v_actual_qty <= 0 then
    raise exception 'Production % has no quantity to complete', v_prod.production_number;
  end if;

  if p_actual_usage is not null
     and jsonb_typeof(p_actual_usage) = 'array'
     and jsonb_array_length(p_actual_usage) > 0 then
    -- Caller-supplied actual usage.
    for v_elem in select * from jsonb_array_elements(p_actual_usage) loop
      v_ing_id := (v_elem ->> 'ingredient_id')::uuid;
      v_ing_qty := coalesce((v_elem ->> 'quantity')::numeric,
                            (v_elem ->> 'actual_quantity')::numeric);
      if v_ing_id is null or v_ing_qty is null or v_ing_qty <= 0 then
        raise exception 'Each actual usage entry needs ingredient_id and a quantity greater than zero';
      end if;
      for d in
        select * from public._deduct_raw_fefo(
          v_ing_id, v_ing_qty, false, 'production_usage',
          'production_order', p_production_id,
          'Used in production ' || v_prod.production_number)
      loop
        insert into public.production_ingredients (
          production_order_id, ingredient_id, raw_batch_id,
          required_quantity, actual_quantity, unit_cost)
        values (
          p_production_id, v_ing_id, d.raw_batch_id,
          d.deducted_quantity, d.deducted_quantity, d.batch_unit_cost);
        v_total_cost := v_total_cost + d.deducted_quantity * d.batch_unit_cost;
      end loop;
      v_usage_lines := v_usage_lines + 1;
    end loop;
  else
    -- Recipe-scaled usage.
    if v_prod.recipe_id is not null then
      select * into v_recipe from public.recipes where id = v_prod.recipe_id;
    else
      select * into v_recipe
      from public.recipes
      where product_id = v_prod.product_id and is_active
      order by created_at
      limit 1;
    end if;
    if v_recipe.id is null then
      raise exception 'No recipe found for this production order; add a recipe or pass p_actual_usage';
    end if;

    for r in
      select ri.ingredient_id,
             round(sum(ri.quantity) * v_actual_qty / v_recipe.yield_quantity, 3) as qty
      from public.recipe_ingredients ri
      where ri.recipe_id = v_recipe.id
      group by ri.ingredient_id
    loop
      if r.qty > 0 then
        for d in
          select * from public._deduct_raw_fefo(
            r.ingredient_id, r.qty, false, 'production_usage',
            'production_order', p_production_id,
            'Used in production ' || v_prod.production_number)
        loop
          insert into public.production_ingredients (
            production_order_id, ingredient_id, raw_batch_id,
            required_quantity, actual_quantity, unit_cost)
          values (
            p_production_id, r.ingredient_id, d.raw_batch_id,
            d.deducted_quantity, d.deducted_quantity, d.batch_unit_cost);
          v_total_cost := v_total_cost + d.deducted_quantity * d.batch_unit_cost;
        end loop;
        v_usage_lines := v_usage_lines + 1;
      end if;
    end loop;
  end if;

  v_finished_id := public._add_finished_batch(
    v_prod.product_id,
    v_prod.production_number || '-' || to_char(current_date, 'YYYYMMDD'),
    v_actual_qty,
    round(v_total_cost / v_actual_qty, 2),
    current_date,
    current_date + 3,
    p_production_id,
    'production_output',
    'production_order',
    p_production_id,
    'Produced by ' || v_prod.production_number);

  update public.production_orders
     set status = 'completed',
         actual_quantity = v_actual_qty,
         started_at = coalesce(started_at, now()),
         completed_at = now()
   where id = p_production_id;

  return jsonb_build_object(
    'production_order_id', p_production_id,
    'production_number', v_prod.production_number,
    'status', 'completed',
    'actual_quantity', v_actual_qty,
    'finished_batch_id', v_finished_id,
    'ingredient_cost', round(v_total_cost, 2),
    'cost_per_unit', round(v_total_cost / v_actual_qty, 2),
    'usage_lines', v_usage_lines);
end;
$$;

-- ============================================================================
-- Internal fulfilment shared by fulfil_order() and complete_delivery().
-- No role check here — the public callers check roles, which is what lets
-- the delivery role complete a delivery (and thereby fulfil its order)
-- without being able to call fulfil_order() directly.
-- p_allow_pending is used by complete_delivery(): a delivery physically
-- handed over should fulfil even if nobody moved the order out of pending.
-- ============================================================================
create or replace function public._fulfil_order_internal(
  p_order_id      uuid,
  p_allow_pending boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order   record;
  v_sale    record;
  v_sale_id uuid;
  r         record;
  d         record;
begin
  select * into v_order
  from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order % not found', p_order_id;
  end if;
  if v_order.status = 'completed' then
    raise exception 'Order % is already completed', v_order.order_number;
  end if;
  if v_order.status = 'cancelled' then
    raise exception 'Order % is cancelled and cannot be fulfilled', v_order.order_number;
  end if;
  if v_order.status not in ('confirmed', 'in_production', 'ready')
     and not (p_allow_pending and v_order.status = 'pending') then
    raise exception 'Order % cannot be fulfilled from status "%" (must be confirmed, in_production or ready)',
      v_order.order_number, v_order.status;
  end if;

  -- Deduct finished stock FEFO, aggregated per product. Lines with
  -- product_id null (one-off custom lines) have no stock to deduct.
  -- Insufficient non-expired stock raises and rolls everything back.
  for r in
    select oi.product_id, sum(oi.quantity) as qty
    from public.order_items oi
    where oi.order_id = p_order_id and oi.product_id is not null
    group by oi.product_id
  loop
    for d in
      select * from public._deduct_finished_fefo(
        r.product_id, r.qty, false, 'sale',
        'order', p_order_id,
        'Sold against order ' || v_order.order_number)
    loop
      null; -- deduction + audit rows happen inside the helper
    end loop;
  end loop;

  -- Exactly one sale per order. sales.subtotal includes the delivery
  -- charge so sales.total_amount = orders.total_amount (see 0002).
  select * into v_sale from public.sales where order_id = p_order_id for update;
  if v_sale.id is null then
    insert into public.sales (
      order_id, customer_id, sale_date, subtotal, discount_amount,
      tax_amount, payment_status, status, notes)
    values (
      p_order_id, v_order.customer_id, now(),
      v_order.subtotal + v_order.delivery_charge,
      v_order.discount_amount, v_order.tax_amount,
      v_order.payment_status, 'completed',
      'Sale for order ' || v_order.order_number)
    returning id into v_sale_id;

    insert into public.sale_items (sale_id, product_id, product_name, quantity, unit_price)
    select v_sale_id, oi.product_id, oi.product_name, oi.quantity, oi.unit_price
    from public.order_items oi
    where oi.order_id = p_order_id;
  elsif v_sale.status <> 'completed' then
    -- A previously voided sale (e.g. order was cancelled, then revived by
    -- hand): reactivate it and rebuild its items from the order.
    v_sale_id := v_sale.id;
    update public.sales
       set status = 'completed',
           customer_id = v_order.customer_id,
           sale_date = now(),
           subtotal = v_order.subtotal + v_order.delivery_charge,
           discount_amount = v_order.discount_amount,
           tax_amount = v_order.tax_amount,
           payment_status = v_order.payment_status
     where id = v_sale_id;
    delete from public.sale_items where sale_id = v_sale_id;
    insert into public.sale_items (sale_id, product_id, product_name, quantity, unit_price)
    select v_sale_id, oi.product_id, oi.product_name, oi.quantity, oi.unit_price
    from public.order_items oi
    where oi.order_id = p_order_id;
  else
    -- Sale already exists and is completed (created manually): keep it.
    v_sale_id := v_sale.id;
  end if;

  update public.orders set status = 'completed' where id = p_order_id;

  insert into public.order_status_history (order_id, old_status, new_status, notes, changed_by)
  values (p_order_id, v_order.status, 'completed', 'Order fulfilled', auth.uid());

  perform public._sync_sale_payment_status(v_sale_id);

  return jsonb_build_object(
    'order_id', p_order_id,
    'order_number', v_order.order_number,
    'sale_id', v_sale_id,
    'status', 'completed');
end;
$$;

revoke all on function public._fulfil_order_internal(uuid, boolean)
  from public, anon, authenticated;

-- ============================================================================
-- fulfil_order(p_order_id) -> jsonb
-- confirmed/in_production/ready -> completed: deducts finished stock FEFO,
-- creates the sale + sale_items (if none exists), records status history.
-- Duplicate calls raise 'already completed' — double-click safe.
-- ============================================================================
create or replace function public.fulfil_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.can_write() then
    raise exception 'Permission denied: your role cannot fulfil orders'
      using errcode = '42501';
  end if;
  return public._fulfil_order_internal(p_order_id, false);
end;
$$;

-- ============================================================================
-- complete_delivery(p_delivery_id) -> jsonb
-- Marks the delivery delivered (delivered_at = now) and fulfils its order
-- if the order is not already completed (deducting stock and creating the
-- sale). Accepts can_write() roles AND the delivery role. A cancelled
-- order or an already-delivered/cancelled delivery raises.
-- ============================================================================
create or replace function public.complete_delivery(p_delivery_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_delivery    record;
  v_order_status text;
  v_result      jsonb := null;
begin
  if not (public.can_write() or public.current_user_role() = 'delivery') then
    raise exception 'Permission denied: your role cannot complete deliveries'
      using errcode = '42501';
  end if;

  select * into v_delivery
  from public.deliveries where id = p_delivery_id for update;
  if not found then
    raise exception 'Delivery % not found', p_delivery_id;
  end if;
  if v_delivery.status in ('delivered', 'picked_up') then
    raise exception 'Delivery is already marked completed';
  end if;
  if v_delivery.status = 'cancelled' then
    raise exception 'Delivery is cancelled and cannot be completed';
  end if;

  select o.status into v_order_status
  from public.orders o where o.id = v_delivery.order_id;
  if v_order_status = 'cancelled' then
    raise exception 'The order for this delivery is cancelled';
  end if;

  update public.deliveries
     set status = case when fulfilment_type = 'pickup' then 'picked_up' else 'delivered' end,
         delivered_at = now()
   where id = p_delivery_id;

  if v_order_status <> 'completed' then
    v_result := public._fulfil_order_internal(v_delivery.order_id, true);
  end if;

  return jsonb_build_object(
    'delivery_id', p_delivery_id,
    'order_id', v_delivery.order_id,
    'delivery_status', case when v_delivery.fulfilment_type = 'pickup' then 'picked_up' else 'delivered' end,
    'order_status', 'completed',
    'fulfilment', v_result);
end;
$$;

-- ============================================================================
-- cancel_order(p_order_id, p_reason text = null) -> jsonb
--   * Not yet completed: simply cancels (no stock was deducted).
--   * Already completed: restocks finished goods from the sale items
--     (or order items if there is no sale) as NEW batches expiring in
--     3 days at the product's cost_price, voids the sale, then cancels.
--     The original batches/expiry cannot be reconstructed, hence the
--     fresh +3 day expiry — check the restocked batch if the goods are
--     actually older.
--   * Already cancelled: raises.
-- Payments are deliberately left untouched: refunding is a money decision
-- for a human. After cancelling a paid order, mark its payments
-- status='refunded' (amount_paid/payment_status then recompute) or record
-- the refund however the bakery handles it. Status history is recorded.
-- ============================================================================
create or replace function public.cancel_order(
  p_order_id uuid,
  p_reason   text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order     record;
  v_sale_id   uuid := null;
  v_sale_status text := null;
  v_restocked boolean := false;
  r           record;
begin
  if not public.can_write() then
    raise exception 'Permission denied: your role cannot cancel orders'
      using errcode = '42501';
  end if;

  select * into v_order
  from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order % not found', p_order_id;
  end if;
  if v_order.status = 'cancelled' then
    raise exception 'Order % is already cancelled', v_order.order_number;
  end if;

  if v_order.status = 'completed' then
    select s.id, s.status into v_sale_id, v_sale_status
    from public.sales s where s.order_id = p_order_id for update;

    for r in
      select lines.product_id, sum(lines.quantity) as qty
      from (
        select si.product_id, si.quantity
        from public.sale_items si
        where v_sale_id is not null and si.sale_id = v_sale_id
        union all
        select oi.product_id, oi.quantity
        from public.order_items oi
        where v_sale_id is null and oi.order_id = p_order_id
      ) lines
      where lines.product_id is not null
      group by lines.product_id
    loop
      perform public._add_finished_batch(
        r.product_id,
        'RESTOCK-' || v_order.order_number,
        r.qty,
        (select p.cost_price from public.products p where p.id = r.product_id),
        current_date,
        current_date + 3,
        null,
        'cancellation_restock',
        'order',
        p_order_id,
        'Restocked from cancelled order ' || v_order.order_number);
      v_restocked := true;
    end loop;

    if v_sale_id is not null and v_sale_status = 'completed' then
      update public.sales set status = 'void' where id = v_sale_id;
    end if;
  end if;

  update public.orders set status = 'cancelled' where id = p_order_id;

  insert into public.order_status_history (order_id, old_status, new_status, notes, changed_by)
  values (p_order_id, v_order.status, 'cancelled',
          coalesce(nullif(p_reason, ''), 'Order cancelled'), auth.uid());

  return jsonb_build_object(
    'order_id', p_order_id,
    'order_number', v_order.order_number,
    'status', 'cancelled',
    'restocked', v_restocked,
    'sale_voided', (v_sale_id is not null and v_sale_status = 'completed'));
end;
$$;

-- ============================================================================
-- record_waste(p_item_type, p_ingredient_id, p_product_id, p_quantity,
--              p_reason, p_waste_date = current_date) -> uuid (waste id)
-- THE way to record waste of stock on hand. Deducts FEFO (expired batches
-- first — waste is usually expired stock), prices the loss from the real
-- batch costs deducted, writes inventory transactions and inserts the
-- waste_records row with stock_deducted = true. If the quantity came from
-- several batches, waste_records.raw_batch_id / finished_batch_id stay
-- null and the per-batch detail is in inventory_transactions
-- (reference_type='waste_record', reference_id = returned id).
-- Pass exactly one of p_ingredient_id (item_type='raw') or p_product_id
-- (item_type='finished'); pass null for the other.
-- ============================================================================
create or replace function public.record_waste(
  p_item_type     text,
  p_ingredient_id uuid,
  p_product_id    uuid,
  p_quantity      numeric,
  p_reason        text,
  p_waste_date    date default current_date
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_waste_id   uuid := gen_random_uuid();
  v_total_loss numeric := 0;
  v_batch_id   uuid := null;
  v_batches    integer := 0;
  d            record;
begin
  if not public.can_write() then
    raise exception 'Permission denied: your role cannot record waste'
      using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Waste quantity must be greater than zero';
  end if;

  if p_item_type = 'raw' then
    if p_ingredient_id is null then
      raise exception 'p_ingredient_id is required for raw waste';
    end if;
    for d in
      select * from public._deduct_raw_fefo(
        p_ingredient_id, p_quantity, true, 'waste',
        'waste_record', v_waste_id,
        coalesce(nullif(p_reason, ''), 'Waste recorded'))
    loop
      v_total_loss := v_total_loss + d.deducted_quantity * d.batch_unit_cost;
      v_batch_id := d.raw_batch_id;
      v_batches := v_batches + 1;
    end loop;
  elsif p_item_type = 'finished' then
    if p_product_id is null then
      raise exception 'p_product_id is required for finished waste';
    end if;
    for d in
      select * from public._deduct_finished_fefo(
        p_product_id, p_quantity, true, 'waste',
        'waste_record', v_waste_id,
        coalesce(nullif(p_reason, ''), 'Waste recorded'))
    loop
      v_total_loss := v_total_loss + d.deducted_quantity * d.batch_unit_cost;
      v_batch_id := d.finished_batch_id;
      v_batches := v_batches + 1;
    end loop;
  else
    raise exception 'p_item_type must be ''raw'' or ''finished''';
  end if;

  insert into public.waste_records (
    id, item_type, ingredient_id, product_id,
    raw_batch_id, finished_batch_id, quantity, unit_cost,
    reason, waste_date, created_by, stock_deducted)
  values (
    v_waste_id, p_item_type,
    case when p_item_type = 'raw' then p_ingredient_id end,
    case when p_item_type = 'finished' then p_product_id end,
    case when p_item_type = 'raw' and v_batches = 1 then v_batch_id end,
    case when p_item_type = 'finished' and v_batches = 1 then v_batch_id end,
    p_quantity,
    round(v_total_loss / p_quantity, 2),
    p_reason,
    coalesce(p_waste_date, current_date),
    auth.uid(),
    true);
  -- estimated_loss is derived by trigger: quantity * unit_cost = v_total_loss
  -- (to rounding).

  return v_waste_id;
end;
$$;

-- ============================================================================
-- adjust_raw_stock(p_ingredient_id, p_quantity_change, p_reason) -> jsonb
-- Manual stock correction (stock count found more/less, opening stock...).
--   Positive: adds a batch at the ingredient's default_unit_cost with no
--             expiry date (edit the batch afterwards if it has one).
--   Negative: deducts FEFO across ALL batches including expired ones
--             (a stock-out correction should clear whatever is on the
--             books); raises if it would drive stock negative.
-- Either way an 'adjustment' inventory transaction is written.
-- ============================================================================
create or replace function public.adjust_raw_stock(
  p_ingredient_id   uuid,
  p_quantity_change numeric,
  p_reason          text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ing   record;
  d       record;
  v_total numeric;
begin
  if not public.can_write() then
    raise exception 'Permission denied: your role cannot adjust stock'
      using errcode = '42501';
  end if;
  if p_quantity_change is null or p_quantity_change = 0 then
    raise exception 'Quantity change must not be zero';
  end if;

  select * into v_ing from public.ingredients where id = p_ingredient_id;
  if not found then
    raise exception 'Ingredient % not found', p_ingredient_id;
  end if;

  if p_quantity_change > 0 then
    perform public._add_raw_batch(
      p_ingredient_id,
      'ADJ-' || to_char(now(), 'YYYYMMDDHH24MISS'),
      p_quantity_change,
      v_ing.default_unit_cost,
      current_date,
      null,
      v_ing.preferred_supplier_id,
      null,
      'adjustment',
      'adjustment',
      p_ingredient_id,
      coalesce(nullif(p_reason, ''), 'Stock adjustment'));
  else
    for d in
      select * from public._deduct_raw_fefo(
        p_ingredient_id, -p_quantity_change, true, 'adjustment',
        'adjustment', p_ingredient_id,
        coalesce(nullif(p_reason, ''), 'Stock adjustment'))
    loop
      null;
    end loop;
  end if;

  select coalesce(sum(b.quantity), 0) into v_total
  from public.raw_inventory_batches b
  where b.ingredient_id = p_ingredient_id;

  return jsonb_build_object(
    'ingredient_id', p_ingredient_id,
    'ingredient_name', v_ing.name,
    'quantity_change', p_quantity_change,
    'total_stock', v_total);
end;
$$;

-- ============================================================================
-- adjust_finished_stock(p_product_id, p_quantity_change, p_reason) -> jsonb
-- Same contract as adjust_raw_stock, for finished goods. Positive
-- adjustments create a batch at the product's cost_price expiring in
-- 3 days; negative adjustments deduct FEFO across all batches.
-- ============================================================================
create or replace function public.adjust_finished_stock(
  p_product_id      uuid,
  p_quantity_change numeric,
  p_reason          text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product record;
  d         record;
  v_total   numeric;
begin
  if not public.can_write() then
    raise exception 'Permission denied: your role cannot adjust stock'
      using errcode = '42501';
  end if;
  if p_quantity_change is null or p_quantity_change = 0 then
    raise exception 'Quantity change must not be zero';
  end if;

  select * into v_product from public.products where id = p_product_id;
  if not found then
    raise exception 'Product % not found', p_product_id;
  end if;

  if p_quantity_change > 0 then
    perform public._add_finished_batch(
      p_product_id,
      'ADJ-' || to_char(now(), 'YYYYMMDDHH24MISS'),
      p_quantity_change,
      v_product.cost_price,
      current_date,
      current_date + 3,
      null,
      'adjustment',
      'adjustment',
      p_product_id,
      coalesce(nullif(p_reason, ''), 'Stock adjustment'));
  else
    for d in
      select * from public._deduct_finished_fefo(
        p_product_id, -p_quantity_change, true, 'adjustment',
        'adjustment', p_product_id,
        coalesce(nullif(p_reason, ''), 'Stock adjustment'))
    loop
      null;
    end loop;
  end if;

  select coalesce(sum(b.quantity), 0) into v_total
  from public.finished_inventory_batches b
  where b.product_id = p_product_id;

  return jsonb_build_object(
    'product_id', p_product_id,
    'product_name', v_product.name,
    'quantity_change', p_quantity_change,
    'total_stock', v_total);
end;
$$;

-- ============================================================================
-- refresh_notifications() -> integer (number of NEW notifications created)
-- Scans for conditions the bakery should act on and inserts broadcast
-- notifications (user_id null):
--   * low raw stock      available (non-expired) <= min_stock_level
--   * low finished stock available (non-expired) <= min_stock_level
--   * expiring soon      batches expiring within 3 days, quantity > 0
--   * expired            batches already expired, quantity > 0
--   * orders due soon    required within 2 days, not completed/cancelled
--   * deliveries due     scheduled today/tomorrow, still pending-ish
--   * payment overdue    unpaid/partially paid, required_date in the past
-- Dedupe keys include the current date, so calling this repeatedly in a
-- day creates each alert once; a condition that is still true tomorrow
-- alerts again tomorrow. Safe to call on every dashboard load, or from a
-- scheduled job. Requires can_write().
-- ============================================================================
create or replace function public.refresh_notifications()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total integer := 0;
  v_count integer := 0;
begin
  if not public.can_write() then
    raise exception 'Permission denied: your role cannot refresh notifications'
      using errcode = '42501';
  end if;

  -- Low raw stock -----------------------------------------------------------
  insert into public.notifications
    (user_id, type, title, message, severity, related_table, related_id, dedupe_key, expires_at)
  select null, 'low_stock',
         'Low ingredient stock: ' || i.name,
         'Only ' || coalesce(stock.available, 0) || ' ' || i.unit ||
           ' of ' || i.name || ' available (minimum ' || i.min_stock_level || ' ' || i.unit || ').',
         'warning', 'ingredients', i.id,
         'low_raw:' || i.id || ':' || current_date,
         now() + interval '7 days'
  from public.ingredients i
  left join lateral (
    select sum(b.quantity) as available
    from public.raw_inventory_batches b
    where b.ingredient_id = i.id and b.quantity > 0
      and (b.expiry_date is null or b.expiry_date >= current_date)
  ) stock on true
  where i.is_active and i.min_stock_level > 0
    and coalesce(stock.available, 0) <= i.min_stock_level
  on conflict (dedupe_key) do nothing;
  get diagnostics v_count = row_count; v_total := v_total + v_count;

  -- Low finished stock ------------------------------------------------------
  insert into public.notifications
    (user_id, type, title, message, severity, related_table, related_id, dedupe_key, expires_at)
  select null, 'low_stock',
         'Low finished stock: ' || p.name,
         'Only ' || coalesce(stock.available, 0) || ' ' || p.unit ||
           ' of ' || p.name || ' available (minimum ' || p.min_stock_level || ' ' || p.unit || ').',
         'warning', 'products', p.id,
         'low_finished:' || p.id || ':' || current_date,
         now() + interval '7 days'
  from public.products p
  left join lateral (
    select sum(b.quantity) as available
    from public.finished_inventory_batches b
    where b.product_id = p.id and b.quantity > 0
      and (b.expiry_date is null or b.expiry_date >= current_date)
  ) stock on true
  where p.is_active and p.min_stock_level > 0
    and coalesce(stock.available, 0) <= p.min_stock_level
  on conflict (dedupe_key) do nothing;
  get diagnostics v_count = row_count; v_total := v_total + v_count;

  -- Raw batches expiring within 3 days --------------------------------------
  insert into public.notifications
    (user_id, type, title, message, severity, related_table, related_id, dedupe_key, expires_at)
  select null, 'expiring',
         'Ingredient expiring soon: ' || i.name,
         b.quantity || ' ' || i.unit || ' of ' || i.name ||
           ' (batch ' || coalesce(b.batch_number, '-') || ') expires on ' || b.expiry_date || '.',
         'warning', 'raw_inventory_batches', b.id,
         'expiring_raw:' || b.id || ':' || current_date,
         now() + interval '7 days'
  from public.raw_inventory_batches b
  join public.ingredients i on i.id = b.ingredient_id
  where b.quantity > 0
    and b.expiry_date between current_date and current_date + 3
  on conflict (dedupe_key) do nothing;
  get diagnostics v_count = row_count; v_total := v_total + v_count;

  -- Finished batches expiring within 3 days ---------------------------------
  insert into public.notifications
    (user_id, type, title, message, severity, related_table, related_id, dedupe_key, expires_at)
  select null, 'expiring',
         'Product expiring soon: ' || p.name,
         b.quantity || ' ' || p.unit || ' of ' || p.name ||
           ' (batch ' || coalesce(b.batch_number, '-') || ') expires on ' || b.expiry_date || '.',
         'warning', 'finished_inventory_batches', b.id,
         'expiring_finished:' || b.id || ':' || current_date,
         now() + interval '7 days'
  from public.finished_inventory_batches b
  join public.products p on p.id = b.product_id
  where b.quantity > 0
    and b.expiry_date between current_date and current_date + 3
  on conflict (dedupe_key) do nothing;
  get diagnostics v_count = row_count; v_total := v_total + v_count;

  -- Expired raw batches still on the books ----------------------------------
  insert into public.notifications
    (user_id, type, title, message, severity, related_table, related_id, dedupe_key, expires_at)
  select null, 'expired',
         'Expired ingredient stock: ' || i.name,
         b.quantity || ' ' || i.unit || ' of ' || i.name ||
           ' (batch ' || coalesce(b.batch_number, '-') || ') expired on ' || b.expiry_date ||
           '. Record it as waste to clear it.',
         'critical', 'raw_inventory_batches', b.id,
         'expired_raw:' || b.id || ':' || current_date,
         now() + interval '7 days'
  from public.raw_inventory_batches b
  join public.ingredients i on i.id = b.ingredient_id
  where b.quantity > 0 and b.expiry_date < current_date
  on conflict (dedupe_key) do nothing;
  get diagnostics v_count = row_count; v_total := v_total + v_count;

  -- Expired finished batches still on the books -----------------------------
  insert into public.notifications
    (user_id, type, title, message, severity, related_table, related_id, dedupe_key, expires_at)
  select null, 'expired',
         'Expired product stock: ' || p.name,
         b.quantity || ' ' || p.unit || ' of ' || p.name ||
           ' (batch ' || coalesce(b.batch_number, '-') || ') expired on ' || b.expiry_date ||
           '. Record it as waste to clear it.',
         'critical', 'finished_inventory_batches', b.id,
         'expired_finished:' || b.id || ':' || current_date,
         now() + interval '7 days'
  from public.finished_inventory_batches b
  join public.products p on p.id = b.product_id
  where b.quantity > 0 and b.expiry_date < current_date
  on conflict (dedupe_key) do nothing;
  get diagnostics v_count = row_count; v_total := v_total + v_count;

  -- Orders required within 2 days -------------------------------------------
  insert into public.notifications
    (user_id, type, title, message, severity, related_table, related_id, dedupe_key, expires_at)
  select null, 'order_due',
         'Order due soon: ' || o.order_number,
         'Order ' || o.order_number || ' is required on ' || o.required_date ||
           coalesce(' at ' || o.required_time, '') || ' and is currently "' || o.status || '".',
         'info', 'orders', o.id,
         'order_due:' || o.id || ':' || current_date,
         now() + interval '7 days'
  from public.orders o
  where o.status not in ('completed', 'cancelled')
    and o.required_date between current_date and current_date + 2
  on conflict (dedupe_key) do nothing;
  get diagnostics v_count = row_count; v_total := v_total + v_count;

  -- Deliveries scheduled today / tomorrow -----------------------------------
  insert into public.notifications
    (user_id, type, title, message, severity, related_table, related_id, dedupe_key, expires_at)
  select null, 'delivery_due',
         'Delivery due: order ' || o.order_number,
         'Delivery for order ' || o.order_number || ' is scheduled on ' || d.scheduled_date ||
           coalesce(' at ' || d.scheduled_time, '') || '.',
         'info', 'deliveries', d.id,
         'delivery_due:' || d.id || ':' || current_date,
         now() + interval '7 days'
  from public.deliveries d
  join public.orders o on o.id = d.order_id
  where d.status in ('pending', 'scheduled', 'out_for_delivery')
    and d.scheduled_date between current_date and current_date + 1
  on conflict (dedupe_key) do nothing;
  get diagnostics v_count = row_count; v_total := v_total + v_count;

  -- Unpaid / partially paid orders past their required date -----------------
  insert into public.notifications
    (user_id, type, title, message, severity, related_table, related_id, dedupe_key, expires_at)
  select null, 'payment_overdue',
         'Payment overdue: ' || o.order_number,
         'Order ' || o.order_number || ' was required on ' || o.required_date ||
           ' and still has a balance of ' || o.balance_due || '.',
         'warning', 'orders', o.id,
         'payment_overdue:' || o.id || ':' || current_date,
         now() + interval '7 days'
  from public.orders o
  where o.status <> 'cancelled'
    and o.payment_status in ('unpaid', 'partially_paid')
    and o.required_date < current_date
  on conflict (dedupe_key) do nothing;
  get diagnostics v_count = row_count; v_total := v_total + v_count;

  return v_total;
end;
$$;

-- ============================================================================
-- Execute grants: authenticated users may call the public RPCs (each checks
-- the caller's role internally); anon/public may not.
-- ============================================================================
revoke all on function public.receive_purchase(uuid) from public, anon;
revoke all on function public.check_production_availability(uuid) from public, anon;
revoke all on function public.approve_production(uuid) from public, anon;
revoke all on function public.complete_production(uuid, jsonb) from public, anon;
revoke all on function public.fulfil_order(uuid) from public, anon;
revoke all on function public.complete_delivery(uuid) from public, anon;
revoke all on function public.cancel_order(uuid, text) from public, anon;
revoke all on function public.record_waste(text, uuid, uuid, numeric, text, date) from public, anon;
revoke all on function public.adjust_raw_stock(uuid, numeric, text) from public, anon;
revoke all on function public.adjust_finished_stock(uuid, numeric, text) from public, anon;
revoke all on function public.refresh_notifications() from public, anon;

grant execute on function public.receive_purchase(uuid) to authenticated;
grant execute on function public.check_production_availability(uuid) to authenticated;
grant execute on function public.approve_production(uuid) to authenticated;
grant execute on function public.complete_production(uuid, jsonb) to authenticated;
grant execute on function public.fulfil_order(uuid) to authenticated;
grant execute on function public.complete_delivery(uuid) to authenticated;
grant execute on function public.cancel_order(uuid, text) to authenticated;
grant execute on function public.record_waste(text, uuid, uuid, numeric, text, date) to authenticated;
grant execute on function public.adjust_raw_stock(uuid, numeric, text) to authenticated;
grant execute on function public.adjust_finished_stock(uuid, numeric, text) to authenticated;
grant execute on function public.refresh_notifications() to authenticated;
