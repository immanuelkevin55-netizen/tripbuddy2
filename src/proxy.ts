import { NextResponse, type NextRequest } from 'next/server'

/** Supabase mode only: refreshes the auth session cookie on each request. A no-op in demo mode. */
export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key || !process.env.DATABASE_URL) return NextResponse.next()
  let response = NextResponse.next({ request })
  const { createServerClient } = await import('@supabase/ssr')
  const supabase = createServerClient(url, key, { cookies: {
    getAll: () => request.cookies.getAll(),
    setAll: (list) => { list.forEach(({ name, value }) => request.cookies.set(name, value)); response = NextResponse.next({ request }); list.forEach(({ name, value, options }) => response.cookies.set(name, value, options)) },
  } })
  await supabase.auth.getUser()
  return response
}
export const config = { matcher: ['/((?!_next/static|_next/image|icon.svg|api/files).*)'] }
