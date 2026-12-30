import { supabase, isSupabaseConfigured } from './supabaseClient'

export function friendlyError(err) {
  if (!err) return 'Something went wrong. Please try again.'
  const msg = err.message || String(err)
  if (!isSupabaseConfigured) return 'Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to .env.local, then restart the app.'
  if (/relation .* does not exist|Could not find the table|schema cache/i.test(msg))
    return 'The database tables are not set up yet. Please run the Supabase migrations, then refresh this page.'
  if (/function .* does not exist|Could not find the function/i.test(msg))
    return 'That database function is not set up yet. Please run the latest Supabase migrations, then try again.'
  if (/row-level security|permission denied|violates row-level/i.test(msg))
    return 'You do not have permission to do that. Ask an admin to check your role.'
  if (/duplicate key|unique constraint/i.test(msg))
    return 'A record with the same unique value (for example SKU, email or number) already exists.'
  if (/foreign key/i.test(msg))
    return 'This record is linked to other records, so it cannot be changed or deleted right now.'
  if (/invalid login credentials/i.test(msg)) return 'Incorrect email or password. Please try again.'
  if (/email not confirmed/i.test(msg)) return 'Please confirm your email first — check your inbox for the confirmation link.'
  if (/user already registered/i.test(msg)) return 'An account with this email already exists. Please log in instead.'
  if (/password should be/i.test(msg)) return 'Password is too weak. Use at least 6 characters.'
  if (/failed to fetch|network/i.test(msg)) return 'Could not reach Supabase. Check your internet connection and try again.'
  if (/bucket not found/i.test(msg)) return 'The “bakery-images” storage bucket is not set up yet. Create it in Supabase Storage, or paste an image URL instead.'
  if (/check constraint/i.test(msg)) return 'One of the values is not allowed (for example a negative quantity). Please review the form.'
  return msg
}

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase
}

/** Fetch rows; throws with a friendly message on error. */
export async function fetchRows(table, { select = '*', order, ascending = true, limit = 1000, filters } = {}) {
  let q = requireClient().from(table).select(select).limit(limit)
  if (filters) q = filters(q)
  if (order) q = q.order(order, { ascending })
  const { data, error } = await q
  if (error) throw new Error(friendlyError(error))
  return data || []
}

/** Like fetchRows but returns [] and records the error instead of throwing (for dashboards). */
export async function fetchRowsSafe(table, opts, errors) {
  try { return await fetchRows(table, opts) }
  catch (e) { if (errors) errors.push(e.message); return [] }
}

export async function insertRow(table, values) {
  const { data, error } = await requireClient().from(table).insert(values).select().single()
  if (error) throw new Error(friendlyError(error))
  return data
}

export async function insertRows(table, rows) {
  if (!rows.length) return []
  const { data, error } = await requireClient().from(table).insert(rows).select()
  if (error) throw new Error(friendlyError(error))
  return data || []
}

export async function updateRow(table, id, values) {
  const { data, error } = await requireClient().from(table).update(values).eq('id', id).select().single()
  if (error) throw new Error(friendlyError(error))
  return data
}

export async function deleteRow(table, id) {
  const { error } = await requireClient().from(table).delete().eq('id', id)
  if (error) throw new Error(friendlyError(error))
}

export async function deleteWhere(table, column, value) {
  const { error } = await requireClient().from(table).delete().eq(column, value)
  if (error) throw new Error(friendlyError(error))
}

export async function callRpc(name, params = {}) {
  const { data, error } = await requireClient().rpc(name, params)
  if (error) throw new Error(friendlyError(error))
  return data
}

export async function uploadImage(file, prefix = 'products') {
  const client = requireClient()
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '-')
  const path = `${prefix}/${Date.now()}-${safe}`
  const { error } = await client.storage.from('bakery-images').upload(path, file, { upsert: false })
  if (error) throw new Error(friendlyError(error))
  const { data } = client.storage.from('bakery-images').getPublicUrl(path)
  return data.publicUrl
}
