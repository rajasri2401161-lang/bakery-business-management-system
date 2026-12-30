import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { fetchRowsSafe } from '../services/db'
import { fmtTime, inr, todayISO } from '../utils/format'
import { Badge, EmptyState, Loading, PageHeader } from '../components/ui'

const isoOf = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`

export default function CalendarPage() {
  const [cursor, setCursor] = useState(() => {
    const now = new Date()
    return { y: now.getFullYear(), m: now.getMonth() }
  })
  const [selected, setSelected] = useState(todayISO())
  const [orders, setOrders] = useState([])
  const [deliveries, setDeliveries] = useState([])
  const [customers, setCustomers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const errs = []
    const [o, d, c] = await Promise.all([
      fetchRowsSafe('orders', {}, errs), fetchRowsSafe('deliveries', {}, errs), fetchRowsSafe('customers', {}, errs),
    ])
    setOrders(o); setDeliveries(d); setCustomers(c)
    setError(errs[0] || ''); setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const byDate = useMemo(() => {
    const map = {}
    orders.forEach((o) => {
      const key = String(o.required_date || '').slice(0, 10)
      if (key) (map[key] = map[key] || []).push({ kind: 'order', ...o })
    })
    deliveries.forEach((d) => {
      const key = String(d.scheduled_date || '').slice(0, 10)
      if (key) (map[key] = map[key] || []).push({ kind: 'delivery', ...d })
    })
    return map
  }, [orders, deliveries])

  const custName = Object.fromEntries(customers.map((c) => [c.id, c.full_name]))
  const firstDay = new Date(cursor.y, cursor.m, 1).getDay()
  const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate()
  const cells = [...Array(firstDay).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)]
  const monthLabel = new Date(cursor.y, cursor.m, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
  const move = (delta) => setCursor(({ y, m }) => {
    const d = new Date(y, m + delta, 1); return { y: d.getFullYear(), m: d.getMonth() }
  })
  const goToday = () => { const d = new Date(); setCursor({ y: d.getFullYear(), m: d.getMonth() }); setSelected(todayISO()) }
  const dayItems = byDate[selected] || []

  return (
    <div>
      <PageHeader title="Calendar" subtitle="Orders by required date and deliveries by scheduled date."
        actions={<button className="btn btn-secondary" onClick={goToday}>Today</button>} />
      {error && <div className="notice notice-warn">{error}</div>}
      {loading ? <Loading /> : (
        <div className="grid-calendar">
          <section className="card section-card">
            <div className="calendar-head">
              <button className="icon-btn" onClick={() => move(-1)} aria-label="Previous month"><ChevronLeft size={20} /></button>
              <h3>{monthLabel}</h3>
              <button className="icon-btn" onClick={() => move(1)} aria-label="Next month"><ChevronRight size={20} /></button>
            </div>
            <div className="calendar-grid calendar-weekdays">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <span key={d}>{d}</span>)}
            </div>
            <div className="calendar-grid">
              {cells.map((day, i) => {
                if (!day) return <span key={`blank-${i}`} className="cal-cell cal-blank" />
                const iso = isoOf(cursor.y, cursor.m, day)
                const items = byDate[iso] || []
                return (
                  <button key={iso} onClick={() => setSelected(iso)}
                    className={`cal-cell ${iso === selected ? 'cal-selected' : ''} ${iso === todayISO() ? 'cal-today' : ''}`}>
                    <span className="cal-day">{day}</span>
                    <span className="cal-dots">
                      {items.slice(0, 4).map((it) => (
                        <i key={`${it.kind}-${it.id}`} className={`cal-dot dot-${it.status}`} title={`${it.kind}: ${it.status}`} />
                      ))}
                      {items.length > 4 && <em>+{items.length - 4}</em>}
                    </span>
                    {items.length > 0 && <span className="cal-count">{items.length} item{items.length > 1 ? 's' : ''}</span>}
                  </button>
                )
              })}
            </div>
            <div className="legend">
              <span><i className="cal-dot dot-confirmed" /> Confirmed / scheduled</span>
              <span><i className="cal-dot dot-in_production" /> In production / out for delivery</span>
              <span><i className="cal-dot dot-completed" /> Completed / delivered</span>
              <span><i className="cal-dot dot-cancelled" /> Cancelled</span>
              <span><i className="cal-dot dot-draft" /> Draft / pending</span>
            </div>
          </section>

          <section className="card section-card">
            <div className="section-head">
              <h3>{new Date(`${selected}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
            </div>
            {dayItems.length === 0
              ? <EmptyState title="Nothing scheduled" message="No orders due or deliveries scheduled on this day." />
              : (
                <ul className="mini-list">
                  {dayItems.map((it) => it.kind === 'order' ? (
                    <li key={`o-${it.id}`}>
                      <div>
                        <strong><Link to="/orders">{it.order_number || 'Order'}</Link></strong>
                        <span>{custName[it.customer_id] || 'Customer'} · {it.required_time ? fmtTime(it.required_time) : 'No time set'} · {inr(it.total_amount)}</span>
                      </div>
                      <Badge value={it.status} />
                    </li>
                  ) : (
                    <li key={`d-${it.id}`}>
                      <div>
                        <strong><Link to="/deliveries">{it.fulfilment_type === 'pickup' ? 'Pickup' : 'Delivery'}</Link></strong>
                        <span>{it.contact_name || '—'} · {it.scheduled_time ? fmtTime(it.scheduled_time) : 'No time set'}{it.address ? ` · ${it.address}` : ''}</span>
                      </div>
                      <Badge value={it.status} />
                    </li>
                  ))}
                </ul>
              )}
          </section>
        </div>
      )}
    </div>
  )
}
