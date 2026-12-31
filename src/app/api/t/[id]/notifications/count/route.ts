import { NextResponse } from 'next/server'
import { currentUserId } from '@/lib/auth'
import { asUser } from '@/lib/db'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: tripId } = await params
  const uid = await currentUserId()
  if (!uid) return NextResponse.json({ error: 'Sign in required' }, { status: 401 })
  if (!/^[0-9a-f-]{36}$/.test(tripId)) return NextResponse.json({ count: 0 })

  const [{ n }] = await asUser(uid, (q) =>
    q<{ n: number }>(
      `select count(*)::int as n from notifications where user_id = $1 and trip_id = $2 and read_at is null and channel = 'in_app'`,
      [uid, tripId],
    ),
  )
  return NextResponse.json({ count: n }, { headers: { 'Cache-Control': 'private, no-store' } })
}
