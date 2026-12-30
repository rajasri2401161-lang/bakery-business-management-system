import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Bell, BookOpen, CakeSlice, CalendarDays, ClipboardList, Factory, HandCoins, LayoutDashboard,
  LogOut, Menu, Package, Receipt, ShoppingCart, Sparkles, Timer, Trash2, Truck, Users, UserCog,
  Wallet, Warehouse, Wheat, X, BarChart3, Boxes, Store,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../services/supabaseClient'
import { titleCase } from '../utils/format'

const NAV = [
  { group: 'Overview', items: [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  ] },
  { group: 'Sales', items: [
    { to: '/orders', label: 'Orders', icon: ClipboardList },
    { to: '/custom-cakes', label: 'Custom Cakes', icon: CakeSlice },
    { to: '/customers', label: 'Customers', icon: Users },
    { to: '/sales', label: 'Sales', icon: Receipt },
    { to: '/payments', label: 'Payments', icon: HandCoins },
    { to: '/deliveries', label: 'Deliveries', icon: Truck },
  ] },
  { group: 'Catalogue', items: [
    { to: '/products', label: 'Products', icon: Package },
    { to: '/categories', label: 'Categories', icon: Boxes },
    { to: '/recipes', label: 'Recipes', icon: BookOpen },
  ] },
  { group: 'Inventory & Buying', items: [
    { to: '/inventory/raw', label: 'Raw Inventory', icon: Wheat },
    { to: '/inventory/finished', label: 'Finished Inventory', icon: Warehouse },
    { to: '/expiry', label: 'Expiry Alerts', icon: Timer },
    { to: '/suppliers', label: 'Suppliers', icon: Store },
    { to: '/purchases', label: 'Purchases', icon: ShoppingCart },
  ] },
  { group: 'Operations', items: [
    { to: '/production', label: 'Production', icon: Factory },
    { to: '/waste', label: 'Waste', icon: Trash2 },
    { to: '/costing', label: 'Costing', icon: Sparkles },
    { to: '/expenses', label: 'Expenses', icon: Wallet },
  ] },
  { group: 'Insights & Admin', items: [
    { to: '/reports', label: 'Reports', icon: BarChart3 },
    { to: '/notifications', label: 'Notifications', icon: Bell },
    { to: '/users', label: 'Users & Roles', icon: UserCog },
  ] },
]

const TITLES = Object.fromEntries(NAV.flatMap((g) => g.items.map((i) => [i.to, i.label])))

export default function Layout() {
  const { user, profile, profileError, role, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const [unread, setUnread] = useState(0)
  const location = useLocation()
  const navigate = useNavigate()

  useEffect(() => { setOpen(false) }, [location.pathname])

  useEffect(() => {
    if (!supabase || !user) return undefined
    let cancelled = false
    const load = async () => {
      const { count, error } = await supabase.from('notifications')
        .select('id', { count: 'exact', head: true })
        .or(`user_id.eq.${user.id},user_id.is.null`).eq('is_read', false)
      if (!cancelled && !error) setUnread(count || 0)
    }
    load()
    const t = setInterval(load, 60000)
    return () => { cancelled = true; clearInterval(t) }
  }, [user, location.pathname])

  const logout = async () => { await signOut(); navigate('/login') }
  const displayName = profile?.full_name || user?.email || 'User'

  return (
    <div className="shell">
      {open && <div className="sidebar-overlay" onClick={() => setOpen(false)} />}
      <aside className={`sidebar ${open ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <div className="brand-icon"><CakeSlice size={22} /></div>
          <div><strong>Sweet Crust</strong><span>Bakery Management</span></div>
          <button className="icon-btn sidebar-close" onClick={() => setOpen(false)} aria-label="Close menu"><X size={20} /></button>
        </div>
        <nav className="nav">
          {NAV.map((g) => (
            <div key={g.group} className="nav-group">
              <p>{g.group}</p>
              {g.items.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.to === '/'}
                  className={({ isActive }) => `nav-link ${isActive ? 'nav-active' : ''}`}>
                  <item.icon size={18} /> {item.label}
                  {item.to === '/notifications' && unread > 0 && <span className="nav-badge">{unread}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-user">
          <div className="avatar">{displayName.charAt(0).toUpperCase()}</div>
          <div className="sidebar-user-info"><strong>{displayName}</strong><span>{titleCase(role)}</span></div>
          <button className="icon-btn" onClick={logout} title="Log out" aria-label="Log out"><LogOut size={18} /></button>
        </div>
      </aside>

      <div className="main-wrap">
        <header className="topbar">
          <button className="icon-btn hamburger" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={22} /></button>
          <h2>{TITLES[location.pathname] || 'Bakery'}</h2>
          <div className="topbar-right">
            <Link to="/notifications" className="icon-btn bell" aria-label="Notifications">
              <Bell size={20} />
              {unread > 0 && <span className="bell-badge">{unread > 99 ? '99+' : unread}</span>}
            </Link>
            <div className="topbar-user">
              <strong>{displayName}</strong><span>{titleCase(role)}</span>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={logout}><LogOut size={15} /> Log out</button>
          </div>
        </header>
        <main className="content">
          {profileError && <div className="notice notice-warn">{profileError}</div>}
          <Outlet />
        </main>
      </div>
    </div>
  )
}
