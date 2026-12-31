import type { Q } from '@/lib/db'
import { summariseBudget } from '@/lib/domain/budget'
import { audit, broadcast, confirmedMembers, deliveryNote, loadTrip, must, type TripCtx } from './common'
import { budgetData, expenseBoard, ledgerData } from './finance'
import { bookingData, itineraryData } from './ops'

export async function submitFeedback(q: Q, uid: string, tripId: string, i: { rating: number; feedback?: string; highlights?: string; improvements?: string }) {
  const ctx = await loadTrip(q, uid, tripId)
  must(i.rating >= 1 && i.rating <= 5, 'Choose a rating from 1 to 5')
  await q(`insert into trip_feedback (trip_id, member_id, rating, feedback, highlights, improvements) values ($1,$2,$3,$4,$5,$6)
    on conflict (member_id) do update set rating = excluded.rating, feedback = excluded.feedback, highlights = excluded.highlights, improvements = excluded.improvements`,
    [tripId, ctx.me.id, i.rating, i.feedback || null, i.highlights || null, i.improvements || null])
}

export async function reportData(q: Q, ctx: TripCtx) {
  const tripId = ctx.trip.id
  const [budget, board, ledger, bookings, itinerary] = [await budgetData(q, ctx), await expenseBoard(q, ctx), await ledgerData(q, ctx), await bookingData(q, tripId), await itineraryData(q, tripId)]
  const feedback = await q<any>(`select f.*, p.full_name from trip_feedback f join trip_members m on m.id = f.member_id join profiles p on p.id = m.user_id where f.trip_id = $1 order by f.created_at`, [tripId])
  const [media] = await q<any>(`select count(*)::int as files, count(*) filter (where mime like 'video/%')::int as videos from media_files where trip_id = $1 and deleted_at is null`, [tripId])
  const activity = await q<any>(`select a.*, p.full_name from audit_logs a join profiles p on p.id = a.actor_id where a.trip_id = $1 order by a.created_at desc limit 80`, [tripId])
  const participants = confirmedMembers(ctx.members)
  const planned = budget.summary.totalWithContingency
  const pendingTransfers = board.settlement ? board.settlementTx.filter((t: any) => t.status === 'pending') : board.transfers
  return {
    budget, board, ledger, bookings, itinerary, feedback, media, activity, participants, pendingTransfers,
    variance: { planned, target: budget.summary.targetTotal, actual: board.totals.group, vsPlan: board.totals.group - planned, vsTarget: board.totals.group - budget.summary.targetTotal },
    avgRating: feedback.length ? feedback.reduce((a: number, f: any) => a + f.rating, 0) / feedback.length : null,
  }
}

/** Closing is final: RLS policies and a trigger turn the whole trip into a read-only archive. */
export async function closeTrip(q: Q, uid: string, tripId: string) {
  const ctx = await loadTrip(q, uid, tripId)
  must(ctx.isOrganiser, 'Only the organiser can close the trip')
  const [{ n }] = await q<{ n: number }>(`select count(*)::int as n from expenses where trip_id = $1 and kind = 'group' and voided_at is null`, [tripId])
  const [s] = await q<any>(`select id from settlements where trip_id = $1 and status = 'approved'`, [tripId])
  must(n === 0 || s, 'Approve the final settlement before closing the trip')
  await q(`update trip_stages set status = 'done', completed_at = coalesce(completed_at, now()), started_at = coalesce(started_at, now()) where trip_id = $1`, [tripId])
  await audit(q, uid, tripId, 'trip', tripId, 'closed')
  const r = await broadcast(q, tripId, ctx.members.filter((m) => m.status === 'confirmed'), 'trip', `${ctx.trip.name} is closed`, 'The final report and shared memories stay available as a read-only archive.')
  await q(`update trips set stage = 'closed', closed_at = now() where id = $1`, [tripId])
  return `Trip closed and archived. ${deliveryNote(r)}`
}
export { summariseBudget }
