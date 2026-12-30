import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bell, CheckCheck, Download, Plus, RefreshCw, Trash2, Wallet } from 'lucide-react'
import { callRpc, fetchRows, fetchRowsSafe, insertRow, updateRow } from '../services/db'
import { supabase } from '../services/supabaseClient'
import { useAuth } from '../context/AuthContext'
import {
  addDaysISO, downloadCSV, fmtDate, fmtDateTime, inr, num, titleCase, todayISO,
} from '../utils/format'
import { toast, toastError } from '../utils/toast'
import {
  Badge, BarChart, ConfirmDialog, DataTable, EmptyState, ErrorState, Field, Loading, Modal, PageHeader, StatCard,
} from '../components/ui'
import CrudPage from '../components/CrudPage'

const PAYMENT_METHODS = ['cash', 'upi', 'card', 'bank_transfer', 'other']

export function WastePage() {
  const { canWrite } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState({ item_type: 'finished', item_id: '', quantity: '', reason: '', waste_date: todayISO() })
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setError('')
    try {
      const [waste, ingredients, products] = await Promise.all([
        fetchRows('waste_records', { order: 'waste_date', ascending: false }),
        fetchRowsSafe('ingredients', { order: 'name', ascending: true }),
        fetchRowsSafe('products', { order: 'name', ascending: true }),
      ])
      setData({ waste, ingredients, products })
    } catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { load() }, [load])

  const nameOf = useCallback((w) => {
    if (w.item_type === 'raw') return data?.ingredients.find((i) => i.id === w.ingredient_id)?.name || 'Ingredient'
    return data?.products.find((p) => p.id === w.product_id)?.name || 'Product'
  }, [data])

  const visible = useMemo(() => (data?.waste || []).filter((w) =>
    (!typeFilter || w.item_type === typeFilter) &&
    (!fromDate || String(w.waste_date).slice(0, 10) >= fromDate)), [data, typeFilter, fromDate])
  const totalLoss = visible.reduce((s, w) => s + (Number(w.estimated_loss) || 0), 0)

  if (error) return <><PageHeader title="Waste" /><ErrorState message={error} onRetry={load} /></>
  if (!data) return <><PageHeader title="Waste" /><Loading /></>

  const save = async (e) => {
    e.preventDefault()
    if (saving) return
    if (!form.item_id) { toastError('Select the item being wasted.'); return }
    if (!(Number(form.quantity) > 0)) { toastError('Quantity must be above 0.'); return }
    if (!form.reason.trim()) { toastError('Give a reason, e.g. expired, damaged, over-baked.'); return }
    setSaving(true)
    try {
      await callRpc('record_waste', {
        p_item_type: form.item_type,
        p_ingredient_id: form.item_type === 'raw' ? form.item_id : null,
        p_product_id: form.item_type === 'finished' ? form.item_id : null,
        p_quantity: Number(form.quantity),
        p_reason: form.reason.trim(),
        p_waste_date: form.waste_date || todayISO(),
      })
      toast('Waste recorded and stock deducted.')
      setFormOpen(false)
      setForm({ item_type: 'finished', item_id: '', quantity: '', reason: '', waste_date: todayISO() })
      load()
    } catch (err) { toastError(err.message) }
    finally { setSaving(false) }
  }

  return (
    <div>
      <PageHeader title="Waste" subtitle="Expired, damaged or unsold stock — recorded with its estimated loss."
        actions={canWrite && <button className="btn btn-primary" onClick={() => setFormOpen(true)}><Plus size={17} /> Record waste</button>} />
      <div className="stat-grid stat-grid-single">
        <StatCard icon={Trash2} label="Estimated loss (shown records)" value={inr(totalLoss)}
          hint={`${visible.length} waste record(s)`} tone="red" />
      </div>
      <DataTable rows={visible} searchPlaceholder="Search item or reason…"
        searchText={(w) => `${nameOf(w)} ${w.reason || ''}`}
        toolbar={(
          <>
            <select className="filter-select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="">Raw + finished</option>
              <option value="raw">Raw ingredients</option>
              <option value="finished">Finished products</option>
            </select>
            <label className="filter-label">From <input type="date" className="filter-select" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></label>
          </>
        )}
        emptyTitle="No waste recorded" emptyMessage="Hopefully it stays that way — but record it here when it happens."
        columns={[
          { key: 'waste_date', label: 'Date', render: (w) => fmtDate(w.waste_date) },
          { key: 'item', label: 'Item', render: (w) => (
            <span><strong>{nameOf(w)}</strong><small className="cell-sub">{w.item_type === 'raw' ? 'Raw ingredient' : 'Finished product'}</small></span>) },
          { key: 'quantity', label: 'Quantity', align: 'right', render: (w) => num(w.quantity) },
          { key: 'unit_cost', label: 'Unit cost', align: 'right', render: (w) => inr(w.unit_cost) },
          { key: 'estimated_loss', label: 'Est. loss', align: 'right', render: (w) => <strong className="text-danger">{inr(w.estimated_loss)}</strong> },
          { key: 'reason', label: 'Reason', render: (w) => w.reason || '—' },
          { key: 'stock_deducted', label: 'Stock deducted', render: (w) => (w.stock_deducted ? 'Yes' : 'No') },
        ]} />

      <Modal open={formOpen} title="Record waste" onClose={() => !saving && setFormOpen(false)}>
        <form onSubmit={save} className="form-grid">
          <Field label="Item type" required>
            <select value={form.item_type} onChange={(e) => setForm({ ...form, item_type: e.target.value, item_id: '' })}>
              <option value="finished">Finished product</option>
              <option value="raw">Raw ingredient</option>
            </select>
          </Field>
          <Field label={form.item_type === 'raw' ? 'Ingredient' : 'Product'} required>
            <select value={form.item_id} onChange={(e) => setForm({ ...form, item_id: e.target.value })}>
              <option value="">Select…</option>
              {(form.item_type === 'raw' ? data.ingredients : data.products)
                .map((i) => <option key={i.id} value={i.id}>{i.name}{i.unit ? ` (${i.unit})` : ''}</option>)}
            </select>
          </Field>
          <Field label="Quantity" required>
            <input type="number" min="0" step="0.01" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
          </Field>
          <Field label="Waste date"><input type="date" value={form.waste_date} onChange={(e) => setForm({ ...form, waste_date: e.target.value })} /></Field>
          <Field label="Reason" required full>
            <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })}
              placeholder="Expired / damaged / over-baked / customer return…" />
          </Field>
          <div className="form-actions field-full">
            <button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</button>
            <button className="btn btn-danger" disabled={saving}>{saving ? 'Recording…' : 'Record waste'}</button>
          </div>
        </form>
      </Modal>
    </div>
  )
}

export function CostingPage() {
  const { canWrite } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState({
    product_id: '', recipe_id: '', batch_quantity: '', labour_cost: 0,
    overhead_cost: 0, packaging_cost: 0, margin_percent: 40, notes: '',
  })
  const [saving, setSaving] = useState(false)
  const [confirmUpdate, setConfirmUpdate] = useState(false)

  const load = useCallback(async () => {
    setError('')
    try {
      const [products, recipes, recipeIngredients, ingredients, records] = await Promise.all([
        fetchRows('products', { order: 'name', ascending: true }),
        fetchRowsSafe('recipes', { order: 'name', ascending: true }),
        fetchRowsSafe('recipe_ingredients', {}),
        fetchRowsSafe('ingredients', {}),
        fetchRows('costing_records', { order: 'created_at', ascending: false }),
      ])
      setData({ products, recipes, recipeIngredients, ingredients, records })
    } catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { load() }, [load])

  const calc = useMemo(() => {
    if (!data) return null
    const recipe = data.recipes.find((r) => r.id === form.recipe_id)
    const ingCost = Object.fromEntries(data.ingredients.map((i) => [i.id, Number(i.default_unit_cost) || 0]))
    const batchQty = Number(form.batch_quantity) || (recipe ? Number(recipe.yield_quantity) : 0)
    let ingredientCost = 0
    if (recipe && Number(recipe.yield_quantity) > 0) {
      const perBatch = data.recipeIngredients.filter((l) => l.recipe_id === recipe.id)
        .reduce((s, l) => s + (Number(l.quantity) || 0) * (ingCost[l.ingredient_id] || 0), 0)
      ingredientCost = perBatch * (batchQty / Number(recipe.yield_quantity))
    }
    const labour = Number(form.labour_cost) || 0
    const overhead = Number(form.overhead_cost) || 0
    const packaging = Number(form.packaging_cost) || 0
    const total = ingredientCost + labour + overhead + packaging
    const perUnit = batchQty > 0 ? total / batchQty : 0
    const margin = Number(form.margin_percent) || 0
    const suggested = margin >= 100 ? perUnit : perUnit / (1 - margin / 100)
    return { recipe, batchQty, ingredientCost, total, perUnit, suggested }
  }, [data, form])

  if (error) return <><PageHeader title="Costing" /><ErrorState message={error} onRetry={load} /></>
  if (!data) return <><PageHeader title="Costing" /><Loading /></>

  const productName = Object.fromEntries(data.products.map((p) => [p.id, p.name]))
  const selectedProduct = data.products.find((p) => p.id === form.product_id)

  const save = async (alsoUpdateProduct) => {
    if (!form.product_id) { toastError('Select a product first.'); return }
    if (!(calc.batchQty > 0)) { toastError('Enter a batch quantity above 0 (or pick a recipe).'); return }
    setSaving(true)
    try {
      await insertRow('costing_records', {
        product_id: form.product_id, recipe_id: form.recipe_id || null,
        batch_quantity: calc.batchQty, ingredient_cost: calc.ingredientCost,
        labour_cost: Number(form.labour_cost) || 0, overhead_cost: Number(form.overhead_cost) || 0,
        packaging_cost: Number(form.packaging_cost) || 0, total_cost: calc.total,
        cost_per_unit: calc.perUnit, margin_percent: Number(form.margin_percent) || 0,
        suggested_price: calc.suggested, notes: form.notes.trim() || null,
      })
      if (alsoUpdateProduct) {
        await updateRow('products', form.product_id, {
          cost_price: Number(calc.perUnit.toFixed(2)),
          selling_price: Number(calc.suggested.toFixed(2)),
        })
      }
      toast(alsoUpdateProduct ? 'Costing saved and product prices updated.' : 'Costing saved.')
      setConfirmUpdate(false)
      load()
    } catch (e) { toastError(e.message) }
    finally { setSaving(false) }
  }

  return (
    <div>
      <PageHeader title="Costing" subtitle="Work out what a batch really costs, then price it with a healthy margin." />
      <div className="grid-2">
        <section className="card section-card">
          <h3>Cost calculator</h3>
          <div className="form-grid">
            <Field label="Product" required>
              <select value={form.product_id} onChange={(e) => {
                const recipe = data.recipes.find((r) => r.product_id === e.target.value && r.is_active !== false)
                setForm({ ...form, product_id: e.target.value, recipe_id: recipe?.id || '', batch_quantity: recipe?.yield_quantity ?? form.batch_quantity })
              }}>
                <option value="">Select product…</option>
                {data.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Recipe" hint="Ingredient cost comes from the recipe × default ingredient costs.">
              <select value={form.recipe_id} onChange={(e) => {
                const recipe = data.recipes.find((r) => r.id === e.target.value)
                setForm({ ...form, recipe_id: e.target.value, batch_quantity: recipe?.yield_quantity ?? form.batch_quantity })
              }}>
                <option value="">No recipe (manual costs only)</option>
                {data.recipes.filter((r) => !form.product_id || r.product_id === form.product_id)
                  .map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </Field>
            <Field label="Batch quantity" required>
              <input type="number" min="0" step="0.01" value={form.batch_quantity}
                onChange={(e) => setForm({ ...form, batch_quantity: e.target.value })} />
            </Field>
            <Field label="Labour cost for batch (₹)">
              <input type="number" min="0" step="0.01" value={form.labour_cost} onChange={(e) => setForm({ ...form, labour_cost: e.target.value })} />
            </Field>
            <Field label="Overhead for batch (₹)" hint="Rent, electricity, gas share…">
              <input type="number" min="0" step="0.01" value={form.overhead_cost} onChange={(e) => setForm({ ...form, overhead_cost: e.target.value })} />
            </Field>
            <Field label="Packaging for batch (₹)">
              <input type="number" min="0" step="0.01" value={form.packaging_cost} onChange={(e) => setForm({ ...form, packaging_cost: e.target.value })} />
            </Field>
            <Field label="Target margin (%)" hint="Margin on selling price, not markup.">
              <input type="number" min="0" max="99" step="0.5" value={form.margin_percent} onChange={(e) => setForm({ ...form, margin_percent: e.target.value })} />
            </Field>
            <Field label="Notes"><input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          </div>

          <div className="cost-summary">
            <span>Ingredient cost <strong>{inr(calc.ingredientCost)}</strong></span>
            <span>Total batch cost <strong>{inr(calc.total)}</strong></span>
            <span>Cost per unit <strong>{inr(calc.perUnit)}</strong></span>
            <span>Suggested selling price <strong className="text-success">{inr(calc.suggested)}</strong></span>
            {selectedProduct && <span className="muted">Current prices: cost {inr(selectedProduct.cost_price)} · selling {inr(selectedProduct.selling_price)}</span>}
          </div>

          {canWrite && (
            <div className="form-actions form-actions-wrap">
              <button className="btn btn-secondary" disabled={saving} onClick={() => save(false)}>
                {saving ? 'Saving…' : 'Save costing'}
              </button>
              <button className="btn btn-primary" disabled={saving || !form.product_id} onClick={() => setConfirmUpdate(true)}>
                Save &amp; update product prices
              </button>
            </div>
          )}
        </section>

        <section>
          <h3 className="section-title">Costing history</h3>
          <DataTable rows={data.records} searchPlaceholder="Search product…"
            searchText={(r) => productName[r.product_id] || ''}
            emptyTitle="No costings saved yet" emptyMessage="Run the calculator and save your first costing."
            columns={[
              { key: 'product', label: 'Product', render: (r) => <strong>{productName[r.product_id] || '—'}</strong> },
              { key: 'batch_quantity', label: 'Batch', align: 'right', render: (r) => num(r.batch_quantity) },
              { key: 'total_cost', label: 'Batch cost', align: 'right', render: (r) => inr(r.total_cost) },
              { key: 'cost_per_unit', label: 'Cost / unit', align: 'right', render: (r) => inr(r.cost_per_unit) },
              { key: 'margin_percent', label: 'Margin', align: 'right', render: (r) => `${num(r.margin_percent, 1)}%` },
              { key: 'suggested_price', label: 'Suggested', align: 'right', render: (r) => <strong>{inr(r.suggested_price)}</strong> },
              { key: 'created_at', label: 'Saved', render: (r) => fmtDate(r.created_at) },
            ]} />
        </section>
      </div>

      <ConfirmDialog open={confirmUpdate} busy={saving} confirmLabel="Update prices"
        title="Update product prices?"
        message={selectedProduct
          ? `${selectedProduct.name}: cost price becomes ${inr(calc.perUnit)} and selling price becomes ${inr(calc.suggested)}. Existing orders keep their agreed prices.`
          : ''}
        onConfirm={() => save(true)} onClose={() => setConfirmUpdate(false)} />
    </div>
  )
}

const EXPENSE_CATEGORIES = ['rent', 'electricity', 'gas', 'water', 'salaries', 'packaging', 'transport', 'marketing', 'maintenance', 'equipment', 'other']

export function ExpensesPage() {
  return (
    <CrudPage
      title="Expenses" subtitle="Day-to-day running costs. Ingredient purchases live under Purchases, so they are not double-counted here."
      table="expenses" orderBy="expense_date" ascending={false}
      searchPlaceholder="Search description, vendor or category…"
      summary={(rows) => {
        const monthStart = `${todayISO().slice(0, 7)}-01`
        const thisMonth = rows.filter((r) => String(r.expense_date).slice(0, 10) >= monthStart)
        const total = thisMonth.reduce((s, r) => s + (Number(r.amount) || 0), 0)
        const byCategory = {}
        thisMonth.forEach((r) => { byCategory[r.category] = (byCategory[r.category] || 0) + (Number(r.amount) || 0) })
        const top = Object.entries(byCategory).sort((a, b) => b[1] - a[1]).slice(0, 4)
        return (
          <div className="stat-grid">
            <StatCard icon={Wallet} label="Expenses this month" value={inr(total)} hint={`${thisMonth.length} entries`} tone="amber" />
            {top.map(([cat, amt]) => (
              <StatCard key={cat} icon={Wallet} label={titleCase(cat)} value={inr(amt)} hint="This month" />
            ))}
          </div>
        )
      }}
      columns={[
        { key: 'expense_date', label: 'Date', render: (r) => fmtDate(r.expense_date) },
        { key: 'category', label: 'Category', render: (r) => <Badge value={r.category} /> },
        { key: 'description', label: 'Description', render: (r) => <strong>{r.description}</strong> },
        { key: 'vendor', label: 'Vendor', render: (r) => r.vendor || '—' },
        { key: 'payment_method', label: 'Method', render: (r) => (r.payment_method ? titleCase(r.payment_method) : '—') },
        { key: 'reference_number', label: 'Reference', render: (r) => r.reference_number || '—' },
        { key: 'amount', label: 'Amount', align: 'right', render: (r) => <strong>{inr(r.amount)}</strong> },
      ]}
      fields={[
        { name: 'category', label: 'Category', type: 'select', required: true, placeholder: 'Select category',
          options: EXPENSE_CATEGORIES.map((c) => ({ value: c, label: titleCase(c) })) },
        { name: 'description', label: 'Description', required: true, placeholder: 'e.g. October shop rent' },
        { name: 'amount', label: 'Amount (₹)', type: 'number', step: '0.01', required: true },
        { name: 'expense_date', label: 'Date', type: 'date', required: true, defaultValue: todayISO() },
        { name: 'payment_method', label: 'Payment method', type: 'select', placeholder: 'Select method',
          options: PAYMENT_METHODS.map((m) => ({ value: m, label: titleCase(m) })) },
        { name: 'vendor', label: 'Vendor / paid to' },
        { name: 'reference_number', label: 'Reference number' },
        { name: 'notes', label: 'Notes', type: 'textarea' },
      ]}
      searchText={(r) => `${r.description} ${r.vendor || ''} ${r.category}`}
    />
  )
}

export function NotificationsPage() {
  const { user } = useAuth()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      setRows(await fetchRows('notifications', {
        order: 'created_at', ascending: false,
        filters: (q) => q.or(`user_id.eq.${user.id},user_id.is.null`),
      }))
    } catch (e) { setError(e.message) }
  }, [user])
  useEffect(() => { load() }, [load])

  if (error) return <><PageHeader title="Notifications" /><ErrorState message={error} onRetry={load} /></>
  if (!rows) return <><PageHeader title="Notifications" /><Loading /></>

  const unread = rows.filter((r) => !r.is_read)
  const visible = unreadOnly ? unread : rows

  const markRead = async (id) => {
    try {
      await updateRow('notifications', id, { is_read: true })
      setRows((prev) => prev.map((r) => (r.id === id ? { ...r, is_read: true } : r)))
    } catch (e) { toastError(e.message) }
  }
  const markAll = async () => {
    setBusy('all')
    try {
      const { error: err } = await supabase.from('notifications')
        .update({ is_read: true }).or(`user_id.eq.${user.id},user_id.is.null`).eq('is_read', false)
      if (err) throw err
      setRows((prev) => prev.map((r) => ({ ...r, is_read: true })))
      toast('All notifications marked as read.')
    } catch (e) { toastError(e.message) }
    finally { setBusy('') }
  }
  const refresh = async () => {
    setBusy('refresh')
    try {
      await callRpc('refresh_notifications')
      toast('Alerts refreshed — low stock, expiry and due orders re-checked.')
      load()
    } catch (e) { toastError(e.message) }
    finally { setBusy('') }
  }

  return (
    <div>
      <PageHeader title="Notifications" subtitle="Low stock, expiring batches, orders due and other alerts for you."
        actions={(
          <>
            <button className="btn btn-secondary" onClick={refresh} disabled={busy === 'refresh'}>
              <RefreshCw size={15} className={busy === 'refresh' ? 'spin' : ''} /> Refresh alerts
            </button>
            <button className="btn btn-primary" onClick={markAll} disabled={busy === 'all' || unread.length === 0}>
              <CheckCheck size={15} /> Mark all read ({unread.length})
            </button>
          </>
        )} />
      <div className="tabs">
        <button className={!unreadOnly ? 'tab-active' : ''} onClick={() => setUnreadOnly(false)}>All</button>
        <button className={unreadOnly ? 'tab-active' : ''} onClick={() => setUnreadOnly(true)}>Unread ({unread.length})</button>
      </div>
      {visible.length === 0
        ? <div className="card"><EmptyState title={unreadOnly ? 'All caught up' : 'No notifications yet'}
            message="Use “Refresh alerts” to check low stock, expiry and due orders now." /></div>
        : (
          <ul className="notification-list">
            {visible.map((n) => (
              <li key={n.id} className={`card notification ${n.is_read ? '' : 'notification-unread'}`}>
                <div className="notification-icon"><Bell size={18} /></div>
                <div className="notification-body">
                  <div className="notification-head">
                    <strong>{n.title}</strong>
                    <Badge value={n.severity || n.type} />
                  </div>
                  <p>{n.message}</p>
                  <span className="muted">{fmtDateTime(n.created_at)}{n.type ? ` · ${titleCase(n.type)}` : ''}</span>
                </div>
                {!n.is_read && (
                  <button className="btn btn-secondary btn-sm" onClick={() => markRead(n.id)}>Mark read</button>
                )}
              </li>
            ))}
          </ul>
        )}
    </div>
  )
}

export function ReportsPage() {
  const [range, setRange] = useState({ from: addDaysISO(todayISO(), -29), to: todayISO() })
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    const errs = []
    const [sales, saleItems, orders, payments, purchases, waste, expenses, productions, productionIngredients, rawBatches, finishedBatches] = await Promise.all([
      fetchRowsSafe('sales', {}, errs), fetchRowsSafe('sale_items', {}, errs),
      fetchRowsSafe('orders', {}, errs), fetchRowsSafe('payments', {}, errs),
      fetchRowsSafe('purchases', {}, errs), fetchRowsSafe('waste_records', {}, errs),
      fetchRowsSafe('expenses', {}, errs), fetchRowsSafe('production_orders', {}, errs),
      fetchRowsSafe('production_ingredients', {}, errs),
      fetchRowsSafe('raw_inventory_batches', {}, errs), fetchRowsSafe('finished_inventory_batches', {}, errs),
    ])
    if (errs.length) setError(errs[0])
    setData({ sales, saleItems, orders, payments, purchases, waste, expenses, productions, productionIngredients, rawBatches, finishedBatches })
  }, [])
  useEffect(() => { load() }, [load])

  const report = useMemo(() => {
    if (!data) return null
    const inRange = (d) => { const s = String(d || '').slice(0, 10); return s >= range.from && s <= range.to }
    const sales = data.sales.filter((s) => inRange(s.sale_date))
    const saleIds = new Set(sales.map((s) => s.id))
    const items = data.saleItems.filter((i) => saleIds.has(i.sale_id))
    const revenue = sales.reduce((s, x) => s + (Number(x.total_amount) || 0), 0)

    const byDay = {}
    sales.forEach((s) => { const d = String(s.sale_date).slice(0, 10); byDay[d] = (byDay[d] || 0) + (Number(s.total_amount) || 0) })
    const dayChart = Object.entries(byDay).sort().slice(-14)
      .map(([d, v]) => ({ label: new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), value: v }))

    const topProducts = {}
    items.forEach((i) => {
      const key = i.product_name || 'Item'
      topProducts[key] = topProducts[key] || { name: key, quantity: 0, revenue: 0 }
      topProducts[key].quantity += Number(i.quantity) || 0
      topProducts[key].revenue += Number(i.line_total) || 0
    })

    const ordersInRange = data.orders.filter((o) => inRange(o.order_date))
    const ordersByStatus = {}
    ordersInRange.forEach((o) => { ordersByStatus[o.status] = (ordersByStatus[o.status] || 0) + 1 })

    const paymentsInRange = data.payments.filter((p) => inRange(p.payment_date) && p.status === 'completed')
    const paymentsByMethod = {}
    paymentsInRange.forEach((p) => { paymentsByMethod[p.payment_method] = (paymentsByMethod[p.payment_method] || 0) + (Number(p.amount) || 0) })

    const purchasesTotal = data.purchases.filter((p) => inRange(p.order_date) && p.status !== 'cancelled')
      .reduce((s, p) => s + (Number(p.total_amount) || 0), 0)
    const wasteLoss = data.waste.filter((w) => inRange(w.waste_date))
      .reduce((s, w) => s + (Number(w.estimated_loss) || 0), 0)
    const expensesInRange = data.expenses.filter((e) => inRange(e.expense_date))
    const expensesTotal = expensesInRange.reduce((s, e) => s + (Number(e.amount) || 0), 0)
    const expensesByCategory = {}
    expensesInRange.forEach((e) => { expensesByCategory[e.category] = (expensesByCategory[e.category] || 0) + (Number(e.amount) || 0) })

    const completedProductions = data.productions.filter((p) => p.status === 'completed' && inRange(p.scheduled_date))
    const completedIds = new Set(completedProductions.map((p) => p.id))
    const productionQty = completedProductions.reduce((s, p) => s + (Number(p.actual_quantity ?? p.net_quantity) || 0), 0)
    const productionIngredientCost = data.productionIngredients
      .filter((l) => completedIds.has(l.production_order_id))
      .reduce((s, l) => s + (Number(l.total_cost) || 0), 0)

    const rawValue = data.rawBatches.reduce((s, b) => s + (Number(b.quantity) || 0) * (Number(b.unit_cost) || 0), 0)
    const finishedValue = data.finishedBatches.reduce((s, b) => s + (Number(b.quantity) || 0) * (Number(b.unit_cost) || 0), 0)

    const estimatedProfit = revenue - productionIngredientCost - wasteLoss - expensesTotal

    return {
      sales, revenue, dayChart, topProducts: Object.values(topProducts).sort((a, b) => b.revenue - a.revenue),
      ordersByStatus, paymentsByMethod, paymentsTotal: paymentsInRange.reduce((s, p) => s + (Number(p.amount) || 0), 0),
      purchasesTotal, wasteLoss, expensesTotal, expensesByCategory,
      productionQty, productionIngredientCost, rawValue, finishedValue, estimatedProfit,
      ordersCount: ordersInRange.length,
    }
  }, [data, range])

  if (!data || !report) return <><PageHeader title="Reports" /><Loading /></>

  const summaryRows = [
    { metric: 'Sales revenue', amount_inr: report.revenue },
    { metric: 'Payments received', amount_inr: report.paymentsTotal },
    { metric: 'Purchases total', amount_inr: report.purchasesTotal },
    { metric: 'Production ingredient cost', amount_inr: report.productionIngredientCost },
    { metric: 'Waste loss', amount_inr: report.wasteLoss },
    { metric: 'Expenses', amount_inr: report.expensesTotal },
    { metric: 'Estimated profit', amount_inr: report.estimatedProfit },
    { metric: 'Raw inventory value (now)', amount_inr: report.rawValue },
    { metric: 'Finished inventory value (now)', amount_inr: report.finishedValue },
  ]

  const kvList = (obj, format) => Object.entries(obj).length === 0
    ? <p className="muted">No data in this period.</p>
    : (
      <ul className="mini-list">
        {Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
          <li key={k}><span>{titleCase(k)}</span><strong>{format(v)}</strong></li>
        ))}
      </ul>
    )

  return (
    <div>
      <PageHeader title="Reports" subtitle="Sales, costs and estimated profit for any period."
        actions={(
          <button className="btn btn-primary" onClick={() => downloadCSV(`bakery-report-${range.from}-to-${range.to}.csv`, summaryRows)}>
            <Download size={15} /> Download summary CSV
          </button>
        )} />
      {error && <div className="notice notice-warn">{error} Some sections may show zero until the database is ready.</div>}
      <div className="card filter-bar">
        <Field label="From"><input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></Field>
        <Field label="To"><input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></Field>
        <div className="filter-presets">
          {[['Today', 0], ['Last 7 days', 6], ['Last 30 days', 29], ['Last 90 days', 89]].map(([label, days]) => (
            <button key={label} className="btn btn-secondary btn-sm"
              onClick={() => setRange({ from: addDaysISO(todayISO(), -days), to: todayISO() })}>{label}</button>
          ))}
        </div>
      </div>

      <div className="stat-grid">
        <StatCard icon={Wallet} label="Sales revenue" value={inr(report.revenue)} hint={`${report.sales.length} sale(s)`} tone="green" />
        <StatCard icon={Wallet} label="Estimated profit" value={inr(report.estimatedProfit)} hint="See formula below" tone={report.estimatedProfit >= 0 ? 'green' : 'red'} />
        <StatCard icon={Wallet} label="Purchases" value={inr(report.purchasesTotal)} hint="Ingredient orders placed" />
        <StatCard icon={Wallet} label="Inventory value now" value={inr(report.rawValue + report.finishedValue)}
          hint={`Raw ${inr(report.rawValue)} · Finished ${inr(report.finishedValue)}`} tone="blue" />
      </div>

      <div className="notice">
        <strong>Estimated profit formula:</strong>&nbsp;sales revenue ({inr(report.revenue)})
        − production ingredient cost ({inr(report.productionIngredientCost)})
        − waste loss ({inr(report.wasteLoss)})
        − expenses ({inr(report.expensesTotal)})
        = <strong>{inr(report.estimatedProfit)}</strong>.
        Purchases are shown separately and deliberately not subtracted again — ingredients are counted when they are
        used in production, so subtracting purchases too would double-count them.
      </div>

      <div className="grid-2">
        <section className="card section-card">
          <div className="section-head"><h3>Sales by day</h3>
            <button className="btn btn-ghost btn-sm" onClick={() => downloadCSV('sales-by-day.csv',
              report.dayChart.map((d) => ({ day: d.label, revenue_inr: d.value })))}>
              <Download size={14} /> CSV
            </button>
          </div>
          <BarChart data={report.dayChart} formatValue={(v) => inr(v)} />
        </section>

        <section className="card section-card">
          <div className="section-head"><h3>Top products</h3>
            <button className="btn btn-ghost btn-sm" onClick={() => downloadCSV('top-products.csv', report.topProducts)}>
              <Download size={14} /> CSV
            </button>
          </div>
          {report.topProducts.length === 0 ? <p className="muted">No sales in this period.</p> : (
            <ul className="mini-list">
              {report.topProducts.slice(0, 8).map((p) => (
                <li key={p.name}><div><strong>{p.name}</strong><span>{num(p.quantity)} sold</span></div><strong>{inr(p.revenue)}</strong></li>
              ))}
            </ul>
          )}
        </section>

        <section className="card section-card">
          <div className="section-head"><h3>Orders by status ({report.ordersCount})</h3>
            <button className="btn btn-ghost btn-sm" onClick={() => downloadCSV('orders-by-status.csv',
              Object.entries(report.ordersByStatus).map(([status, count]) => ({ status, count })))}>
              <Download size={14} /> CSV
            </button>
          </div>
          {kvList(report.ordersByStatus, (v) => v)}
        </section>

        <section className="card section-card">
          <div className="section-head"><h3>Payments by method ({inr(report.paymentsTotal)})</h3>
            <button className="btn btn-ghost btn-sm" onClick={() => downloadCSV('payments-by-method.csv',
              Object.entries(report.paymentsByMethod).map(([method, amount_inr]) => ({ method, amount_inr })))}>
              <Download size={14} /> CSV
            </button>
          </div>
          {kvList(report.paymentsByMethod, inr)}
        </section>

        <section className="card section-card">
          <div className="section-head"><h3>Expenses by category ({inr(report.expensesTotal)})</h3>
            <button className="btn btn-ghost btn-sm" onClick={() => downloadCSV('expenses-by-category.csv',
              Object.entries(report.expensesByCategory).map(([category, amount_inr]) => ({ category, amount_inr })))}>
              <Download size={14} /> CSV
            </button>
          </div>
          {kvList(report.expensesByCategory, inr)}
        </section>

        <section className="card section-card">
          <h3>Production &amp; waste</h3>
          <ul className="mini-list">
            <li><span>Units produced (completed)</span><strong>{num(report.productionQty)}</strong></li>
            <li><span>Production ingredient cost</span><strong>{inr(report.productionIngredientCost)}</strong></li>
            <li><span>Waste loss</span><strong className="text-danger">{inr(report.wasteLoss)}</strong></li>
            <li><span>Purchases placed</span><strong>{inr(report.purchasesTotal)}</strong></li>
          </ul>
        </section>
      </div>
    </div>
  )
}

const ROLES = ['admin', 'manager', 'baker', 'staff', 'delivery', 'viewer']

export function UsersPage() {
  const { isAdmin, user } = useAuth()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setError('')
    try { setRows(await fetchRows('profiles', { order: 'full_name', ascending: true })) }
    catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { load() }, [load])

  if (error) return <><PageHeader title="Users & Roles" /><ErrorState message={error} onRetry={load} /></>
  if (!rows) return <><PageHeader title="Users & Roles" /><Loading /></>

  const save = async (e) => {
    e.preventDefault()
    if (saving) return
    if (!form.full_name.trim()) { toastError('Full name is required.'); return }
    setSaving(true)
    try {
      await updateRow('profiles', editing.id, {
        full_name: form.full_name.trim(), phone: form.phone.trim() || null,
        role: form.role, is_active: form.is_active,
      })
      toast('User updated.')
      setEditing(null); load()
    } catch (err) { toastError(err.message) }
    finally { setSaving(false) }
  }

  return (
    <div>
      <PageHeader title="Users & Roles" subtitle="Who can sign in and what they can do." />
      <div className="notice">
        New team members create their own account from the <strong>Sign up</strong> page (the first user ever becomes
        admin; later sign-ups start as staff), or an admin can invite them from the Supabase dashboard
        (Authentication → Users → Invite). Then set their role here. Viewers and delivery-role users are read-only
        in the app; bakers and staff can run day-to-day operations; managers and admins can also delete records.
      </div>
      {!isAdmin && <div className="notice notice-warn">Only admins can change roles. You can view the team list below.</div>}
      <DataTable rows={rows} searchPlaceholder="Search name or email…"
        searchText={(r) => `${r.full_name || ''} ${r.email || ''} ${r.role}`}
        emptyTitle="No profiles yet" emptyMessage="Profiles appear after users sign up."
        columns={[
          { key: 'full_name', label: 'Name', render: (r) => (
            <span><strong>{r.full_name || '—'}</strong>{r.id === user?.id && <small className="cell-sub">You</small>}</span>) },
          { key: 'email', label: 'Email', render: (r) => r.email || '—' },
          { key: 'phone', label: 'Phone', render: (r) => r.phone || '—' },
          { key: 'role', label: 'Role', render: (r) => <Badge value={r.role} /> },
          { key: 'is_active', label: 'Status', render: (r) => <Badge value={r.is_active === false ? 'inactive' : 'active'} /> },
          { key: 'actions', label: 'Actions', align: 'right', render: (r) => isAdmin && (
            <button className="btn btn-secondary btn-sm" onClick={() => {
              setEditing(r)
              setForm({ full_name: r.full_name || '', phone: r.phone || '', role: r.role, is_active: r.is_active !== false })
            }}>Edit role</button>) },
        ]} />

      <Modal open={editing !== null} title={editing ? `Edit ${editing.full_name || editing.email}` : ''} onClose={() => !saving && setEditing(null)}>
        {form && (
          <form onSubmit={save} className="form-grid">
            <Field label="Full name" required>
              <input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
            </Field>
            <Field label="Phone">
              <input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            <Field label="Role" required hint="Admins and managers can delete records; viewers are read-only.">
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                {ROLES.map((r) => <option key={r} value={r}>{titleCase(r)}</option>)}
              </select>
            </Field>
            <Field label="Status">
              <span className="checkbox-row">
                <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
                <span>Active user</span>
              </span>
            </Field>
            <div className="form-actions field-full">
              <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)} disabled={saving}>Cancel</button>
              <button className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save user'}</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  )
}
