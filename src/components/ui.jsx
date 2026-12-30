import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Inbox, Loader2, Search, X } from 'lucide-react'
import { titleCase } from '../utils/format'

export function Toaster() {
  const [items, setItems] = useState([])
  useEffect(() => {
    const handler = (e) => {
      const item = e.detail
      setItems((prev) => [...prev, item])
      setTimeout(() => setItems((prev) => prev.filter((i) => i.id !== item.id)), 4500)
    }
    window.addEventListener('bakery-toast', handler)
    return () => window.removeEventListener('bakery-toast', handler)
  }, [])
  return (
    <div className="toaster" aria-live="polite">
      {items.map((i) => (
        <div key={i.id} className={`toast toast-${i.type}`}>
          {i.type === 'error' ? <AlertTriangle size={18} /> : <CheckCircle2 size={18} />}
          <span>{i.message}</span>
        </div>
      ))}
    </div>
  )
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="page-header">
      <div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  )
}

export function Loading({ label = 'Loading…' }) {
  return <div className="state-box"><Loader2 className="spin" size={26} /><p>{label}</p></div>
}

export function EmptyState({ title = 'Nothing here yet', message = 'Records you add will appear here.' }) {
  return <div className="state-box"><Inbox size={30} /><h3>{title}</h3><p>{message}</p></div>
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="state-box state-error">
      <AlertTriangle size={30} /><h3>Something went wrong</h3><p>{message}</p>
      {onRetry && <button className="btn btn-secondary" onClick={onRetry}>Try again</button>}
    </div>
  )
}

const BADGE_TONES = {
  completed: 'green', paid: 'green', delivered: 'green', picked_up: 'green', received: 'green', active: 'green', ready: 'green',
  confirmed: 'blue', in_production: 'amber', in_progress: 'amber', partially_paid: 'amber', partially_received: 'amber',
  out_for_delivery: 'amber', scheduled: 'blue', planned: 'blue', approved: 'blue', ordered: 'blue',
  cancelled: 'red', unpaid: 'red', expired: 'red', high: 'red', critical: 'red',
  draft: 'grey', pending: 'grey', inactive: 'grey', void: 'grey', refunded: 'grey', low: 'grey',
  medium: 'amber', info: 'blue',
}
export function Badge({ value, tone }) {
  if (value === null || value === undefined || value === '') return <span className="muted">—</span>
  const key = String(value).toLowerCase()
  return <span className={`badge badge-${tone || BADGE_TONES[key] || 'brown'}`}>{titleCase(value)}</span>
}

export function Modal({ open, title, onClose, children, wide }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    if (open) window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head"><h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}

export function ConfirmDialog({ open, title = 'Are you sure?', message, confirmLabel = 'Confirm', danger, busy, onConfirm, onClose }) {
  return (
    <Modal open={open} title={title} onClose={onClose}>
      <p className="confirm-message">{message}</p>
      <div className="form-actions">
        <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} disabled={busy}>
          {busy ? 'Working…' : confirmLabel}
        </button>
      </div>
    </Modal>
  )
}

export function Field({ label, required, error, hint, full, children }) {
  return (
    <label className={`field ${full ? 'field-full' : ''}`}>
      <span className="field-label">{label}{required && <em> *</em>}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
      {error && <span className="field-error">{error}</span>}
    </label>
  )
}

/**
 * Searchable, paginated table.
 * columns: [{ key, label, render(row), align }]
 * searchText(row) -> string searched by the built-in search box (optional)
 */
export function DataTable({ columns, rows, searchText, searchPlaceholder = 'Search…', toolbar, pageSize = 10, emptyTitle, emptyMessage, rowKey = (r) => r.id }) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)

  const filtered = useMemo(() => {
    if (!query.trim()) return rows
    const q = query.trim().toLowerCase()
    return rows.filter((r) => {
      const hay = searchText ? searchText(r) : Object.values(r).join(' ')
      return String(hay).toLowerCase().includes(q)
    })
  }, [rows, query, searchText])

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, pages)
  const visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)

  return (
    <div className="card table-card">
      <div className="table-toolbar">
        <div className="search-box">
          <Search size={16} />
          <input value={query} placeholder={searchPlaceholder}
            onChange={(e) => { setQuery(e.target.value); setPage(1) }} />
        </div>
        {toolbar}
      </div>
      {visible.length === 0 ? (
        <EmptyState title={emptyTitle} message={emptyMessage} />
      ) : (
        <>
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr>{columns.map((c) => <th key={c.key} className={c.align === 'right' ? 'align-right' : ''}>{c.label}</th>)}</tr></thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={rowKey(row)}>
                    {columns.map((c) => (
                      <td key={c.key} className={c.align === 'right' ? 'align-right' : ''}>
                        {c.render ? c.render(row) : (row[c.key] ?? '—')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pagination">
            <span>{filtered.length} record{filtered.length === 1 ? '' : 's'} · Page {safePage} of {pages}</span>
            <div>
              <button className="icon-btn" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)} aria-label="Previous page"><ChevronLeft size={18} /></button>
              <button className="icon-btn" disabled={safePage >= pages} onClick={() => setPage(safePage + 1)} aria-label="Next page"><ChevronRight size={18} /></button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export function StatCard({ icon: Icon, label, value, hint, tone = 'brown' }) {
  return (
    <div className="card stat-card">
      <div className={`stat-icon stat-${tone}`}>{Icon && <Icon size={20} />}</div>
      <div><p className="stat-label">{label}</p><p className="stat-value">{value}</p>{hint && <p className="stat-hint">{hint}</p>}</div>
    </div>
  )
}

export function BarChart({ data, formatValue = (v) => v }) {
  const max = Math.max(1, ...data.map((d) => Number(d.value) || 0))
  if (!data.length) return <EmptyState title="No data" message="No values in this period yet." />
  return (
    <div className="bar-chart">
      {data.map((d) => (
        <div className="bar-col" key={d.label}>
          <span className="bar-value">{formatValue(d.value)}</span>
          <div className="bar-track"><div className="bar-fill" style={{ height: `${Math.max(2, ((Number(d.value) || 0) / max) * 100)}%` }} /></div>
          <span className="bar-label">{d.label}</span>
        </div>
      ))}
    </div>
  )
}
