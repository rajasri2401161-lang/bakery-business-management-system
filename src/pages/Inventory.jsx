import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, SlidersHorizontal, Trash2 } from 'lucide-react'
import { callRpc, fetchRows, fetchRowsSafe, insertRow } from '../services/db'
import { useAuth } from '../context/AuthContext'
import { daysUntil, fmtDate, fmtDateTime, genNumber, inr, num, titleCase, todayISO } from '../utils/format'
import { toast, toastError } from '../utils/toast'
import { Badge, DataTable, EmptyState, ErrorState, Field, Loading, Modal, PageHeader } from '../components/ui'
import CrudPage from '../components/CrudPage'

export function expiryBadge(expiry) {
  const d = daysUntil(expiry)
  if (d === null) return <span className="muted">No expiry</span>
  if (d < 0) return <Badge value={`expired ${Math.abs(d)}d ago`} tone="red" />
  if (d === 0) return <Badge value="expires today" tone="red" />
  if (d <= 3) return <Badge value={`${d}d left`} tone="red" />
  if (d <= 7) return <Badge value={`${d}d left`} tone="amber" />
  return <Badge value={`${d}d left`} tone="green" />
}

function useInventoryData() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    setError('')
    try {
      const [ingredients, products, suppliers, rawBatches, finishedBatches, transactions] = await Promise.all([
        fetchRows('ingredients', { order: 'name', ascending: true }),
        fetchRows('products', { order: 'name', ascending: true }),
        fetchRowsSafe('suppliers', { order: 'name', ascending: true }),
        fetchRows('raw_inventory_batches', { order: 'expiry_date', ascending: true }),
        fetchRows('finished_inventory_batches', { order: 'expiry_date', ascending: true }),
        fetchRowsSafe('inventory_transactions', { order: 'created_at', ascending: false }),
      ])
      setData({ ingredients, products, suppliers, rawBatches, finishedBatches, transactions })
    } catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { load() }, [load])
  return { data, error, load }
}

function AdjustStockModal({ target, onClose, onDone }) {
  const [change, setChange] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  if (!target) return null
  const submit = async (e) => {
    e.preventDefault()
    const qty = Number(change)
    if (!qty) { toastError('Enter a quantity change, e.g. 5 to add or -2 to remove.'); return }
    if (!reason.trim()) { toastError('Please give a reason for the adjustment.'); return }
    setBusy(true)
    try {
      if (target.kind === 'raw') await callRpc('adjust_raw_stock', { p_ingredient_id: target.id, p_quantity_change: qty, p_reason: reason.trim() })
      else await callRpc('adjust_finished_stock', { p_product_id: target.id, p_quantity_change: qty, p_reason: reason.trim() })
      toast(`Stock adjusted for ${target.name}.`)
      onDone()
    } catch (err) { toastError(err.message) }
    finally { setBusy(false) }
  }
  return (
    <Modal open title={`Adjust stock — ${target.name}`} onClose={onClose}>
      <form onSubmit={submit} className="form-grid">
        <p className="field-full muted">Current stock: <strong>{num(target.stock)} {target.unit || ''}</strong>. Use a positive number to add stock, negative to remove (for example -2 for damage found during counting).</p>
        <Field label="Quantity change" required>
          <input type="number" step="0.01" value={change} onChange={(e) => setChange(e.target.value)} placeholder="e.g. 5 or -2" />
        </Field>
        <Field label="Reason" required>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Stock count correction" />
        </Field>
        <div className="form-actions field-full">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Adjusting…' : 'Adjust stock'}</button>
        </div>
      </form>
    </Modal>
  )
}

function TransactionsTable({ transactions, nameOf }) {
  return (
    <DataTable rows={transactions} searchPlaceholder="Search transactions…"
      searchText={(t) => `${t.transaction_type} ${nameOf(t)} ${t.notes || ''} ${t.reference_type || ''}`}
      emptyTitle="No stock movements yet" emptyMessage="Purchases, production, sales, waste and adjustments will appear here."
      columns={[
        { key: 'created_at', label: 'When', render: (t) => fmtDateTime(t.created_at) },
        { key: 'item', label: 'Item', render: (t) => nameOf(t) },
        { key: 'transaction_type', label: 'Type', render: (t) => <Badge value={t.transaction_type} /> },
        { key: 'quantity_change', label: 'Change', align: 'right', render: (t) => (
          <strong className={Number(t.quantity_change) < 0 ? 'text-danger' : 'text-success'}>
            {Number(t.quantity_change) > 0 ? '+' : ''}{num(t.quantity_change)}
          </strong>) },
        { key: 'balance_after', label: 'Balance after', align: 'right', render: (t) => num(t.balance_after) },
        { key: 'reference_type', label: 'Reference', render: (t) => t.reference_type ? titleCase(t.reference_type) : '—' },
        { key: 'notes', label: 'Notes', render: (t) => t.notes || '—' },
      ]} />
  )
}

export function RawInventoryPage() {
  const { canWrite } = useAuth()
  const { data, error, load } = useInventoryData()
  const [tab, setTab] = useState('stock')
  const [batchForm, setBatchForm] = useState(null)
  const [savingBatch, setSavingBatch] = useState(false)
  const [adjustTarget, setAdjustTarget] = useState(null)

  const stockByIngredient = useMemo(() => {
    const map = {}
    ;(data?.rawBatches || []).forEach((b) => { map[b.ingredient_id] = (map[b.ingredient_id] || 0) + (Number(b.quantity) || 0) })
    return map
  }, [data])

  if (error) return <><PageHeader title="Raw Inventory" /><ErrorState message={error} onRetry={load} /></>
  if (!data) return <><PageHeader title="Raw Inventory" /><Loading /></>

  const ingName = Object.fromEntries(data.ingredients.map((i) => [i.id, i.name]))
  const supName = Object.fromEntries(data.suppliers.map((s) => [s.id, s.name]))

  const saveBatch = async (e) => {
    e.preventDefault()
    if (!batchForm.ingredient_id) { toastError('Select an ingredient.'); return }
    if (!(Number(batchForm.quantity) > 0)) { toastError('Quantity must be above 0.'); return }
    setSavingBatch(true)
    try {
      await insertRow('raw_inventory_batches', {
        ingredient_id: batchForm.ingredient_id,
        batch_number: batchForm.batch_number.trim() || genNumber('RAW'),
        quantity: Number(batchForm.quantity),
        unit_cost: Number(batchForm.unit_cost) || 0,
        received_date: batchForm.received_date || todayISO(),
        expiry_date: batchForm.expiry_date || null,
        supplier_id: batchForm.supplier_id || null,
        notes: batchForm.notes.trim() || null,
      })
      toast('Stock-in batch added.')
      setBatchForm(null); load()
    } catch (err) { toastError(err.message) }
    finally { setSavingBatch(false) }
  }

  return (
    <div>
      <PageHeader title="Raw Inventory" subtitle="Ingredients on hand, batches with expiry dates, and every stock movement."
        actions={canWrite && tab === 'batches' && (
          <button className="btn btn-primary" onClick={() => setBatchForm({ ingredient_id: '', batch_number: '', quantity: '', unit_cost: '', received_date: todayISO(), expiry_date: '', supplier_id: '', notes: '' })}>
            <Plus size={17} /> Stock in (add batch)
          </button>)} />
      <div className="tabs">
        {[['stock', 'Stock levels'], ['ingredients', 'Ingredients'], ['batches', 'Batches'], ['transactions', 'Transactions']].map(([k, label]) => (
          <button key={k} className={tab === k ? 'tab-active' : ''} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      {tab === 'stock' && (
        <DataTable rows={data.ingredients} searchPlaceholder="Search ingredients…"
          searchText={(i) => `${i.name} ${i.sku || ''} ${i.storage_location || ''}`}
          emptyTitle="No ingredients yet" emptyMessage="Add ingredients in the Ingredients tab, then stock them in as batches."
          columns={[
            { key: 'name', label: 'Ingredient', render: (i) => <span><strong>{i.name}</strong>{i.sku && <small className="cell-sub">SKU {i.sku}</small>}</span> },
            { key: 'stock', label: 'In stock', align: 'right', render: (i) => {
              const stock = stockByIngredient[i.id] || 0
              const low = stock <= (Number(i.min_stock_level) || 0)
              return <strong className={low ? 'text-danger' : ''}>{num(stock)} {i.unit || ''}{low ? ' · LOW' : ''}</strong>
            } },
            { key: 'min_stock_level', label: 'Minimum', align: 'right', render: (i) => `${num(i.min_stock_level)} ${i.unit || ''}` },
            { key: 'default_unit_cost', label: 'Default cost', align: 'right', render: (i) => `${inr(i.default_unit_cost)} / ${i.unit || 'unit'}` },
            { key: 'storage_location', label: 'Stored at', render: (i) => i.storage_location || '—' },
            { key: 'supplier', label: 'Preferred supplier', render: (i) => supName[i.preferred_supplier_id] || '—' },
            { key: 'actions', label: 'Actions', align: 'right', render: (i) => canWrite && (
              <button className="btn btn-secondary btn-sm" onClick={() => setAdjustTarget({ kind: 'raw', id: i.id, name: i.name, unit: i.unit, stock: stockByIngredient[i.id] || 0 })}>
                <SlidersHorizontal size={14} /> Adjust
              </button>) },
          ]} />
      )}

      {tab === 'ingredients' && (
        <CrudPage header={false} title="Ingredients" table="ingredients" orderBy="name" ascending
          searchPlaceholder="Search ingredients…"
          onSaved={load}
          columns={[
            { key: 'name', label: 'Ingredient', render: (r) => <strong>{r.name}</strong> },
            { key: 'sku', label: 'SKU', render: (r) => r.sku || '—' },
            { key: 'unit', label: 'Unit' },
            { key: 'min_stock_level', label: 'Min level', align: 'right' },
            { key: 'default_unit_cost', label: 'Default cost', align: 'right', render: (r) => inr(r.default_unit_cost) },
            { key: 'storage_location', label: 'Storage', render: (r) => r.storage_location || '—' },
            { key: 'is_active', label: 'Status', render: (r) => <Badge value={r.is_active === false ? 'inactive' : 'active'} /> },
          ]}
          fields={[
            { name: 'name', label: 'Ingredient name', required: true, placeholder: 'e.g. Refined flour (maida)' },
            { name: 'sku', label: 'SKU', placeholder: 'e.g. ING-FLOUR' },
            { name: 'unit', label: 'Unit', required: true, placeholder: 'kg / litre / piece', defaultValue: 'kg' },
            { name: 'min_stock_level', label: 'Minimum stock level', type: 'number', step: '0.01', defaultValue: 0 },
            { name: 'default_unit_cost', label: 'Default cost per unit (₹)', type: 'number', step: '0.01', defaultValue: 0 },
            { name: 'preferred_supplier_id', label: 'Preferred supplier', type: 'select', placeholder: 'Select supplier',
              options: data.suppliers.map((s) => ({ value: s.id, label: s.name })) },
            { name: 'storage_location', label: 'Storage location', placeholder: 'Dry store / fridge / freezer' },
            { name: 'is_active', label: 'Status', type: 'checkbox', checkboxLabel: 'Active ingredient', defaultValue: true },
          ]}
          searchText={(r) => `${r.name} ${r.sku || ''}`} />
      )}

      {tab === 'batches' && (
        <DataTable rows={data.rawBatches} searchPlaceholder="Search batch or ingredient…"
          searchText={(b) => `${b.batch_number || ''} ${ingName[b.ingredient_id] || ''}`}
          emptyTitle="No batches yet" emptyMessage="Use “Stock in” to add a batch, or receive a purchase."
          columns={[
            { key: 'batch_number', label: 'Batch', render: (b) => <strong>{b.batch_number || '—'}</strong> },
            { key: 'ingredient', label: 'Ingredient', render: (b) => ingName[b.ingredient_id] || '—' },
            { key: 'quantity', label: 'Quantity left', align: 'right', render: (b) => num(b.quantity) },
            { key: 'unit_cost', label: 'Unit cost', align: 'right', render: (b) => inr(b.unit_cost) },
            { key: 'value', label: 'Value', align: 'right', render: (b) => inr((Number(b.quantity) || 0) * (Number(b.unit_cost) || 0)) },
            { key: 'received_date', label: 'Received', render: (b) => fmtDate(b.received_date) },
            { key: 'expiry_date', label: 'Expiry', render: (b) => <span>{fmtDate(b.expiry_date)} {expiryBadge(b.expiry_date)}</span> },
            { key: 'supplier', label: 'Supplier', render: (b) => supName[b.supplier_id] || '—' },
          ]} />
      )}

      {tab === 'transactions' && (
        <TransactionsTable transactions={data.transactions.filter((t) => t.item_type === 'raw' || t.ingredient_id)}
          nameOf={(t) => ingName[t.ingredient_id] || 'Ingredient'} />
      )}

      <Modal open={batchForm !== null} title="Stock in — new raw batch" onClose={() => !savingBatch && setBatchForm(null)}>
        {batchForm && (
          <form onSubmit={saveBatch} className="form-grid">
            <Field label="Ingredient" required>
              <select value={batchForm.ingredient_id} onChange={(e) => {
                const ing = data.ingredients.find((i) => i.id === e.target.value)
                setBatchForm({ ...batchForm, ingredient_id: e.target.value, unit_cost: ing?.default_unit_cost ?? batchForm.unit_cost, supplier_id: ing?.preferred_supplier_id || batchForm.supplier_id })
              }}>
                <option value="">Select ingredient…</option>
                {data.ingredients.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
              </select>
            </Field>
            <Field label="Batch number" hint="Leave blank to auto-generate.">
              <input value={batchForm.batch_number} onChange={(e) => setBatchForm({ ...batchForm, batch_number: e.target.value })} />
            </Field>
            <Field label="Quantity" required><input type="number" min="0" step="0.01" value={batchForm.quantity} onChange={(e) => setBatchForm({ ...batchForm, quantity: e.target.value })} /></Field>
            <Field label="Unit cost (₹)"><input type="number" min="0" step="0.01" value={batchForm.unit_cost} onChange={(e) => setBatchForm({ ...batchForm, unit_cost: e.target.value })} /></Field>
            <Field label="Received date"><input type="date" value={batchForm.received_date} onChange={(e) => setBatchForm({ ...batchForm, received_date: e.target.value })} /></Field>
            <Field label="Expiry date"><input type="date" value={batchForm.expiry_date} onChange={(e) => setBatchForm({ ...batchForm, expiry_date: e.target.value })} /></Field>
            <Field label="Supplier">
              <select value={batchForm.supplier_id} onChange={(e) => setBatchForm({ ...batchForm, supplier_id: e.target.value })}>
                <option value="">Select supplier…</option>
                {data.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Notes"><input value={batchForm.notes} onChange={(e) => setBatchForm({ ...batchForm, notes: e.target.value })} /></Field>
            <div className="form-actions field-full">
              <button type="button" className="btn btn-secondary" onClick={() => setBatchForm(null)} disabled={savingBatch}>Cancel</button>
              <button className="btn btn-primary" disabled={savingBatch}>{savingBatch ? 'Saving…' : 'Add batch'}</button>
            </div>
          </form>
        )}
      </Modal>
      <AdjustStockModal target={adjustTarget} onClose={() => setAdjustTarget(null)}
        onDone={() => { setAdjustTarget(null); load() }} />
    </div>
  )
}

export function FinishedInventoryPage() {
  const { canWrite } = useAuth()
  const { data, error, load } = useInventoryData()
  const [tab, setTab] = useState('stock')
  const [batchForm, setBatchForm] = useState(null)
  const [savingBatch, setSavingBatch] = useState(false)
  const [adjustTarget, setAdjustTarget] = useState(null)

  const stockByProduct = useMemo(() => {
    const map = {}
    ;(data?.finishedBatches || []).forEach((b) => { map[b.product_id] = (map[b.product_id] || 0) + (Number(b.quantity) || 0) })
    return map
  }, [data])

  if (error) return <><PageHeader title="Finished Inventory" /><ErrorState message={error} onRetry={load} /></>
  if (!data) return <><PageHeader title="Finished Inventory" /><Loading /></>

  const prodName = Object.fromEntries(data.products.map((p) => [p.id, p.name]))

  const saveBatch = async (e) => {
    e.preventDefault()
    if (!batchForm.product_id) { toastError('Select a product.'); return }
    if (!(Number(batchForm.quantity) > 0)) { toastError('Quantity must be above 0.'); return }
    setSavingBatch(true)
    try {
      await insertRow('finished_inventory_batches', {
        product_id: batchForm.product_id,
        batch_number: batchForm.batch_number.trim() || genNumber('FIN'),
        quantity: Number(batchForm.quantity),
        unit_cost: Number(batchForm.unit_cost) || 0,
        production_date: batchForm.production_date || todayISO(),
        expiry_date: batchForm.expiry_date || null,
        notes: batchForm.notes.trim() || null,
      })
      toast('Finished batch added.')
      setBatchForm(null); load()
    } catch (err) { toastError(err.message) }
    finally { setSavingBatch(false) }
  }

  return (
    <div>
      <PageHeader title="Finished Inventory" subtitle="Baked goods ready to sell, by batch and expiry. Production completion adds batches here automatically."
        actions={canWrite && tab === 'batches' && (
          <button className="btn btn-primary" onClick={() => setBatchForm({ product_id: '', batch_number: '', quantity: '', unit_cost: '', production_date: todayISO(), expiry_date: '', notes: '' })}>
            <Plus size={17} /> Add finished batch
          </button>)} />
      <div className="tabs">
        {[['stock', 'Stock levels'], ['batches', 'Batches'], ['transactions', 'Transactions']].map(([k, label]) => (
          <button key={k} className={tab === k ? 'tab-active' : ''} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      {tab === 'stock' && (
        <DataTable rows={data.products} searchPlaceholder="Search products…"
          searchText={(p) => `${p.name} ${p.sku || ''}`}
          emptyTitle="No products yet" emptyMessage="Add products in the catalogue first."
          columns={[
            { key: 'name', label: 'Product', render: (p) => <span><strong>{p.name}</strong>{p.sku && <small className="cell-sub">SKU {p.sku}</small>}</span> },
            { key: 'stock', label: 'In stock', align: 'right', render: (p) => {
              const stock = stockByProduct[p.id] || 0
              const low = (Number(p.min_stock_level) || 0) > 0 && stock <= Number(p.min_stock_level)
              return <strong className={low ? 'text-danger' : ''}>{num(stock)} {p.unit || ''}{low ? ' · LOW' : ''}</strong>
            } },
            { key: 'min_stock_level', label: 'Minimum', align: 'right', render: (p) => num(p.min_stock_level) },
            { key: 'selling_price', label: 'Selling price', align: 'right', render: (p) => inr(p.selling_price) },
            { key: 'actions', label: 'Actions', align: 'right', render: (p) => canWrite && (
              <button className="btn btn-secondary btn-sm" onClick={() => setAdjustTarget({ kind: 'finished', id: p.id, name: p.name, unit: p.unit, stock: stockByProduct[p.id] || 0 })}>
                <SlidersHorizontal size={14} /> Adjust
              </button>) },
          ]} />
      )}

      {tab === 'batches' && (
        <DataTable rows={data.finishedBatches} searchPlaceholder="Search batch or product…"
          searchText={(b) => `${b.batch_number || ''} ${prodName[b.product_id] || ''}`}
          emptyTitle="No finished batches yet" emptyMessage="Complete a production order, or add a batch manually."
          columns={[
            { key: 'batch_number', label: 'Batch', render: (b) => <strong>{b.batch_number || '—'}</strong> },
            { key: 'product', label: 'Product', render: (b) => prodName[b.product_id] || '—' },
            { key: 'quantity', label: 'Quantity left', align: 'right', render: (b) => num(b.quantity) },
            { key: 'unit_cost', label: 'Unit cost', align: 'right', render: (b) => inr(b.unit_cost) },
            { key: 'value', label: 'Value', align: 'right', render: (b) => inr((Number(b.quantity) || 0) * (Number(b.unit_cost) || 0)) },
            { key: 'production_date', label: 'Produced', render: (b) => fmtDate(b.production_date) },
            { key: 'expiry_date', label: 'Expiry', render: (b) => <span>{fmtDate(b.expiry_date)} {expiryBadge(b.expiry_date)}</span> },
          ]} />
      )}

      {tab === 'transactions' && (
        <TransactionsTable transactions={data.transactions.filter((t) => t.item_type === 'finished' || t.product_id)}
          nameOf={(t) => prodName[t.product_id] || 'Product'} />
      )}

      <Modal open={batchForm !== null} title="Add finished batch" onClose={() => !savingBatch && setBatchForm(null)}>
        {batchForm && (
          <form onSubmit={saveBatch} className="form-grid">
            <Field label="Product" required>
              <select value={batchForm.product_id} onChange={(e) => {
                const p = data.products.find((x) => x.id === e.target.value)
                setBatchForm({ ...batchForm, product_id: e.target.value, unit_cost: p?.cost_price ?? batchForm.unit_cost })
              }}>
                <option value="">Select product…</option>
                {data.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Batch number" hint="Leave blank to auto-generate.">
              <input value={batchForm.batch_number} onChange={(e) => setBatchForm({ ...batchForm, batch_number: e.target.value })} />
            </Field>
            <Field label="Quantity" required><input type="number" min="0" step="0.01" value={batchForm.quantity} onChange={(e) => setBatchForm({ ...batchForm, quantity: e.target.value })} /></Field>
            <Field label="Unit cost (₹)"><input type="number" min="0" step="0.01" value={batchForm.unit_cost} onChange={(e) => setBatchForm({ ...batchForm, unit_cost: e.target.value })} /></Field>
            <Field label="Production date"><input type="date" value={batchForm.production_date} onChange={(e) => setBatchForm({ ...batchForm, production_date: e.target.value })} /></Field>
            <Field label="Expiry date"><input type="date" value={batchForm.expiry_date} onChange={(e) => setBatchForm({ ...batchForm, expiry_date: e.target.value })} /></Field>
            <Field label="Notes" full><input value={batchForm.notes} onChange={(e) => setBatchForm({ ...batchForm, notes: e.target.value })} /></Field>
            <div className="form-actions field-full">
              <button type="button" className="btn btn-secondary" onClick={() => setBatchForm(null)} disabled={savingBatch}>Cancel</button>
              <button className="btn btn-primary" disabled={savingBatch}>{savingBatch ? 'Saving…' : 'Add batch'}</button>
            </div>
          </form>
        )}
      </Modal>
      <AdjustStockModal target={adjustTarget} onClose={() => setAdjustTarget(null)}
        onDone={() => { setAdjustTarget(null); load() }} />
    </div>
  )
}

export function ExpiryPage() {
  const { canWrite } = useAuth()
  const { data, error, load } = useInventoryData()
  const [filter, setFilter] = useState('all')
  const [wasteTarget, setWasteTarget] = useState(null)
  const [wasteQty, setWasteQty] = useState('')
  const [wasteReason, setWasteReason] = useState('Expired')
  const [busy, setBusy] = useState(false)

  const rows = useMemo(() => {
    if (!data) return []
    const ingName = Object.fromEntries(data.ingredients.map((i) => [i.id, i.name]))
    const prodName = Object.fromEntries(data.products.map((p) => [p.id, p.name]))
    const all = [
      ...data.rawBatches.map((b) => ({ ...b, kind: 'raw', itemId: b.ingredient_id, name: ingName[b.ingredient_id] || 'Ingredient' })),
      ...data.finishedBatches.map((b) => ({ ...b, kind: 'finished', itemId: b.product_id, name: prodName[b.product_id] || 'Product' })),
    ].filter((b) => (Number(b.quantity) || 0) > 0 && b.expiry_date)
      .sort((a, b) => String(a.expiry_date).localeCompare(String(b.expiry_date)))
    if (filter === 'all') return all
    if (filter === 'expired') return all.filter((b) => daysUntil(b.expiry_date) < 0)
    return all.filter((b) => { const d = daysUntil(b.expiry_date); return d >= 0 && d <= Number(filter) })
  }, [data, filter])

  if (error) return <><PageHeader title="Expiry Alerts" /><ErrorState message={error} onRetry={load} /></>
  if (!data) return <><PageHeader title="Expiry Alerts" /><Loading /></>

  const recordWaste = async () => {
    const qty = Number(wasteQty)
    if (!(qty > 0)) { toastError('Enter a quantity above 0.'); return }
    if (qty > Number(wasteTarget.quantity)) { toastError(`Only ${num(wasteTarget.quantity)} left in this batch.`); return }
    setBusy(true)
    try {
      await callRpc('record_waste', {
        p_item_type: wasteTarget.kind,
        p_ingredient_id: wasteTarget.kind === 'raw' ? wasteTarget.itemId : null,
        p_product_id: wasteTarget.kind === 'finished' ? wasteTarget.itemId : null,
        p_quantity: qty, p_reason: wasteReason.trim() || 'Expired', p_waste_date: todayISO(),
      })
      toast('Waste recorded and stock deducted.')
      setWasteTarget(null); load()
    } catch (e) { toastError(e.message) }
    finally { setBusy(false) }
  }

  return (
    <div>
      <PageHeader title="Expiry Alerts" subtitle="Batches closest to expiry first. Record waste straight from here when something has to go." />
      <div className="tabs">
        {[['all', 'All batches'], ['expired', 'Expired'], ['3', 'Within 3 days'], ['7', 'Within 7 days'], ['30', 'Within 30 days']].map(([k, label]) => (
          <button key={k} className={filter === k ? 'tab-active' : ''} onClick={() => setFilter(k)}>{label}</button>
        ))}
      </div>
      {rows.length === 0
        ? <div className="card"><EmptyState title="Nothing expiring here" message="No batches match this filter. Batches without an expiry date are not shown." /></div>
        : (
          <DataTable rows={rows} rowKey={(b) => `${b.kind}-${b.id}`} searchPlaceholder="Search item or batch…"
            searchText={(b) => `${b.name} ${b.batch_number || ''}`}
            columns={[
              { key: 'name', label: 'Item', render: (b) => <span><strong>{b.name}</strong><small className="cell-sub">{b.kind === 'raw' ? 'Raw ingredient' : 'Finished product'} · Batch {b.batch_number || '—'}</small></span> },
              { key: 'quantity', label: 'Quantity left', align: 'right', render: (b) => num(b.quantity) },
              { key: 'value', label: 'Value at cost', align: 'right', render: (b) => inr((Number(b.quantity) || 0) * (Number(b.unit_cost) || 0)) },
              { key: 'expiry_date', label: 'Expiry', render: (b) => <span>{fmtDate(b.expiry_date)} {expiryBadge(b.expiry_date)}</span> },
              { key: 'actions', label: 'Actions', align: 'right', render: (b) => canWrite && (
                <button className="btn btn-secondary btn-sm" onClick={() => { setWasteTarget(b); setWasteQty(b.quantity); setWasteReason(daysUntil(b.expiry_date) < 0 ? 'Expired' : 'Near expiry') }}>
                  <Trash2 size={14} /> Record waste
                </button>) },
            ]} />
        )}
      <p className="muted page-footnote">Tip: use stock closest to expiry first (FIFO). See all waste on the <Link to="/waste">Waste page</Link>.</p>

      <Modal open={wasteTarget !== null} title={wasteTarget ? `Record waste — ${wasteTarget.name}` : ''} onClose={() => setWasteTarget(null)}>
        {wasteTarget && (
          <div className="form-grid">
            <p className="field-full muted">Batch {wasteTarget.batch_number || '—'} has {num(wasteTarget.quantity)} left, expiring {fmtDate(wasteTarget.expiry_date)}. This deducts stock and records the loss.</p>
            <Field label="Quantity to waste" required>
              <input type="number" min="0" step="0.01" value={wasteQty} onChange={(e) => setWasteQty(e.target.value)} />
            </Field>
            <Field label="Reason" required>
              <input value={wasteReason} onChange={(e) => setWasteReason(e.target.value)} />
            </Field>
            <div className="form-actions field-full">
              <button className="btn btn-secondary" onClick={() => setWasteTarget(null)} disabled={busy}>Cancel</button>
              <button className="btn btn-danger" onClick={recordWaste} disabled={busy}>{busy ? 'Recording…' : 'Record waste'}</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
