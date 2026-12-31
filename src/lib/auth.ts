import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { asSystem, asUser, isDemoMode } from '@/lib/db'

const DEMO_COOKIE = 'tb_demo_user'

export async function supabaseServer() {
  const { createServerClient } = await import('@supabase/ssr')
  const store = await cookies()
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => { try { list.forEach(({ name, value, options }) => store.set(name, value, options)) } catch { /* read-only in server components */ } },
    },
  })
}

export async function currentUserId(): Promise<string | null> {
  if (isDemoMode()) {
    const id = (await cookies()).get(DEMO_COOKIE)?.value
    if (!id || !/^[0-9a-f-]{36}$/.test(id)) return null
    const rows = await asSystem((q) => q(`select 1 from auth.users where id = $1`, [id]))
    return rows.length ? id : null
  }
  const sb = await supabaseServer()
  const { data } = await sb.auth.getUser()
  return data.user?.id ?? null
}
export async function requireUser(next?: string): Promise<string> {
  const id = await currentUserId()
  if (!id) redirect('/login' + (next ? `?next=${encodeURIComponent(next)}` : ''))
  return id
}
export interface Profile { id: string; full_name: string; email: string | null; phone: string | null; avatar_color: string; notification_prefs: Record<string, boolean> }
export async function currentProfile(): Promise<Profile | null> {
  const id = await currentUserId()
  if (!id) return null
  const rows = await asUser(id, (q) => q<Profile>(`select * from profiles where id = $1`, [id]))
  return rows[0] ?? null
}

// ---- Demo sign-in: local personas, no passwords. Never enabled when Supabase is configured. ----
export async function demoSignIn(userId: string) {
  if (!isDemoMode()) throw new Error('Demo sign-in is disabled')
  ;(await cookies()).set(DEMO_COOKIE, userId, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 30 })
}
export async function demoCreateUser(name: string, email?: string): Promise<string> {
  if (!isDemoMode()) throw new Error('Demo sign-in is disabled')
  const colors = ['#5b7a6a', '#8a6d4f', '#4f6d8a', '#8a4f5e', '#6a5b8a', '#4f8a7e', '#a0713a']
  const rows = await asSystem((q) => q<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id`,
    [email || null, JSON.stringify({ full_name: name, avatar_color: colors[Math.floor(Math.random() * colors.length)] })]))
  return rows[0].id
}
export async function demoPersonas() {
  if (!isDemoMode()) return []
  return asSystem((q) => q<{ id: string; full_name: string; avatar_color: string; role: string | null }>(
    `select p.id, p.full_name, p.avatar_color,
            (select string_agg(distinct m.role, ',') from trip_members m where m.user_id = p.id) as role
     from profiles p order by (select min(joined_at) from trip_members m where m.user_id = p.id) nulls last, p.created_at`))
}
export async function signOut() {
  if (isDemoMode()) (await cookies()).delete(DEMO_COOKIE)
  else await (await supabaseServer()).auth.signOut()
}
