export const inr = (n) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(n) || 0)

export const num = (n, digits = 2) => {
  const v = Number(n) || 0
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: digits }).format(v)
}

export const fmtDate = (d) => {
  if (!d) return '—'
  const date = new Date(d.length === 10 ? `${d}T00:00:00` : d)
  if (Number.isNaN(date.getTime())) return String(d)
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

export const fmtDateTime = (d) => {
  if (!d) return '—'
  const date = new Date(d)
  if (Number.isNaN(date.getTime())) return String(d)
  return date.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export const fmtTime = (t) => {
  if (!t) return '—'
  const [h, m] = String(t).split(':').map(Number)
  if (Number.isNaN(h)) return String(t)
  const date = new Date(); date.setHours(h, m || 0, 0, 0)
  return date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
}

export const todayISO = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const addDaysISO = (iso, days) => {
  const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const titleCase = (s) =>
  !s ? '—' : String(s).replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase())

export const genNumber = (prefix) => {
  const d = new Date()
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  const rand = Math.floor(1000 + Math.random() * 9000)
  return `${prefix}-${stamp}-${rand}`
}

export const downloadCSV = (filename, rows) => {
  if (!rows.length) return
  const headers = Object.keys(rows[0])
  const esc = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`
  const csv = [headers.join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url; a.download = filename; a.click()
  URL.revokeObjectURL(url)
}

export const daysUntil = (iso) => {
  if (!iso) return null
  const a = new Date(`${todayISO()}T00:00:00`)
  const b = new Date(`${String(iso).slice(0, 10)}T00:00:00`)
  return Math.round((b - a) / 86400000)
}
