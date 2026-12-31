import type { Q } from '@/lib/db'
import { sendEmail } from '@/lib/integrations/channels'
import { AppError, audit, loadTrip, must, notify, token, type Settings, type Trip } from './common'

export const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '')
export const inviteUrl = (t: string) => `${appUrl()}/join/${t}`
export const inviteMessage = (trip: Pick<Trip, 'name'>, url: string, organiser: string) =>
  `${organiser} invited you to "${trip.name}" on Trip Buddy. Open the link to see the plan and tell us if you are in: ${url}`

export async function createInvitations(q: Q, uid: string, tripId: string, people: { name: string; email?: string }[]) {
  const ctx = await loadTrip(q, uid, tripId)
  must(ctx.isOrganiser, 'Only the organiser can invite members')
  must(people.length > 0, 'Add at least one name')
  must(people.length <= 50, 'Invite up to 50 people at a time')
  let emailed = 0, emailNotConfigured = 0
  for (const p of people) {
    const tk = token()
    let delivery = 'not_sent'
    if (p.email) {
      const d = await sendEmail(p.email, `You are invited: ${ctx.trip.name}`, inviteMessage(ctx.trip, inviteUrl(tk), ctx.me.full_name))
      delivery = d
      if (d === 'sent') emailed++
      if (d === 'not_configured') emailNotConfigured++
    }
    await q(`insert into trip_invitations (trip_id, token, invited_name, email, email_delivery, created_by) values ($1,$2,$3,$4,$5,$6)`,
      [tripId, tk, p.name.trim(), p.email?.trim() || null, delivery, uid])
  }
  await audit(q, uid, tripId, 'invitation', null, 'created', { count: people.length })
  return `${people.length} personal invitation link(s) created.` + (emailed ? ` ${emailed} emailed.` : '') +
    (emailNotConfigured ? ` Email is not configured, so ${emailNotConfigured} invitation(s) were NOT emailed — share the links yourself.` : '')
}
export async function revokeInvitation(q: Q, uid: string, tripId: string, id: string) {
  const r = await q(`update trip_invitations set status = 'revoked' where id = $1 and trip_id = $2 and status <> 'accepted' returning id`, [id, tripId])
  must(r.length, 'Invitation not found or already used')
  await audit(q, uid, tripId, 'invitation', id, 'revoked')
}

/** What a member is asked to agree to. Stored verbatim with their consent record. */
export function termsSnapshot(trip: Trip, s: Settings) {
  return {
    version: trip.terms_version, trip: trip.name, destination: trip.destination, start_date: trip.start_date, end_date: trip.end_date,
    budget_per_person: trip.budget_per_person, transport: trip.transport_mode, accommodation: trip.accommodation_pref,
    conditions: s.conditions, cancellation_policy: s.cancellation_policy, advance_amount: s.advance_amount,
    cancellation_deadline: s.cancellation_deadline,
  }
}

export interface RespondInput { status: string; companions?: number; availabilityNote?: string; specialRequirements?: string; acceptTerms?: boolean; note?: string }
/** A member answers for themselves. "confirmed" always requires explicit acceptance of the current terms. */
export async function respond(q: Q, uid: string, tripId: string, i: RespondInput) {
  const ctx = await loadTrip(q, uid, tripId)
  must(['interested', 'tentative', 'confirmed', 'declined', 'withdrawn'].includes(i.status), 'Choose a response')
  must(ctx.me.role !== 'organiser', 'The organiser is always part of the trip')
  const wasConfirmed = ctx.me.status === 'confirmed'
  if (i.status === 'withdrawn') must(wasConfirmed, 'Only a confirmed member can withdraw; choose “Decline” instead')
  if (i.status === 'declined' && wasConfirmed) i = { ...i, status: 'withdrawn' }
  const companions = ctx.settings.allow_family ? Math.max(0, Math.min(i.companions ?? ctx.me.companions, 10)) : 0
  if (i.status === 'confirmed') {
    if (!i.acceptTerms) throw new AppError('Tick the box to confirm you have read and accept the trip details and cancellation policy')
    await q(`insert into consent_records (trip_id, member_id, terms_version, status, snapshot) values ($1,$2,$3,'accepted',$4::jsonb)`,
      [tripId, ctx.me.id, ctx.trip.terms_version, JSON.stringify(termsSnapshot(ctx.trip, ctx.settings))])
  }
  await q(`update trip_members set status = $2, companions = $3, availability_note = coalesce($4, availability_note),
      special_requirements = coalesce($5, special_requirements), needs_reconfirmation = case when $2 = 'confirmed' then false else needs_reconfirmation end
    where id = $1`, [ctx.me.id, i.status, companions, i.availabilityNote ?? null, i.specialRequirements ?? null])
  await q(`insert into participation_responses (trip_id, member_id, status, note) values ($1,$2,$3,$4)`, [tripId, ctx.me.id, i.status, i.note ?? null])
  await audit(q, uid, tripId, 'trip_member', ctx.me.id, 'responded', { from: ctx.me.status, to: i.status, terms_version: ctx.trip.terms_version })
  await notify(q, tripId, [ctx.trip.organiser_id], 'rsvp', `${ctx.me.full_name}: ${i.status}`,
    i.status === 'withdrawn' ? 'They had confirmed earlier. Review their advance and any refund on the Budget page.' : 'Participation updated.')
  return i.status
}

/** Organiser housekeeping. The database refuses "confirmed" here: only the member can confirm. */
export async function organiserSetStatus(q: Q, uid: string, tripId: string, memberId: string, status: string) {
  must(['invited', 'tentative', 'declined', 'withdrawn'].includes(status), 'The organiser cannot confirm on a member’s behalf')
  const r = await q<any>(`update trip_members set status = $3 where id = $1 and trip_id = $2 and role <> 'organiser' returning id`, [memberId, tripId, status])
  must(r.length, 'Member not found')
  await audit(q, uid, tripId, 'trip_member', memberId, 'status_set_by_organiser', { status })
}

export async function setLocationSharing(q: Q, uid: string, tripId: string, hours: number) {
  const until = hours > 0 ? new Date(Date.now() + Math.min(hours, 12) * 3600_000) : null
  await q(`update trip_members set share_location_until = $3 where trip_id = $1 and user_id = $2`, [tripId, uid, until])
}

export async function memberDirectory(q: Q, tripId: string) {
  const invitations = await q<any>(`select * from trip_invitations where trip_id = $1 order by is_open_link desc, created_at`, [tripId])
  const consents = await q<any>(`select distinct on (member_id) member_id, terms_version, status, created_at from consent_records where trip_id = $1 order by member_id, created_at desc`, [tripId])
  const history = await q<any>(`select r.*, p.full_name from participation_responses r join trip_members m on m.id = r.member_id join profiles p on p.id = m.user_id where r.trip_id = $1 order by r.created_at desc limit 30`, [tripId])
  return { invitations, consents, history }
}
