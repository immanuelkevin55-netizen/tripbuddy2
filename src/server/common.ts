import crypto from 'node:crypto'
import type { Q } from '@/lib/db'
import { sendEmail, sendWhatsApp, type Delivery } from '@/lib/integrations/channels'

/** "Now" for a trip: sample trips carry a fixed clock so Live Mode can be explored at any time. */
export const tripNow = (t: { simulated_now: Date | null }) => (t.simulated_now ? new Date(t.simulated_now) : new Date())

export class AppError extends Error {}
export function must(cond: unknown, msg: string): asserts cond { if (!cond) throw new AppError(msg) }
export const token = (bytes = 18) => crypto.randomBytes(bytes).toString('base64url')
export const tripCode = () => 'TB-' + crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6)

export interface Trip {
  id: string; code: string; name: string; start_city: string; trip_type: string; transport_mode: string | null
  duration_days: number; accommodation_pref: string | null; budget_per_person: number; expected_members: number
  special_instructions: string | null; organiser_id: string; stage: string; destination: string | null
  start_date: string | null; end_date: string | null; depart_note: string | null; terms_version: number; theme: string
  is_sample: boolean; simulated_now: Date | null; itinerary_published_at: Date | null; itinerary_dirty: boolean
  closed_at: Date | null; created_at: Date
}
export interface Settings {
  rsvp_deadline: string | null; confirmation_deadline: string | null; advance_deadline: string | null
  cancellation_deadline: string | null; final_payment_deadline: string | null; min_participants: number; allow_family: boolean
  advance_amount: number; instalments: number; contingency_pct: number; cancellation_policy: string | null; conditions: string | null
}
export interface Member {
  id: string; trip_id: string; user_id: string; role: string; status: string; needs_reconfirmation: boolean; companions: number
  availability_note: string | null; special_requirements: string | null; share_location_until: Date | null
  full_name: string; email: string | null; phone: string | null; avatar_color: string
}
export interface TripCtx { trip: Trip; settings: Settings; me: Member; isOrganiser: boolean; members: Member[] }

/** Loads the trip as the current user. RLS decides visibility: a non-member simply gets "not found". */
export async function loadTrip(q: Q, uid: string, tripId: string): Promise<TripCtx> {
  must(/^[0-9a-f-]{36}$/.test(tripId), 'Trip not found')
  const [trip] = await q<Trip>(`select * from trips where id = $1 and deleted_at is null`, [tripId])
  must(trip, 'Trip not found')
  const [settings] = await q<Settings>(`select * from trip_settings where trip_id = $1`, [tripId])
  const members = await listMembers(q, tripId)
  const me = members.find((m) => m.user_id === uid)
  must(me, 'Trip not found')
  return { trip, settings, me, isOrganiser: trip.organiser_id === uid, members }
}
export async function listMembers(q: Q, tripId: string): Promise<Member[]> {
  return q<Member>(`select m.*, p.full_name, p.email, p.phone, p.avatar_color from trip_members m join profiles p on p.id = m.user_id
    where m.trip_id = $1 order by (m.role = 'organiser') desc, p.full_name`, [tripId])
}
/** Members who count for headcount, splits and budget maths. */
export const confirmedMembers = (members: Member[]) => members.filter((m) => m.status === 'confirmed' && !m.needs_reconfirmation)
export const activeMembers = (members: Member[]) => members.filter((m) => !['declined', 'withdrawn'].includes(m.status))

export async function audit(q: Q, uid: string, tripId: string, entity: string, entityId: string | null, action: string, detail: unknown = {}) {
  await q(`insert into audit_logs (trip_id, actor_id, entity, entity_id, action, detail) values ($1,$2,$3,$4,$5,$6::jsonb)`,
    [tripId, uid, entity, entityId, action, JSON.stringify(detail)])
}
export async function notify(q: Q, tripId: string, userIds: string[], kind: string, title: string, body: string) {
  for (const u of new Set(userIds)) await q(`select app_notify($1,$2,$3,$4,$5)`, [tripId, u, kind, title, body])
}
/**
 * In-app notification for everyone listed plus a real attempt on email / WhatsApp for members who
 * opted in. Returns what actually happened per channel so the UI never overstates delivery.
 */
export async function broadcast(q: Q, tripId: string, members: Member[], kind: string, title: string, body: string) {
  await notify(q, tripId, members.map((m) => m.user_id), kind, title, body)
  const prefs = await q<{ id: string; notification_prefs: Record<string, boolean> }>(
    `select id, notification_prefs from profiles where id = any($1::uuid[])`, [members.map((m) => m.user_id)])
  const tally = (list: Delivery[]) => list.length === 0 ? 'no opted-in recipients' : list.every((d) => d === 'not_configured') ? 'not configured'
    : `${list.filter((d) => d === 'sent').length} sent, ${list.filter((d) => d === 'failed').length} failed`
  const email: Delivery[] = [], wa: Delivery[] = []
  for (const m of members) {
    const p = prefs.find((x) => x.id === m.user_id)?.notification_prefs ?? {}
    if (p.email && m.email) {
      const d = await sendEmail(m.email, title, body); email.push(d)
      if (d !== 'not_configured') await q(`select app_notify($1,$2,$3,$4,$5,'email',$6)`, [tripId, m.user_id, kind, title, body, d])
    }
    if (p.whatsapp && m.phone) {
      const d = await sendWhatsApp(m.phone, `${title}\n${body}`); wa.push(d)
      if (d !== 'not_configured') await q(`select app_notify($1,$2,$3,$4,$5,'whatsapp',$6)`, [tripId, m.user_id, kind, title, body, d])
    }
  }
  return { inApp: members.length, email: tally(email), whatsapp: tally(wa) }
}
export const deliveryNote = (r: { inApp: number; email: string; whatsapp: string }) =>
  `Delivered in-app to ${r.inApp}. Email: ${r.email}. WhatsApp: ${r.whatsapp}.`
