import { useCallback, useEffect, useMemo, useState } from 'react'
import { Eye, Plus, Trash2 } from 'lucide-react'
import { callRpc, fetchRows, fetchRowsSafe, insertRow, insertRows, updateRow } from '../services/db'
import { useAuth } from '../context/AuthContext'
import { fmtDate, fmtTime, genNumber, inr, num, titleCase, todayISO } from '../utils/format'
import { toast, toastError } from '../utils/toast'
import { Badge, ConfirmDialog, DataTable, ErrorState, Field, Loading, Modal, PageHeader, StatCard } from '../components/ui'
import { HandCoins } from 'lucide-react'

const PAYMENT_METHODS = ['cash', 'upi', 'card', 'bank_transfer', 'other']
const blankPurchaseItem = () => ({ ingredient_id: '', quantity: '', unit_cost: '', expiry_date: '', batch_number: '' })

export function PurchasesPage() {
  const { canWrite } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState(null)
  const [items, setItems] = useState([blankPurchaseItem()])
  const [saving, setSaving] = useState(false)
  const [detail, setDetail] = useState(null)
  const [detailItems, setDetailItems] = useState([])
  const [confirm, setConfirm] = useState(null) // {type:'receive'|'cancel', purchase}
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const [purchases, suppliers, ingredients] = await Promise.all([
        fetchRows('purchases', { order: 'order_date', ascending: false }),
        fetchRows('suppliers', { order: 'name', ascending: true }),
        fetchRows('ingredients', { order: 'name', ascending: true }),
      ])
      setData({ purchases, suppliers, ingredients })
    } catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { load() }, [load])

  const supName = useMemo(() => Object.fromEntries((data?.suppliers || []).map((s) => [s.id, s.name])), [data])
  const ingById = useMemo(() => Object.fromEntries((data?.ingredients || []).map((i) => [i.id, i])), [data])
  const totals = useMemo(() => {
    const subtotal = items.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unit_cost) || 0), 0)
    const total = Math.max(0, subtotal + (Number(form?.tax_amount) || 0) - (Number(form?.discount_amount) || 0))
    return { subtotal, total }
  }, [items, form])

  if (error) return <><PageHeader title="Purchases" /><ErrorState message={error} onRetry={load} /></>
  if (!data) return <><PageHeader title="Purchases" /><Loading /></>

  const openCreate = () => {
    setForm({ supplier_id: '', status: 'draft', order_date: todayISO(), expected_date: '', tax_amount: 0, discount_amount: 0, notes: '' })
    setItems([blankPurchaseItem()])
    setFormOpen(true)
  }

  const save = async (e) => {
    e.preventDefault()
    if (saving) return
    if (!form.supplier_id) { toastError('Select a supplier.'); return }
    const valid = items.filter((i) => i.ingredient_id && Number(i.quantity) > 0)
    if (!valid.length) { toastError('Add at least one ingredient with quantity above 0.'); return }
    setSaving(true)
    try {
      const purchase = await insertRow('purchases', {
        purchase_number: genNumber('PUR'), supplier_id: form.supplier_id, status: form.status,
        order_date: form.order_date || todayISO(), expected_date: form.expected_date || null,
        subtotal: totals.subtotal, tax_amount: Number(form.tax_amount) || 0,
        discount_amount: Number(form.discount_amount) || 0, total_amount: totals.total,
        notes: form.notes.trim() || null,
      })
      await insertRows('purchase_items', valid.map((i) => ({
        purchase_id: purchase.id, ingredient_id: i.ingredient_id,
        quantity: Number(i.quantity), unit_cost: Number(i.unit_cost) || 0,
        line_total: Number(i.quantity) * (Number(i.unit_cost) || 0),
        expiry_date: i.expiry_date || null, batch_number: i.batch_number.trim() || null,
      })))
      toast(`Purchase ${purchase.purchase_number || ''} created.`)
      setFormOpen(false); load()
    } catch (err) { toastError(err.message) }
    finally { setSaving(false) }
  }

  const openDetail = async (purchase) => {
    setDetail(purchase)
    setDetailItems(await fetchRowsSafe('purchase_items', { filters: (q) => q.eq('purchase_id', purchase.id) }))
  }

  const act = async (label, fn, msg) => {
    setBusy(label)
    try { await fn(); toast(msg); setConfirm(null); setDetail(null); load() }
    catch (e) { toastError(e.message) }
    finally { setBusy('') }
  }

  const visible = data.purchases.filter((p) => !statusFilter || p.status === statusFilter)

  return (
    <div>
      <PageHeader title="Purchases" subtitle="Ingredient orders from suppliers, from draft to received into raw stock."
        actions={canWrite && <button className="btn btn-primary" onClick={openCreate}><Plus size={17} /> New purchase</button>} />
      <DataTable rows={visible} searchPlaceholder="Search purchase no. or supplier…"
        searchText={(p) => `${p.purchase_number || ''} ${supName[p.supplier_id] || ''} ${p.status}`}
        toolbar={(
          <select className="filter-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All statuses</option>
            {['draft', 'ordered', 'partially_received', 'received', 'cancelled'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
          </select>
        )}
        emptyTitle="No purchases yet" emptyMessage="Create a purchase, mark it ordered, then receive it into stock."
        columns={[
          { key: 'purchase_number', label: 'Purchase', render: (p) => <strong>{p.purchase_number || '—'}</strong> },
          { key: 'supplier', label: 'Supplier', render: (p) => supName[p.supplier_id] || '—' },
          { key: 'order_date', label: 'Ordered', render: (p) => fmtDate(p.order_date) },
          { key: 'expected_date', label: 'Expected', render: (p) => fmtDate(p.expected_date) },
          { key: 'received_date', label: 'Received', render: (p) => fmtDate(p.received_date) },
          { key: 'total_amount', label: 'Total', align: 'right', render: (p) => inr(p.total_amount) },
          { key: 'status', label: 'Status', render: (p) => <Badge value={p.status} /> },
          { key: 'actions', label: 'Actions', align: 'right', render: (p) => (
            <button className="icon-btn" title="View & act" onClick={() => openDetail(p)}><Eye size={16} /></button>) },
        ]} />

      <Modal open={formOpen} wide title="New purchase" onClose={() => !saving && setFormOpen(false)}>
        {form && (
          <form onSubmit={save} className="form-grid">
            <Field label="Supplier" required>
              <select value={form.supplier_id} onChange={(e) => setForm({ ...form, supplier_id: e.target.value })}>
                <option value="">Select supplier…</option>
                {data.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Status">
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="draft">Draft</option>
                <option value="ordered">Ordered</option>
              </select>
            </Field>
            <Field label="Order date"><input type="date" value={form.order_date} onChange={(e) => setForm({ ...form, order_date: e.target.value })} /></Field>
            <Field label="Expected date"><input type="date" value={form.expected_date} onChange={(e) => setForm({ ...form, expected_date: e.target.value })} /></Field>

            <div className="field-full">
              <div className="section-head"><h3>Items</h3>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setItems([...items, blankPurchaseItem()])}>
                  <Plus size={15} /> Add item
                </button>
              </div>
              {items.map((item, idx) => (
                <div className="line-row line-row-purchase" key={idx}>
                  <select value={item.ingredient_id} aria-label="Ingredient"
                    onChange={(e) => {
                      const ing = ingById[e.target.value]
                      setItems(items.map((i, j) => (j === idx
                        ? { ...i, ingredient_id: e.target.value, unit_cost: ing?.default_unit_cost ?? i.unit_cost } : i)))
                    }}>
                    <option value="">Select ingredient…</option>
                    {data.ingredients.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
                  </select>
                  <input type="number" min="0" step="0.01" placeholder="Qty" aria-label="Quantity" value={item.quantity}
                    onChange={(e) => setItems(items.map((i, j) => (j === idx ? { ...i, quantity: e.target.value } : i)))} />
                  <input type="number" min="0" step="0.01" placeholder="Unit cost ₹" aria-label="Unit cost" value={item.unit_cost}
                    onChange={(e) => setItems(items.map((i, j) => (j === idx ? { ...i, unit_cost: e.target.value } : i)))} />
                  <input type="date" aria-label="Expiry date" title="Expiry date" value={item.expiry_date}
                    onChange={(e) => setItems(items.map((i, j) => (j === idx ? { ...i, expiry_date: e.target.value } : i)))} />
                  <span className="line-total">{inr((Number(item.quantity) || 0) * (Number(item.unit_cost) || 0))}</span>
                  <button type="button" className="icon-btn icon-btn-danger" aria-label="Remove item" disabled={items.length === 1}
                    onClick={() => setItems(items.filter((_, j) => j !== idx))}><Trash2 size={16} /></button>
                </div>
              ))}
              <p className="field-hint">Expiry dates are carried into raw stock batches when the purchase is received.</p>
            </div>

            <Field label="Tax (₹)"><input type="number" min="0" step="0.01" value={form.tax_amount} onChange={(e) => setForm({ ...form, tax_amount: e.target.value })} /></Field>
            <Field label="Discount (₹)"><input type="number" min="0" step="0.01" value={form.discount_amount} onChange={(e) => setForm({ ...form, discount_amount: e.target.value })} /></Field>
            <div className="field totals-box">
              <span>Subtotal <strong>{inr(totals.subtotal)}</strong></span>
              <span>Total <strong>{inr(totals.total)}</strong></span>
            </div>
            <Field label="Notes"><input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
            <div className="form-actions field-full">
              <button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</button>
              <button className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Create purchase'}</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={detail !== null} wide title={detail ? `Purchase ${detail.purchase_number || ''}` : ''} onClose={() => setDetail(null)}>
        {detail && (
          <div className="detail-stack">
            <div className="detail-grid">
              <span>Supplier<strong>{supName[detail.supplier_id] || '—'}</strong></span>
              <span>Status<Badge value={detail.status} /></span>
              <span>Ordered<strong>{fmtDate(detail.order_date)}</strong></span>
              <span>Expected<strong>{fmtDate(detail.expected_date)}</strong></span>
              <span>Received<strong>{fmtDate(detail.received_date)}</strong></span>
              <span>Total<strong>{inr(detail.total_amount)}</strong></span>
            </div>
            {detail.notes && <p className="muted">Notes: {detail.notes}</p>}
            <h3>Items</h3>
            {detailItems.length === 0 ? <p className="muted">No items recorded.</p> : (
              <ul className="mini-list">
                {detailItems.map((i) => (
                  <li key={i.id}>
                    <div><strong>{ingById[i.ingredient_id]?.name || 'Ingredient'}</strong>
                      <span>{num(i.quantity)} {ingById[i.ingredient_id]?.unit || ''} × {inr(i.unit_cost)}
                        {i.received_quantity ? ` · Received ${num(i.received_quantity)}` : ''}
                        {i.expiry_date ? ` · Expires ${fmtDate(i.expiry_date)}` : ''}
                        {i.batch_number ? ` · Batch ${i.batch_number}` : ''}</span></div>
                    <strong>{inr(i.line_total)}</strong>
                  </li>
                ))}
              </ul>
            )}
            {canWrite && (
              <div className="form-actions form-actions-wrap">
                {detail.status === 'draft' && (
                  <button className="btn btn-primary" disabled={busy === 'order'}
                    onClick={() => act('order', () => updateRow('purchases', detail.id, { status: 'ordered' }), 'Purchase marked as ordered.')}>
                    Mark as ordered
                  </button>
                )}
                {['ordered', 'partially_received'].includes(detail.status) && (
                  <button className="btn btn-primary" onClick={() => setConfirm({ type: 'receive', purchase: detail })}>
                    Receive into raw stock
                  </button>
                )}
                {!['received', 'cancelled'].includes(detail.status) && (
                  <button className="btn btn-danger-outline" onClick={() => setConfirm({ type: 'cancel', purchase: detail })}>
                    Cancel purchase
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog open={confirm?.type === 'receive'} busy={busy === 'receive'} confirmLabel="Receive purchase"
        title="Receive this purchase?"
        message="All items will be added to raw inventory as batches (with their expiry dates) and the purchase will be marked received."
        onConfirm={() => act('receive', () => callRpc('receive_purchase', { p_purchase_id: confirm.purchase.id }), 'Purchase received into raw stock.')}
        onClose={() => setConfirm(null)} />
      <ConfirmDialog open={confirm?.type === 'cancel'} danger busy={busy === 'cancel'} confirmLabel="Cancel purchase"
        title="Cancel this purchase?"
        message="Only purchases that have not been received can be cancelled."
        onConfirm={() => act('cancel', () => updateRow('purchases', confirm.purchase.id, { status: 'cancelled' }), 'Purchase cancelled.')}
        onClose={() => setConfirm(null)} />
    </div>
  )
}

export function SalesPaymentsPage({ initialTab = 'sales' }) {
  const { canWrite } = useAuth()
  const [tab, setTab] = useState(initialTab)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [saleDetail, setSaleDetail] = useState(null)
  const [saleItems, setSaleItems] = useState([])
  const [payOpen, setPayOpen] = useState(false)
  const [payForm, setPayForm] = useState({ order_id: '', amount: '', payment_method: 'cash', payment_date: todayISO(), reference_number: '', notes: '' })
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setError('')
    try {
      const [sales, payments, orders, customers] = await Promise.all([
        fetchRows('sales', { order: 'sale_date', ascending: false }),
        fetchRows('payments', { order: 'payment_date', ascending: false }),
        fetchRowsSafe('orders', { order: 'required_date', ascending: true }),
        fetchRowsSafe('customers', {}),
      ])
      setData({ sales, payments, orders, customers })
    } catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { load() }, [load])

  const custName = useMemo(() => Object.fromEntries((data?.customers || []).map((c) => [c.id, c.full_name])), [data])
  const orderName = useMemo(() => Object.fromEntries((data?.orders || []).map((o) => [o.id, o.order_number || 'Order'])), [data])
  const outstanding = useMemo(() => (data?.orders || [])
    .filter((o) => Number(o.balance_due) > 0 && o.status !== 'cancelled'), [data])
  const totalOutstanding = outstanding.reduce((s, o) => s + (Number(o.balance_due) || 0), 0)

  if (error) return <><PageHeader title="Sales & Payments" /><ErrorState message={error} onRetry={load} /></>
  if (!data) return <><PageHeader title="Sales & Payments" /><Loading /></>

  const openSale = async (sale) => {
    setSaleDetail(sale)
    setSaleItems(await fetchRowsSafe('sale_items', { filters: (q) => q.eq('sale_id', sale.id) }))
  }

  const selectedOrder = data.orders.find((o) => o.id === payForm.order_id)

  const savePayment = async (e) => {
    e.preventDefault()
    if (saving) return
    if (!selectedOrder) { toastError('Select an order with a balance due.'); return }
    const amount = Number(payForm.amount)
    if (!(amount > 0)) { toastError('Enter an amount above ₹0.'); return }
    if (amount > (Number(selectedOrder.balance_due) || 0)) {
      toastError(`Amount cannot be more than the balance due (${inr(selectedOrder.balance_due)}).`); return
    }
    setSaving(true)
    try {
      await insertRow('payments', {
        order_id: selectedOrder.id, customer_id: selectedOrder.customer_id, amount,
        payment_method: payForm.payment_method, payment_date: payForm.payment_date || todayISO(),
        reference_number: payForm.reference_number.trim() || null,
        notes: payForm.notes.trim() || null, status: 'completed',
      })
      // amount_paid/balance_due/payment_status are updated by the DB trigger.
      toast('Payment recorded.')
      setPayOpen(false)
      setPayForm({ order_id: '', amount: '', payment_method: 'cash', payment_date: todayISO(), reference_number: '', notes: '' })
      load()
    } catch (err) { toastError(err.message) }
    finally { setSaving(false) }
  }

  return (
    <div>
      <PageHeader title="Sales & Payments"
        subtitle="Sales are created automatically when an order is fulfilled — that keeps stock and money in sync, so sales are read-only here. Payments can be recorded against any order with a balance."
        actions={canWrite && <button className="btn btn-primary" onClick={() => setPayOpen(true)}><Plus size={17} /> Record payment</button>} />
      <div className="tabs">
        {[['sales', 'Sales'], ['payments', 'Payments'], ['outstanding', `Outstanding (${outstanding.length})`]].map(([k, label]) => (
          <button key={k} className={tab === k ? 'tab-active' : ''} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      {tab === 'sales' && (
        <DataTable rows={data.sales} searchPlaceholder="Search sale no. or customer…"
          searchText={(s) => `${s.sale_number || ''} ${custName[s.customer_id] || ''} ${orderName[s.order_id] || ''}`}
          emptyTitle="No sales yet" emptyMessage="Fulfil an order and its sale will appear here."
          columns={[
            { key: 'sale_number', label: 'Sale', render: (s) => <strong>{s.sale_number || '—'}</strong> },
            { key: 'sale_date', label: 'Date', render: (s) => fmtDate(s.sale_date) },
            { key: 'customer', label: 'Customer', render: (s) => custName[s.customer_id] || '—' },
            { key: 'order', label: 'Order', render: (s) => (s.order_id ? orderName[s.order_id] || 'Order' : '—') },
            { key: 'total_amount', label: 'Total', align: 'right', render: (s) => inr(s.total_amount) },
            { key: 'payment_status', label: 'Payment', render: (s) => <Badge value={s.payment_status} /> },
            { key: 'status', label: 'Status', render: (s) => <Badge value={s.status} /> },
            { key: 'actions', label: 'Actions', align: 'right', render: (s) => (
              <button className="icon-btn" title="View items" onClick={() => openSale(s)}><Eye size={16} /></button>) },
          ]} />
      )}

      {tab === 'payments' && (
        <DataTable rows={data.payments} searchPlaceholder="Search customer, order or reference…"
          searchText={(p) => `${custName[p.customer_id] || ''} ${orderName[p.order_id] || ''} ${p.reference_number || ''} ${p.payment_method}`}
          emptyTitle="No payments yet" emptyMessage="Record a payment against an order to see it here."
          columns={[
            { key: 'payment_date', label: 'Date', render: (p) => fmtDate(p.payment_date) },
            { key: 'customer', label: 'Customer', render: (p) => custName[p.customer_id] || '—' },
            { key: 'order', label: 'Order', render: (p) => (p.order_id ? orderName[p.order_id] || 'Order' : '—') },
            { key: 'payment_method', label: 'Method', render: (p) => titleCase(p.payment_method) },
            { key: 'reference_number', label: 'Reference', render: (p) => p.reference_number || '—' },
            { key: 'amount', label: 'Amount', align: 'right', render: (p) => <strong>{inr(p.amount)}</strong> },
            { key: 'status', label: 'Status', render: (p) => <Badge value={p.status} /> },
          ]} />
      )}

      {tab === 'outstanding' && (
        <>
          <div className="stat-grid stat-grid-single">
            <StatCard icon={HandCoins} label="Total outstanding" value={inr(totalOutstanding)}
              hint={`${outstanding.length} order(s) with a balance`} tone="amber" />
          </div>
          <DataTable rows={outstanding} searchPlaceholder="Search order or customer…"
            searchText={(o) => `${o.order_number || ''} ${custName[o.customer_id] || ''}`}
            emptyTitle="Nothing outstanding" emptyMessage="Every order is fully paid. Nice!"
            columns={[
              { key: 'order_number', label: 'Order', render: (o) => <strong>{o.order_number || '—'}</strong> },
              { key: 'customer', label: 'Customer', render: (o) => custName[o.customer_id] || '—' },
              { key: 'required_date', label: 'Required', render: (o) => fmtDate(o.required_date) },
              { key: 'total_amount', label: 'Total', align: 'right', render: (o) => inr(o.total_amount) },
              { key: 'amount_paid', label: 'Paid', align: 'right', render: (o) => inr(o.amount_paid) },
              { key: 'balance_due', label: 'Balance due', align: 'right', render: (o) => <strong className="text-danger">{inr(o.balance_due)}</strong> },
              { key: 'actions', label: 'Actions', align: 'right', render: (o) => canWrite && (
                <button className="btn btn-secondary btn-sm" onClick={() => {
                  setPayForm({ ...payForm, order_id: o.id, amount: o.balance_due }); setPayOpen(true)
                }}>Record payment</button>) },
            ]} />
        </>
      )}

      <Modal open={saleDetail !== null} title={saleDetail ? `Sale ${saleDetail.sale_number || ''}` : ''} onClose={() => setSaleDetail(null)}>
        {saleDetail && (
          <div className="detail-stack">
            <div className="detail-grid">
              <span>Date<strong>{fmtDate(saleDetail.sale_date)}</strong></span>
              <span>Customer<strong>{custName[saleDetail.customer_id] || '—'}</strong></span>
              <span>Subtotal<strong>{inr(saleDetail.subtotal)}</strong></span>
              <span>Discount<strong>{inr(saleDetail.discount_amount)}</strong></span>
              <span>Tax<strong>{inr(saleDetail.tax_amount)}</strong></span>
              <span>Total<strong>{inr(saleDetail.total_amount)}</strong></span>
            </div>
            <h3>Items</h3>
            {saleItems.length === 0 ? <p className="muted">No items recorded for this sale.</p> : (
              <ul className="mini-list">
                {saleItems.map((i) => (
                  <li key={i.id}><div><strong>{i.product_name}</strong><span>{num(i.quantity)} × {inr(i.unit_price)}</span></div>
                    <strong>{inr(i.line_total)}</strong></li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Modal>

      <Modal open={payOpen} title="Record payment" onClose={() => !saving && setPayOpen(false)}>
        <form onSubmit={savePayment} className="form-grid">
          <Field label="Order with balance due" required full>
            <select value={payForm.order_id} onChange={(e) => {
              const order = data.orders.find((o) => o.id === e.target.value)
              setPayForm({ ...payForm, order_id: e.target.value, amount: order?.balance_due ?? '' })
            }}>
              <option value="">Select order…</option>
              {outstanding.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.order_number || 'Order'} · {custName[o.customer_id] || 'Customer'} · balance {inr(o.balance_due)}
                </option>
              ))}
            </select>
            {outstanding.length === 0 && <span className="field-hint">No orders have a balance due right now.</span>}
          </Field>
          <Field label="Amount (₹)" required hint={selectedOrder ? `Balance due: ${inr(selectedOrder.balance_due)}` : undefined}>
            <input type="number" min="0" step="0.01" value={payForm.amount}
              onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} />
          </Field>
          <Field label="Method" required>
            <select value={payForm.payment_method} onChange={(e) => setPayForm({ ...payForm, payment_method: e.target.value })}>
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{titleCase(m)}</option>)}
            </select>
          </Field>
          <Field label="Payment date"><input type="date" value={payForm.payment_date} onChange={(e) => setPayForm({ ...payForm, payment_date: e.target.value })} /></Field>
          <Field label="Reference number"><input value={payForm.reference_number} onChange={(e) => setPayForm({ ...payForm, reference_number: e.target.value })} placeholder="UPI / transaction id" /></Field>
          <Field label="Notes" full><input value={payForm.notes} onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })} /></Field>
          <div className="form-actions field-full">
            <button type="button" className="btn btn-secondary" onClick={() => setPayOpen(false)} disabled={saving}>Cancel</button>
            <button className="btn btn-primary" disabled={saving}>{saving ? 'Recording…' : 'Record payment'}</button>
          </div>
        </form>
      </Modal>
    </div>
  )
}

export function DeliveriesPage() {
  const { canWrite } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [dateFilter, setDateFilter] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(null)
  const [saving, setSaving] = useState(false)
  const [confirmComplete, setConfirmComplete] = useState(null)
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const [deliveries, orders, profiles] = await Promise.all([
        fetchRows('deliveries', { order: 'scheduled_date', ascending: true }),
        fetchRowsSafe('orders', { order: 'required_date', ascending: true }),
        fetchRowsSafe('profiles', {}),
      ])
      setData({ deliveries, orders, profiles })
    } catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { load() }, [load])

  const orderName = useMemo(() => Object.fromEntries((data?.orders || []).map((o) => [o.id, o.order_number || 'Order'])), [data])
  const profileName = useMemo(() => Object.fromEntries((data?.profiles || []).map((p) => [p.id, p.full_name || p.email])), [data])

  if (error) return <><PageHeader title="Deliveries" /><ErrorState message={error} onRetry={load} /></>
  if (!data) return <><PageHeader title="Deliveries" /><Loading /></>

  const blank = () => ({
    order_id: '', fulfilment_type: 'delivery', status: 'pending',
    scheduled_date: todayISO(), scheduled_time: '', address: '',
    contact_name: '', contact_phone: '', delivery_charge: 0, assigned_to: '', notes: '',
  })
  const openCreate = () => { setEditing(null); setForm(blank()); setFormOpen(true) }
  const openEdit = (d) => {
    setEditing(d)
    setForm({
      order_id: d.order_id || '', fulfilment_type: d.fulfilment_type || 'delivery', status: d.status,
      scheduled_date: String(d.scheduled_date || todayISO()).slice(0, 10),
      scheduled_time: d.scheduled_time ? String(d.scheduled_time).slice(0, 5) : '',
      address: d.address || '', contact_name: d.contact_name || '', contact_phone: d.contact_phone || '',
      delivery_charge: d.delivery_charge ?? 0, assigned_to: d.assigned_to || '', notes: d.notes || '',
    })
    setFormOpen(true)
  }

  const save = async (e) => {
    e.preventDefault()
    if (saving) return
    if (!form.order_id) { toastError('Select the order this delivery belongs to.'); return }
    if (form.fulfilment_type === 'delivery' && !form.address.trim()) { toastError('Delivery address is required.'); return }
    setSaving(true)
    try {
      const payload = {
        order_id: form.order_id, fulfilment_type: form.fulfilment_type, status: form.status,
        scheduled_date: form.scheduled_date || todayISO(), scheduled_time: form.scheduled_time || null,
        address: form.fulfilment_type === 'delivery' ? form.address.trim() : null,
        contact_name: form.contact_name.trim() || null, contact_phone: form.contact_phone.trim() || null,
        delivery_charge: Number(form.delivery_charge) || 0,
        assigned_to: form.assigned_to || null, notes: form.notes.trim() || null,
      }
      if (editing) await updateRow('deliveries', editing.id, payload)
      else await insertRow('deliveries', payload)
      toast(editing ? 'Delivery updated.' : 'Delivery scheduled.')
      setFormOpen(false); load()
    } catch (err) { toastError(err.message) }
    finally { setSaving(false) }
  }

  const changeStatus = async (delivery, status) => {
    setBusy(delivery.id)
    try {
      await updateRow('deliveries', delivery.id, { status })
      toast(`Marked ${titleCase(status)}.`)
      load()
    } catch (e) { toastError(e.message) }
    finally { setBusy('') }
  }

  const complete = async () => {
    setBusy('complete')
    try {
      await callRpc('complete_delivery', { p_delivery_id: confirmComplete.id })
      toast(confirmComplete.fulfilment_type === 'pickup' ? 'Pickup completed.' : 'Delivery completed.')
      setConfirmComplete(null); load()
    } catch (e) { toastError(e.message) }
    finally { setBusy('') }
  }

  const visible = data.deliveries.filter((d) =>
    (!statusFilter || d.status === statusFilter) &&
    (!dateFilter || String(d.scheduled_date).slice(0, 10) === dateFilter))

  return (
    <div>
      <PageHeader title="Deliveries" subtitle="Home deliveries and counter pickups, with who is handling each one."
        actions={canWrite && <button className="btn btn-primary" onClick={openCreate}><Plus size={17} /> Schedule delivery</button>} />
      <DataTable rows={visible} searchPlaceholder="Search order, contact or address…"
        searchText={(d) => `${orderName[d.order_id] || ''} ${d.contact_name || ''} ${d.contact_phone || ''} ${d.address || ''}`}
        toolbar={(
          <>
            <select className="filter-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All statuses</option>
              {['pending', 'scheduled', 'out_for_delivery', 'delivered', 'picked_up', 'cancelled'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
            </select>
            <input type="date" className="filter-select" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} aria-label="Scheduled date" />
          </>
        )}
        emptyTitle="No deliveries found" emptyMessage="Deliveries are also created automatically when you take an order."
        columns={[
          { key: 'order', label: 'Order', render: (d) => <strong>{orderName[d.order_id] || '—'}</strong> },
          { key: 'fulfilment_type', label: 'Type', render: (d) => titleCase(d.fulfilment_type) },
          { key: 'scheduled', label: 'Scheduled', render: (d) => `${fmtDate(d.scheduled_date)}${d.scheduled_time ? ` · ${fmtTime(d.scheduled_time)}` : ''}` },
          { key: 'contact', label: 'Contact', render: (d) => (
            <span>{d.contact_name || '—'}{d.contact_phone && <small className="cell-sub">{d.contact_phone}</small>}</span>) },
          { key: 'address', label: 'Address', render: (d) => d.address || 'Counter pickup' },
          { key: 'assigned_to', label: 'Assigned to', render: (d) => profileName[d.assigned_to] || '—' },
          { key: 'delivery_charge', label: 'Charge', align: 'right', render: (d) => inr(d.delivery_charge) },
          { key: 'status', label: 'Status', render: (d) => canWrite && !['delivered', 'picked_up', 'cancelled'].includes(d.status) ? (
            <select className="status-select" value={d.status} disabled={busy === d.id}
              onChange={(e) => changeStatus(d, e.target.value)} aria-label="Delivery status">
              {['pending', 'scheduled', 'out_for_delivery', 'cancelled'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
            </select>) : <Badge value={d.status} /> },
          { key: 'actions', label: 'Actions', align: 'right', render: (d) => canWrite && (
            <div className="row-actions">
              {!['delivered', 'picked_up', 'cancelled'].includes(d.status) && (
                <>
                  <button className="btn btn-secondary btn-sm" onClick={() => openEdit(d)}>Edit</button>
                  <button className="btn btn-primary btn-sm" onClick={() => setConfirmComplete(d)}>
                    {d.fulfilment_type === 'pickup' ? 'Mark picked up' : 'Mark delivered'}
                  </button>
                </>
              )}
            </div>) },
        ]} />

      <Modal open={formOpen} wide title={editing ? 'Edit delivery' : 'Schedule delivery'} onClose={() => !saving && setFormOpen(false)}>
        {form && (
          <form onSubmit={save} className="form-grid">
            <Field label="Order" required>
              <select value={form.order_id} onChange={(e) => setForm({ ...form, order_id: e.target.value })}>
                <option value="">Select order…</option>
                {data.orders.map((o) => <option key={o.id} value={o.id}>{o.order_number || 'Order'} · due {fmtDate(o.required_date)}</option>)}
              </select>
            </Field>
            <Field label="Type" required>
              <select value={form.fulfilment_type} onChange={(e) => setForm({ ...form, fulfilment_type: e.target.value })}>
                <option value="delivery">Delivery</option>
                <option value="pickup">Pickup</option>
              </select>
            </Field>
            <Field label="Status">
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {['pending', 'scheduled', 'out_for_delivery', 'cancelled'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
              </select>
            </Field>
            <Field label="Scheduled date"><input type="date" value={form.scheduled_date} onChange={(e) => setForm({ ...form, scheduled_date: e.target.value })} /></Field>
            <Field label="Scheduled time"><input type="time" value={form.scheduled_time} onChange={(e) => setForm({ ...form, scheduled_time: e.target.value })} /></Field>
            <Field label="Assigned to">
              <select value={form.assigned_to} onChange={(e) => setForm({ ...form, assigned_to: e.target.value })}>
                <option value="">Unassigned</option>
                {data.profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email} ({titleCase(p.role)})</option>)}
              </select>
            </Field>
            {form.fulfilment_type === 'delivery' && (
              <Field label="Delivery address" required full>
                <textarea rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </Field>
            )}
            <Field label="Contact name"><input value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })} /></Field>
            <Field label="Contact phone"><input type="tel" value={form.contact_phone} onChange={(e) => setForm({ ...form, contact_phone: e.target.value })} /></Field>
            <Field label="Delivery charge (₹)"><input type="number" min="0" step="0.01" value={form.delivery_charge} onChange={(e) => setForm({ ...form, delivery_charge: e.target.value })} /></Field>
            <Field label="Notes"><input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Gate code, landmark…" /></Field>
            <div className="form-actions field-full">
              <button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</button>
              <button className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save delivery'}</button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog open={confirmComplete !== null} busy={busy === 'complete'}
        title={confirmComplete?.fulfilment_type === 'pickup' ? 'Mark as picked up?' : 'Mark as delivered?'}
        confirmLabel="Yes, complete it"
        message="This records the completion time and updates the linked order."
        onConfirm={complete} onClose={() => setConfirmComplete(null)} />
    </div>
  )
}
