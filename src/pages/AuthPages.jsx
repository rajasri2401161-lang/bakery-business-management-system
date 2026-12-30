import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { CakeSlice, Database } from 'lucide-react'
import { supabase, isSupabaseConfigured } from '../services/supabaseClient'
import { friendlyError } from '../services/db'
import { useAuth } from '../context/AuthContext'
import { Field } from '../components/ui'

function SetupMessage() {
  return (
    <div className="notice notice-warn">
      <Database size={18} />
      <span>Supabase is not configured yet. Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> to <code>.env.local</code>, then restart the app.</span>
    </div>
  )
}

function AuthShell({ title, subtitle, children, footer }) {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand"><div className="brand-icon"><CakeSlice size={24} /></div>
          <div><strong>Sweet Crust</strong><span>Bakery Business Management</span></div>
        </div>
        <h1>{title}</h1>
        <p className="auth-subtitle">{subtitle}</p>
        {!isSupabaseConfigured && <SetupMessage />}
        {children}
        <p className="auth-footer">{footer}</p>
      </section>
    </main>
  )
}

export function LoginPage() {
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (!loading && user) return <Navigate to="/" replace />

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    if (!email.trim() || !password) { setError('Please enter your email and password.'); return }
    setBusy(true); setError('')
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (err) setError(friendlyError(err))
    else navigate('/')
  }

  return (
    <AuthShell title="Welcome back" subtitle="Log in to manage orders, stock and production."
      footer={<>New here? <Link to="/signup">Create an account</Link></>}>
      <form onSubmit={submit} className="auth-form">
        {error && <div className="notice notice-error">{error}</div>}
        <Field label="Email" required>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@bakery.com" />
        </Field>
        <Field label="Password" required>
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" />
        </Field>
        <button className="btn btn-primary btn-block" disabled={busy || !isSupabaseConfigured}>
          {busy ? 'Logging in…' : 'Log in'}
        </button>
      </form>
    </AuthShell>
  )
}

export function SignupPage() {
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  if (!loading && user) return <Navigate to="/" replace />

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    if (!fullName.trim()) { setError('Please enter your full name.'); return }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Please enter a valid email address.'); return }
    if (password.length < 6) { setError('Password must be at least 6 characters.'); return }
    setBusy(true); setError(''); setMessage('')
    const { data, error: err } = await supabase.auth.signUp({
      email: email.trim(), password,
      options: { data: { full_name: fullName.trim() } },
    })
    setBusy(false)
    if (err) { setError(friendlyError(err)); return }
    if (data.session) navigate('/')
    else setMessage('Account created! Please check your email and click the confirmation link, then log in.')
  }

  return (
    <AuthShell title="Create your account"
      subtitle="The very first user becomes the admin. Everyone who signs up after that starts as staff — an admin can change roles later under Users & Roles. Email confirmation may be required, depending on your Supabase settings."
      footer={<>Already have an account? <Link to="/login">Log in</Link></>}>
      <form onSubmit={submit} className="auth-form">
        {error && <div className="notice notice-error">{error}</div>}
        {message && <div className="notice notice-success">{message}</div>}
        <Field label="Full name" required>
          <input autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="e.g. Priya Sharma" />
        </Field>
        <Field label="Email" required>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@bakery.com" />
        </Field>
        <Field label="Password" required hint="At least 6 characters.">
          <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Choose a password" />
        </Field>
        <button className="btn btn-primary btn-block" disabled={busy || !isSupabaseConfigured}>
          {busy ? 'Creating account…' : 'Sign up'}
        </button>
      </form>
    </AuthShell>
  )
}
