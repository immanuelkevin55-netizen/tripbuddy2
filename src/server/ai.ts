import { z } from 'zod'
import { asUser, type Q } from '@/lib/db'
import { inr, toMinor } from '@/lib/domain/money'
import { MEMBER_STATUS } from '@/lib/domain/constants'
import type { DraftActivity } from '@/lib/domain/itinerary-template'
import { clockStr, fmtRange, fmtTime, todayStr } from '@/lib/time'
import { audit, confirmedMembers, loadTrip, must, type TripCtx } from './common'
import { addExpense, budgetData, expenseBoard, ledgerData } from './finance'
import { applyDraftItinerary, itineraryContext, itineraryData, postAnnouncement, saveActivity, sendReminder, taskData, bookingData, REMINDER_TYPES } from './ops'
import { preferenceAnalysis } from './planning'
import { updateTrip } from './trips'

export const aiConfigured = () => !!process.env.ANTHROPIC_API_KEY
const model = () => process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-6'

/** Actions the assistant may only propose. Approval by the organiser is recorded before anything runs. */
export const GOVERNED: Record<string, { label: string; executable: boolean; manual?: string }> = {
  send_announcement: { label: 'Send group announcement', executable: true },
  send_reminder: { label: 'Send reminder', executable: true },
  update_activity: { label: 'Change itinerary activity', executable: true },
  change_budget_per_person: { label: 'Change contribution per person', executable: true },
  change_dates: { label: 'Change confirmed dates', executable: false, manual: 'Pick the new dates on the Dates & Destination page; members will be asked to reconfirm.' },
  change_destination: { label: 'Change approved destination', executable: false, manual: 'Pick the new destination on the Dates & Destination page; members will be asked to reconfirm.' },
  make_booking: { label: 'Make a booking', executable: false, manual: 'Trip Buddy has no booking integration. Book with the supplier, then record the reference under Bookings.' },
  cancel_reservation: { label: 'Cancel a reservation', executable: false, manual: 'Cancel with the supplier, then set the booking to Cancelled under Bookings.' },
  initiate_payment: { label: 'Initiate a payment', executable: false, manual: 'No payment gateway is connected. Pay directly, then record it for verification on the Budget page.' },
  close_settlement: { label: 'Close the settlement', executable: false, manual: 'Review and approve the settlement on the Expenses page.' },
}

// ---------- Trip snapshot: the only facts the assistant may use ----------
export async function tripSnapshot(q: Q, ctx: TripCtx) {
  const t = ctx.trip
  const [budget, ledger, board, itinerary, tasks, bookings, prefs] = [await budgetData(q, ctx), await ledgerData(q, ctx), await expenseBoard(q, ctx),
    await itineraryData(q, t.id), await taskData(q, t.id), await bookingData(q, t.id), await preferenceAnalysis(q, ctx)]
  const name = (id: string) => ctx.members.find((m) => m.id === id)?.full_name ?? 'Unknown'
  const now = t.simulated_now ? new Date(t.simulated_now) : new Date()
  return {
    now: { date: todayStr(now), time: clockStr(now), simulated: !!t.simulated_now },
    trip: { name: t.name, stage: t.stage, destination: t.destination, start_city: t.start_city, dates: fmtRange(t.start_date, t.end_date), start_date: t.start_date, end_date: t.end_date,
      transport: t.transport_mode, accommodation: t.accommodation_pref, departure: t.depart_note, budget_per_person_inr: t.budget_per_person / 100, is_sample_data: t.is_sample, closed: !!t.closed_at },
    asking: { name: ctx.me.full_name, role: ctx.isOrganiser ? 'organiser' : 'member' },
    members: ctx.members.map((m) => {
      const l = ledger.ledgers.find((x) => x.memberId === m.id)
      return { name: m.full_name, role: m.role, status: m.needs_reconfirmation ? 'needs to reconfirm' : MEMBER_STATUS[m.status].label,
        advance_due_inr: l ? l.due / 100 : 0, advance_paid_verified_inr: l ? l.paid / 100 : 0, awaiting_verification_inr: l ? l.awaitingVerification / 100 : 0, outstanding_inr: l ? l.outstanding / 100 : 0, payment_status: l ? ledger.labels[l.status] : 'Not requested' }
    }),
    preferences: { submitted: prefs.analysis.submitted, of: prefs.analysis.eligible, top: prefs.analysis.top.map((s) => `${s.option} ${s.pct}%`), conflicts: prefs.analysis.conflicts.map((c) => `${c.a} vs ${c.b}`), not_submitted: prefs.missing.map((m) => m.full_name) },
    budget: { headcount: budget.headcount, planned_total_inr: budget.summary.totalWithContingency / 100, per_person_inr: budget.summary.perPerson / 100, target_total_inr: budget.summary.targetTotal / 100,
      lines: budget.items.filter((i: any) => i.is_group).map((i: any) => ({ category: i.category, item: i.description, amount_inr: (i.actual ?? i.quoted ?? i.estimated) / 100, basis: i.amount_stage })) },
    bookings: bookings.map((b: any) => ({ title: b.title, type: b.type, status: b.status, supplier: b.supplier_name, amount_inr: b.amount / 100, reference: b.reference })),
    itinerary: itinerary.map((d: any) => ({ day: d.day_number, date: d.date, activities: d.activities.map((a: any) => ({ id: a.id, title: a.title, start: a.start_time?.slice(0, 5), end: a.end_time?.slice(0, 5), location: a.location, travel_min: a.travel_minutes, locked: a.locked, notes: a.notes })) })),
    itinerary_published: !!t.itinerary_published_at,
    tasks: tasks.map((x: any) => ({ title: x.title, status: x.status, due: x.due_date, assignees: x.assignees.map((a: any) => a.full_name) })),
    spending: { group_spent_inr: board.totals.group / 100, group_budget_inr: board.totals.budget / 100, budget_left_inr: board.totals.budgetLeft / 100, advances_collected_inr: board.totals.advances / 100,
      advance_pool_left_inr: board.totals.poolLeft / 100, by_category: board.byCategory.map((c) => ({ category: c.category, inr: c.amount / 100 })),
      settlement_status: board.settlement?.status ?? 'not approved (live calculation)',
      transfers: (board.settlement ? board.settlementTx.map((x: any) => ({ from: x.from_member_id, to: x.to_member_id, amount: x.amount })) : board.transfers).map((x: any) => `${name(x.from)} pays ${name(x.to)} ${inr(x.amount)}`) },
  }
}
type Snapshot = Awaited<ReturnType<typeof tripSnapshot>>

// ---------- Proposals and approvals ----------
export async function proposeAction(q: Q, uid: string, tripId: string, type: string, summary: string, payload: unknown) {
  must(GOVERNED[type], `Unknown action type: ${type}`)
  const [r] = await q<{ id: string }>(`insert into ai_action_logs (trip_id, requested_by, action_type, summary, payload, status) values ($1,$2,$3,$4,$5::jsonb,'pending_approval') returning id`,
    [tripId, uid, type, summary.slice(0, 400), JSON.stringify(payload ?? {})])
  return r.id
}
export async function decideAction(q: Q, uid: string, tripId: string, actionId: string, approve: boolean) {
  const ctx = await loadTrip(q, uid, tripId)
  must(ctx.isOrganiser, 'Only the organiser can approve or reject assistant actions')
  const [a] = await q<any>(`select * from ai_action_logs where id = $1 and trip_id = $2`, [actionId, tripId])
  must(a && a.status === 'pending_approval', 'This action has already been decided')
  if (!approve) {
    await q(`update ai_action_logs set status = 'rejected', decided_by = $2, decided_at = now(), result = 'Rejected by organiser. Nothing was changed.' where id = $1`, [actionId, uid])
    return 'Rejected. Nothing was changed.'
  }
  const g = GOVERNED[a.action_type]
  let status = 'executed', result = ''
  try {
    const p = a.payload ?? {}
    if (!g?.executable) { status = 'approved'; result = `Approved, but not performed automatically. ${g?.manual ?? ''}` }
    else if (a.action_type === 'send_announcement') result = await postAnnouncement(q, uid, tripId, String(p.title ?? 'Announcement'), String(p.body ?? ''))
    else if (a.action_type === 'send_reminder') result = await sendReminder(q, uid, tripId, String(p.type), p.text ? String(p.text) : undefined)
    else if (a.action_type === 'change_budget_per_person') { await updateTrip(q, uid, tripId, { budget_per_person: toMinor(p.amount_inr) }); result = `Contribution target set to ${inr(toMinor(p.amount_inr))} per person. Confirmed members were asked to reconfirm.` }
    else if (a.action_type === 'update_activity') {
      const [act] = await q<any>(`select * from itinerary_activities where id = $1 and trip_id = $2`, [p.activity_id, tripId])
      must(act, 'The activity no longer exists')
      await saveActivity(q, uid, tripId, act.id, { dayId: act.day_id, title: p.title ?? act.title, start: p.start ?? act.start_time?.slice(0, 5), end: p.end ?? act.end_time?.slice(0, 5), location: p.location ?? act.location,
        travelMinutes: act.travel_minutes, estCost: act.est_cost, bookingRequired: act.booking_required, responsibleMemberId: act.responsible_member_id, notes: p.notes ?? act.notes })
      result = `Activity updated to “${p.title ?? act.title}”. Publish the itinerary update to notify members.`
    }
  } catch (e) { status = 'failed'; result = e instanceof Error ? e.message : 'Failed' }
  await q(`update ai_action_logs set status = $2, decided_by = $3, decided_at = now(), result = $4 where id = $1`, [actionId, status, uid, result])
  await audit(q, uid, tripId, 'ai_action', actionId, status, { type: a.action_type, summary: a.summary })
  return result
}
export async function actionLog(q: Q, tripId: string) {
  return q<any>(`select a.*, r.full_name as requested_by_name, d.full_name as decided_by_name from ai_action_logs a join profiles r on r.id = a.requested_by left join profiles d on d.id = a.decided_by where a.trip_id = $1 order by a.created_at desc limit 50`, [tripId])
}

// ---------- Conversation ----------
export async function conversation(q: Q, uid: string, tripId: string) {
  let [c] = await q<{ id: string }>(`select id from ai_conversations where trip_id = $1 and user_id = $2`, [tripId, uid])
  if (!c) [c] = await q<{ id: string }>(`insert into ai_conversations (trip_id, user_id) values ($1,$2) returning id`, [tripId, uid])
  const messages = await q<any>(`select * from ai_messages where conversation_id = $1 order by created_at`, [c.id])
  return { id: c.id, messages }
}
const save = (q: Q, tripId: string, convId: string, role: string, content: string, engine: string | null) =>
  q(`insert into ai_messages (trip_id, conversation_id, role, content, engine) values ($1,$2,$3,$4,$5)`, [tripId, convId, role, content, engine])

export async function chat(uid: string, tripId: string, text: string): Promise<{ reply: string; engine: 'claude' | 'offline' }> {
  must(text?.trim(), 'Type a question')
  const { snap, convId, history, isOrganiser } = await asUser(uid, async (q) => {
    const ctx = await loadTrip(q, uid, tripId)
    const c = await conversation(q, uid, tripId)
    await save(q, tripId, c.id, 'user', text.trim(), null)
    return { snap: await tripSnapshot(q, ctx), convId: c.id, history: c.messages.slice(-12), isOrganiser: ctx.isOrganiser }
  })
  let reply: string, engine: 'claude' | 'offline' = 'offline'
  if (aiConfigured()) {
    try { reply = await claudeReply(uid, tripId, snap, history, text.trim()); engine = 'claude' }
    catch (e) { reply = `The AI service could not be reached (${e instanceof Error ? e.message : 'error'}), so this is the offline answer.\n\n` + await offlineReply(uid, tripId, snap, text.trim(), isOrganiser) }
  } else reply = await offlineReply(uid, tripId, snap, text.trim(), isOrganiser)
  await asUser(uid, (q) => save(q, tripId, convId, 'assistant', reply, engine))
  return { reply, engine }
}

// ---------- Claude (tool calling) ----------
const SYSTEM = `You are Trip Buddy, the coordinator inside a group-trip app. Answer using ONLY the trip snapshot JSON below; it is the live database state for this user.
Rules:
- Separate clearly: what is confirmed in the data, what is pending, and what is only your recommendation.
- Never say a hotel, vehicle, ticket or payment is booked/paid unless the snapshot shows status "booked" or a verified payment. "Awaiting verification" is not paid.
- You have no live weather, prices, availability, opening hours or maps. If asked, say so and label anything you offer as an estimate or general suggestion. Never invent a venue's hours, price or availability.
- For anything that changes group commitments (dates, destination, contribution amount, bookings, payments, cancellations, group announcements or reminders, itinerary changes, closing the settlement) call propose_action. It only creates a request the organiser must approve; tell the user it is waiting for approval, not done.
- To record an expense the user describes, first make sure you know: amount, who paid, group or personal, and who shares it. Ask if any is missing. Then call record_expense. It records the expense as the current user.
- Be brief and concrete. Use names and rupee amounts from the snapshot. If the snapshot says is_sample_data, mention once that this is sample data when it matters.`

async function claudeReply(uid: string, tripId: string, snap: Snapshot, history: any[], text: string): Promise<string> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  const tools: any[] = [
    { name: 'propose_action', description: 'Create an approval request for the organiser. Nothing happens until they approve it.',
      input_schema: { type: 'object', required: ['type', 'summary'], properties: {
        type: { type: 'string', enum: Object.keys(GOVERNED) }, summary: { type: 'string', description: 'One sentence the organiser will read' },
        title: { type: 'string' }, body: { type: 'string' }, reminder_type: { type: 'string', enum: Object.keys(REMINDER_TYPES) }, text: { type: 'string' },
        activity_id: { type: 'string', description: 'id from the itinerary snapshot' }, new_title: { type: 'string' }, start: { type: 'string' }, end: { type: 'string' }, notes: { type: 'string' },
        amount_inr: { type: 'number' } } } },
    { name: 'record_expense', description: 'Record an expense paid by the current user (or, for the organiser, by a named member).',
      input_schema: { type: 'object', required: ['title', 'amount_inr', 'kind'], properties: {
        title: { type: 'string' }, amount_inr: { type: 'number' }, kind: { type: 'string', enum: ['group', 'personal'] }, category: { type: 'string' },
        paid_by: { type: 'string', description: 'member name; defaults to the current user' },
        shared_by: { type: 'array', items: { type: 'string' }, description: 'member names sharing it equally; omit for all confirmed members' } } } },
  ]
  const messages: any[] = [...history.map((m) => ({ role: m.role, content: m.content })), { role: 'user', content: text }]
  for (let turn = 0; turn < 5; turn++) {
    const res = await client.messages.create({ model: model(), max_tokens: 1200, system: `${SYSTEM}\n\nTRIP SNAPSHOT:\n${JSON.stringify(snap)}`, tools, messages })
    const uses = res.content.filter((b: any) => b.type === 'tool_use') as any[]
    if (res.stop_reason !== 'tool_use' || !uses.length) return res.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n').trim() || 'I have nothing to add.'
    messages.push({ role: 'assistant', content: res.content })
    const results: any[] = []
    for (const u of uses) {
      let out: string, isError = false
      try { out = await runTool(uid, tripId, u.name, u.input) } catch (e) { out = e instanceof Error ? e.message : 'failed'; isError = true }
      results.push({ type: 'tool_result', tool_use_id: u.id, content: out, is_error: isError })
    }
    messages.push({ role: 'user', content: results })
  }
  return 'I could not finish that request. Please try rephrasing it.'
}

async function runTool(uid: string, tripId: string, name: string, input: any): Promise<string> {
  return asUser(uid, async (q) => {
    const ctx = await loadTrip(q, uid, tripId)
    if (name === 'propose_action') {
      const payload = input.type === 'send_reminder' ? { type: input.reminder_type, text: input.text }
        : input.type === 'update_activity' ? { activity_id: input.activity_id, title: input.new_title, start: input.start, end: input.end, notes: input.notes }
        : { title: input.title, body: input.body, amount_inr: input.amount_inr, text: input.text }
      await proposeAction(q, uid, tripId, input.type, input.summary, payload)
      return 'Approval request created. Status: pending organiser approval. Nothing has been changed or sent yet.'
    }
    if (name === 'record_expense') {
      const find = (n: string) => ctx.members.find((m) => m.full_name.toLowerCase() === n.toLowerCase() || m.full_name.toLowerCase().startsWith(n.toLowerCase()))
      const payer = input.paid_by ? find(input.paid_by) : ctx.me
      must(payer, `No member called ${input.paid_by}`)
      must(payer.id === ctx.me.id || ctx.isOrganiser, 'Members can only record expenses they paid themselves')
      const shared = (input.shared_by ?? []).map((n: string) => { const m = find(n); must(m, `No member called ${n}`); return { memberId: m.id } })
      const id = await addExpense(q, uid, tripId, { title: input.title, amount: toMinor(input.amount_inr), kind: input.kind, category: input.category, paidByMemberId: payer.id, splitMethod: shared.length ? 'selected' : 'equal', participants: shared })
      await q(`insert into ai_action_logs (trip_id, requested_by, action_type, summary, payload, status, result, decided_by, decided_at) values ($1,$2,'record_expense',$3,$4::jsonb,'executed','Expense recorded',$2,now())`,
        [tripId, uid, `Recorded ${input.kind} expense “${input.title}” ${inr(toMinor(input.amount_inr))}`, JSON.stringify({ ...input, expense_id: id })])
      return `Recorded. Expense id ${id}.`
    }
    throw new Error(`Unknown tool ${name}`)
  })
}

// ---------- AI itinerary (structured output via a forced tool call) ----------
const DraftSchema = z.object({ activities: z.array(z.object({
  day: z.number().int().min(1), title: z.string().min(2).max(120), start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/),
  location: z.string().max(120).default(''), travel_minutes: z.number().int().min(0).max(600).default(0), est_cost_inr: z.number().min(0).default(0),
  booking_required: z.boolean().default(false), notes: z.string().max(300).default('') })).min(1).max(60) })

export async function generateAiItinerary(uid: string, tripId: string): Promise<string> {
  const { ctxData, snap } = await asUser(uid, async (q) => {
    const ctx = await loadTrip(q, uid, tripId)
    must(ctx.isOrganiser, 'Only the organiser can generate the itinerary')
    must(ctx.trip.destination, 'Finalise the destination first')
    return { ctxData: await itineraryContext(q, ctx), snap: await tripSnapshot(q, ctx) }
  })
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  const locked = snap.itinerary.flatMap((d) => d.activities.filter((a: any) => a.locked).map((a: any) => ({ day: d.day, ...a })))
  const res = await client.messages.create({
    model: model(), max_tokens: 4000,
    system: 'You plan relaxed, realistic group itineraries. Keep at most two outings per day, leave buffers, respect the budget and the group preferences, and keep opt-in alternatives for activities only some people want. You have no live data: do not state opening hours, ticket prices or availability as facts — put "confirm locally" in notes and treat every cost as a rough estimate in INR for the whole group. Do not schedule anything overlapping the locked activities.',
    tools: [{ name: 'submit_itinerary', description: 'Submit the day-by-day plan', input_schema: { type: 'object', required: ['activities'], properties: { activities: { type: 'array', items: { type: 'object',
      required: ['day', 'title', 'start', 'end'], properties: { day: { type: 'integer' }, title: { type: 'string' }, start: { type: 'string', description: 'HH:MM 24h' }, end: { type: 'string', description: 'HH:MM 24h' }, location: { type: 'string' },
        travel_minutes: { type: 'integer' }, est_cost_inr: { type: 'number' }, booking_required: { type: 'boolean' }, notes: { type: 'string' } } } } } } }] as any,
    tool_choice: { type: 'tool', name: 'submit_itinerary' } as any,
    messages: [{ role: 'user', content: `Plan this trip.\n${JSON.stringify({ context: ctxData, trip: snap.trip, preferences: snap.preferences, budget_left_inr: snap.spending.budget_left_inr, locked_activities: locked })}` }],
  })
  const use = res.content.find((b: any) => b.type === 'tool_use') as any
  must(use, 'The AI did not return an itinerary')
  const parsed = DraftSchema.parse(use.input)
  const draft: DraftActivity[] = parsed.activities.filter((a) => a.end > a.start && a.day <= ctxData.days).map((a) => ({ day: a.day, title: a.title, start: a.start, end: a.end, location: a.location, travelMinutes: a.travel_minutes, estCost: toMinor(a.est_cost_inr), bookingRequired: a.booking_required, notes: a.notes }))
  return asUser(uid, (q) => applyDraftItinerary(q, uid, tripId, draft, 'ai'))
}

// ---------- Offline assistant: rule-based answers from the same snapshot ----------
async function offlineReply(uid: string, tripId: string, s: Snapshot, text: string, isOrganiser: boolean): Promise<string> {
  const t = text.toLowerCase()
  const has = (...w: string[]) => w.some((x) => t.includes(x))
  const today = s.itinerary.find((d) => d.date === s.now.date)
  const sim = s.now.simulated ? ' (sample clock)' : ''
  const line = (a: any) => `• ${a.start ? fmtTime(a.start) : 'Time open'}${a.end ? '–' + fmtTime(a.end) : ''}  ${a.title}${a.location ? ` — ${a.location}` : ''}`
  const propose = async (type: string, summary: string, payload: unknown) => {
    await asUser(uid, (q) => proposeAction(q, uid, tripId, type, summary, payload))
    return isOrganiser ? 'I have prepared it as an approval request. Nothing is sent until you approve it under “Approvals” below.' : 'I have sent this to the organiser as an approval request. Nothing changes until they approve it.'
  }

  if (has('remind') && has('pay', 'advance')) {
    const owing = s.members.filter((m) => m.outstanding_inr > 0)
    if (!owing.length) return 'Nobody has an outstanding amount, so there is no one to remind.'
    return `${owing.length} member(s) have an outstanding amount: ${owing.map((m) => `${m.name} (₹${m.outstanding_inr.toLocaleString('en-IN')})`).join(', ')}.\n\n` + await propose('send_reminder', `Send advance payment reminders to ${owing.length} member(s)`, { type: 'advance' })
  }
  if (has('packing') && has('remind', 'create', 'send')) return 'The destination-specific packing list lives on the Get ready page (the organiser generates it once, each member gets a copy).\n\n' + await propose('send_reminder', 'Send a packing reminder to all confirmed members', { type: 'packing' })
  if (has('announce')) return await propose('send_announcement', `Announcement: ${text.slice(0, 120)}`, { title: 'Update from the organiser', body: text.replace(/^.*announce(ment)?:?/i, '').trim() || text })
  if (has('not paid', "hasn't paid", 'unpaid', 'who paid', 'advance', 'outstanding', 'pending payment')) {
    const due = s.members.filter((m) => m.advance_due_inr > 0)
    if (!due.length) return 'No advance has been requested yet.'
    const owing = due.filter((m) => m.outstanding_inr > 0), wait = due.filter((m) => m.awaiting_verification_inr > 0)
    return [`Advance status (verified payments only count as paid):`,
      owing.length ? `Outstanding — ${owing.map((m) => `${m.name} ₹${m.outstanding_inr.toLocaleString('en-IN')} (${m.payment_status})`).join('; ')}` : 'Everyone has paid in full.',
      wait.length ? `Awaiting organiser verification — ${wait.map((m) => `${m.name} ₹${m.awaiting_verification_inr.toLocaleString('en-IN')}`).join('; ')}` : '',
      `Paid in full — ${due.filter((m) => m.outstanding_inr === 0).length} of ${due.length}.`, isOrganiser && owing.length ? 'Say “remind people to pay” and I will prepare the reminders for your approval.' : ''].filter(Boolean).join('\n')
  }
  if (has('owe', 'settle', 'who pays')) {
    return s.spending.transfers.length ? `Settlement (${s.spending.settlement_status}):\n${s.spending.transfers.map((x) => '• ' + x).join('\n')}\nPersonal expenses are not included.` : 'Everything is square: nobody owes anybody right now.'
  }
  if (has('budget', 'spent', 'spending', 'remaining')) {
    if (has('reduce', 'cut', 'save', 'cheaper')) {
      const big = [...s.budget.lines].sort((a, b) => b.amount_inr - a.amount_inr).slice(0, 4)
      return `The biggest planned lines are where savings are possible:\n${big.map((l) => `• ${l.item} (${l.category}) — ₹${l.amount_inr.toLocaleString('en-IN')}, ${l.basis}`).join('\n')}\nI can only suggest: I do not have live prices. Lines still marked “estimated” are the easiest to renegotiate. Essentials (transport safety, dietary needs) should not be cut.`
    }
    return `Group spending so far: ₹${s.spending.group_spent_inr.toLocaleString('en-IN')} of a ₹${s.spending.group_budget_inr.toLocaleString('en-IN')} budget (${s.budget.headcount} people × ₹${s.trip.budget_per_person_inr.toLocaleString('en-IN')}). Remaining: ₹${s.spending.budget_left_inr.toLocaleString('en-IN')}.\nAdvances collected: ₹${s.spending.advances_collected_inr.toLocaleString('en-IN')}; unspent in the pool: ₹${s.spending.advance_pool_left_inr.toLocaleString('en-IN')}.\nPlanned total incl. contingency: ₹${s.budget.planned_total_inr.toLocaleString('en-IN')} (₹${s.budget.per_person_inr.toLocaleString('en-IN')} per person).`
  }
  if (has('next', 'where are we going', 'current', 'now')) {
    if (!today) return `Nothing is scheduled for ${s.now.date}${sim}. The trip dates are ${s.trip.dates}.`
    const cur = today.activities.find((a: any) => a.start <= s.now.time && a.end > s.now.time)
    const next = today.activities.find((a: any) => a.start > s.now.time)
    return [`It is ${fmtTime(s.now.time)} on day ${today.day}${sim}.`, cur ? `Now: ${cur.title}${cur.location ? ` at ${cur.location}` : ''} until ${fmtTime(cur.end)}.` : 'Nothing is scheduled right now.',
      next ? `Next: ${next.title} at ${fmtTime(next.start)}${next.location ? `, ${next.location}` : ''}${next.travel_min ? ` (about ${next.travel_min} min travel — planner’s estimate, not live traffic)` : ''}.` : 'That is the last item for today.'].join('\n')
  }
  if (has('tonight', 'today', 'plan', 'itinerary', 'schedule')) {
    const d = has('tonight') && today ? { ...today, activities: today.activities.filter((a: any) => (a.start ?? '') >= '17:00') } : today ?? s.itinerary[0]
    if (!d || !d.activities.length) return 'There is no itinerary for that yet.'
    return `${has('tonight') ? 'Tonight' : `Day ${d.day}`} (${d.date ?? 'date open'})${s.itinerary_published ? '' : ' — draft, not yet published'}:\n${d.activities.map(line).join('\n')}`
  }
  if (has('rain', 'weather')) return 'I do not have a live weather feed, so I cannot tell you the forecast. If it rains, the usual swap is to move outdoor items (viewpoints, treks, bonfire) to the next dry slot and bring forward indoor time at the stay (games, music). Tell me which activity to change and I will prepare it for organiser approval.'
  if (has('how far', 'travel time', 'distance')) return 'I do not have live maps or traffic. The itinerary shows the planner’s travel-time estimates for each activity, and each one has a navigation link you can open for a live route.'
  if (has('restaurant', 'eat', 'food nearby')) return 'I cannot look up nearby restaurants: no maps or places integration is connected. Open the navigation link on the Live page and search “restaurants” there. Group dietary needs to keep in mind are on the Preferences page.'
  if (has('confirmed', 'coming', 'not responded', 'who is in', 'participation')) {
    const by = (st: string) => s.members.filter((m) => m.status === st).map((m) => m.name)
    return [`Confirmed (${by('Confirmed').length}): ${by('Confirmed').join(', ') || '—'}`, `Tentative: ${by('Tentative').join(', ') || '—'}`, `Need to reconfirm: ${by('needs to reconfirm').join(', ') || '—'}`,
      `No response yet: ${[...by('Invited'), ...by('Viewed invitation'), ...by('Interested')].join(', ') || '—'}`, `Declined / withdrawn: ${[...by('Declined'), ...by('Withdrawn')].join(', ') || '—'}`].join('\n')
  }
  if (has('paid') && /\d/.test(t)) return 'I can see you are describing an expense. In offline mode I do not record expenses from free text, because I would have to guess whether it is a group or personal expense and who shares it. Use “Add expense” on the Expenses page: it asks for exactly those details.'
  if (has('booking', 'booked', 'hotel', 'villa', 'vehicle')) return s.bookings.length ? `Bookings on record:\n${s.bookings.map((b) => `• ${b.title} — ${b.status.replace('_', ' ')}${b.reference ? ` (ref ${b.reference})` : ''}`).join('\n')}\nOnly items marked “booked” were confirmed by the organiser with a supplier reference.` : 'No bookings have been recorded yet.'
  if (has('task', 'to do', 'todo')) return s.tasks.filter((x) => x.status !== 'done').map((x) => `• ${x.title} — ${x.assignees.join(', ') || 'unassigned'}${x.due ? `, due ${x.due}` : ''}`).join('\n') || 'No open tasks.'
  if (has('prefer', 'interest', 'like')) return s.preferences.submitted ? `From ${s.preferences.submitted} of ${s.preferences.of} members: ${s.preferences.top.join(', ')}.${s.preferences.conflicts.length ? ` Tensions to plan around: ${s.preferences.conflicts.join('; ')}.` : ''}${s.preferences.not_submitted.length ? ` Not submitted: ${s.preferences.not_submitted.join(', ')}.` : ''}` : 'No preferences have been submitted yet.'
  return `I am running in offline mode (no AI key configured), so I answer a fixed set of questions from this trip’s data: who has paid, who is confirmed, today’s or tonight’s plan, what is next, budget and spending, who owes whom, bookings, tasks and group preferences. ${isOrganiser ? 'I can also prepare payment or packing reminders and announcements for your approval.' : ''}`
}
