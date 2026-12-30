import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { supabase, isSupabaseConfigured } from '../services/supabaseClient'
import { friendlyError } from '../services/db'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [profileError, setProfileError] = useState('')
  const [loading, setLoading] = useState(isSupabaseConfigured)

  const loadProfile = useCallback(async (uid) => {
    if (!supabase || !uid) { setProfile(null); return }
    const { data, error } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle()
    if (error) { setProfile(null); setProfileError(friendlyError(error)); return }
    setProfileError(data ? '' : 'Your profile has not been created yet. If the database was just set up, log out and sign up again, or ask an admin to check the profiles table.')
    setProfile(data)
  }, [])

  useEffect(() => {
    if (!supabase) return undefined
    let mounted = true
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return
      const u = data.session?.user || null
      setUser(u)
      if (u) await loadProfile(u.id)
      if (mounted) setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange(async (_event, session) => {
      const u = session?.user || null
      setUser(u)
      if (u) await loadProfile(u.id)
      else { setProfile(null); setProfileError('') }
      setLoading(false)
    })
    return () => { mounted = false; sub.subscription.unsubscribe() }
  }, [loadProfile])

  const signOut = useCallback(async () => {
    if (supabase) await supabase.auth.signOut()
    setUser(null); setProfile(null)
  }, [])

  const role = profile?.role || 'viewer'
  const value = {
    user, profile, profileError, loading, role, signOut,
    refreshProfile: () => user && loadProfile(user.id),
    isConfigured: isSupabaseConfigured,
    canWrite: ['admin', 'manager', 'baker', 'staff'].includes(role),
    canManage: ['admin', 'manager'].includes(role),
    isAdmin: role === 'admin',
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
