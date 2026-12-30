import { useCallback, useEffect, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { deleteRow, fetchRows, insertRow, updateRow, uploadImage } from '../services/db'
import { useAuth } from '../context/AuthContext'
import { toast, toastError } from '../utils/toast'
import { ConfirmDialog, DataTable, ErrorState, Field, Loading, Modal, PageHeader } from './ui'

/**
 * Config-driven CRUD list + form.
 * fields: [{ name, label, type, required, options, step, min, placeholder, hint, full,
 *            defaultValue, uploadPrefix (for type:'image'), allowNegative }]
 * columns: DataTable columns (an Actions column is appended automatically)
 * transform(values, editingRow) -> payload to save (optional)
 * onSaved(row, isNew) optional callback; extraActions(row, reload) optional
 * header=false hides the page header (for embedding in tabs)
 */
export default function CrudPage({
  title, subtitle, table, select = '*', orderBy = 'created_at', ascending = false,
  columns, fields, searchText, searchPlaceholder, transform, onSaved, extraActions,
  summary, header = true, addLabel, allowDelete = true, allowCreate = true, allowEdit = true,
  filterRows, toolbarExtra, reloadKey = 0, emptyTitle, emptyMessage,
}) {
  const { canWrite, canManage } = useAuth()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null) // null | {} new | row
  const [values, setValues] = useState({})
  const [imageFile, setImageFile] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(null)
  const [deleteBusy, setDeleteBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { setRows(await fetchRows(table, { select, order: orderBy, ascending })) }
    catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }, [table, select, orderBy, ascending])

  useEffect(() => { load() }, [load, reloadKey])

  const openForm = (row) => {
    const initial = {}
    fields.forEach((f) => {
      if (row && row[f.name] !== undefined && row[f.name] !== null) initial[f.name] = row[f.name]
      else if (f.defaultValue !== undefined) initial[f.name] = f.defaultValue
      else initial[f.name] = f.type === 'checkbox' ? false : ''
    })
    setValues(initial); setFieldErrors({}); setImageFile(null)
    setEditing(row || {})
  }

  const set = (name, value) => setValues((v) => ({ ...v, [name]: value }))

  const validate = () => {
    const errs = {}
    fields.forEach((f) => {
      const v = values[f.name]
      if (f.required && (v === '' || v === null || v === undefined)) errs[f.name] = `${f.label} is required.`
      if (f.type === 'number' && v !== '' && v !== null && v !== undefined) {
        if (Number.isNaN(Number(v))) errs[f.name] = 'Enter a valid number.'
        else if (!f.allowNegative && Number(v) < 0) errs[f.name] = 'Must be 0 or more.'
      }
      if (f.type === 'email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) errs[f.name] = 'Enter a valid email address.'
    })
    setFieldErrors(errs)
    return Object.keys(errs).length === 0
  }

  const save = async (e) => {
    e.preventDefault()
    if (saving || !validate()) return
    setSaving(true)
    try {
      const payload = {}
      for (const f of fields) {
        let v = values[f.name]
        if (f.type === 'image' && imageFile) v = await uploadImage(imageFile, f.uploadPrefix || 'products')
        if (f.type === 'number') v = v === '' || v === null ? null : Number(v)
        if (typeof v === 'string') v = v.trim() === '' ? null : v.trim()
        payload[f.name] = v
      }
      const finalPayload = transform ? transform(payload, editing.id ? editing : null) : payload
      const isNew = !editing.id
      const saved = isNew ? await insertRow(table, finalPayload) : await updateRow(table, editing.id, finalPayload)
      toast(isNew ? `${title.replace(/s$/, '')} added.` : 'Changes saved.')
      setEditing(null)
      await load()
      if (onSaved) onSaved(saved, isNew)
    } catch (err) { toastError(err.message) }
    finally { setSaving(false) }
  }

  const doDelete = async () => {
    setDeleteBusy(true)
    try {
      await deleteRow(table, deleting.id)
      toast('Record deleted.')
      setDeleting(null)
      await load()
    } catch (err) { toastError(err.message) }
    finally { setDeleteBusy(false) }
  }

  const visibleRows = filterRows ? filterRows(rows) : rows
  const allColumns = [...columns, {
    key: '_actions', label: 'Actions', align: 'right',
    render: (row) => (
      <div className="row-actions">
        {extraActions && extraActions(row, load)}
        {canWrite && allowEdit && (
          <button className="icon-btn" title="Edit" onClick={() => openForm(row)}><Pencil size={16} /></button>
        )}
        {canManage && allowDelete && (
          <button className="icon-btn icon-btn-danger" title="Delete" onClick={() => setDeleting(row)}><Trash2 size={16} /></button>
        )}
      </div>
    ),
  }]

  const addButton = canWrite && allowCreate && (
    <button className="btn btn-primary" onClick={() => openForm(null)}><Plus size={17} /> {addLabel || `Add ${title.replace(/s$/, '')}`}</button>
  )

  return (
    <div>
      {header && <PageHeader title={title} subtitle={subtitle} actions={addButton} />}
      {!header && addButton && <div className="tab-actions">{addButton}</div>}
      {!canWrite && <div className="notice">You have view-only access. Ask an admin if you need to add or edit records.</div>}
      {summary && !loading && !error && summary(rows)}
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={load} /> : (
        <DataTable columns={allColumns} rows={visibleRows} searchText={searchText}
          searchPlaceholder={searchPlaceholder} toolbar={toolbarExtra}
          emptyTitle={emptyTitle} emptyMessage={emptyMessage} />
      )}

      <Modal open={editing !== null} title={editing?.id ? `Edit ${title.replace(/s$/, '')}` : `Add ${title.replace(/s$/, '')}`}
        onClose={() => !saving && setEditing(null)} wide={fields.length > 6}>
        <form onSubmit={save} className="form-grid">
          {fields.map((f) => (
            <Field key={f.name} label={f.label} required={f.required} error={fieldErrors[f.name]} hint={f.hint} full={f.full || f.type === 'textarea'}>
              {f.type === 'textarea' ? (
                <textarea rows={3} value={values[f.name] ?? ''} placeholder={f.placeholder}
                  onChange={(e) => set(f.name, e.target.value)} />
              ) : f.type === 'select' ? (
                <select value={values[f.name] ?? ''} onChange={(e) => set(f.name, e.target.value)}>
                  <option value="">{f.placeholder || 'Select…'}</option>
                  {(f.options || []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : f.type === 'checkbox' ? (
                <span className="checkbox-row">
                  <input type="checkbox" checked={Boolean(values[f.name])} onChange={(e) => set(f.name, e.target.checked)} />
                  <span>{f.checkboxLabel || 'Yes'}</span>
                </span>
              ) : f.type === 'image' ? (
                <span className="image-field">
                  {values[f.name] && <img src={values[f.name]} alt="" className="thumb-lg" />}
                  <input type="file" accept="image/*" onChange={(e) => setImageFile(e.target.files?.[0] || null)} />
                  <input type="url" value={values[f.name] ?? ''} placeholder="…or paste an image URL"
                    onChange={(e) => set(f.name, e.target.value)} />
                </span>
              ) : (
                <input type={f.type || 'text'} value={values[f.name] ?? ''} placeholder={f.placeholder}
                  step={f.step} min={f.type === 'number' && !f.allowNegative ? 0 : undefined}
                  onChange={(e) => set(f.name, e.target.value)} />
              )}
            </Field>
          ))}
          <div className="form-actions field-full">
            <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)} disabled={saving}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog open={deleting !== null} danger busy={deleteBusy} confirmLabel="Delete"
        title="Delete this record?"
        message="This cannot be undone. If the record is linked to orders or stock history, the database will block the delete — in that case, mark it inactive instead."
        onConfirm={doDelete} onClose={() => setDeleting(null)} />
    </div>
  )
}
