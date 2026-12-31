'use server'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { isRedirectError } from 'next/dist/client/components/redirect-error'
import { asUser, friendlyDbError, isDemoMode, type Q } from '@/lib/db'
import { demoCreateUser, demoSignIn, requireUser, signOut, supabaseServer } from '@/lib/auth'
import { safeNextPath } from '@/lib/safe-next'
import { toMinor } from '@/lib/domain/money'
import { PREF_OPTIONS, type PrefCategory } from '@/lib/domain/constants'
import type { SplitMethod } from '@/lib/domain/split'
import * as trips from '@/server/trips'
import * as members from '@/server/members'
import * as planning from '@/server/planning'
import * as finance from '@/server/finance'
import * as ops from '@/server/ops'
import * as media from '@/server/media'
import * as closure from '@/server/closure'
import * as ai from '@/server/ai'
import { fileFromForm } from '@/server/files'

// ---------- helpers ----------
const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim()
const opt = (fd: FormData, k: string) => s(fd, k) || undefined
const num = (fd: FormData, k: string) => (s(fd, k) === '' ? undefined : Number(s(fd, k)))
const money = (fd: FormData, k: string) => (s(fd, k) === '' ? undefined : toMinor(s(fd, k)))
const on = (fd: FormData, k: string) => ['on', 'true', '1'].includes(s(fd, k))
const list = (fd: FormData, k: string) => fd.getAll(k).map(String).filter(Boolean)

async function flash(type: 'ok' | 'err', msg: string) {
  ;(await cookies()).set('tb_flash', JSON.stringify({ type, msg: msg.slice(0, 600), at: Date.now() }), { path: '/', maxAge: 30 })
}
/** Runs a service as the signed-in user inside one transaction, then reports the outcome as a toast. */
async function run(fd: FormData, fn: (q: Q, uid: string, tripId: string) => Promise<string | void>, ok: string | null = 'Saved') {
  const uid = await requireUser()
  try {
    const msg = await asUser(uid, (q) => fn(q, uid, s(fd, 'tripId')))
    if (msg || ok) await flash('ok', (msg || ok)!)
  } catch (e) {
    if (isRedirectError(e)) throw e
    await flash('err', friendlyDbError(e))
  }
  revalidatePath('/', 'layout')
}

// ---------- auth & profile ----------
export async function demoSignInAction(fd: FormData) {
  await demoSignIn(s(fd, 'userId'))
  redirect(s(fd, 'next') || '/trips')
}
export async function demoCreateAction(fd: FormData) {
  const name = s(fd, 'name')
  if (name.length < 2) { await flash('err', 'Enter your name'); redirect('/login') }
  await demoSignIn(await demoCreateUser(name, opt(fd, 'email')))
  redirect(s(fd, 'next') || '/trips')
}
export async function passwordAuthAction(fd: FormData) {
  if (isDemoMode()) redirect('/login')
  const sb = await supabaseServer()
  const email = s(fd, 'email')
  const password = String(fd.get('password') ?? '')
  const mode = s(fd, 'mode') === 'signup' ? 'signup' : s(fd, 'mode') === 'reset' ? 'reset' : 'signin'
  const next = safeNextPath(s(fd, 'next'), '/trips')
  const back = (params: Record<string, string>) => {
    const q = new URLSearchParams({ mode, ...(next !== '/trips' ? { next } : {}), ...params })
    redirect('/login?' + q.toString())
  }
  const callbackUrl = `${members.appUrl()}/auth/callback?next=${encodeURIComponent(next)}`

  if (mode === 'reset') {
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${members.appUrl()}/auth/callback?next=/settings` })
    if (error) back({ error: error.message })
    back({ mode: 'signin', message: 'If an account exists for that email, we sent a password reset link.' })
  }

  const res = mode === 'signup'
    ? await sb.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: callbackUrl,
          data: { full_name: s(fd, 'name') || email.split('@')[0] },
        },
      })
    : await sb.auth.signInWithPassword({ email, password })

  if (res.error) back({ error: res.error.message })
  if (!res.data.session) {
    back({ mode: 'signin', message: 'Check your inbox to confirm your email, then sign in.' })
  }
  redirect(next)
}
export async function signOutAction() { await signOut(); redirect('/') }
export async function updateProfileAction(fd: FormData) {
  const uid = await requireUser()
  try {
    await asUser(uid, (q) => q(`update profiles set full_name = $2, phone = $3, notification_prefs = $4::jsonb where id = $1`,
      [uid, s(fd, 'full_name') || 'Traveller', opt(fd, 'phone') ?? null, JSON.stringify({ in_app: true, email: on(fd, 'email'), whatsapp: on(fd, 'whatsapp') })]))
    await flash('ok', 'Profile saved')
  } catch (e) { await flash('err', friendlyDbError(e)) }
  revalidatePath('/', 'layout')
}

// ---------- trip ----------
export async function createTripAction(fd: FormData) {
  const uid = await requireUser()
  let id: string
  try {
    id = await asUser(uid, (q) => trips.createTrip(q, uid, {
      name: s(fd, 'name'), startCity: s(fd, 'startCity'), tripType: s(fd, 'tripType'), transportMode: opt(fd, 'transportMode'), durationDays: num(fd, 'durationDays') ?? 3,
      accommodationPref: opt(fd, 'accommodationPref'), budgetPerPerson: money(fd, 'budgetPerPerson') ?? 0, expectedMembers: num(fd, 'expectedMembers') ?? 2,
      specialInstructions: opt(fd, 'specialInstructions'), destinations: s(fd, 'destinations').split(/[,\n]/), dateStart: opt(fd, 'dateStart'),
      allowFamily: on(fd, 'allowFamily'), rsvpDeadline: opt(fd, 'rsvpDeadline'), minParticipants: num(fd, 'minParticipants') }))
  } catch (e) { await flash('err', friendlyDbError(e)); redirect('/trips/new') }
  await flash('ok', 'Trip created. Next: invite your people.')
  redirect(`/t/${id}/members`)
}
export const updateTripAction = async (fd: FormData) => run(fd, (q, uid, t) => trips.updateTrip(q, uid, t, {
  ...(fd.has('name') && { name: s(fd, 'name') }), ...(fd.has('start_city') && { start_city: s(fd, 'start_city') }), ...(fd.has('transport_mode') && { transport_mode: s(fd, 'transport_mode') }),
  ...(fd.has('accommodation_pref') && { accommodation_pref: s(fd, 'accommodation_pref') }), ...(fd.has('depart_note') && { depart_note: s(fd, 'depart_note') }),
  ...(fd.has('theme') && { theme: s(fd, 'theme') }), ...(fd.has('special_instructions') && { special_instructions: s(fd, 'special_instructions') }),
  ...(fd.has('budget_per_person') && { budget_per_person: money(fd, 'budget_per_person') ?? 0 }) }))
export const updateSettingsAction = async (fd: FormData) => run(fd, (q, uid, t) => trips.updateSettings(q, uid, t, {
  rsvp_deadline: s(fd, 'rsvp_deadline'), confirmation_deadline: s(fd, 'confirmation_deadline'), advance_deadline: s(fd, 'advance_deadline'), cancellation_deadline: s(fd, 'cancellation_deadline'),
  final_payment_deadline: s(fd, 'final_payment_deadline'), min_participants: num(fd, 'min_participants') ?? 2, allow_family: on(fd, 'allow_family'), contingency_pct: num(fd, 'contingency_pct') ?? 5,
  cancellation_policy: s(fd, 'cancellation_policy'), conditions: s(fd, 'conditions') }))
export const setStageAction = async (fd: FormData) => run(fd, (q, uid, t) => trips.setStage(q, uid, t, s(fd, 'stage')), 'Trip stage updated')
export const finaliseAction = async (fd: FormData) => run(fd, (q, uid, t) => trips.finalise(q, uid, t, opt(fd, 'dateOptionId') ?? null, opt(fd, 'destinationOptionId') ?? null))

// ---------- members ----------
export const inviteAction = async (fd: FormData) => run(fd, (q, uid, t) => members.createInvitations(q, uid, t,
  s(fd, 'people').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const m = l.match(/^(.*?)[,\s]+(\S+@\S+)$/); return m ? { name: m[1].trim() || m[2], email: m[2] } : { name: l } })))
export const revokeInviteAction = async (fd: FormData) => run(fd, (q, uid, t) => members.revokeInvitation(q, uid, t, s(fd, 'id')), 'Invitation revoked')
export async function joinAction(fd: FormData) {
  const tk = s(fd, 'token')
  const uid = await requireUser(`/join/${tk}`)
  let tripId: string
  try { tripId = (await asUser(uid, (q) => q<{ id: string }>(`select accept_invitation($1) as id`, [tk])))[0].id }
  catch (e) { await flash('err', friendlyDbError(e)); redirect(`/join/${tk}`) }
  redirect(`/t/${tripId}/members?welcome=1`)
}
export const respondAction = async (fd: FormData) => run(fd, async (q, uid, t) => {
  const st = await members.respond(q, uid, t, { status: s(fd, 'status'), companions: num(fd, 'companions'), availabilityNote: opt(fd, 'availabilityNote'), specialRequirements: opt(fd, 'specialRequirements'), acceptTerms: on(fd, 'acceptTerms') })
  return st === 'confirmed' ? 'You are confirmed. Your acceptance of the trip details has been recorded.' : `Response saved: ${st}.`
})
export const organiserStatusAction = async (fd: FormData) => run(fd, (q, uid, t) => members.organiserSetStatus(q, uid, t, s(fd, 'memberId'), s(fd, 'status')), 'Status updated')

// ---------- preferences & polls ----------
export const savePrefsAction = async (fd: FormData) => run(fd, (q, uid, t) => planning.savePreferences(q, uid, t, {
  answers: Object.fromEntries((Object.keys(PREF_OPTIONS) as PrefCategory[]).map((c) => [c, list(fd, c)])),
  budgetMin: money(fd, 'budgetMin') ?? null, budgetMax: money(fd, 'budgetMax') ?? null, comfortOverCost: on(fd, 'comfortOverCost'), prefersEconomy: on(fd, 'prefersEconomy'),
  likes: opt(fd, 'likes'), dislikes: opt(fd, 'dislikes'), restrictions: opt(fd, 'restrictions') }), 'Preferences saved. Thank you!')
export const addDateAction = async (fd: FormData) => run(fd, (q, uid, t) => planning.addDateOption(q, uid, t, s(fd, 'start'), s(fd, 'end'), opt(fd, 'label')), 'Date option added')
export const removeDateAction = async (fd: FormData) => run(fd, (q, uid, t) => planning.removeDateOption(q, uid, t, s(fd, 'id')), 'Removed')
export const voteDatesAction = async (fd: FormData) => run(fd, async (q, uid, t) => {
  for (const [k, v] of fd.entries()) if (k.startsWith('vote_') && v) await planning.voteDate(q, uid, t, k.slice(5), String(v), opt(fd, 'comment_' + k.slice(5)))
}, 'Your availability is saved')
const destInput = (fd: FormData) => ({ name: s(fd, 'name'), kind: s(fd, 'kind') || 'other', description: opt(fd, 'description'), distanceKm: num(fd, 'distanceKm') ?? null, travelHours: num(fd, 'travelHours') ?? null,
  estCost: money(fd, 'estCost') ?? null, seasonNote: opt(fd, 'seasonNote'), tags: s(fd, 'tags').split(',').map((x) => x.trim()).filter(Boolean) })
export const addDestinationAction = async (fd: FormData) => run(fd, (q, uid, t) => planning.addDestination(q, uid, t, destInput(fd)), 'Destination added to the poll')
export const updateDestinationAction = async (fd: FormData) => run(fd, (q, uid, t) => planning.updateDestination(q, uid, t, s(fd, 'id'), destInput(fd)))
export const rankDestinationsAction = async (fd: FormData) => run(fd, (q, uid, t) => planning.rankDestinations(q, uid, t,
  [...fd.entries()].filter(([k]) => k.startsWith('rank_')).map(([k, v]) => ({ optionId: k.slice(5), rank: Number(v) || 0, comment: opt(fd, 'comment_' + k.slice(5)) }))), 'Your ranking is saved')

// ---------- budget & payments ----------
export const addBudgetItemAction = async (fd: FormData) => run(fd, (q, uid, t) => finance.addBudgetItem(q, uid, t, { categoryId: s(fd, 'categoryId'), description: s(fd, 'description'), estimated: money(fd, 'estimated') ?? 0,
  quoted: money(fd, 'quoted') ?? null, isGroup: !on(fd, 'personal'), responsibleMemberId: opt(fd, 'responsibleMemberId') ?? null }), 'Budget line added')
export const updateBudgetItemAction = async (fd: FormData) => run(fd, (q, uid, t) => finance.updateBudgetItem(q, uid, t, s(fd, 'id'), { description: s(fd, 'description'), estimated: money(fd, 'estimated'),
  quoted: money(fd, 'quoted') ?? null, actual: money(fd, 'actual') ?? null, amountStage: s(fd, 'amountStage') }), 'Budget line updated')
export const removeBudgetItemAction = async (fd: FormData) => run(fd, (q, uid, t) => finance.removeBudgetItem(q, uid, t, s(fd, 'id')), 'Budget line removed')
export const requestAdvancesAction = async (fd: FormData) => run(fd, (q, uid, t) => finance.requestAdvances(q, uid, t, { amount: money(fd, 'amount') ?? 0, instalments: num(fd, 'instalments') ?? 1, firstDue: s(fd, 'firstDue'), gapDays: num(fd, 'gapDays') }))
export const submitPaymentAction = async (fd: FormData) => run(fd, async (q, uid, t) => {
  await finance.submitPayment(q, uid, t, { memberId: opt(fd, 'memberId'), amount: money(fd, 'amount') ?? 0, method: s(fd, 'method') || 'upi', reference: opt(fd, 'reference'), paidOn: opt(fd, 'paidOn'), note: opt(fd, 'note'), proof: await fileFromForm(fd.get('proof')) })
  return 'Payment recorded. It counts as paid once the organiser verifies it.'
})
export const reviewPaymentAction = async (fd: FormData) => run(fd, (q, uid, t) => finance.reviewPayment(q, uid, t, s(fd, 'id'), s(fd, 'decision') as 'verified' | 'rejected', opt(fd, 'note')), 'Payment reviewed')
export const withdrawalAction = async (fd: FormData) => run(fd, (q, uid, t) => finance.processWithdrawal(q, uid, t, s(fd, 'memberId'), money(fd, 'refund') ?? 0, opt(fd, 'reason')), 'Withdrawal processed')
export const refundPaidAction = async (fd: FormData) => run(fd, (q, uid, t) => finance.markRefundPaid(q, uid, t, s(fd, 'id'), opt(fd, 'reference')), 'Refund marked as paid')

// ---------- expenses & settlement ----------
async function expenseInput(fd: FormData): Promise<finance.ExpenseInput> {
  const method = (s(fd, 'splitMethod') || 'equal') as SplitMethod
  const ids = list(fd, 'participant')
  return {
    title: s(fd, 'title'), amount: money(fd, 'amount') ?? 0, spentAt: opt(fd, 'spentAt'), paidByMemberId: opt(fd, 'paidBy'), paidFromPool: on(fd, 'paidFromPool'), category: opt(fd, 'category'),
    kind: s(fd, 'kind') === 'personal' ? 'personal' : 'group', splitMethod: method, notes: opt(fd, 'notes'), receipt: await fileFromForm(fd.get('receipt')),
    participants: ids.map((id) => ({ memberId: id, value: method === 'custom' ? toMinor(s(fd, 'value_' + id) || 0) : method === 'percentage' ? Number(s(fd, 'value_' + id) || 0) : undefined }))
      .filter((p) => method === 'selected' || method === 'equal' || (p.value ?? 0) > 0),
  }
}
export const addExpenseAction = async (fd: FormData) => run(fd, async (q, uid, t) => { await finance.addExpense(q, uid, t, await expenseInput(fd)); return 'Expense added' })
export const correctExpenseAction = async (fd: FormData) => run(fd, async (q, uid, t) => { await finance.correctExpense(q, uid, t, s(fd, 'id'), await expenseInput(fd), s(fd, 'reason')); return 'Expense corrected. The change is in the audit trail.' })
export const voidExpenseAction = async (fd: FormData) => run(fd, (q, uid, t) => finance.voidExpense(q, uid, t, s(fd, 'id'), s(fd, 'reason')), 'Expense removed from the ledger (kept in the audit trail)')
export const approveSettlementAction = async (fd: FormData) => run(fd, (q, uid, t) => finance.approveSettlement(q, uid, t))
export const transferPaidAction = async (fd: FormData) => run(fd, (q, uid, t) => finance.markTransferPaid(q, uid, t, s(fd, 'id')), 'Marked as received')

// ---------- itinerary, bookings, tasks ----------
export async function generateItineraryAction(fd: FormData) {
  const uid = await requireUser()
  try {
    const msg = ai.aiConfigured() ? await ai.generateAiItinerary(uid, s(fd, 'tripId')) : await asUser(uid, (q) => ops.generateTemplateItinerary(q, uid, s(fd, 'tripId')))
    await flash('ok', msg)
  } catch (e) { await flash('err', friendlyDbError(e)) }
  revalidatePath('/', 'layout')
}
export const saveActivityAction = async (fd: FormData) => run(fd, (q, uid, t) => ops.saveActivity(q, uid, t, opt(fd, 'id') ?? null, { dayId: s(fd, 'dayId'), title: s(fd, 'title'), start: opt(fd, 'start'), end: opt(fd, 'end'), location: opt(fd, 'location'),
  travelMinutes: num(fd, 'travelMinutes'), estCost: money(fd, 'estCost'), bookingRequired: on(fd, 'bookingRequired'), responsibleMemberId: opt(fd, 'responsibleMemberId') ?? null, notes: opt(fd, 'notes') }), 'Itinerary updated')
export const removeActivityAction = async (fd: FormData) => run(fd, (q, uid, t) => ops.removeActivity(q, uid, t, s(fd, 'id')), 'Activity removed')
export const lockActivityAction = async (fd: FormData) => run(fd, (q, uid, t) => ops.toggleLock(q, uid, t, s(fd, 'id')), null)
export const moveActivityAction = async (fd: FormData) => run(fd, (q, uid, t) => ops.moveActivity(q, uid, t, s(fd, 'id'), s(fd, 'dir') as 'up' | 'down'), null)
export const publishItineraryAction = async (fd: FormData) => run(fd, (q, uid, t) => ops.publishItinerary(q, uid, t))
export const saveBookingAction = async (fd: FormData) => run(fd, (q, uid, t) => ops.saveBooking(q, uid, t, opt(fd, 'id') ?? null, { type: s(fd, 'type'), title: s(fd, 'title'), supplierName: opt(fd, 'supplierName'), supplierContact: opt(fd, 'supplierContact'),
  reference: opt(fd, 'reference'), amount: money(fd, 'amount'), advancePaid: money(fd, 'advancePaid'), paymentDeadline: opt(fd, 'paymentDeadline'), cancellationTerms: opt(fd, 'cancellationTerms'), notes: opt(fd, 'notes') }), 'Booking saved')
export const bookingStatusAction = async (fd: FormData) => run(fd, (q, uid, t) => ops.setBookingStatus(q, uid, t, s(fd, 'id'), s(fd, 'status')), 'Booking status updated')
export const bookingDocAction = async (fd: FormData) => run(fd, async (q, uid, t) => {
  const f = await fileFromForm(fd.get('file'))
  if (!f) throw new Error('Choose a file to attach')
  await ops.addBookingDocument(q, uid, t, s(fd, 'bookingId'), f)
}, 'Document attached')
export const addTaskAction = async (fd: FormData) => run(fd, (q, uid, t) => ops.addTask(q, uid, t, { title: s(fd, 'title'), description: opt(fd, 'description'), dueDate: opt(fd, 'dueDate'), remindAt: opt(fd, 'dueDate'), assignees: list(fd, 'assignee') }), 'Task created and assignees notified')
export const taskStatusAction = async (fd: FormData) => run(fd, (q, uid, t) => ops.setTaskStatus(q, uid, t, s(fd, 'id'), s(fd, 'status')), null)
export const removeTaskAction = async (fd: FormData) => run(fd, (q, uid, t) => ops.removeTask(q, uid, t, s(fd, 'id')), 'Task deleted')

// ---------- readiness ----------
export const packingTemplateAction = async (fd: FormData) => run(fd, (q, uid, t) => ops.generatePackingTemplate(q, uid, t))
export const toggleItemAction = async (fd: FormData) => run(fd, (q, _uid, t) => ops.toggleChecklistItem(q, t, s(fd, 'id')), null)
export const addItemAction = async (fd: FormData) => run(fd, (q, _uid, t) => ops.addChecklistItem(q, t, s(fd, 'checklistId'), s(fd, 'label')), null)
export const removeItemAction = async (fd: FormData) => run(fd, (q, _uid, t) => ops.removeChecklistItem(q, t, s(fd, 'id')), null)
export const reminderAction = async (fd: FormData) => run(fd, (q, uid, t) => ops.sendReminder(q, uid, t, s(fd, 'type'), opt(fd, 'text')))
export const announceAction = async (fd: FormData) => run(fd, (q, uid, t) => ops.postAnnouncement(q, uid, t, s(fd, 'title'), s(fd, 'body')))
export const markReadAction = async (fd: FormData) => run(fd, (q, uid, t) => ops.markNotificationsRead(q, uid, t || undefined), null)

// ---------- memories ----------
export const favouriteAction = async (fd: FormData) => run(fd, (q, uid, t) => media.toggleFavourite(q, uid, t, s(fd, 'id')), null)
export const captionAction = async (fd: FormData) => run(fd, (q, _uid, t) => media.updateCaption(q, t, s(fd, 'id'), s(fd, 'caption')), 'Caption saved')
export const removeMediaAction = async (fd: FormData) => run(fd, (q, uid, t) => media.removeMedia(q, uid, t, s(fd, 'id')), 'Removed from the library')
export const folderVisibilityAction = async (fd: FormData) => run(fd, (q, uid, t) => media.setFolderVisibility(q, uid, t, s(fd, 'folderId'), on(fd, 'visible')), 'Folder permission updated')

// ---------- closure & AI approvals ----------
export const feedbackAction = async (fd: FormData) => run(fd, (q, uid, t) => closure.submitFeedback(q, uid, t, { rating: num(fd, 'rating') ?? 0, feedback: opt(fd, 'feedback'), highlights: opt(fd, 'highlights'), improvements: opt(fd, 'improvements') }), 'Thanks for the feedback')
export const closeTripAction = async (fd: FormData) => run(fd, (q, uid, t) => closure.closeTrip(q, uid, t))
export const decideActionAction = async (fd: FormData) => run(fd, (q, uid, t) => ai.decideAction(q, uid, t, s(fd, 'id'), s(fd, 'decision') === 'approve'))

// ---------- online payment link (only when Razorpay keys are configured) ----------
export async function paymentLinkAction(fd: FormData) {
  const uid = await requireUser()
  const { createPaymentLink } = await import('@/lib/integrations/channels')
  let url: string | null = null
  try {
    const amount = money(fd, 'amount') ?? 0
    if (amount <= 0) throw new Error('Nothing is outstanding')
    const [me] = await asUser(uid, (q) => q<any>(`select m.id, p.full_name, p.email, t.name from trip_members m join profiles p on p.id = m.user_id join trips t on t.id = m.trip_id where m.trip_id = $1 and m.user_id = $2`, [s(fd, 'tripId'), uid]))
    const link = await createPaymentLink({ amountMinor: amount, description: `${me.name} — contribution`, referenceId: `${me.id.slice(0, 8)}-${Date.now()}`, name: me.full_name, email: me.email ?? undefined })
    if (!link) throw new Error('Online payments are not configured. Pay the organiser directly and record the payment here.')
    url = link.url
  } catch (e) { await flash('err', friendlyDbError(e)) }
  if (url) redirect(url)
  revalidatePath('/', 'layout')
}
