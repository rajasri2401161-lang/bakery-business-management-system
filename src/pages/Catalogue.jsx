import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchRowsSafe } from '../services/db'
import { fmtDate, inr } from '../utils/format'
import { Badge, PageHeader } from '../components/ui'
import CrudPage from '../components/CrudPage'

const activeBadge = (v) => <Badge value={v === false ? 'inactive' : 'active'} />

export function CategoriesPage() {
  return (
    <CrudPage
      title="Categories" subtitle="Group your products — cakes, breads, pastries, savouries and more."
      table="product_categories" orderBy="name" ascending
      searchPlaceholder="Search categories…"
      columns={[
        { key: 'name', label: 'Name', render: (r) => <strong>{r.name}</strong> },
        { key: 'description', label: 'Description', render: (r) => r.description || '—' },
        { key: 'is_active', label: 'Status', render: (r) => activeBadge(r.is_active) },
      ]}
      fields={[
        { name: 'name', label: 'Category name', required: true, placeholder: 'e.g. Celebration Cakes' },
        { name: 'is_active', label: 'Status', type: 'checkbox', checkboxLabel: 'Active', defaultValue: true },
        { name: 'description', label: 'Description', type: 'textarea', placeholder: 'What belongs in this category?' },
      ]}
      searchText={(r) => `${r.name} ${r.description || ''}`}
    />
  )
}

export function ProductsPage() {
  const [tab, setTab] = useState('products')
  const [categories, setCategories] = useState([])
  const [catFilter, setCatFilter] = useState('')
  const [activeFilter, setActiveFilter] = useState('')

  const loadCats = useCallback(async () => {
    setCategories(await fetchRowsSafe('product_categories', { order: 'name', ascending: true }))
  }, [])
  useEffect(() => { loadCats() }, [loadCats, tab])

  const catName = Object.fromEntries(categories.map((c) => [c.id, c.name]))

  return (
    <div>
      <PageHeader title="Products" subtitle="Your catalogue — prices, units, minimum stock and photos." />
      <div className="tabs">
        <button className={tab === 'products' ? 'tab-active' : ''} onClick={() => setTab('products')}>Products</button>
        <button className={tab === 'categories' ? 'tab-active' : ''} onClick={() => setTab('categories')}>Categories</button>
      </div>
      {tab === 'categories' ? <CategoriesPage /> : (
        <CrudPage
          header={false}
          title="Products" table="products" orderBy="name" ascending
          searchPlaceholder="Search by name or SKU…"
          toolbarExtra={(
            <>
              <select className="filter-select" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
                <option value="">All categories</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <select className="filter-select" value={activeFilter} onChange={(e) => setActiveFilter(e.target.value)}>
                <option value="">Active + inactive</option>
                <option value="active">Active only</option>
                <option value="inactive">Inactive only</option>
              </select>
            </>
          )}
          filterRows={(rows) => rows.filter((r) =>
            (!catFilter || r.category_id === catFilter) &&
            (!activeFilter || (activeFilter === 'active') === (r.is_active !== false)))}
          columns={[
            { key: 'name', label: 'Product', render: (r) => (
              <span className="cell-with-thumb">
                {r.image_url ? <img src={r.image_url} alt="" className="thumb" /> : <span className="thumb thumb-placeholder">{(r.name || '?').charAt(0)}</span>}
                <span><strong>{r.name}</strong>{r.sku && <small>SKU {r.sku}</small>}</span>
              </span>) },
            { key: 'category_id', label: 'Category', render: (r) => catName[r.category_id] || '—' },
            { key: 'unit', label: 'Unit' },
            { key: 'selling_price', label: 'Selling price', align: 'right', render: (r) => inr(r.selling_price) },
            { key: 'cost_price', label: 'Cost price', align: 'right', render: (r) => inr(r.cost_price) },
            { key: 'min_stock_level', label: 'Min stock', align: 'right' },
            { key: 'is_customizable', label: 'Customisable', render: (r) => (r.is_customizable ? 'Yes' : 'No') },
            { key: 'is_active', label: 'Status', render: (r) => activeBadge(r.is_active) },
          ]}
          fields={[
            { name: 'name', label: 'Product name', required: true, placeholder: 'e.g. Chocolate Truffle Cake 500g' },
            { name: 'category_id', label: 'Category', type: 'select', placeholder: 'Select category',
              options: categories.map((c) => ({ value: c.id, label: c.name })),
              hint: categories.length ? undefined : 'No categories yet — add one in the Categories tab first.' },
            { name: 'sku', label: 'SKU', placeholder: 'e.g. CAKE-CHOC-500' },
            { name: 'unit', label: 'Unit', placeholder: 'piece / kg / box', defaultValue: 'piece' },
            { name: 'selling_price', label: 'Selling price (₹)', type: 'number', step: '0.01', required: true },
            { name: 'cost_price', label: 'Cost price (₹)', type: 'number', step: '0.01', defaultValue: 0 },
            { name: 'min_stock_level', label: 'Minimum stock level', type: 'number', step: '0.01', defaultValue: 0 },
            { name: 'image_url', label: 'Product photo', type: 'image', uploadPrefix: 'products', full: true },
            { name: 'description', label: 'Description', type: 'textarea' },
            { name: 'is_customizable', label: 'Customisable', type: 'checkbox', checkboxLabel: 'Can be customised (flavour, message, design…)' },
            { name: 'is_active', label: 'Status', type: 'checkbox', checkboxLabel: 'Active (visible for ordering)', defaultValue: true },
          ]}
          searchText={(r) => `${r.name} ${r.sku || ''} ${catName[r.category_id] || ''}`}
        />
      )}
    </div>
  )
}

export function CustomersPage() {
  return (
    <CrudPage
      title="Customers" subtitle="Everyone who orders from your bakery, with contact details and notes."
      table="customers" orderBy="full_name" ascending
      searchPlaceholder="Search name, phone or email…"
      columns={[
        { key: 'full_name', label: 'Name', render: (r) => <strong>{r.full_name}</strong> },
        { key: 'phone', label: 'Phone', render: (r) => r.phone || '—' },
        { key: 'email', label: 'Email', render: (r) => r.email || '—' },
        { key: 'address', label: 'Address', render: (r) => r.address || '—' },
        { key: 'is_active', label: 'Status', render: (r) => activeBadge(r.is_active) },
      ]}
      fields={[
        { name: 'full_name', label: 'Full name', required: true },
        { name: 'phone', label: 'Phone', type: 'tel', placeholder: 'e.g. 98765 43210' },
        { name: 'email', label: 'Email', type: 'email' },
        { name: 'is_active', label: 'Status', type: 'checkbox', checkboxLabel: 'Active customer', defaultValue: true },
        { name: 'address', label: 'Address', type: 'textarea', placeholder: 'Delivery address' },
        { name: 'notes', label: 'Notes', type: 'textarea', placeholder: 'Preferences, allergies, usual order…' },
      ]}
      searchText={(r) => `${r.full_name} ${r.phone || ''} ${r.email || ''}`}
    />
  )
}

export function SuppliersPage() {
  const [purchaseCounts, setPurchaseCounts] = useState({})
  const [lastPurchase, setLastPurchase] = useState({})

  useEffect(() => {
    fetchRowsSafe('purchases', {}).then((rows) => {
      const counts = {}; const last = {}
      rows.forEach((p) => {
        counts[p.supplier_id] = (counts[p.supplier_id] || 0) + 1
        const d = String(p.order_date || '').slice(0, 10)
        if (d && (!last[p.supplier_id] || d > last[p.supplier_id])) last[p.supplier_id] = d
      })
      setPurchaseCounts(counts); setLastPurchase(last)
    })
  }, [])

  return (
    <CrudPage
      title="Suppliers" subtitle="Where your ingredients come from. Purchase history counts update automatically."
      table="suppliers" orderBy="name" ascending
      searchPlaceholder="Search suppliers…"
      columns={[
        { key: 'name', label: 'Supplier', render: (r) => <strong>{r.name}</strong> },
        { key: 'contact_person', label: 'Contact person', render: (r) => r.contact_person || '—' },
        { key: 'phone', label: 'Phone', render: (r) => r.phone || '—' },
        { key: 'email', label: 'Email', render: (r) => r.email || '—' },
        { key: 'purchases', label: 'Purchases', align: 'right', render: (r) => (
          <Link to="/purchases">{purchaseCounts[r.id] || 0}</Link>) },
        { key: 'last', label: 'Last purchase', render: (r) => fmtDate(lastPurchase[r.id]) },
        { key: 'is_active', label: 'Status', render: (r) => activeBadge(r.is_active) },
      ]}
      fields={[
        { name: 'name', label: 'Supplier name', required: true },
        { name: 'contact_person', label: 'Contact person' },
        { name: 'phone', label: 'Phone', type: 'tel' },
        { name: 'email', label: 'Email', type: 'email' },
        { name: 'is_active', label: 'Status', type: 'checkbox', checkboxLabel: 'Active supplier', defaultValue: true },
        { name: 'address', label: 'Address', type: 'textarea' },
        { name: 'notes', label: 'Notes', type: 'textarea', placeholder: 'Delivery days, credit terms…' },
      ]}
      searchText={(r) => `${r.name} ${r.contact_person || ''} ${r.phone || ''}`}
    />
  )
}
