import type { Q } from '@/lib/db'
import { BUDGET_CATEGORIES, STAGES, stageIndex } from '@/lib/domain/constants'
import { addDays, daysBetween } from '@/lib/time'
import { AppError, audit, activeMembers, broadcast, deliveryNote, loadTrip, must, token, tripCode } from './common'

export interface CreateTripInput {
  name: string; startCity: string; tripType: string; transportMode?: string; durationDays: number
  accommodationPref?: string; budgetPerPerson: number; expectedMembers: number; specialInstructions?: string
  destinations?: string[]; dateStart?: string; allowFamily?: boolean; rsvpDeadline?: string; minParticipants?: number
}
export async function createTrip(q: Q, uid: string, i: CreateTripInput): Promise<string> {
  must(i.name?.trim().length >= 2, 'Give the trip a name')
  must(i.startCity?.trim(), 'Enter the starting city')
  must(i.durationDays >= 1 && i.durationDays <= 60, 'Trip length must be between 1 and 60 days')
  const [trip] = await q<{ id: string }>(
    `insert into trips (code, name, start_city, trip_type, transport_mode, duration_days, accommodation_pref, budget_per_person,
        expected_members, special_instructions, organiser_id, stage)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'invite') returning id`,
    [tripCode(), i.name.trim(), i.startCity.trim(), i.tripType || 'friends', i.transportMode || null, i.durationDays,
      i.accommodationPref || null, i.budgetPerPerson, Math.max(i.expectedMembers || 2, 1), i.specialInstructions || null, uid])
  const id = trip.id
  await q(`insert into trip_settings (trip_id, allow_family, rsvp_deadline, min_participants) values ($1,$2,$3,$4)`,
    [id, !!i.allowFamily, i.rsvpDeadline || null, i.minParticipants || 2])
  for (const [pos, s] of STAGES.entries()) {
    await q(`insert into trip_stages (trip_id, stage_key, position, status, started_at, completed_at) values ($1,$2,$3,$4,$5,$6)`,
      [id, s.key, pos, pos === 0 ? 'done' : pos === 1 ? 'active' : 'pending', pos <= 1 ? new Date() : null, pos === 0 ? new Date() : null])
  }
  const [me] = await q<{ id: string }>(`insert into trip_members (trip_id, user_id, role, status) values ($1,$2,'organiser','confirmed') returning id`, [id, uid])
  for (const [pos, name] of BUDGET_CATEGORIES.entries()) await q(`insert into budget_categories (trip_id, name, position) values ($1,$2,$3)`, [id, name, pos])
  await q(`insert into media_folders (trip_id, name, kind, position) values ($1,'Group Memories','group',0)`, [id])
  await q(`insert into media_folders (trip_id, name, kind, owner_member_id, position) values ($1,(select full_name from profiles where id = $2),'member',$3,100)`, [id, uid, me.id])
  await q(`insert into trip_invitations (trip_id, token, is_open_link, created_by) values ($1,$2,true,$3)`, [id, token(), uid])
  for (const d of (i.destinations ?? []).map((d) => d.trim()).filter(Boolean)) {
    await q(`insert into destination_options (trip_id, name, suggested_by) values ($1,$2,$3)`, [id, d, me.id])
  }
  if (i.dateStart) {
    await q(`insert into date_options (trip_id, start_date, end_date, label, created_by) values ($1,$2,$3,'Tentative dates',$4)`,
      [id, i.dateStart, addDays(i.dateStart, i.durationDays - 1), uid])
  }
  await audit(q, uid, id, 'trip', id, 'created', { name: i.name })
  return id
}

export async function myTrips(q: Q, uid: string) {
  return q<any>(`select t.*, m.status as my_status, m.role as my_role,
      (select count(*)::int from trip_members x where x.trip_id = t.id and x.status = 'confirmed' and not x.needs_reconfirmation) as confirmed,
      (select count(*)::int from trip_members x where x.trip_id = t.id) as total
    from trips t join trip_members m on m.trip_id = t.id and m.user_id = $1 where t.deleted_at is null order by t.created_at desc`, [uid])
}

export async function updateTrip(q: Q, uid: string, tripId: string, patch: Record<string, unknown>) {
  const allowed = ['name', 'start_city', 'trip_type', 'transport_mode', 'accommodation_pref', 'budget_per_person', 'expected_members', 'special_instructions', 'depart_note', 'theme', 'duration_days']
  const keys = Object.keys(patch).filter((k) => allowed.includes(k))
  if (!keys.length) return
  const [before] = await q<any>(`select ${keys.join(', ')} from trips where id = $1`, [tripId])
  const rows = await q(`update trips set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1 returning id`, [tripId, ...keys.map((k) => patch[k])])
  must(rows.length, 'Only the organiser can change trip details')
  await audit(q, uid, tripId, 'trip', tripId, 'updated', { before, after: patch })
}
export async function updateSettings(q: Q, uid: string, tripId: string, patch: Record<string, unknown>) {
  const allowed = ['rsvp_deadline', 'confirmation_deadline', 'advance_deadline', 'cancellation_deadline', 'final_payment_deadline',
    'min_participants', 'allow_family', 'contingency_pct', 'cancellation_policy', 'conditions']
  const keys = Object.keys(patch).filter((k) => allowed.includes(k))
  if (!keys.length) return
  const rows = await q(`update trip_settings set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where trip_id = $1 returning trip_id`, [tripId, ...keys.map((k) => patch[k] === '' ? null : patch[k])])
  must(rows.length, 'Only the organiser can change trip settings')
  await audit(q, uid, tripId, 'trip_settings', tripId, 'updated', patch)
}

export async function setStage(q: Q, uid: string, tripId: string, stage: string) {
  const idx = stageIndex(stage)
  must(idx > 0, 'Unknown stage')
  must(stage !== 'closed', 'Use “Close trip” on the report page to close a trip')
  const ctx = await loadTrip(q, uid, tripId)
  must(ctx.isOrganiser, 'Only the organiser can move the trip to another stage')
  if (stage === 'live') must(ctx.trip.destination && ctx.trip.start_date, 'Finalise the dates and destination before starting Live Trip Mode')
  await q(`update trips set stage = $2 where id = $1`, [tripId, stage])
  await q(`update trip_stages set status = case when position < $2 then 'done' when position = $2 then 'active' else 'pending' end,
      started_at = case when position <= $2 then coalesce(started_at, now()) else null end,
      completed_at = case when position < $2 then coalesce(completed_at, now()) else null end where trip_id = $1`, [tripId, idx])
  await audit(q, uid, tripId, 'trip', tripId, 'stage_changed', { from: ctx.trip.stage, to: stage })
  if (stage === 'live') await broadcast(q, tripId, activeMembers(ctx.members), 'trip', `${ctx.trip.name} is live`, 'Live Trip Mode is on: today’s plan, contacts and quick expense entry are on the Live tab.')
}

/** Organiser approves the final dates and destination. Re-running it with different picks re-opens member consent (DB trigger). */
export async function finalise(q: Q, uid: string, tripId: string, dateOptionId: string | null, destinationOptionId: string | null) {
  const ctx = await loadTrip(q, uid, tripId)
  must(ctx.isOrganiser, 'Only the organiser can finalise dates and destination')
  const patch: Record<string, unknown> = {}
  if (dateOptionId) {
    const [d] = await q<any>(`select * from date_options where id = $1 and trip_id = $2`, [dateOptionId, tripId])
    must(d, 'Pick one of the proposed date ranges')
    await q(`update date_options set is_final = (id = $2) where trip_id = $1`, [tripId, dateOptionId])
    Object.assign(patch, { start_date: d.start_date, end_date: d.end_date, duration_days: daysBetween(d.start_date, d.end_date) + 1 })
  }
  if (destinationOptionId) {
    const [d] = await q<any>(`select * from destination_options where id = $1 and trip_id = $2`, [destinationOptionId, tripId])
    must(d, 'Pick one of the proposed destinations')
    await q(`update destination_options set is_final = (id = $2) where trip_id = $1`, [tripId, destinationOptionId])
    Object.assign(patch, { destination: d.name, theme: ['hill', 'beach', 'adventure', 'city'].includes(d.kind) ? d.kind : d.kind === 'nature' ? 'hill' : 'neutral' })
  }
  const keys = Object.keys(patch)
  if (!keys.length) throw new AppError('Choose a date range or a destination to finalise')
  const changed = keys.some((k) => String((ctx.trip as any)[k] ?? '') !== String(patch[k] ?? ''))
  if (!changed) return 'Nothing changed.'
  const hadConfirmed = ctx.members.filter((m) => m.status === 'confirmed' && m.role !== 'organiser')
  await q(`update trips set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1`, [tripId, ...keys.map((k) => patch[k])])
  await syncItineraryDays(q, tripId)
  await audit(q, uid, tripId, 'trip', tripId, 'finalised', { before: { destination: ctx.trip.destination, start_date: ctx.trip.start_date, end_date: ctx.trip.end_date }, after: patch })
  const [t] = await q<any>(`select destination, start_date, end_date from trips where id = $1`, [tripId])
  const what = `${t.destination ?? 'Destination to be decided'} · ${t.start_date ?? 'dates to be decided'}${t.end_date ? ' to ' + t.end_date : ''}`
  const r = await broadcast(q, tripId, activeMembers(ctx.members), 'decision', 'Trip details approved', `${what}. ${hadConfirmed.length ? 'If you had already confirmed, please review and confirm again.' : 'Please confirm your participation.'}`)
  return `Approved. ${hadConfirmed.length ? `${hadConfirmed.length} confirmed member(s) were asked to reconfirm. ` : ''}${deliveryNote(r)}`
}

/** Keeps itinerary days and day-wise media folders in step with the trip dates. Never deletes a day that has activities. */
export async function syncItineraryDays(q: Q, tripId: string) {
  const [t] = await q<any>(`select start_date, duration_days from trips where id = $1`, [tripId])
  for (let n = 1; n <= t.duration_days; n++) {
    const date = t.start_date ? addDays(t.start_date, n - 1) : null
    await q(`insert into itinerary_days (trip_id, day_number, date, title) values ($1,$2,$3,$4)
             on conflict (trip_id, day_number) do update set date = excluded.date`, [tripId, n, date, `Day ${n}`])
    const exists = await q(`select 1 from media_folders where trip_id = $1 and kind = 'day' and position = $2`, [tripId, n])
    if (!exists.length) await q(`insert into media_folders (trip_id, name, kind, position) values ($1,$2,'day',$3)`, [tripId, `Day ${n}`, n])
  }
  await q(`delete from itinerary_days d where trip_id = $1 and day_number > $2 and not exists (select 1 from itinerary_activities a where a.day_id = d.id)`, [tripId, t.duration_days])
}
