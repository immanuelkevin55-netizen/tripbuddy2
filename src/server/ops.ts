import type { Q } from '@/lib/db'
import { templateItinerary, type DraftActivity } from '@/lib/domain/itinerary-template'
import { generatePackingList } from '@/lib/domain/packing'
import { todayStr } from '@/lib/time'
import { inr } from '@/lib/domain/money'
import { memberLedgers } from '@/lib/domain/budget'
import { activeMembers, audit, broadcast, confirmedMembers, deliveryNote, loadTrip, must, notify, tripNow, type Member, type TripCtx } from './common'
import { preferenceAnalysis } from './planning'
import { syncItineraryDays } from './trips'
import { storeDocument, type Upload } from './files'

// ---------- Itinerary ----------
export async function itineraryData(q: Q, tripId: string) {
  const days = await q<any>(`select * from itinerary_days where trip_id = $1 order by day_number`, [tripId])
  const acts = await q<any>(`select a.*, p.full_name as responsible_name from itinerary_activities a left join trip_members m on m.id = a.responsible_member_id left join profiles p on p.id = m.user_id
    where a.trip_id = $1 order by a.start_time nulls last, a.position`, [tripId])
  return days.map((d: any) => ({ ...d, activities: acts.filter((a: any) => a.day_id === d.id) }))
}
async function touchItinerary(q: Q, uid: string, tripId: string, action: string, detail: unknown) {
  const [t] = await q<any>(`select itinerary_published_at from trips where id = $1`, [tripId])
  if (t?.itinerary_published_at) await q(`update trips set itinerary_dirty = true where id = $1`, [tripId])
  // Edits to a plan members have already seen are always recorded.
  await audit(q, uid, tripId, 'itinerary', null, action, { ...(detail as object), after_publication: !!t?.itinerary_published_at })
}
export interface ActivityInput { dayId: string; title: string; start?: string; end?: string; location?: string; travelMinutes?: number; estCost?: number; bookingRequired?: boolean; responsibleMemberId?: string | null; notes?: string }
export async function saveActivity(q: Q, uid: string, tripId: string, id: string | null, i: ActivityInput) {
  must(i.title?.trim(), 'Name the activity')
  if (i.start && i.end) must(i.end > i.start, 'The end time must be after the start time')
  const vals = [i.dayId, i.title.trim(), i.start || null, i.end || null, i.location || null, i.travelMinutes ?? 0, i.estCost ?? 0, !!i.bookingRequired, i.responsibleMemberId || null, i.notes || null]
  if (id) {
    const [before] = await q<any>(`select title, start_time, end_time, locked from itinerary_activities where id = $1 and trip_id = $2`, [id, tripId])
    must(before, 'Activity not found')
    must(!before.locked, 'This activity is locked. Unlock it before editing.')
    const r = await q(`update itinerary_activities set day_id=$3, title=$4, start_time=$5, end_time=$6, location=$7, travel_minutes=$8, est_cost=$9, booking_required=$10, responsible_member_id=$11, notes=$12 where id=$1 and trip_id=$2 returning id`, [id, tripId, ...vals])
    must(r.length, 'Only the organiser can edit the itinerary')
    await touchItinerary(q, uid, tripId, 'activity_updated', { before, after: { title: i.title, start: i.start, end: i.end } })
  } else {
    const r = await q(`insert into itinerary_activities (trip_id, day_id, title, start_time, end_time, location, travel_minutes, est_cost, booking_required, responsible_member_id, notes, source)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'manual') returning id`, [tripId, ...vals])
    must(r.length, 'Only the organiser can edit the itinerary')
    await touchItinerary(q, uid, tripId, 'activity_added', { title: i.title })
  }
}
export async function removeActivity(q: Q, uid: string, tripId: string, id: string) {
  const r = await q<any>(`delete from itinerary_activities where id = $1 and trip_id = $2 and not locked returning title`, [id, tripId])
  must(r.length, 'Activity is locked, missing, or you are not the organiser')
  await touchItinerary(q, uid, tripId, 'activity_removed', { title: r[0].title })
}
export async function toggleLock(q: Q, uid: string, tripId: string, id: string) {
  const r = await q(`update itinerary_activities set locked = not locked where id = $1 and trip_id = $2 returning id`, [id, tripId])
  must(r.length, 'Only the organiser can lock activities')
}
/** Moves an activity by swapping its time slot with its neighbour on the same day. */
export async function moveActivity(q: Q, uid: string, tripId: string, id: string, dir: 'up' | 'down') {
  const [a] = await q<any>(`select * from itinerary_activities where id = $1 and trip_id = $2`, [id, tripId])
  must(a, 'Activity not found')
  const sibs = await q<any>(`select * from itinerary_activities where day_id = $1 order by start_time nulls last, position`, [a.day_id])
  const idx = sibs.findIndex((s: any) => s.id === id)
  const other = sibs[dir === 'up' ? idx - 1 : idx + 1]
  must(other, 'Nothing to swap with')
  must(!a.locked && !other.locked, 'Locked activities keep their slot')
  await q(`update itinerary_activities set start_time = $2, end_time = $3 where id = $1`, [a.id, other.start_time, other.end_time])
  const r = await q(`update itinerary_activities set start_time = $2, end_time = $3 where id = $1 returning id`, [other.id, a.start_time, a.end_time])
  must(r.length, 'Only the organiser can rearrange the itinerary')
  await touchItinerary(q, uid, tripId, 'activities_swapped', { a: a.title, b: other.title })
}
const overlaps = (aS: string, aE: string, bS: string | null, bE: string | null) => !!bS && !!bE && aS < bE.slice(0, 5) && bS.slice(0, 5) < aE

/** Replaces every unlocked activity with a new draft. Locked activities stay, and the draft is fitted around them. */
export async function applyDraftItinerary(q: Q, uid: string, tripId: string, draft: DraftActivity[], source: 'ai' | 'template') {
  const ctx = await loadTrip(q, uid, tripId)
  must(ctx.isOrganiser, 'Only the organiser can generate the itinerary')
  await syncItineraryDays(q, tripId)
  const days = await q<any>(`select * from itinerary_days where trip_id = $1`, [tripId])
  const locked = await q<any>(`select * from itinerary_activities where trip_id = $1 and locked`, [tripId])
  await q(`delete from itinerary_activities where trip_id = $1 and not locked`, [tripId])
  let added = 0, skipped = 0
  for (const [pos, a] of draft.entries()) {
    const day = days.find((d: any) => d.day_number === a.day)
    if (!day) continue
    if (locked.some((l: any) => l.day_id === day.id && overlaps(a.start, a.end, l.start_time, l.end_time))) { skipped++; continue }
    await q(`insert into itinerary_activities (trip_id, day_id, title, start_time, end_time, location, travel_minutes, est_cost, booking_required, notes, source, position)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [tripId, day.id, a.title, a.start, a.end, a.location, a.travelMinutes, a.estCost, a.bookingRequired, a.notes, source, pos])
    added++
  }
  await touchItinerary(q, uid, tripId, 'regenerated', { source, added, kept_locked: locked.length, skipped_for_locked: skipped })
  return `${source === 'ai' ? 'AI draft' : 'Template draft (no AI key configured)'}: ${added} activities added, ${locked.length} locked kept${skipped ? `, ${skipped} skipped because they clashed with locked ones` : ''}. Costs and timings are estimates — review before publishing.`
}
export async function itineraryContext(q: Q, ctx: TripCtx) {
  const { analysis } = await preferenceAnalysis(q, ctx)
  const [dest] = await q<any>(`select kind from destination_options where trip_id = $1 and is_final`, [ctx.trip.id])
  return {
    days: ctx.trip.duration_days, destination: ctx.trip.destination ?? 'the destination', startCity: ctx.trip.start_city, kind: dest?.kind ?? ctx.trip.theme,
    headcount: confirmedMembers(ctx.members).length,
    popular: analysis.stats.filter((s) => s.pct >= 40).map((s) => s.option),
    avoid: analysis.stats.filter((s) => s.category === 'activity' && s.pct < 25).map((s) => s.option),
    overnightDeparture: /night/i.test(ctx.trip.depart_note ?? ''),
  }
}
export async function generateTemplateItinerary(q: Q, uid: string, tripId: string) {
  const ctx = await loadTrip(q, uid, tripId)
  must(ctx.trip.destination, 'Finalise the destination first')
  return applyDraftItinerary(q, uid, tripId, templateItinerary(await itineraryContext(q, ctx)), 'template')
}
export async function publishItinerary(q: Q, uid: string, tripId: string) {
  const ctx = await loadTrip(q, uid, tripId)
  must(ctx.isOrganiser, 'Only the organiser can publish the itinerary')
  const update = !!ctx.trip.itinerary_published_at
  await q(`update trips set itinerary_published_at = now(), itinerary_dirty = false where id = $1`, [tripId])
  await audit(q, uid, tripId, 'itinerary', null, update ? 'republished' : 'published')
  const r = await broadcast(q, tripId, activeMembers(ctx.members), 'itinerary', update ? 'Itinerary updated' : 'Itinerary published', update ? 'The plan changed after it was first shared. Please take a look.' : 'The day-by-day plan is ready to view.')
  return `Itinerary ${update ? 'update ' : ''}published. ${deliveryNote(r)}`
}

// ---------- Bookings ----------
export interface BookingInput { type: string; title: string; supplierName?: string; supplierContact?: string; reference?: string; amount?: number; advancePaid?: number; paymentDeadline?: string; status?: string; cancellationTerms?: string; notes?: string }
export async function saveBooking(q: Q, uid: string, tripId: string, id: string | null, i: BookingInput) {
  must(i.title?.trim(), 'Name the booking')
  const vals = [i.type || 'other', i.title.trim(), i.supplierName || null, i.supplierContact || null, i.reference || null, i.amount ?? 0, i.advancePaid ?? 0, i.paymentDeadline || null, i.cancellationTerms || null, i.notes || null]
  if (id) {
    const r = await q(`update bookings set type=$3, title=$4, supplier_name=$5, supplier_contact=$6, reference=$7, amount=$8, advance_paid=$9, payment_deadline=$10, cancellation_terms=$11, notes=$12 where id=$1 and trip_id=$2 returning id`, [id, tripId, ...vals])
    must(r.length, 'Only the organiser can manage bookings')
    await audit(q, uid, tripId, 'booking', id, 'updated', i)
  } else {
    const r = await q<{ id: string }>(`insert into bookings (trip_id, type, title, supplier_name, supplier_contact, reference, amount, advance_paid, payment_deadline, cancellation_terms, notes) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`, [tripId, ...vals])
    must(r.length, 'Only the organiser can manage bookings')
    await audit(q, uid, tripId, 'booking', r[0].id, 'created', { title: i.title })
  }
}
/** Status moves are manual statements by the organiser. "Booked" needs a booking reference (DB trigger) and records who vouched for it. */
export async function setBookingStatus(q: Q, uid: string, tripId: string, id: string, status: string) {
  const [b] = await q<any>(`select * from bookings where id = $1 and trip_id = $2`, [id, tripId])
  must(b, 'Booking not found')
  if (status === 'booked') must(b.reference, 'Add the supplier’s booking reference before marking this as booked')
  const r = await q(`update bookings set status = $2, approved_by = case when $2 = 'approved' then $3::uuid else approved_by end where id = $1 returning id`, [id, status, uid])
  must(r.length, 'Only the organiser can change booking status')
  await audit(q, uid, tripId, 'booking', id, 'status_changed', { title: b.title, from: b.status, to: status, verified_manually: status === 'booked' })
}
export async function addBookingDocument(q: Q, uid: string, tripId: string, bookingId: string, f: Upload) {
  const path = await storeDocument(tripId, 'bookings', f)
  const r = await q(`insert into booking_documents (trip_id, booking_id, path, filename, uploaded_by) values ($1,$2,$3,$4,$5) returning id`, [tripId, bookingId, path, f.name, uid])
  must(r.length, 'Only the organiser can attach booking documents')
}
export async function bookingData(q: Q, tripId: string) {
  const bookings = await q<any>(`select b.*, p.full_name as confirmed_by_name from bookings b left join profiles p on p.id = b.confirmed_by where b.trip_id = $1 order by b.created_at`, [tripId])
  const docs = await q<any>(`select * from booking_documents where trip_id = $1`, [tripId])
  return bookings.map((b: any) => ({ ...b, docs: docs.filter((d: any) => d.booking_id === b.id) }))
}

// ---------- Tasks ----------
export async function addTask(q: Q, uid: string, tripId: string, i: { title: string; description?: string; dueDate?: string; remindAt?: string; assignees: string[] }) {
  must(i.title?.trim(), 'Name the task')
  const r = await q<{ id: string }>(`insert into tasks (trip_id, title, description, due_date, remind_at, created_by) values ($1,$2,$3,$4,$5,$6) returning id`, [tripId, i.title.trim(), i.description || null, i.dueDate || null, i.remindAt || null, uid])
  must(r.length, 'Only the organiser can create tasks')
  for (const m of new Set(i.assignees)) await q(`insert into task_assignments (trip_id, task_id, member_id) values ($1,$2,$3)`, [tripId, r[0].id, m])
  const users = await q<{ user_id: string }>(`select user_id from trip_members where id = any($1::uuid[])`, [i.assignees])
  await notify(q, tripId, users.map((u) => u.user_id), 'task', 'New task for you', `${i.title.trim()}${i.dueDate ? ` — due ${i.dueDate}` : ''}`)
}
export async function setTaskStatus(q: Q, uid: string, tripId: string, id: string, status: string) {
  const r = await q(`update tasks set status = $3 where id = $1 and trip_id = $2 returning id`, [id, tripId, status])
  must(r.length, 'Only the organiser or the person assigned can update this task')
}
export async function removeTask(q: Q, uid: string, tripId: string, id: string) {
  const r = await q(`delete from tasks where id = $1 and trip_id = $2 returning id`, [id, tripId])
  must(r.length, 'Only the organiser can delete tasks')
}
export async function taskData(q: Q, tripId: string) {
  const tasks = await q<any>(`select * from tasks where trip_id = $1 order by (status = 'done'), due_date nulls last, created_at`, [tripId])
  const asg = await q<any>(`select a.task_id, a.member_id, p.full_name from task_assignments a join trip_members m on m.id = a.member_id join profiles p on p.id = m.user_id where a.trip_id = $1`, [tripId])
  return tasks.map((t: any) => ({ ...t, assignees: asg.filter((a: any) => a.task_id === t.id) }))
}

// ---------- Packing checklist ----------
export async function generatePackingTemplate(q: Q, uid: string, tripId: string) {
  const ctx = await loadTrip(q, uid, tripId)
  must(ctx.isOrganiser, 'Only the organiser can generate the group packing list')
  const ic = await itineraryContext(q, ctx)
  const acts = await q<{ title: string }>(`select title from itinerary_activities where trip_id = $1`, [tripId])
  const items = generatePackingList({ kind: ic.kind, days: ctx.trip.duration_days, activities: [...ic.popular, ...acts.map((a) => a.title)], transport: ctx.trip.transport_mode, accommodation: ctx.trip.accommodation_pref, needs: [] })
  let [c] = await q<{ id: string }>(`select id from checklists where trip_id = $1 and member_id is null`, [tripId])
  if (!c) [c] = await q<{ id: string }>(`insert into checklists (trip_id, member_id, title) values ($1, null, 'Group packing list') returning id`, [tripId])
  await q(`delete from checklist_items where checklist_id = $1`, [c.id])
  for (const [pos, it] of items.entries()) await q(`insert into checklist_items (trip_id, checklist_id, label, category, position) values ($1,$2,$3,$4,$5)`, [tripId, c.id, it.label, it.category, pos])
  return `Packing list generated with ${items.length} items from the destination type, trip length, transport and planned activities. Weather is not checked live.`
}
/** Each member gets their own copy of the template the first time they open it, then edits it freely. */
export async function myChecklist(q: Q, ctx: TripCtx) {
  const tripId = ctx.trip.id
  const [template] = await q<{ id: string }>(`select id from checklists where trip_id = $1 and member_id is null`, [tripId])
  let [mine] = await q<{ id: string }>(`select id from checklists where trip_id = $1 and member_id = $2`, [tripId, ctx.me.id])
  if (!mine && template && !ctx.trip.closed_at) {
    ;[mine] = await q<{ id: string }>(`insert into checklists (trip_id, member_id) values ($1,$2) returning id`, [tripId, ctx.me.id])
    await q(`insert into checklist_items (trip_id, checklist_id, label, category, position) select trip_id, $2, label, category, position from checklist_items where checklist_id = $1`, [template.id, mine.id])
  }
  const items = mine ? await q<any>(`select * from checklist_items where checklist_id = $1 order by position, label`, [mine.id]) : []
  return { hasTemplate: !!template, checklistId: mine?.id ?? null, items }
}
export async function toggleChecklistItem(q: Q, tripId: string, itemId: string) {
  const r = await q(`update checklist_items set done = not done where id = $1 and trip_id = $2 returning id`, [itemId, tripId])
  must(r.length, 'You can only tick items on your own list')
}
export async function addChecklistItem(q: Q, tripId: string, checklistId: string, label: string) {
  must(label?.trim(), 'Type an item')
  await q(`insert into checklist_items (trip_id, checklist_id, label, category, position) values ($1,$2,$3,'My additions',500)`, [tripId, checklistId, label.trim()])
}
export async function removeChecklistItem(q: Q, tripId: string, itemId: string) {
  await q(`delete from checklist_items where id = $1 and trip_id = $2`, [itemId, tripId])
}

// ---------- Readiness, reminders, announcements ----------
export async function readinessData(q: Q, ctx: TripCtx) {
  const tripId = ctx.trip.id
  const contributions = await q<any>(`select * from member_contributions where trip_id = $1`, [tripId])
  const payments = await q<any>(`select member_id, amount, status from payment_records where trip_id = $1`, [tripId])
  const refunds = await q<any>(`select member_id, amount, status from refunds where trip_id = $1`, [tripId])
  // checklist progress is exposed as counts only
  const progress = await q<any>(`select c.member_id, count(*)::int as total, count(*) filter (where i.done)::int as done from checklist_items i join checklists c on c.id = i.checklist_id where i.trip_id = $1 and c.member_id is not null group by 1`, [tripId])
  const tasks = await taskData(q, tripId)
  const bookings = await q<any>(`select id, title, status from bookings where trip_id = $1`, [tripId])
  const confirmed = confirmedMembers(ctx.members)
  const ledgers = memberLedgers(confirmed.map((m) => m.id), contributions, payments, refunds, todayStr(tripNow(ctx.trip)))
  const rows = confirmed.map((m) => {
    const l = ledgers.find((x) => x.memberId === m.id)!
    const p = progress.find((x: any) => x.member_id === m.id)
    const open = tasks.filter((t: any) => t.status !== 'done' && t.assignees.some((a: any) => a.member_id === m.id)).length
    return { member: m, paid: l.due > 0 && l.outstanding === 0, outstanding: l.outstanding, hasDue: l.due > 0, packed: p ? p.done : 0, packTotal: p ? p.total : 0, openTasks: open }
  })
  const unconfirmed = activeMembers(ctx.members).filter((m) => !confirmed.includes(m))
  const openBookings = bookings.filter((b: any) => !['booked', 'cancelled'].includes(b.status))
  const issues: string[] = []
  if (unconfirmed.length) issues.push(`${unconfirmed.length} member(s) have not confirmed`)
  if (confirmed.length < ctx.settings.min_participants) issues.push(`Only ${confirmed.length} confirmed; the minimum is ${ctx.settings.min_participants}`)
  if (rows.some((r) => r.outstanding > 0)) issues.push(`${rows.filter((r) => r.outstanding > 0).length} member(s) still owe an advance`)
  if (openBookings.length) issues.push(`${openBookings.length} booking(s) are not confirmed as booked`)
  if (!ctx.trip.itinerary_published_at) issues.push('The itinerary has not been published')
  else if (ctx.trip.itinerary_dirty) issues.push('The itinerary changed since it was last published')
  return { rows, unconfirmed, openBookings, issues, tasks }
}

export const REMINDER_TYPES: Record<string, string> = {
  confirmation: 'Trip confirmation', advance: 'Advance payment', final_payment: 'Final payment', booking: 'Booking deadlines',
  packing: 'Packing reminder', pickup: 'Pickup location', departure: 'Departure time', itinerary: 'Itinerary update', weather: 'Weather update',
}
export async function sendReminder(q: Q, uid: string, tripId: string, type: string, customText?: string) {
  const ctx = await loadTrip(q, uid, tripId)
  must(ctx.isOrganiser, 'Only the organiser can send reminders')
  must(REMINDER_TYPES[type], 'Unknown reminder')
  const t = ctx.trip
  let targets: Member[] = confirmedMembers(ctx.members), body = customText?.trim() || ''
  if (type === 'confirmation') {
    targets = activeMembers(ctx.members).filter((m) => m.status !== 'confirmed' || m.needs_reconfirmation)
    body ||= `Please confirm whether you are joining ${t.name}${ctx.settings.confirmation_deadline ? ` by ${ctx.settings.confirmation_deadline}` : ''}.`
  } else if (type === 'advance' || type === 'final_payment') {
    const rd = await readinessData(q, ctx)
    const owing = rd.rows.filter((r) => r.outstanding > 0)
    must(owing.length, 'Nobody has an outstanding amount right now')
    let sent = 0
    for (const r of owing) { await notify(q, tripId, [r.member.user_id], 'payment', REMINDER_TYPES[type] + ' reminder', body || `You have ${inr(r.outstanding)} outstanding for ${t.name}. Pay the organiser and record it on the Budget page.`); sent++ }
    await audit(q, uid, tripId, 'reminder', null, 'sent', { type, recipients: sent })
    return `${REMINDER_TYPES[type]} reminder delivered in-app to ${sent} member(s) with an outstanding amount.`
  } else if (type === 'packing') body ||= `Time to pack for ${t.destination ?? t.name}. Your checklist is on the Get ready page.`
  else if (type === 'pickup' || type === 'departure') body ||= t.depart_note ? `Departure: ${t.depart_note}` : ''
  else if (type === 'weather') must(body, 'Weather is not fetched automatically. Type the update you want to send.')
  else if (type === 'itinerary') body ||= 'The itinerary has been updated — please check the latest plan.'
  must(body, 'Type the message for this reminder (the trip has no departure note yet)')
  must(targets.length, 'There is nobody to remind')
  const r = await broadcast(q, tripId, targets, type === 'packing' ? 'packing' : 'reminder', REMINDER_TYPES[type], body)
  await audit(q, uid, tripId, 'reminder', null, 'sent', { type, recipients: targets.length, channels: r })
  return `${REMINDER_TYPES[type]}: ${deliveryNote(r)}`
}
export async function postAnnouncement(q: Q, uid: string, tripId: string, title: string, body: string) {
  const ctx = await loadTrip(q, uid, tripId)
  must(title?.trim(), 'Give the announcement a title')
  const r0 = await q<{ id: string }>(`insert into announcements (trip_id, title, body, created_by) values ($1,$2,$3,$4) returning id`, [tripId, title.trim(), body || null, uid])
  must(r0.length, 'Only the organiser can post announcements')
  const r = await broadcast(q, tripId, activeMembers(ctx.members).filter((m) => m.user_id !== uid), 'announcement', title.trim(), body || '')
  await audit(q, uid, tripId, 'announcement', r0[0].id, 'posted', { title, channels: r })
  return `Announcement posted. ${deliveryNote(r)}`
}
export async function notificationsFor(q: Q, uid: string, tripId?: string) {
  return q<any>(`select n.*, t.name as trip_name from notifications n join trips t on t.id = n.trip_id where n.user_id = $1 and n.channel = 'in_app' ${tripId ? 'and n.trip_id = $2' : ''} order by n.created_at desc limit 60`, tripId ? [uid, tripId] : [uid])
}
export async function markNotificationsRead(q: Q, uid: string, tripId?: string) {
  await q(`update notifications set read_at = now() where user_id = $1 and read_at is null ${tripId ? 'and trip_id = $2' : ''}`, tripId ? [uid, tripId] : [uid])
}
