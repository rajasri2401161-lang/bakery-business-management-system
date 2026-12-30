import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, CalendarClock, ClipboardList, HandCoins, Package, Receipt, Timer, Truck } from 'lucide-react'
import { fetchRowsSafe } from '../services/db'
import { addDaysISO, fmtDate, fmtTime, inr, num, todayISO } from '../utils/format'
import { Badge, BarChart, EmptyState, Loading, PageHeader, StatCard } from '../components/ui'

export default function Dashboard() {
  const [data, setData] = useState(null)
  const [errors, setErrors] = useState([])

  const load = useCallback(async () => {
    const errs = []
    const [sales, orders, customers, ingredients, products, rawBatches, finishedBatches, deliveries] = await Promise.all([
      fetchRowsSafe('sales', { order: 'sale_date', ascending: false }, errs),
      fetchRowsSafe('orders', { order: 'required_date', ascending: true }, errs),
      fetchRowsSafe('customers', {}, errs),
      fetchRowsSafe('ingredients', {}, errs),
      fetchRowsSafe('products', {}, errs),
      fetchRowsSafe('raw_inventory_batches', {}, errs),
      fetchRowsSafe('finished_inventory_batches', {}, errs),
      fetchRowsSafe('deliveries', {}, errs),
    ])
    setErrors([...new Set(errs)])
    setData({ sales, orders, customers, ingredients, products, rawBatches, finishedBatches, deliveries })
  }, [])

  useEffect(() => { load() }, [load])

  const view = useMemo(() => {
    if (!data) return null
    const today = todayISO()
    const in7 = addDaysISO(today, 7)
    const custName = Object.fromEntries(data.customers.map((c) => [c.id, c.full_name]))

    const todaySales = data.sales.filter((s) => String(s.sale_date).slice(0, 10) === today)
      .reduce((sum, s) => sum + (Number(s.total_amount) || 0), 0)
    const activeOrders = data.orders.filter((o) => !['completed', 'cancelled'].includes(o.status))
    const dueToday = activeOrders.filter((o) => String(o.required_date).slice(0, 10) === today)
    const upcoming = activeOrders.filter((o) => String(o.required_date).slice(0, 10) > today && String(o.required_date).slice(0, 10) <= in7)
    const unpaid = activeOrders.reduce((sum, o) => sum + Math.max(0, Number(o.balance_due) || 0), 0)

    const rawStock = {}
    data.rawBatches.forEach((b) => { rawStock[b.ingredient_id] = (rawStock[b.ingredient_id] || 0) + (Number(b.quantity) || 0) })
    const finStock = {}
    data.finishedBatches.forEach((b) => { finStock[b.product_id] = (finStock[b.product_id] || 0) + (Number(b.quantity) || 0) })
    const lowRaw = data.ingredients.filter((i) => i.is_active !== false && (rawStock[i.id] || 0) <= (Number(i.min_stock_level) || 0))
      .map((i) => ({ name: i.name, stock: rawStock[i.id] || 0, min: i.min_stock_level, unit: i.unit, kind: 'Ingredient' }))
    const lowFin = data.products.filter((p) => p.is_active !== false && (Number(p.min_stock_level) || 0) > 0 && (finStock[p.id] || 0) <= (Number(p.min_stock_level) || 0))
      .map((p) => ({ name: p.name, stock: finStock[p.id] || 0, min: p.min_stock_level, unit: p.unit, kind: 'Product' }))
    const lowStock = [...lowRaw, ...lowFin]

    const expiring = [...data.rawBatches, ...data.finishedBatches]
      .filter((b) => (Number(b.quantity) || 0) > 0 && b.expiry_date && String(b.expiry_date).slice(0, 10) <= addDaysISO(today, 3))
    const pendingDeliveries = data.deliveries.filter((d) => ['pending', 'scheduled', 'out_for_delivery'].includes(d.status))

    const last7 = Array.from({ length: 7 }, (_, i) => {
      const date = addDaysISO(today, i - 6)
      const value = data.sales.filter((s) => String(s.sale_date).slice(0, 10) === date)
        .reduce((sum, s) => sum + (Number(s.total_amount) || 0), 0)
      return { label: new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' }), value }
    })

    const recentOrders = [...data.orders]
      .sort((a, b) => String(b.created_at || b.order_date).localeCompare(String(a.created_at || a.order_date)))
      .slice(0, 6)

    return { todaySales, dueToday, upcoming, unpaid, lowStock, expiring, pendingDeliveries, last7, recentOrders, custName }
  }, [data])

  if (!data || !view) return <><PageHeader title="Dashboard" /><Loading label="Loading your bakery at a glance…" /></>

  return (
    <div>
      <PageHeader title="Dashboard" subtitle="Today at your bakery — sales, orders due, stock warnings and deliveries." />
      {errors.length > 0 && (
        <div className="notice notice-warn"><AlertTriangle size={18} /><span>{errors[0]} Some numbers below may be zero until the database is ready.</span></div>
      )}
      <div className="stat-grid">
        <StatCard icon={Receipt} label="Today's sales" value={inr(view.todaySales)} hint="From completed sales" tone="green" />
        <StatCard icon={ClipboardList} label="Orders due today" value={view.dueToday.length} hint={`${view.upcoming.length} more in the next 7 days`} />
        <StatCard icon={HandCoins} label="Unpaid balance" value={inr(view.unpaid)} hint="Across open orders" tone="amber" />
        <StatCard icon={Package} label="Low-stock items" value={view.lowStock.length} hint="At or below minimum level" tone="red" />
        <StatCard icon={Timer} label="Expiring in 3 days" value={view.expiring.length} hint="Raw + finished batches" tone="amber" />
        <StatCard icon={Truck} label="Pending deliveries" value={view.pendingDeliveries.length} hint="Including pickups to hand over" tone="blue" />
      </div>

      <div className="grid-2">
        <section className="card section-card">
          <div className="section-head"><h3>Sales — last 7 days</h3><Link to="/reports">Full report</Link></div>
          <BarChart data={view.last7} formatValue={(v) => (v ? inr(v) : '₹0')} />
        </section>

        <section className="card section-card">
          <div className="section-head"><h3><CalendarClock size={18} /> Due today &amp; upcoming</h3><Link to="/calendar">Calendar</Link></div>
          {[...view.dueToday, ...view.upcoming].length === 0
            ? <EmptyState title="No orders due soon" message="Orders due today or in the next 7 days will show here." />
            : (
              <ul className="mini-list">
                {[...view.dueToday, ...view.upcoming].slice(0, 7).map((o) => (
                  <li key={o.id}>
                    <div><strong>{o.order_number || 'Order'}</strong><span>{view.custName[o.customer_id] || 'Customer'} · {fmtDate(o.required_date)} {o.required_time ? fmtTime(o.required_time) : ''}</span></div>
                    <Badge value={o.status} />
                  </li>
                ))}
              </ul>
            )}
        </section>

        <section className="card section-card">
          <div className="section-head"><h3>Recent orders</h3><Link to="/orders">All orders</Link></div>
          {view.recentOrders.length === 0
            ? <EmptyState title="No orders yet" message="Create your first order from the Orders page." />
            : (
              <ul className="mini-list">
                {view.recentOrders.map((o) => (
                  <li key={o.id}>
                    <div><strong>{o.order_number || 'Order'}</strong><span>{view.custName[o.customer_id] || 'Customer'} · due {fmtDate(o.required_date)}</span></div>
                    <div className="mini-right"><strong>{inr(o.total_amount)}</strong><Badge value={o.payment_status} /></div>
                  </li>
                ))}
              </ul>
            )}
        </section>

        <section className="card section-card">
          <div className="section-head"><h3>Low stock</h3><Link to="/inventory/raw">Inventory</Link></div>
          {view.lowStock.length === 0
            ? <EmptyState title="Stock looks healthy" message="Nothing is at or below its minimum level." />
            : (
              <ul className="mini-list">
                {view.lowStock.slice(0, 7).map((i) => (
                  <li key={`${i.kind}-${i.name}`}>
                    <div><strong>{i.name}</strong><span>{i.kind} · minimum {num(i.min)} {i.unit || ''}</span></div>
                    <Badge value={`${num(i.stock)} ${i.unit || ''} left`} tone="red" />
                  </li>
                ))}
              </ul>
            )}
        </section>
      </div>
    </div>
  )
}
