import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Eye, Pencil, Plus, Trash2 } from 'lucide-react'
import {
  callRpc, deleteWhere, fetchRows, fetchRowsSafe, insertRow, insertRows, updateRow, uploadImage,
} from '../services/db'
import { useAuth } from '../context/AuthContext'
import { fmtDate, fmtDateTime, fmtTime, genNumber, inr, num, titleCase, todayISO } from '../utils/format'
import { toast, toastError } from '../utils/toast'
import { Badge, ConfirmDialog, DataTable, ErrorState, Field, Loading, Modal, PageHeader } from '../components/ui'

const STATUSES = ['pending', 'confirmed', 'in_production', 'ready', 'completed', 'cancelled']
const PAYMENT_METHODS = ['cash', 'upi', 'card', 'bank_transfer', 'other']
const blankItem = () => ({ product_id: '', quantity: 1, unit_price: '', notes: '' })
const blankCake = () => ({ flavour: '', weight_kg: '', shape: '', colour: '', filling: '', design_description: '', message_on_cake: '', reference_image_url: '', special_instructions: '' })

export default function OrdersPage({ customOnly = false }) {
  const { canWrite } = useAuth()
  const [orders, setOrders] = useState([])
  const [customers, setCustomers] = useState([])
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [payFilter, setPayFilter] = useState('')
  const [dateFilter, setDateFilter] = useState('')

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(null)
  const [items, setItems] = useState([blankItem()])
  const [cake, setCake] = useState(blankCake())
  const [cakeFile, setCakeFile] = useState(null)
  const [quickCustomer, setQuickCustomer] = useState(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const [detail, setDetail] = useState(null)
  const [detailData, setDetailData] = useState(null)
  const [payForm, setPayForm] = useState({ amount: '', payment_method: 'cash', reference_number: '' })
  const [busyAction, setBusyAction] = useState('')
  const [confirm, setConfirm] = useState(null) // {type:'fulfil'|'cancel', order}
  const [cancelReason, setCancelReason] = useState('')

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const [o, c, p] = await Promise.all([
        fetchRows('orders', { order: 'required_date', ascending: true }),
        fetchRows('customers', { order: 'full_name', ascending: true }),
        fetchRows('products', { order: 'name', ascending: true }),
      ])
      setOrders(o); setCustomers(c); setProducts(p)
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { load() }, [load])

  const custName = useMemo(() => Object.fromEntries(customers.map((c) => [c.id, c.full_name])), [customers])
  const productById = useMemo(() => Object.fromEntries(products.map((p) => [p.id, p])), [products])

  const totals = useMemo(() => {
    const subtotal = items.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unit_price) || 0), 0)
    const discount = Number(form?.discount_amount) || 0
    const delivery = Number(form?.delivery_charge) || 0
    const tax = Number(form?.tax_amount) || 0
    return { subtotal, total: Math.max(0, subtotal - discount + delivery + tax) }
  }, [items, form])

  const openCreate = () => {
    setEditing(null)
    setForm({
      customer_id: '', order_type: customOnly ? 'custom_cake' : 'standard', status: 'confirmed',
      order_date: todayISO(), required_date: todayISO(), required_time: '', fulfilment_type: 'pickup',
      discount_amount: 0, delivery_charge: 0, tax_amount: 0, notes: '',
      advance_amount: '', advance_method: 'cash',
      delivery_address: '', contact_name: '', contact_phone: '',
    })
    setItems([blankItem()]); setCake(blankCake()); setCakeFile(null)
    setQuickCustomer(null); setFormError(''); setFormOpen(true)
  }

  const openEdit = async (order) => {
    setEditing(order); setFormError(''); setQuickCustomer(null); setCakeFile(null)
    setForm({
      customer_id: order.customer_id || '', order_type: order.order_type, status: order.status,
      order_date: String(order.order_date || todayISO()).slice(0, 10),
      required_date: String(order.required_date || todayISO()).slice(0, 10),
      required_time: order.required_time ? String(order.required_time).slice(0, 5) : '',
      fulfilment_type: order.fulfilment_type || 'pickup',
      discount_amount: order.discount_amount ?? 0, delivery_charge: order.delivery_charge ?? 0,
      tax_amount: order.tax_amount ?? 0, notes: order.notes || '',
      advance_amount: '', advance_method: 'cash',
      delivery_address: '', contact_name: '', contact_phone: '',
    })
    const [orderItems, cakeRows, deliveryRows] = await Promise.all([
      fetchRowsSafe('order_items', { filters: (q) => q.eq('order_id', order.id) }),
      fetchRowsSafe('custom_cake_details', { filters: (q) => q.eq('order_id', order.id) }),
      fetchRowsSafe('deliveries', { filters: (q) => q.eq('order_id', order.id) }),
    ])
    setItems(orderItems.length ? orderItems.map((i) => ({
      product_id: i.product_id || '', quantity: i.quantity, unit_price: i.unit_price, notes: i.notes || '',
    })) : [blankItem()])
    if (cakeRows[0]) {
      const c = cakeRows[0]
      setCake({ ...blankCake(), ...Object.fromEntries(Object.keys(blankCake()).map((k) => [k, c[k] ?? ''])) })
    } else setCake(blankCake())
    if (deliveryRows[0]) {
      setForm((f) => ({ ...f, delivery_address: deliveryRows[0].address || '', contact_name: deliveryRows[0].contact_name || '', contact_phone: deliveryRows[0].contact_phone || '' }))
    }
    setFormOpen(true)
  }

  const setF = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const setItem = (idx, patch) => setItems((prev) => prev.map((i, j) => (j === idx ? { ...i, ...patch } : i)))

  const saveQuickCustomer = async () => {
    if (!quickCustomer?.full_name?.trim()) { setFormError('Enter the new customer’s name first.'); return }
    try {
      const created = await insertRow('customers', {
        full_name: quickCustomer.full_name.trim(),
        phone: quickCustomer.phone?.trim() || null,
        address: quickCustomer.address?.trim() || null,
        is_active: true,
      })
      setCustomers((prev) => [...prev, created].sort((a, b) => a.full_name.localeCompare(b.full_name)))
      setF('customer_id', created.id)
      setQuickCustomer(null)
      toast('Customer added and selected.')
    } catch (e) { toastError(e.message) }
  }

  const saveOrder = async (e) => {
    e.preventDefault()
    if (saving) return
    const validItems = items.filter((i) => i.product_id && Number(i.quantity) > 0)
    if (!form.customer_id) { setFormError('Please select a customer (or quick-add one).'); return }
    if (!form.required_date) { setFormError('Please choose the required date.'); return }
    if (!validItems.length) { setFormError('Add at least one item with a product and quantity above 0.'); return }
    if (items.some((i) => Number(i.unit_price) < 0)) { setFormError('Item prices cannot be negative.'); return }
    const advance = editing ? 0 : (Number(form.advance_amount) || 0)
    if (advance < 0 || advance > totals.total) { setFormError('Advance payment must be between ₹0 and the order total.'); return }
    if (form.fulfilment_type === 'delivery' && !form.delivery_address.trim()) {
      setFormError('Delivery address is required for delivery orders.'); return
    }

    setSaving(true); setFormError('')
    try {
      // amount_paid / balance_due / payment_status are maintained by the
      // database payments trigger — never write them from the client.
      const payload = {
        customer_id: form.customer_id, order_type: form.order_type, status: form.status,
        order_date: form.order_date || todayISO(),
        required_date: form.required_date, required_time: form.required_time || null,
        fulfilment_type: form.fulfilment_type, subtotal: totals.subtotal,
        discount_amount: Number(form.discount_amount) || 0,
        delivery_charge: Number(form.delivery_charge) || 0,
        tax_amount: Number(form.tax_amount) || 0,
        total_amount: totals.total,
        notes: form.notes.trim() || null,
      }
      let order
      if (editing) {
        order = await updateRow('orders', editing.id, payload)
        if (editing.status !== form.status) {
          await insertRow('order_status_history', { order_id: order.id, old_status: editing.status, new_status: form.status, notes: 'Status changed while editing order' })
            .catch(() => {})
        }
        await deleteWhere('order_items', 'order_id', order.id)
      } else {
        order = await insertRow('orders', { ...payload, order_number: genNumber('ORD') })
        await insertRow('order_status_history', { order_id: order.id, old_status: null, new_status: form.status, notes: 'Order created' }).catch(() => {})
      }

      await insertRows('order_items', validItems.map((i) => ({
        order_id: order.id, product_id: i.product_id,
        product_name: productById[i.product_id]?.name || 'Item',
        quantity: Number(i.quantity), unit_price: Number(i.unit_price) || 0,
        line_total: Number(i.quantity) * (Number(i.unit_price) || 0),
        notes: i.notes?.trim() || null,
      })))

      if (form.order_type === 'custom_cake') {
        let imageUrl = cake.reference_image_url?.trim() || null
        if (cakeFile) imageUrl = await uploadImage(cakeFile, 'custom-cakes')
        await deleteWhere('custom_cake_details', 'order_id', order.id)
        await insertRow('custom_cake_details', {
          order_id: order.id,
          flavour: cake.flavour.trim() || null,
          weight_kg: cake.weight_kg === '' ? null : Number(cake.weight_kg),
          shape: cake.shape.trim() || null, colour: cake.colour.trim() || null,
          filling: cake.filling.trim() || null,
          design_description: cake.design_description.trim() || null,
          message_on_cake: cake.message_on_cake.trim() || null,
          reference_image_url: imageUrl,
          special_instructions: cake.special_instructions.trim() || null,
        })
      }

      if (!editing && advance > 0) {
        await insertRow('payments', {
          order_id: order.id, customer_id: form.customer_id, amount: advance,
          payment_method: form.advance_method, payment_date: todayISO(),
          notes: 'Advance payment', status: 'completed',
        })
      }

      const customer = customers.find((c) => c.id === form.customer_id)
      const deliveryPayload = {
        order_id: order.id, fulfilment_type: form.fulfilment_type,
        scheduled_date: form.required_date, scheduled_time: form.required_time || null,
        address: form.fulfilment_type === 'delivery' ? form.delivery_address.trim() : null,
        contact_name: form.contact_name.trim() || customer?.full_name || null,
        contact_phone: form.contact_phone.trim() || customer?.phone || null,
        delivery_charge: Number(form.delivery_charge) || 0,
      }
      const existingDeliveries = await fetchRowsSafe('deliveries', { filters: (q) => q.eq('order_id', order.id) })
      if (existingDeliveries[0]) await updateRow('deliveries', existingDeliveries[0].id, deliveryPayload)
      else await insertRow('deliveries', { ...deliveryPayload, status: 'pending' })

      toast(editing ? 'Order updated.' : `Order ${order.order_number || ''} created.`)
      setFormOpen(false)
      await load()
    } catch (err) { setFormError(err.message) }
    finally { setSaving(false) }
  }

  const openDetail = async (order) => {
    setDetail(order); setDetailData(null)
    setPayForm({ amount: order.balance_due > 0 ? order.balance_due : '', payment_method: 'cash', reference_number: '' })
    const [orderItems, cakeRows, payments, history] = await Promise.all([
      fetchRowsSafe('order_items', { filters: (q) => q.eq('order_id', order.id) }),
      fetchRowsSafe('custom_cake_details', { filters: (q) => q.eq('order_id', order.id) }),
      fetchRowsSafe('payments', { filters: (q) => q.eq('order_id', order.id), order: 'payment_date', ascending: false }),
      fetchRowsSafe('order_status_history', { filters: (q) => q.eq('order_id', order.id), order: 'created_at', ascending: false }),
    ])
    setDetailData({ items: orderItems, cake: cakeRows[0] || null, payments, history })
  }

  const changeStatus = async (order, newStatus) => {
    if (order.status === newStatus) return
    setBusyAction(`status-${order.id}`)
    try {
      await updateRow('orders', order.id, { status: newStatus })
      await insertRow('order_status_history', { order_id: order.id, old_status: order.status, new_status: newStatus }).catch(() => {})
      toast(`Order marked ${titleCase(newStatus)}.`)
      await load()
      if (detail?.id === order.id) { const fresh = { ...order, status: newStatus }; setDetail(fresh); openDetail(fresh) }
    } catch (e) { toastError(e.message) }
    finally { setBusyAction('') }
  }

  const runConfirm = async () => {
    const { type, order } = confirm
    setBusyAction(type)
    try {
      if (type === 'fulfil') {
        await callRpc('fulfil_order', { p_order_id: order.id })
        toast('Order fulfilled — sale created and finished stock deducted.')
      } else {
        await callRpc('cancel_order', { p_order_id: order.id, p_reason: cancelReason.trim() || null })
        toast('Order cancelled.')
      }
      setConfirm(null); setCancelReason(''); setDetail(null)
      await load()
    } catch (e) { toastError(e.message) }
    finally { setBusyAction('') }
  }

  const addPayment = async () => {
    const amount = Number(payForm.amount)
    if (!amount || amount <= 0) { toastError('Enter a payment amount above ₹0.'); return }
    if (amount > (Number(detail.balance_due) || 0)) { toastError(`Amount cannot be more than the balance due (${inr(detail.balance_due)}).`); return }
    setBusyAction('payment')
    try {
      await insertRow('payments', {
        order_id: detail.id, customer_id: detail.customer_id, amount,
        payment_method: payForm.payment_method, payment_date: todayISO(),
        reference_number: payForm.reference_number.trim() || null, status: 'completed',
      })
      // The payments trigger has already updated amount_paid/balance/status.
      const fresh = await fetchRows('orders', { filters: (q) => q.eq('id', detail.id) })
      const updated = fresh[0] || detail
      toast('Payment recorded.')
      setDetail(updated)
      await load(); openDetail(updated)
    } catch (e) { toastError(e.message) }
    finally { setBusyAction('') }
  }

  const visible = orders.filter((o) =>
    (!customOnly || o.order_type === 'custom_cake') &&
    (!statusFilter || o.status === statusFilter) &&
    (!payFilter || o.payment_status === payFilter) &&
    (!dateFilter || String(o.required_date).slice(0, 10) === dateFilter))

  const title = customOnly ? 'Custom Cakes' : 'Orders'
  return (
    <div>
      <PageHeader title={title}
        subtitle={customOnly ? 'Custom cake orders with flavour, design and reference photos.' : 'Standard and custom cake orders, from booking to fulfilment.'}
        actions={canWrite && <button className="btn btn-primary" onClick={openCreate}><Plus size={17} /> New {customOnly ? 'custom cake order' : 'order'}</button>} />
      {!canWrite && <div className="notice">You have view-only access.</div>}
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={load} /> : (
        <DataTable
          rows={visible}
          searchPlaceholder="Search order no. or customer…"
          searchText={(o) => `${o.order_number || ''} ${custName[o.customer_id] || ''} ${o.status} ${o.order_type}`}
          toolbar={(
            <>
              <select className="filter-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">All statuses</option>
                {STATUSES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
              </select>
              <select className="filter-select" value={payFilter} onChange={(e) => setPayFilter(e.target.value)}>
                <option value="">All payments</option>
                {['unpaid', 'partially_paid', 'paid'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
              </select>
              <input type="date" className="filter-select" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} aria-label="Required date" />
              {(statusFilter || payFilter || dateFilter) && (
                <button className="btn btn-ghost btn-sm" onClick={() => { setStatusFilter(''); setPayFilter(''); setDateFilter('') }}>Clear</button>
              )}
            </>
          )}
          emptyTitle="No orders found" emptyMessage="Try clearing filters, or create a new order."
          columns={[
            { key: 'order_number', label: 'Order', render: (o) => (
              <span><strong>{o.order_number || '—'}</strong><small className="cell-sub">{titleCase(o.order_type)} · {titleCase(o.fulfilment_type)}</small></span>) },
            { key: 'customer', label: 'Customer', render: (o) => custName[o.customer_id] || '—' },
            { key: 'required_date', label: 'Required', render: (o) => `${fmtDate(o.required_date)}${o.required_time ? ` · ${fmtTime(o.required_time)}` : ''}` },
            { key: 'total_amount', label: 'Total', align: 'right', render: (o) => inr(o.total_amount) },
            { key: 'balance_due', label: 'Balance', align: 'right', render: (o) => (
              Number(o.balance_due) > 0 ? <strong className="text-danger">{inr(o.balance_due)}</strong> : inr(0)) },
            { key: 'payment_status', label: 'Payment', render: (o) => <Badge value={o.payment_status} /> },
            { key: 'status', label: 'Status', render: (o) => canWrite && !['completed', 'cancelled'].includes(o.status) ? (
              <select className="status-select" value={o.status} disabled={busyAction === `status-${o.id}`}
                onChange={(e) => changeStatus(o, e.target.value)} aria-label="Order status">
                {STATUSES.filter((s) => s !== 'cancelled').map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
              </select>) : <Badge value={o.status} /> },
            { key: 'actions', label: 'Actions', align: 'right', render: (o) => (
              <div className="row-actions">
                <button className="icon-btn" title="View details" onClick={() => openDetail(o)}><Eye size={16} /></button>
                {canWrite && !['completed', 'cancelled'].includes(o.status) && (
                  <button className="icon-btn" title="Edit" onClick={() => openEdit(o)}><Pencil size={16} /></button>
                )}
              </div>) },
          ]}
        />
      )}

      {/* Create / edit form */}
      <Modal open={formOpen} wide title={editing ? `Edit order ${editing.order_number || ''}` : 'New order'}
        onClose={() => !saving && setFormOpen(false)}>
        {form && (
          <form onSubmit={saveOrder} className="form-grid">
            {formError && <div className="notice notice-error field-full">{formError}</div>}
            <Field label="Customer" required>
              <select value={form.customer_id} onChange={(e) => setF('customer_id', e.target.value)}>
                <option value="">Select customer…</option>
                {customers.filter((c) => c.is_active !== false || c.id === form.customer_id)
                  .map((c) => <option key={c.id} value={c.id}>{c.full_name}{c.phone ? ` · ${c.phone}` : ''}</option>)}
              </select>
            </Field>
            <div className="field">
              <span className="field-label">New customer?</span>
              {quickCustomer === null ? (
                <button type="button" className="btn btn-secondary" onClick={() => setQuickCustomer({ full_name: '', phone: '', address: '' })}>
                  <Plus size={15} /> Quick-add customer
                </button>
              ) : (
                <span className="quick-add">
                  <input placeholder="Full name *" value={quickCustomer.full_name}
                    onChange={(e) => setQuickCustomer({ ...quickCustomer, full_name: e.target.value })} />
                  <input placeholder="Phone" value={quickCustomer.phone}
                    onChange={(e) => setQuickCustomer({ ...quickCustomer, phone: e.target.value })} />
                  <input placeholder="Address" value={quickCustomer.address}
                    onChange={(e) => setQuickCustomer({ ...quickCustomer, address: e.target.value })} />
                  <span className="quick-add-actions">
                    <button type="button" className="btn btn-primary btn-sm" onClick={saveQuickCustomer}>Add &amp; select</button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setQuickCustomer(null)}>Cancel</button>
                  </span>
                </span>
              )}
              <span className="field-hint">Or manage everyone on the <Link to="/customers">Customers page</Link>.</span>
            </div>
            <Field label="Order type" required>
              <select value={form.order_type} onChange={(e) => setF('order_type', e.target.value)}>
                <option value="standard">Standard</option>
                <option value="custom_cake">Custom cake</option>
              </select>
            </Field>
            <Field label="Status" required>
              <select value={form.status} onChange={(e) => setF('status', e.target.value)}>
                {STATUSES.filter((s) => s !== 'cancelled').map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
              </select>
            </Field>
            <Field label="Order date" required>
              <input type="date" value={form.order_date} onChange={(e) => setF('order_date', e.target.value)} />
            </Field>
            <Field label="Required date" required>
              <input type="date" value={form.required_date} onChange={(e) => setF('required_date', e.target.value)} />
            </Field>
            <Field label="Required time">
              <input type="time" value={form.required_time} onChange={(e) => setF('required_time', e.target.value)} />
            </Field>
            <Field label="Fulfilment" required>
              <select value={form.fulfilment_type} onChange={(e) => setF('fulfilment_type', e.target.value)}>
                <option value="pickup">Pickup</option>
                <option value="delivery">Delivery</option>
              </select>
            </Field>

            <div className="field-full">
              <div className="section-head"><h3>Items</h3>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setItems([...items, blankItem()])}>
                  <Plus size={15} /> Add item
                </button>
              </div>
              {items.map((item, idx) => (
                <div className="line-row" key={idx}>
                  <select value={item.product_id} aria-label="Product"
                    onChange={(e) => {
                      const p = productById[e.target.value]
                      setItem(idx, { product_id: e.target.value, unit_price: p ? p.selling_price : item.unit_price })
                    }}>
                    <option value="">Select product…</option>
                    {products.filter((p) => p.is_active !== false || p.id === item.product_id)
                      .map((p) => <option key={p.id} value={p.id}>{p.name} — {inr(p.selling_price)}</option>)}
                  </select>
                  <input type="number" min="0" step="0.01" placeholder="Qty" aria-label="Quantity"
                    value={item.quantity} onChange={(e) => setItem(idx, { quantity: e.target.value })} />
                  <input type="number" min="0" step="0.01" placeholder="Unit price ₹" aria-label="Unit price"
                    value={item.unit_price} onChange={(e) => setItem(idx, { unit_price: e.target.value })} />
                  <span className="line-total">{inr((Number(item.quantity) || 0) * (Number(item.unit_price) || 0))}</span>
                  <button type="button" className="icon-btn icon-btn-danger" aria-label="Remove item"
                    disabled={items.length === 1} onClick={() => setItems(items.filter((_, j) => j !== idx))}>
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
              {products.length === 0 && <p className="field-hint">No products yet — add some on the <Link to="/products">Products page</Link> first.</p>}
            </div>

            {form.order_type === 'custom_cake' && (
              <div className="field-full sub-form">
                <h3>Custom cake details</h3>
                <div className="form-grid">
                  <Field label="Flavour"><input value={cake.flavour} onChange={(e) => setCake({ ...cake, flavour: e.target.value })} placeholder="e.g. Red velvet" /></Field>
                  <Field label="Weight (kg)"><input type="number" min="0" step="0.1" value={cake.weight_kg} onChange={(e) => setCake({ ...cake, weight_kg: e.target.value })} /></Field>
                  <Field label="Shape"><input value={cake.shape} onChange={(e) => setCake({ ...cake, shape: e.target.value })} placeholder="Round / square / heart" /></Field>
                  <Field label="Colour"><input value={cake.colour} onChange={(e) => setCake({ ...cake, colour: e.target.value })} /></Field>
                  <Field label="Filling"><input value={cake.filling} onChange={(e) => setCake({ ...cake, filling: e.target.value })} /></Field>
                  <Field label="Message on cake"><input value={cake.message_on_cake} onChange={(e) => setCake({ ...cake, message_on_cake: e.target.value })} placeholder="Happy Birthday…" /></Field>
                  <Field label="Design description" full><textarea rows={2} value={cake.design_description} onChange={(e) => setCake({ ...cake, design_description: e.target.value })} /></Field>
                  <Field label="Reference image" full>
                    <span className="image-field">
                      {cake.reference_image_url && <img src={cake.reference_image_url} alt="Reference" className="thumb-lg" />}
                      <input type="file" accept="image/*" onChange={(e) => setCakeFile(e.target.files?.[0] || null)} />
                      <input type="url" placeholder="…or paste an image URL" value={cake.reference_image_url}
                        onChange={(e) => setCake({ ...cake, reference_image_url: e.target.value })} />
                    </span>
                  </Field>
                  <Field label="Special instructions" full><textarea rows={2} value={cake.special_instructions} onChange={(e) => setCake({ ...cake, special_instructions: e.target.value })} placeholder="Eggless, less sweet, allergies…" /></Field>
                </div>
              </div>
            )}

            <Field label="Discount (₹)"><input type="number" min="0" step="0.01" value={form.discount_amount} onChange={(e) => setF('discount_amount', e.target.value)} /></Field>
            <Field label="Delivery charge (₹)"><input type="number" min="0" step="0.01" value={form.delivery_charge} onChange={(e) => setF('delivery_charge', e.target.value)} /></Field>
            <Field label="Tax (₹)"><input type="number" min="0" step="0.01" value={form.tax_amount} onChange={(e) => setF('tax_amount', e.target.value)} /></Field>
            <div className="field totals-box">
              <span>Subtotal <strong>{inr(totals.subtotal)}</strong></span>
              <span>Total <strong>{inr(totals.total)}</strong></span>
              {editing && <span>Already paid <strong>{inr(editing.amount_paid)}</strong> · Balance <strong>{inr(Math.max(0, totals.total - (Number(editing.amount_paid) || 0)))}</strong></span>}
            </div>

            {!editing && (
              <>
                <Field label="Advance payment (₹)" hint="Optional — recorded as a payment right away.">
                  <input type="number" min="0" step="0.01" value={form.advance_amount} onChange={(e) => setF('advance_amount', e.target.value)} placeholder="0" />
                </Field>
                <Field label="Advance method">
                  <select value={form.advance_method} onChange={(e) => setF('advance_method', e.target.value)}>
                    {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{titleCase(m)}</option>)}
                  </select>
                </Field>
              </>
            )}

            <div className="field-full sub-form">
              <h3>{form.fulfilment_type === 'delivery' ? 'Delivery details' : 'Pickup details'}</h3>
              <div className="form-grid">
                {form.fulfilment_type === 'delivery' && (
                  <Field label="Delivery address" required full>
                    <textarea rows={2} value={form.delivery_address} onChange={(e) => setF('delivery_address', e.target.value)} />
                  </Field>
                )}
                <Field label="Contact name"><input value={form.contact_name} onChange={(e) => setF('contact_name', e.target.value)} placeholder="Defaults to customer" /></Field>
                <Field label="Contact phone"><input type="tel" value={form.contact_phone} onChange={(e) => setF('contact_phone', e.target.value)} placeholder="Defaults to customer phone" /></Field>
              </div>
            </div>

            <Field label="Order notes" full><textarea rows={2} value={form.notes} onChange={(e) => setF('notes', e.target.value)} /></Field>
            <div className="form-actions field-full">
              <button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Create order'}</button>
            </div>
          </form>
        )}
      </Modal>

      {/* Detail */}
      <Modal open={detail !== null} wide title={detail ? `Order ${detail.order_number || ''}` : ''}
        onClose={() => setDetail(null)}>
        {detail && (!detailData ? <Loading /> : (
          <div className="detail-stack">
            <div className="detail-grid">
              <span>Customer<strong>{custName[detail.customer_id] || '—'}</strong></span>
              <span>Type<strong>{titleCase(detail.order_type)}</strong></span>
              <span>Required<strong>{fmtDate(detail.required_date)}{detail.required_time ? ` · ${fmtTime(detail.required_time)}` : ''}</strong></span>
              <span>Fulfilment<strong>{titleCase(detail.fulfilment_type)}</strong></span>
              <span>Status<Badge value={detail.status} /></span>
              <span>Payment<Badge value={detail.payment_status} /></span>
              <span>Total<strong>{inr(detail.total_amount)}</strong></span>
              <span>Paid<strong>{inr(detail.amount_paid)}</strong></span>
              <span>Balance due<strong className={Number(detail.balance_due) > 0 ? 'text-danger' : ''}>{inr(detail.balance_due)}</strong></span>
            </div>
            {detail.notes && <p className="muted">Notes: {detail.notes}</p>}

            <h3>Items</h3>
            {detailData.items.length === 0 ? <p className="muted">No items recorded.</p> : (
              <ul className="mini-list">
                {detailData.items.map((i) => (
                  <li key={i.id}><div><strong>{i.product_name}</strong><span>{num(i.quantity)} × {inr(i.unit_price)}{i.notes ? ` · ${i.notes}` : ''}</span></div>
                    <strong>{inr(i.line_total)}</strong></li>
                ))}
              </ul>
            )}

            {detailData.cake && (
              <>
                <h3>Custom cake</h3>
                <div className="detail-grid">
                  {detailData.cake.flavour && <span>Flavour<strong>{detailData.cake.flavour}</strong></span>}
                  {detailData.cake.weight_kg && <span>Weight<strong>{detailData.cake.weight_kg} kg</strong></span>}
                  {detailData.cake.shape && <span>Shape<strong>{detailData.cake.shape}</strong></span>}
                  {detailData.cake.colour && <span>Colour<strong>{detailData.cake.colour}</strong></span>}
                  {detailData.cake.filling && <span>Filling<strong>{detailData.cake.filling}</strong></span>}
                  {detailData.cake.message_on_cake && <span>Message<strong>“{detailData.cake.message_on_cake}”</strong></span>}
                </div>
                {detailData.cake.design_description && <p className="muted">Design: {detailData.cake.design_description}</p>}
                {detailData.cake.special_instructions && <p className="muted">Special instructions: {detailData.cake.special_instructions}</p>}
                {detailData.cake.reference_image_url && (
                  <img src={detailData.cake.reference_image_url} alt="Cake reference" className="reference-img" />
                )}
              </>
            )}

            <h3>Payments</h3>
            {detailData.payments.length === 0 ? <p className="muted">No payments yet.</p> : (
              <ul className="mini-list">
                {detailData.payments.map((p) => (
                  <li key={p.id}><div><strong>{inr(p.amount)}</strong>
                    <span>{titleCase(p.payment_method)} · {fmtDate(p.payment_date)}{p.reference_number ? ` · Ref ${p.reference_number}` : ''}</span></div>
                    <Badge value={p.status} /></li>
                ))}
              </ul>
            )}
            {canWrite && Number(detail.balance_due) > 0 && detail.status !== 'cancelled' && (
              <div className="inline-form">
                <input type="number" min="0" step="0.01" placeholder="Amount ₹" aria-label="Payment amount"
                  value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} />
                <select value={payForm.payment_method} aria-label="Payment method"
                  onChange={(e) => setPayForm({ ...payForm, payment_method: e.target.value })}>
                  {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{titleCase(m)}</option>)}
                </select>
                <input placeholder="Reference no. (optional)" value={payForm.reference_number}
                  onChange={(e) => setPayForm({ ...payForm, reference_number: e.target.value })} />
                <button className="btn btn-primary" disabled={busyAction === 'payment'} onClick={addPayment}>
                  {busyAction === 'payment' ? 'Recording…' : 'Record payment'}
                </button>
              </div>
            )}

            <h3>Status history</h3>
            {detailData.history.length === 0 ? <p className="muted">No history recorded.</p> : (
              <ul className="mini-list">
                {detailData.history.map((h) => (
                  <li key={h.id}><div><strong>{h.old_status ? `${titleCase(h.old_status)} → ` : ''}{titleCase(h.new_status)}</strong>
                    <span>{fmtDateTime(h.created_at)}{h.notes ? ` · ${h.notes}` : ''}</span></div></li>
                ))}
              </ul>
            )}

            {canWrite && !['completed', 'cancelled'].includes(detail.status) && (
              <div className="form-actions">
                <button className="btn btn-danger-outline" onClick={() => setConfirm({ type: 'cancel', order: detail })}>Cancel order</button>
                <button className="btn btn-primary" onClick={() => setConfirm({ type: 'fulfil', order: detail })}>
                  Fulfil order (create sale &amp; deduct stock)
                </button>
              </div>
            )}
          </div>
        ))}
      </Modal>

      <ConfirmDialog open={confirm?.type === 'fulfil'} busy={busyAction === 'fulfil'}
        title="Fulfil this order?" confirmLabel="Fulfil order"
        message="This creates a sale, marks the order completed and deducts the items from finished stock. Make sure the items are in finished inventory first."
        onConfirm={runConfirm} onClose={() => setConfirm(null)} />
      <Modal open={confirm?.type === 'cancel'} title="Cancel this order?" onClose={() => setConfirm(null)}>
        <Field label="Reason (optional)">
          <textarea rows={2} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Customer changed plans…" />
        </Field>
        <div className="form-actions">
          <button className="btn btn-secondary" onClick={() => setConfirm(null)}>Keep order</button>
          <button className="btn btn-danger" disabled={busyAction === 'cancel'} onClick={runConfirm}>
            {busyAction === 'cancel' ? 'Cancelling…' : 'Cancel order'}
          </button>
        </div>
      </Modal>
    </div>
  )
}
