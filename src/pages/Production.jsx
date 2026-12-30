import { useCallback, useEffect, useMemo, useState } from 'react'
import { Eye, Pencil, Plus, Trash2 } from 'lucide-react'
import {
  callRpc, deleteRow, deleteWhere, fetchRows, fetchRowsSafe, insertRow, insertRows, updateRow,
} from '../services/db'
import { useAuth } from '../context/AuthContext'
import { fmtDate, fmtDateTime, genNumber, inr, num, titleCase, todayISO } from '../utils/format'
import { toast, toastError } from '../utils/toast'
import { Badge, ConfirmDialog, DataTable, ErrorState, Field, Loading, Modal, PageHeader } from '../components/ui'

async function loadBase() {
  const [products, ingredients, recipes, recipeIngredients] = await Promise.all([
    fetchRows('products', { order: 'name', ascending: true }),
    fetchRows('ingredients', { order: 'name', ascending: true }),
    fetchRows('recipes', { order: 'name', ascending: true }),
    fetchRows('recipe_ingredients', {}),
  ])
  return { products, ingredients, recipes, recipeIngredients }
}

export function RecipesPage() {
  const { canWrite, canManage } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(null)
  const [lines, setLines] = useState([])
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(null)
  const [viewing, setViewing] = useState(null)

  const load = useCallback(async () => {
    setError('')
    try { setData(await loadBase()) } catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { load() }, [load])

  const ingById = useMemo(() => Object.fromEntries((data?.ingredients || []).map((i) => [i.id, i])), [data])
  const prodName = useMemo(() => Object.fromEntries((data?.products || []).map((p) => [p.id, p.name])), [data])
  const linesFor = useCallback((recipeId) => (data?.recipeIngredients || []).filter((l) => l.recipe_id === recipeId), [data])
  const recipeCost = useCallback((recipe) => linesFor(recipe.id)
    .reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(ingById[l.ingredient_id]?.default_unit_cost) || 0), 0),
  [linesFor, ingById])

  const formCost = useMemo(() => lines.reduce((s, l) =>
    s + (Number(l.quantity) || 0) * (Number(ingById[l.ingredient_id]?.default_unit_cost) || 0), 0), [lines, ingById])

  if (error) return <><PageHeader title="Recipes" /><ErrorState message={error} onRetry={load} /></>
  if (!data) return <><PageHeader title="Recipes" /><Loading /></>

  const openCreate = () => {
    setEditing(null)
    setForm({ product_id: '', name: '', yield_quantity: 1, yield_unit: 'piece', preparation_time_minutes: '', instructions: '', is_active: true })
    setLines([{ ingredient_id: '', quantity: '', unit: '', notes: '' }])
    setFormOpen(true)
  }
  const openEdit = (recipe) => {
    setEditing(recipe)
    setForm({ ...recipe, preparation_time_minutes: recipe.preparation_time_minutes ?? '', instructions: recipe.instructions || '' })
    const existing = linesFor(recipe.id)
    setLines(existing.length ? existing.map((l) => ({ ...l, notes: l.notes || '' }))
      : [{ ingredient_id: '', quantity: '', unit: '', notes: '' }])
    setFormOpen(true)
  }

  const save = async (e) => {
    e.preventDefault()
    if (saving) return
    if (!form.product_id) { toastError('Select the product this recipe makes.'); return }
    if (!form.name.trim()) { toastError('Give the recipe a name.'); return }
    if (!(Number(form.yield_quantity) > 0)) { toastError('Yield quantity must be above 0.'); return }
    const validLines = lines.filter((l) => l.ingredient_id && Number(l.quantity) > 0)
    if (!validLines.length) { toastError('Add at least one ingredient with a quantity above 0.'); return }
    setSaving(true)
    try {
      const payload = {
        product_id: form.product_id, name: form.name.trim(),
        yield_quantity: Number(form.yield_quantity), yield_unit: form.yield_unit?.trim() || 'piece',
        preparation_time_minutes: form.preparation_time_minutes === '' ? null : Number(form.preparation_time_minutes),
        instructions: form.instructions.trim() || null, is_active: form.is_active !== false,
      }
      const recipe = editing ? await updateRow('recipes', editing.id, payload) : await insertRow('recipes', payload)
      await deleteWhere('recipe_ingredients', 'recipe_id', recipe.id)
      await insertRows('recipe_ingredients', validLines.map((l) => ({
        recipe_id: recipe.id, ingredient_id: l.ingredient_id,
        quantity: Number(l.quantity),
        unit: l.unit?.trim() || ingById[l.ingredient_id]?.unit || null,
        notes: l.notes?.trim() || null,
      })))
      toast(editing ? 'Recipe updated.' : 'Recipe added.')
      setFormOpen(false); load()
    } catch (err) { toastError(err.message) }
    finally { setSaving(false) }
  }

  const doDelete = async () => {
    try {
      await deleteWhere('recipe_ingredients', 'recipe_id', deleting.id)
      await deleteRow('recipes', deleting.id)
      toast('Recipe deleted.'); setDeleting(null); load()
    } catch (e) { toastError(e.message) }
  }

  return (
    <div>
      <PageHeader title="Recipes" subtitle="What goes into each product, and what a batch costs in ingredients."
        actions={canWrite && <button className="btn btn-primary" onClick={openCreate}><Plus size={17} /> Add recipe</button>} />
      <DataTable rows={data.recipes} searchPlaceholder="Search recipes or products…"
        searchText={(r) => `${r.name} ${prodName[r.product_id] || ''}`}
        emptyTitle="No recipes yet" emptyMessage="Add a recipe so production can work out ingredient needs."
        columns={[
          { key: 'name', label: 'Recipe', render: (r) => <strong>{r.name}</strong> },
          { key: 'product', label: 'Makes', render: (r) => prodName[r.product_id] || '—' },
          { key: 'yield', label: 'Yield', render: (r) => `${num(r.yield_quantity)} ${r.yield_unit || ''}` },
          { key: 'ingredients', label: 'Ingredients', align: 'right', render: (r) => linesFor(r.id).length },
          { key: 'cost', label: 'Ingredient cost / batch', align: 'right', render: (r) => inr(recipeCost(r)) },
          { key: 'cost_unit', label: 'Cost / unit', align: 'right', render: (r) => inr(recipeCost(r) / (Number(r.yield_quantity) || 1)) },
          { key: 'prep', label: 'Prep time', render: (r) => (r.preparation_time_minutes ? `${r.preparation_time_minutes} min` : '—') },
          { key: 'is_active', label: 'Status', render: (r) => <Badge value={r.is_active === false ? 'inactive' : 'active'} /> },
          { key: 'actions', label: 'Actions', align: 'right', render: (r) => (
            <div className="row-actions">
              <button className="icon-btn" title="View" onClick={() => setViewing(r)}><Eye size={16} /></button>
              {canWrite && <button className="icon-btn" title="Edit" onClick={() => openEdit(r)}><Pencil size={16} /></button>}
              {canManage && <button className="icon-btn icon-btn-danger" title="Delete" onClick={() => setDeleting(r)}><Trash2 size={16} /></button>}
            </div>) },
        ]} />

      <Modal open={formOpen} wide title={editing ? 'Edit recipe' : 'Add recipe'} onClose={() => !saving && setFormOpen(false)}>
        {form && (
          <form onSubmit={save} className="form-grid">
            <Field label="Product" required>
              <select value={form.product_id} onChange={(e) => {
                const p = data.products.find((x) => x.id === e.target.value)
                setForm({ ...form, product_id: e.target.value, name: form.name || (p ? `${p.name} — standard` : '') })
              }}>
                <option value="">Select product…</option>
                {data.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Recipe name" required>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Chocolate cake — standard batch" />
            </Field>
            <Field label="Yield quantity" required hint="How much one batch makes.">
              <input type="number" min="0" step="0.01" value={form.yield_quantity} onChange={(e) => setForm({ ...form, yield_quantity: e.target.value })} />
            </Field>
            <Field label="Yield unit"><input value={form.yield_unit} onChange={(e) => setForm({ ...form, yield_unit: e.target.value })} placeholder="piece / kg / tray" /></Field>
            <Field label="Preparation time (minutes)"><input type="number" min="0" step="1" value={form.preparation_time_minutes} onChange={(e) => setForm({ ...form, preparation_time_minutes: e.target.value })} /></Field>
            <Field label="Status">
              <span className="checkbox-row">
                <input type="checkbox" checked={form.is_active !== false} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
                <span>Active recipe</span>
              </span>
            </Field>

            <div className="field-full">
              <div className="section-head"><h3>Ingredients per batch</h3>
                <button type="button" className="btn btn-secondary btn-sm"
                  onClick={() => setLines([...lines, { ingredient_id: '', quantity: '', unit: '', notes: '' }])}>
                  <Plus size={15} /> Add ingredient
                </button>
              </div>
              {lines.map((line, idx) => (
                <div className="line-row line-row-recipe" key={idx}>
                  <select value={line.ingredient_id} aria-label="Ingredient"
                    onChange={(e) => {
                      const ing = ingById[e.target.value]
                      setLines(lines.map((l, j) => (j === idx ? { ...l, ingredient_id: e.target.value, unit: ing?.unit || l.unit } : l)))
                    }}>
                    <option value="">Select ingredient…</option>
                    {data.ingredients.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
                  </select>
                  <input type="number" min="0" step="0.001" placeholder="Qty" aria-label="Quantity" value={line.quantity}
                    onChange={(e) => setLines(lines.map((l, j) => (j === idx ? { ...l, quantity: e.target.value } : l)))} />
                  <input placeholder="Unit" aria-label="Unit" value={line.unit || ''}
                    onChange={(e) => setLines(lines.map((l, j) => (j === idx ? { ...l, unit: e.target.value } : l)))} />
                  <span className="line-total">
                    {inr((Number(line.quantity) || 0) * (Number(ingById[line.ingredient_id]?.default_unit_cost) || 0))}
                  </span>
                  <button type="button" className="icon-btn icon-btn-danger" aria-label="Remove ingredient"
                    disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== idx))}>
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
              <p className="totals-line">
                Estimated ingredient cost: <strong>{inr(formCost)}</strong> per batch
                {Number(form.yield_quantity) > 0 && <> · <strong>{inr(formCost / Number(form.yield_quantity))}</strong> per {form.yield_unit || 'unit'}</>}
                <span className="muted"> (using each ingredient’s default cost)</span>
              </p>
            </div>

            <Field label="Instructions" full>
              <textarea rows={4} value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })}
                placeholder="Mixing, resting, oven temperature, baking time…" />
            </Field>
            <div className="form-actions field-full">
              <button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</button>
              <button className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save recipe'}</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={viewing !== null} title={viewing?.name || ''} onClose={() => setViewing(null)}>
        {viewing && (
          <div className="detail-stack">
            <p className="muted">Makes {num(viewing.yield_quantity)} {viewing.yield_unit} of {prodName[viewing.product_id] || '—'}
              {viewing.preparation_time_minutes ? ` · ${viewing.preparation_time_minutes} min prep` : ''}</p>
            <ul className="mini-list">
              {linesFor(viewing.id).map((l) => (
                <li key={l.id}>
                  <div><strong>{ingById[l.ingredient_id]?.name || 'Ingredient'}</strong>
                    <span>{num(l.quantity, 3)} {l.unit || ingById[l.ingredient_id]?.unit || ''}{l.notes ? ` · ${l.notes}` : ''}</span></div>
                  <strong>{inr((Number(l.quantity) || 0) * (Number(ingById[l.ingredient_id]?.default_unit_cost) || 0))}</strong>
                </li>
              ))}
            </ul>
            <p className="totals-line">Ingredient cost per batch: <strong>{inr(recipeCost(viewing))}</strong></p>
            {viewing.instructions && <><h3>Instructions</h3><p className="pre-wrap">{viewing.instructions}</p></>}
          </div>
        )}
      </Modal>

      <ConfirmDialog open={deleting !== null} danger confirmLabel="Delete recipe" title="Delete this recipe?"
        message="Production orders already created from it keep their ingredient list. This cannot be undone."
        onConfirm={doDelete} onClose={() => setDeleting(null)} />
    </div>
  )
}

const PROD_STATUSES = ['draft', 'planned', 'approved', 'in_progress', 'completed', 'cancelled']

export function ProductionPage() {
  const { canWrite } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState(null)
  const [saving, setSaving] = useState(false)
  const [detail, setDetail] = useState(null)
  const [detailLines, setDetailLines] = useState([])
  const [availability, setAvailability] = useState(null)
  const [completeForm, setCompleteForm] = useState(null)
  const [busy, setBusy] = useState('')
  const [confirm, setConfirm] = useState(null)

  const load = useCallback(async () => {
    setError('')
    try {
      const base = await loadBase()
      const [productions, orders, rawBatches, finishedBatches] = await Promise.all([
        fetchRows('production_orders', { order: 'scheduled_date', ascending: true }),
        fetchRowsSafe('orders', { order: 'required_date', ascending: true }),
        fetchRowsSafe('raw_inventory_batches', {}),
        fetchRowsSafe('finished_inventory_batches', {}),
      ])
      setData({ ...base, productions, orders, rawBatches, finishedBatches })
    } catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { load() }, [load])

  const ingById = useMemo(() => Object.fromEntries((data?.ingredients || []).map((i) => [i.id, i])), [data])
  const prodName = useMemo(() => Object.fromEntries((data?.products || []).map((p) => [p.id, p.name])), [data])
  const orderName = useMemo(() => Object.fromEntries((data?.orders || []).map((o) => [o.id, o.order_number || 'Order'])), [data])

  const finishedStock = useCallback((productId) => (data?.finishedBatches || [])
    .filter((b) => b.product_id === productId).reduce((s, b) => s + (Number(b.quantity) || 0), 0), [data])
  const availableRaw = useCallback((ingredientId) => (data?.rawBatches || [])
    .filter((b) => b.ingredient_id === ingredientId && (!b.expiry_date || String(b.expiry_date).slice(0, 10) >= todayISO()))
    .reduce((s, b) => s + (Number(b.quantity) || 0), 0), [data])

  const plan = useMemo(() => {
    if (!data || !form?.product_id) return null
    const recipe = data.recipes.find((r) => r.id === form.recipe_id)
    const planned = Number(form.planned_quantity) || 0
    const stock = finishedStock(form.product_id)
    const net = Math.max(planned - stock, 0)
    const factor = recipe && Number(recipe.yield_quantity) > 0 ? net / Number(recipe.yield_quantity) : 0
    const requirements = recipe
      ? data.recipeIngredients.filter((l) => l.recipe_id === recipe.id).map((l) => {
        const required = (Number(l.quantity) || 0) * factor
        const available = availableRaw(l.ingredient_id)
        return {
          ingredient_id: l.ingredient_id, name: ingById[l.ingredient_id]?.name || 'Ingredient',
          unit: l.unit || ingById[l.ingredient_id]?.unit || '', required, available,
          shortage: Math.max(required - available, 0),
          unit_cost: Number(ingById[l.ingredient_id]?.default_unit_cost) || 0,
        }
      })
      : []
    return { recipe, planned, stock, net, requirements, hasShortage: requirements.some((r) => r.shortage > 0) }
  }, [data, form, finishedStock, availableRaw, ingById])

  if (error) return <><PageHeader title="Production" /><ErrorState message={error} onRetry={load} /></>
  if (!data) return <><PageHeader title="Production" /><Loading /></>

  const openCreate = () => {
    setForm({
      product_id: '', recipe_id: '', order_id: '', planned_quantity: '',
      scheduled_date: todayISO(), deadline_at: '', status: 'planned', notes: '',
    })
    setFormOpen(true)
  }

  const save = async (e) => {
    e.preventDefault()
    if (saving) return
    if (!form.product_id) { toastError('Select a product to produce.'); return }
    if (!(Number(form.planned_quantity) > 0)) { toastError('Planned quantity must be above 0.'); return }
    setSaving(true)
    try {
      const created = await insertRow('production_orders', {
        production_number: genNumber('PROD'),
        product_id: form.product_id, recipe_id: form.recipe_id || null,
        order_id: form.order_id || null,
        planned_quantity: plan.planned,
        finished_stock_at_planning: plan.stock,
        net_quantity: plan.net,
        status: form.status,
        scheduled_date: form.scheduled_date || todayISO(),
        deadline_at: form.deadline_at ? new Date(form.deadline_at).toISOString() : null,
        notes: form.notes.trim() || null,
      })
      if (plan.requirements.length) {
        await insertRows('production_ingredients', plan.requirements.map((r) => ({
          production_order_id: created.id, ingredient_id: r.ingredient_id,
          required_quantity: r.required, unit_cost: r.unit_cost,
          total_cost: r.required * r.unit_cost,
        })))
      }
      toast(`Production ${created.production_number || ''} planned.`)
      setFormOpen(false); load()
    } catch (err) { toastError(err.message) }
    finally { setSaving(false) }
  }

  const openDetail = async (prod) => {
    setDetail(prod); setAvailability(null)
    setDetailLines(await fetchRowsSafe('production_ingredients', { filters: (q) => q.eq('production_order_id', prod.id) }))
  }

  const act = async (label, fn, successMsg) => {
    setBusy(label)
    try { await fn(); toast(successMsg); setDetail(null); load() }
    catch (e) { toastError(e.message) }
    finally { setBusy('') }
  }

  const checkAvailability = async (prod) => {
    setBusy('availability')
    try {
      const result = await callRpc('check_production_availability', { p_production_id: prod.id })
      setAvailability(result)
    } catch (e) { toastError(e.message) }
    finally { setBusy('') }
  }

  const openComplete = async (prod) => {
    const lines = await fetchRowsSafe('production_ingredients', { filters: (q) => q.eq('production_order_id', prod.id) })
    setCompleteForm({
      production: prod,
      actual_quantity: prod.net_quantity ?? prod.planned_quantity ?? '',
      usage: lines.map((l) => ({
        ingredient_id: l.ingredient_id,
        name: ingById[l.ingredient_id]?.name || 'Ingredient',
        required_quantity: l.required_quantity,
        actual_quantity: l.actual_quantity ?? l.required_quantity,
      })),
    })
  }

  const submitComplete = async () => {
    const { production, actual_quantity, usage } = completeForm
    if (!(Number(actual_quantity) >= 0) || actual_quantity === '') { toastError('Enter the actual quantity produced.'); return }
    setBusy('complete')
    try {
      // Actual usage is sent as a JSON array of {ingredient_id, actual_quantity};
      // the database function also records actual_quantity on the production order.
      await updateRow('production_orders', production.id, { actual_quantity: Number(actual_quantity) }).catch(() => {})
      await callRpc('complete_production', {
        p_production_id: production.id,
        p_actual_usage: usage.map((u) => ({ ingredient_id: u.ingredient_id, actual_quantity: Number(u.actual_quantity) || 0 })),
      })
      toast('Production completed — ingredients deducted and finished stock added.')
      setCompleteForm(null); setDetail(null); load()
    } catch (e) { toastError(e.message) }
    finally { setBusy('') }
  }

  const visible = data.productions.filter((p) => !statusFilter || p.status === statusFilter)

  return (
    <div>
      <PageHeader title="Production" subtitle="Plan baking runs against stock on hand, check ingredient shortages, then approve and complete."
        actions={canWrite && <button className="btn btn-primary" onClick={openCreate}><Plus size={17} /> Plan production</button>} />
      <DataTable rows={visible} searchPlaceholder="Search production no. or product…"
        searchText={(p) => `${p.production_number || ''} ${prodName[p.product_id] || ''} ${p.status}`}
        toolbar={(
          <select className="filter-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All statuses</option>
            {PROD_STATUSES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
          </select>
        )}
        emptyTitle="No production orders" emptyMessage="Plan a baking run to see ingredient requirements and shortages."
        columns={[
          { key: 'production_number', label: 'Production', render: (p) => <strong>{p.production_number || '—'}</strong> },
          { key: 'product', label: 'Product', render: (p) => prodName[p.product_id] || '—' },
          { key: 'planned_quantity', label: 'Planned', align: 'right', render: (p) => num(p.planned_quantity) },
          { key: 'finished_stock_at_planning', label: 'Stock then', align: 'right', render: (p) => num(p.finished_stock_at_planning) },
          { key: 'net_quantity', label: 'To bake (net)', align: 'right', render: (p) => <strong>{num(p.net_quantity)}</strong> },
          { key: 'actual_quantity', label: 'Actual', align: 'right', render: (p) => (p.actual_quantity === null || p.actual_quantity === undefined ? '—' : num(p.actual_quantity)) },
          { key: 'scheduled_date', label: 'Scheduled', render: (p) => fmtDate(p.scheduled_date) },
          { key: 'order', label: 'For order', render: (p) => (p.order_id ? orderName[p.order_id] || 'Order' : '—') },
          { key: 'status', label: 'Status', render: (p) => <Badge value={p.status} /> },
          { key: 'actions', label: 'Actions', align: 'right', render: (p) => (
            <button className="icon-btn" title="View & act" onClick={() => openDetail(p)}><Eye size={16} /></button>) },
        ]} />

      <Modal open={formOpen} wide title="Plan production" onClose={() => !saving && setFormOpen(false)}>
        {form && (
          <form onSubmit={save} className="form-grid">
            <Field label="Product" required>
              <select value={form.product_id} onChange={(e) => {
                const productId = e.target.value
                const recipe = data.recipes.find((r) => r.product_id === productId && r.is_active !== false)
                setForm({ ...form, product_id: productId, recipe_id: recipe?.id || '' })
              }}>
                <option value="">Select product…</option>
                {data.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Recipe" hint={form.product_id && !data.recipes.some((r) => r.product_id === form.product_id)
              ? 'No recipe for this product yet — add one on the Recipes page to calculate ingredients.' : undefined}>
              <select value={form.recipe_id} onChange={(e) => setForm({ ...form, recipe_id: e.target.value })}>
                <option value="">No recipe</option>
                {data.recipes.filter((r) => !form.product_id || r.product_id === form.product_id)
                  .map((r) => <option key={r.id} value={r.id}>{r.name} (yield {num(r.yield_quantity)} {r.yield_unit})</option>)}
              </select>
            </Field>
            <Field label="For order (optional)">
              <select value={form.order_id} onChange={(e) => setForm({ ...form, order_id: e.target.value })}>
                <option value="">General stock</option>
                {data.orders.filter((o) => !['completed', 'cancelled'].includes(o.status))
                  .map((o) => <option key={o.id} value={o.id}>{o.order_number || 'Order'} · due {fmtDate(o.required_date)}</option>)}
              </select>
            </Field>
            <Field label="Planned quantity" required hint="Total needed, including what is already in finished stock.">
              <input type="number" min="0" step="0.01" value={form.planned_quantity}
                onChange={(e) => setForm({ ...form, planned_quantity: e.target.value })} />
            </Field>
            <Field label="Scheduled date"><input type="date" value={form.scheduled_date} onChange={(e) => setForm({ ...form, scheduled_date: e.target.value })} /></Field>
            <Field label="Deadline"><input type="datetime-local" value={form.deadline_at} onChange={(e) => setForm({ ...form, deadline_at: e.target.value })} /></Field>
            <Field label="Status">
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="draft">Draft</option>
                <option value="planned">Planned</option>
              </select>
            </Field>
            <Field label="Notes"><input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>

            {plan && form.product_id && (
              <div className="field-full sub-form">
                <h3>Stock check</h3>
                <p className="muted">
                  Finished stock on hand: <strong>{num(plan.stock)}</strong> · Planned: <strong>{num(plan.planned)}</strong> ·
                  Net to bake: <strong>{num(plan.net)}</strong>
                  {plan.net === 0 && plan.planned > 0 ? ' — you already have enough in stock.' : ''}
                </p>
                {plan.requirements.length > 0 && (
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead><tr><th>Ingredient</th><th className="align-right">Required</th><th className="align-right">Available (not expired)</th><th className="align-right">Shortage</th><th className="align-right">Est. cost</th></tr></thead>
                      <tbody>
                        {plan.requirements.map((r) => (
                          <tr key={r.ingredient_id} className={r.shortage > 0 ? 'row-warn' : ''}>
                            <td>{r.name}</td>
                            <td className="align-right">{num(r.required, 3)} {r.unit}</td>
                            <td className="align-right">{num(r.available, 3)} {r.unit}</td>
                            <td className="align-right">{r.shortage > 0 ? <strong className="text-danger">{num(r.shortage, 3)} {r.unit}</strong> : '—'}</td>
                            <td className="align-right">{inr(r.required * r.unit_cost)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {plan.hasShortage && <div className="notice notice-warn">Some ingredients are short. You can still plan this run — buy or receive stock before approving/completing.</div>}
              </div>
            )}
            <div className="form-actions field-full">
              <button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</button>
              <button className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save production plan'}</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={detail !== null} wide title={detail ? `Production ${detail.production_number || ''}` : ''} onClose={() => setDetail(null)}>
        {detail && (
          <div className="detail-stack">
            <div className="detail-grid">
              <span>Product<strong>{prodName[detail.product_id] || '—'}</strong></span>
              <span>Status<Badge value={detail.status} /></span>
              <span>Planned<strong>{num(detail.planned_quantity)}</strong></span>
              <span>Stock at planning<strong>{num(detail.finished_stock_at_planning)}</strong></span>
              <span>Net to bake<strong>{num(detail.net_quantity)}</strong></span>
              <span>Actual<strong>{detail.actual_quantity ?? '—'}</strong></span>
              <span>Scheduled<strong>{fmtDate(detail.scheduled_date)}</strong></span>
              <span>Deadline<strong>{fmtDateTime(detail.deadline_at)}</strong></span>
              <span>For order<strong>{detail.order_id ? orderName[detail.order_id] || 'Order' : 'General stock'}</strong></span>
            </div>
            {detail.notes && <p className="muted">Notes: {detail.notes}</p>}
            <h3>Ingredients</h3>
            {detailLines.length === 0 ? <p className="muted">No ingredient lines (no recipe was selected).</p> : (
              <ul className="mini-list">
                {detailLines.map((l) => (
                  <li key={l.id}>
                    <div><strong>{ingById[l.ingredient_id]?.name || 'Ingredient'}</strong>
                      <span>Required {num(l.required_quantity, 3)} {ingById[l.ingredient_id]?.unit || ''}
                        {l.actual_quantity !== null && l.actual_quantity !== undefined ? ` · Used ${num(l.actual_quantity, 3)}` : ''}
                        {' '}· Available now {num(availableRaw(l.ingredient_id), 3)}</span></div>
                    <strong>{inr(l.total_cost)}</strong>
                  </li>
                ))}
              </ul>
            )}
            {availability !== null && (
              <div className="sub-form">
                <h3>Availability check (from database)</h3>
                {Array.isArray(availability) ? (
                  availability.length === 0 ? <p className="muted">No shortages reported.</p> : (
                    <ul className="mini-list">
                      {availability.map((row, i) => (
                        <li key={i}><span>{Object.entries(row).map(([k, v]) => `${titleCase(k)}: ${v}`).join(' · ')}</span></li>
                      ))}
                    </ul>
                  )
                ) : <pre className="pre-wrap">{JSON.stringify(availability, null, 2)}</pre>}
              </div>
            )}
            {canWrite && (
              <div className="form-actions form-actions-wrap">
                <button className="btn btn-secondary" disabled={busy === 'availability'} onClick={() => checkAvailability(detail)}>
                  {busy === 'availability' ? 'Checking…' : 'Check availability'}
                </button>
                {['draft', 'planned'].includes(detail.status) && (
                  <button className="btn btn-primary" disabled={busy === 'approve'}
                    onClick={() => act('approve', () => callRpc('approve_production', { p_production_id: detail.id }), 'Production approved.')}>
                    Approve
                  </button>
                )}
                {detail.status === 'approved' && (
                  <button className="btn btn-primary" disabled={busy === 'start'}
                    onClick={() => act('start', () => updateRow('production_orders', detail.id, { status: 'in_progress' }), 'Production started.')}>
                    Start production
                  </button>
                )}
                {['approved', 'in_progress'].includes(detail.status) && (
                  <button className="btn btn-primary" onClick={() => openComplete(detail)}>Complete production</button>
                )}
                {!['completed', 'cancelled'].includes(detail.status) && (
                  <button className="btn btn-danger-outline" onClick={() => setConfirm(detail)}>Cancel</button>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal open={completeForm !== null} wide title="Complete production" onClose={() => setCompleteForm(null)}>
        {completeForm && (
          <div className="form-grid">
            <p className="field-full muted">Confirm what was actually baked and used. Ingredients are deducted from raw stock and the finished goods are added to finished inventory.</p>
            <Field label="Actual quantity produced" required>
              <input type="number" min="0" step="0.01" value={completeForm.actual_quantity}
                onChange={(e) => setCompleteForm({ ...completeForm, actual_quantity: e.target.value })} />
            </Field>
            <div className="field-full">
              <h3>Actual ingredient usage</h3>
              {completeForm.usage.length === 0 ? <p className="muted">No ingredient lines on this production order.</p> :
                completeForm.usage.map((u, idx) => (
                  <div className="line-row line-row-usage" key={u.ingredient_id}>
                    <span>{u.name}<small className="cell-sub">Planned {num(u.required_quantity, 3)}</small></span>
                    <input type="number" min="0" step="0.001" aria-label={`Actual usage of ${u.name}`} value={u.actual_quantity}
                      onChange={(e) => setCompleteForm({
                        ...completeForm,
                        usage: completeForm.usage.map((x, j) => (j === idx ? { ...x, actual_quantity: e.target.value } : x)),
                      })} />
                  </div>
                ))}
            </div>
            <div className="form-actions field-full">
              <button className="btn btn-secondary" onClick={() => setCompleteForm(null)} disabled={busy === 'complete'}>Cancel</button>
              <button className="btn btn-primary" onClick={submitComplete} disabled={busy === 'complete'}>
                {busy === 'complete' ? 'Completing…' : 'Complete production'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog open={confirm !== null} danger busy={busy === 'cancel'} confirmLabel="Cancel production"
        title="Cancel this production order?"
        message="Stock will not be changed. This cannot be undone."
        onConfirm={() => act('cancel', () => updateRow('production_orders', confirm.id, { status: 'cancelled' }), 'Production cancelled.').then(() => setConfirm(null))}
        onClose={() => setConfirm(null)} />
    </div>
  )
}
