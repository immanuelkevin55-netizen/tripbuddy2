import { NextResponse } from 'next/server'
import { isDemoMode } from '@/lib/db'
import { supabaseServer } from '@/lib/auth'
import { safeNextPath } from '@/lib/safe-next'

/** Supabase email-confirmation / OAuth return URL: exchanges the code for a session cookie. */
export async function GET(req: Request) {
  const url = new URL(req.url)
  const next = safeNextPath(url.searchParams.get('next'), '/trips')
  const code = url.searchParams.get('code')
  if (!isDemoMode() && code) {
    const { error } = await (await supabaseServer()).auth.exchangeCodeForSession(code)
    if (error) {
      const q = new URLSearchParams({ error: 'That link expired or is invalid. Please try again.' })
      return NextResponse.redirect(new URL('/login?' + q.toString(), url.origin))
    }
  }
  return NextResponse.redirect(new URL(next, url.origin))
}
