import { cache } from 'react'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/auth'
import { asUser, type Q } from '@/lib/db'
import { loadTrip, type TripCtx } from '@/server/common'

/** Trip + membership for the current request. A user who is not a member gets a 404 (RLS returns nothing). */
export const tripCtx = cache(async (id: string): Promise<TripCtx & { uid: string }> => {
  const uid = await requireUser(`/t/${id}`)
  try { return { uid, ...(await asUser(uid, (q) => loadTrip(q, uid, id))) } } catch { notFound() }
})
export async function withTrip<T>(id: string, fn: (q: Q, ctx: TripCtx & { uid: string }) => Promise<T>): Promise<T> {
  const ctx = await tripCtx(id)
  return asUser(ctx.uid, (q) => fn(q, ctx))
}
export type PageProps = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }
