import { NextResponse } from 'next/server'
import { isDemoMode } from '@/lib/db'
import { supabaseServer } from '@/lib/auth'

/** Supabase email-confirmation / OAuth return URL: exchanges the code for a session cookie. */
export async function GET(req: Request) {
  const url = new URL(req.url)
  const next = url.searchParams.get('next') || '/trips'
  const code = url.searchParams.get('code')
  if (!isDemoMode() && code) await (await supabaseServer()).auth.exchangeCodeForSession(code)
  return NextResponse.redirect(new URL(next.startsWith('/') ? next : '/trips', url.origin))
}
