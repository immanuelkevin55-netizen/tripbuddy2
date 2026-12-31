import type { Q } from '@/lib/db'
import { memberLedgers, summariseBudget, PAYMENT_STATUS_LABEL } from '@/lib/domain/budget'
import { computeShares, type SplitMethod } from '@/lib/domain/split'
import { computeBalances, minimiseTransfers, type Balance, type Transfer } from '@/lib/domain/settlement'
import { inr } from '@/lib/domain/money'
import { addDays, todayStr } from '@/lib/time'
import { AppError, audit, broadcast, confirmedMembers, deliveryNote, loadTrip, must, notify, tripNow, type TripCtx } from './common'

import { storeDocument as storeDoc, type Upload } from './files'
export type { Upload }

// ---------- Budget ----------
export interface BudgetItemInput { categoryId: string; description: string; estimated: number; quoted?: number | null; actual?: number | null; amountStage?: string; isGroup?: boolean; splitMethod?: string; responsibleMemberId?: string | null }
export async function addBudgetItem(q: Q, uid: string, tripId: string, i: BudgetItemInput) {
  must(i.description?.trim(), 'Describe the budget item')
  const isGroup = i.isGroup !== false
  const r = await q<{ id: string }>(`insert into budget_items (trip_id, category_id, description, estimated, quoted, actual, amount_stage, is_group, split_method, responsible_member_id)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
    [tripId, i.categoryId, i.description.trim(), i.estimated, i.quoted ?? null, i.actual ?? null, i.amountStage || 'estimated', isGroup, isGroup ? (i.splitMethod || 'equal') : 'personal', i.responsibleMemberId || null])
  must(r.length, 'Only the organiser can edit the budget')
  await audit(q, uid, tripId, 'budget_item', r[0].id, 'created', i)
}
export async function updateBudgetItem(q: Q, uid: string, tripId: string, id: string, i: Partial<BudgetItemInput>) {
  const [before] = await q<any>(`select description, estimated, quoted, actual, amount_stage from budget_items where id = $1 and trip_id = $2`, [id, tripId])
  must(before, 'Budget item not found')
  const r = await q(`update budget_items set description = coalesce($3, description), estimated = coalesce($4, estimated), quoted = $5, actual = $6, amount_stage = coalesce($7, amount_stage)
    where id = $1 and trip_id = $2 returning id`, [id, tripId, i.description?.trim() || null, i.estimated ?? null, i.quoted ?? null, i.actual ?? null, i.amountStage || null])
  must(r.length, 'Only the organiser can edit the budget')
  await audit(q, uid, tripId, 'budget_item', id, 'updated', { before, after: i })
}
export async function removeBudgetItem(q: Q, uid: string, tripId: string, id: string) {
  const r = await q(`update budget_items set deleted_at = now() where id = $1 and trip_id = $2 returning id`, [id, tripId])
  must(r.length, 'Only the organiser can edit the budget')
  await audit(q, uid, tripId, 'budget_item', id, 'removed')
}
export async function addBudgetCategory(q: Q, uid: string, tripId: string, name: string) {
  must(name?.trim(), 'Name the category')
  await q(`insert into budget_categories (trip_id, name, position) values ($1,$2,(select coalesce(max(position),0)+1 from budget_categories where trip_id = $1))`, [tripId, name.trim()])
}

export async function budgetData(q: Q, ctx: TripCtx) {
  const tripId = ctx.trip.id
  const categories = await q<any>(`select * from budget_categories where trip_id = $1 order by position`, [tripId])
  const items = await q<any>(`select i.*, c.name as category from budget_items i join budget_categories c on c.id = i.category_id where i.trip_id = $1 and i.deleted_at is null order by c.position, i.created_at`, [tripId])
  const headcount = confirmedMembers(ctx.members).reduce((a, m) => a + 1 + m.companions, 0)
  const summary = summariseBudget(items, headcount, ctx.trip.budget_per_person, ctx.settings.contingency_pct)
  return { categories, items, summary, headcount }
}

// ---------- Advances & payments ----------
/** Creates contribution schedules for confirmed members who do not have one yet (so late joiners can be added by running it again). */
export async function requestAdvances(q: Q, uid: string, tripId: string, i: { amount: number; instalments: number; firstDue: string; gapDays?: number }) {
  const ctx = await loadTrip(q, uid, tripId)
  must(ctx.isOrganiser, 'Only the organiser can request advances')
  must(i.amount > 0, 'Enter the advance amount per person')
  must(i.instalments >= 1 && i.instalments <= 6, 'Use between 1 and 6 instalments')
  must(i.firstDue, 'Choose the first due date')
  const targets = confirmedMembers(ctx.members)
  must(targets.length, 'Nobody has confirmed yet, so there is no one to request an advance from')
  const existing = await q<{ member_id: string }>(`select distinct member_id from member_contributions where trip_id = $1 and kind = 'advance' and cancelled_at is null`, [tripId])
  const fresh = targets.filter((m) => !existing.some((e) => e.member_id === m.id))
  must(fresh.length, 'Every confirmed member already has an advance schedule')
  for (const m of fresh) {
    const total = i.amount * (1 + m.companions)
    const parts = computeShares(total, 'equal', Array.from({ length: i.instalments }, (_, k) => ({ memberId: String(k) })))
    for (const [k, p] of parts.entries()) {
      await q(`insert into member_contributions (trip_id, member_id, label, kind, amount_due, due_date) values ($1,$2,$3,'advance',$4,$5)`,
        [tripId, m.id, i.instalments > 1 ? `Advance ${k + 1} of ${i.instalments}` : 'Advance', p.share, addDays(i.firstDue, k * (i.gapDays ?? 14))])
    }
  }
  await q(`update trip_settings set advance_amount = $2, instalments = $3, advance_deadline = coalesce(advance_deadline, $4) where trip_id = $1`, [tripId, i.amount, i.instalments, i.firstDue])
  await audit(q, uid, tripId, 'member_contribution', null, 'advance_requested', { ...i, members: fresh.length })
  const r = await broadcast(q, tripId, fresh, 'payment', 'Advance payment requested', `${inr(i.amount)} per person${i.instalments > 1 ? ` in ${i.instalments} instalments` : ''}, first due ${i.firstDue}. Pay the organiser and record it on the Budget page.`)
  return `Advance requested from ${fresh.length} member(s). ${deliveryNote(r)}`
}

export interface PaymentInput { memberId?: string; amount: number; method: string; reference?: string; paidOn?: string; note?: string; proof?: Upload | null }
/** Records a payment claim. It stays "submitted" until the organiser verifies it — a screenshot alone never marks it paid. */
export async function submitPayment(q: Q, uid: string, tripId: string, i: PaymentInput) {
  const ctx = await loadTrip(q, uid, tripId)
  must(i.amount > 0, 'Enter the amount paid')
  const memberId = ctx.isOrganiser && i.memberId ? i.memberId : ctx.me.id
  const member = ctx.members.find((m) => m.id === memberId)
  must(member, 'Member not found')
  const proofPath = i.proof ? await storeDoc(tripId, 'payment-proofs', i.proof) : null
  const [p] = await q<{ id: string }>(`insert into payment_records (trip_id, member_id, amount, method, reference, paid_on, proof_path, proof_filename, note, submitted_by)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
    [tripId, memberId, i.amount, i.method || 'upi', i.reference || null, i.paidOn || todayStr(), proofPath, i.proof?.name ?? null, i.note || null, uid])
  await audit(q, uid, tripId, 'payment', p.id, 'submitted', { member: member.full_name, amount: i.amount, method: i.method, reference: i.reference })
  if (!ctx.isOrganiser) await notify(q, tripId, [ctx.trip.organiser_id], 'payment', 'Payment to verify', `${member.full_name} recorded ${inr(i.amount)} (${i.method}). Check your account, then verify or reject it.`)
  return p.id
}
export async function reviewPayment(q: Q, uid: string, tripId: string, paymentId: string, decision: 'verified' | 'rejected', note?: string) {
  const [p] = await q<any>(`select * from payment_records where id = $1 and trip_id = $2`, [paymentId, tripId])
  must(p, 'Payment not found')
  must(p.status === 'submitted' || (p.status === 'verified' && decision === 'rejected'), 'This payment has already been reviewed')
  const r = await q(`update payment_records set status = $2, note = coalesce($3, note) where id = $1 returning id`, [paymentId, decision, note || null])
  must(r.length, 'Only the organiser can verify payments')
  await audit(q, uid, tripId, 'payment', paymentId, decision === 'verified' ? 'verified' : p.status === 'verified' ? 'verification_reversed' : 'rejected', { amount: p.amount, note })
  const [m] = await q<any>(`select user_id from trip_members where id = $1`, [p.member_id])
  await notify(q, tripId, [m.user_id], 'payment', decision === 'verified' ? 'Payment verified' : 'Payment not verified', `${inr(p.amount)} recorded on ${p.paid_on}${note ? ` — ${note}` : ''}.`)
}

/** Withdrawal after paying: cancels what is still due and records what will be refunded (it is "pending" until actually paid back). */
export async function processWithdrawal(q: Q, uid: string, tripId: string, memberId: string, refundAmount: number, reason?: string) {
  const ctx = await loadTrip(q, uid, tripId)
  must(ctx.isOrganiser, 'Only the organiser can process a withdrawal')
  const m = ctx.members.find((x) => x.id === memberId)
  must(m && ['withdrawn', 'declined'].includes(m.status), 'The member has to withdraw (or be marked withdrawn) first')
  const [{ paid }] = await q<{ paid: number }>(`select coalesce(sum(amount),0)::int as paid from payment_records where member_id = $1 and status = 'verified'`, [memberId])
  const [{ refunded }] = await q<{ refunded: number }>(`select coalesce(sum(amount),0)::int as refunded from refunds where member_id = $1 and status in ('pending','paid','retained')`, [memberId])
  must(refundAmount >= 0 && refundAmount <= paid - refunded, `Refund cannot exceed what they paid and have not been refunded (${inr(paid - refunded)})`)
  await q(`update member_contributions set cancelled_at = now() where member_id = $1 and cancelled_at is null`, [memberId])
  if (refundAmount > 0) {
    await q(`insert into refunds (trip_id, member_id, amount, reason, created_by) values ($1,$2,$3,$4,$5)`, [tripId, memberId, refundAmount, reason || 'Withdrawal', uid])
  }
  const retained = paid - refunded - refundAmount
  if (retained > 0) {
    await q(`insert into refunds (trip_id, member_id, amount, reason, status, created_by) values ($1,$2,$3,$4,'retained',$5)`, [tripId, memberId, retained, reason || 'Retained under the cancellation policy', uid])
  }
  await audit(q, uid, tripId, 'refund', memberId, 'withdrawal_processed', { member: m.full_name, paid, refundAmount, retained, reason })
  await notify(q, tripId, [m.user_id], 'payment', 'Withdrawal processed', refundAmount > 0 ? `A refund of ${inr(refundAmount)} is pending.` : 'No refund is due under the cancellation policy.')
}
export async function markRefundPaid(q: Q, uid: string, tripId: string, refundId: string, reference?: string) {
  const r = await q<any>(`update refunds set status = 'paid', paid_at = now(), reference = $3 where id = $1 and trip_id = $2 and status = 'pending' returning amount, member_id`, [refundId, tripId, reference || null])
  must(r.length, 'Refund not found or already settled')
  await audit(q, uid, tripId, 'refund', refundId, 'paid', { amount: r[0].amount, reference })
}

export async function ledgerData(q: Q, ctx: TripCtx) {
  const tripId = ctx.trip.id
  const contributions = await q<any>(`select * from member_contributions where trip_id = $1 order by due_date nulls last, created_at`, [tripId])
  const payments = await q<any>(`select p.*, pr.full_name from payment_records p join trip_members m on m.id = p.member_id join profiles pr on pr.id = m.user_id where p.trip_id = $1 order by p.created_at desc`, [tripId])
  const refunds = await q<any>(`select r.*, pr.full_name from refunds r join trip_members m on m.id = r.member_id join profiles pr on pr.id = m.user_id where r.trip_id = $1 order by r.created_at desc`, [tripId])
  const relevant = ctx.members.filter((m) => contributions.some((c: any) => c.member_id === m.id) || payments.some((p: any) => p.member_id === m.id))
  const ledgers = memberLedgers(relevant.map((m) => m.id), contributions, payments, refunds, todayStr(tripNow(ctx.trip)))
  const totals = {
    due: ledgers.reduce((a, l) => a + l.due, 0), paid: ledgers.reduce((a, l) => a + l.paid, 0),
    awaiting: ledgers.reduce((a, l) => a + l.awaitingVerification, 0), outstanding: ledgers.reduce((a, l) => a + l.outstanding, 0),
    refunded: ledgers.reduce((a, l) => a + l.refunded, 0),
  }
  return { contributions, payments, refunds, ledgers, totals, labels: PAYMENT_STATUS_LABEL }
}

// ---------- Expenses ----------
export interface ExpenseInput {
  title: string; amount: number; spentAt?: string; paidByMemberId?: string; paidFromPool?: boolean; category?: string
  kind: 'group' | 'personal'; splitMethod?: SplitMethod; participants?: { memberId: string; value?: number }[]; notes?: string; receipt?: Upload | null
}
async function writeShares(q: Q, tripId: string, expenseId: string, i: ExpenseInput, ctx: TripCtx) {
  await q(`delete from expense_participants where expense_id = $1`, [expenseId])
  if (i.kind === 'personal') return
  const method = i.splitMethod || 'equal'
  const everyone = confirmedMembers(ctx.members).map((m) => ({ memberId: m.id }))
  const parts = method === 'equal' ? everyone : (i.participants ?? [])
  must(parts.length, method === 'equal' ? 'There are no confirmed members to split with' : 'Choose who shares this expense')
  for (const p of parts) must(ctx.members.some((m) => m.id === p.memberId), 'A selected member is not on this trip')
  for (const s of computeShares(i.amount, method, parts)) {
    await q(`insert into expense_participants (trip_id, expense_id, member_id, share) values ($1,$2,$3,$4)`, [tripId, expenseId, s.memberId, s.share])
  }
}
export async function addExpense(q: Q, uid: string, tripId: string, i: ExpenseInput) {
  const ctx = await loadTrip(q, uid, tripId)
  must(i.title?.trim(), 'Name the expense')
  must(Number.isInteger(i.amount) && i.amount > 0, 'Enter the amount')
  const paidBy = i.paidByMemberId || ctx.me.id
  must(ctx.members.some((m) => m.id === paidBy), 'Choose who paid')
  if (i.paidFromPool) {
    must(ctx.isOrganiser, 'Only the organiser can record spending from the collected advances')
    must(i.kind === 'group', 'Advances can only pay for group expenses')
  }
  const split = i.kind === 'personal' ? 'personal' : (i.splitMethod || 'equal')
  const [e] = await q<{ id: string }>(`insert into expenses (trip_id, title, amount, spent_at, paid_by_member_id, paid_from_pool, category, kind, split_method, notes, created_by)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
    [tripId, i.title.trim(), i.amount, i.spentAt ? new Date(i.spentAt) : new Date(), i.paidFromPool ? ctx.me.id : paidBy, !!i.paidFromPool, i.category || 'Miscellaneous', i.kind, split, i.notes || null, uid])
  await writeShares(q, tripId, e.id, i, ctx)
  if (i.receipt) {
    const path = await storeDoc(tripId, 'receipts', i.receipt)
    await q(`insert into expense_receipts (trip_id, expense_id, path, filename, uploaded_by) values ($1,$2,$3,$4,$5)`, [tripId, e.id, path, i.receipt.name, uid])
  }
  await audit(q, uid, tripId, 'expense', e.id, 'created', { title: i.title, amount: i.amount, kind: i.kind, split, paid_from_pool: !!i.paidFromPool })
  return e.id
}
/** Corrections never overwrite silently: the old and new values go to the audit log. */
export async function correctExpense(q: Q, uid: string, tripId: string, expenseId: string, i: ExpenseInput, reason: string) {
  const ctx = await loadTrip(q, uid, tripId)
  must(reason?.trim(), 'Say why you are correcting this expense')
  const [before] = await q<any>(`select * from expenses where id = $1 and trip_id = $2`, [expenseId, tripId])
  must(before && !before.voided_at, 'Expense not found')
  const beforeShares = await q<any>(`select member_id, share from expense_participants where expense_id = $1`, [expenseId])
  const split = i.kind === 'personal' ? 'personal' : (i.splitMethod || 'equal')
  const r = await q(`update expenses set title = $2, amount = $3, category = $4, kind = $5, split_method = $6, notes = $7, paid_from_pool = case when $5 = 'personal' then false else paid_from_pool end where id = $1 returning id`,
    [expenseId, i.title.trim(), i.amount, i.category || before.category, i.kind, split, i.notes ?? before.notes])
  must(r.length, 'Only the person who recorded this expense or the organiser can correct it')
  await writeShares(q, tripId, expenseId, i, ctx)
  await audit(q, uid, tripId, 'expense', expenseId, 'corrected', { reason, before: { title: before.title, amount: before.amount, kind: before.kind, split_method: before.split_method, shares: beforeShares }, after: { title: i.title, amount: i.amount, kind: i.kind, split_method: split } })
}
export async function voidExpense(q: Q, uid: string, tripId: string, expenseId: string, reason: string) {
  must(reason?.trim(), 'Say why you are removing this expense')
  const r = await q<any>(`update expenses set voided_at = now(), void_reason = $3 where id = $1 and trip_id = $2 and voided_at is null returning title, amount`, [expenseId, tripId, reason])
  must(r.length, 'Only the person who recorded this expense or the organiser can remove it')
  await audit(q, uid, tripId, 'expense', expenseId, 'voided', { reason, ...r[0] })
}

export interface ExpenseBoard {
  expenses: any[]; balances: Balance[]; transfers: Transfer[]
  totals: { group: number; personal: number; all: number; advances: number; poolSpent: number; poolLeft: number; outOfPocket: number; budget: number; budgetLeft: number; outstanding: number }
  byCategory: { category: string; amount: number }[]; myPersonal: number
  settlement: any | null; settlementTx: any[]
}
export async function expenseBoard(q: Q, ctx: TripCtx): Promise<ExpenseBoard> {
  const tripId = ctx.trip.id
  const expenses = await q<any>(`select e.*, p.full_name as paid_by_name, (select count(*)::int from expense_receipts r where r.expense_id = e.id) as receipts,
      (select id from expense_receipts r where r.expense_id = e.id limit 1) as receipt_id
    from expenses e join trip_members m on m.id = e.paid_by_member_id join profiles p on p.id = m.user_id where e.trip_id = $1 order by e.spent_at desc`, [tripId])
  const parts = await q<any>(`select * from expense_participants where trip_id = $1`, [tripId])
  for (const e of expenses) e.shares = parts.filter((p: any) => p.expense_id === e.id).map((p: any) => ({ memberId: p.member_id, share: p.share }))
  const payments = await q<any>(`select member_id, amount from payment_records where trip_id = $1 and status = 'verified'`, [tripId])
  const refunds = await q<any>(`select member_id, amount from refunds where trip_id = $1 and status = 'paid'`, [tripId])
  const forfeits = await q<any>(`select member_id, amount from refunds where trip_id = $1 and status = 'retained'`, [tripId])
  const organiser = ctx.members.find((m) => m.role === 'organiser')!
  const live = expenses.filter((e: any) => !e.voided_at)
  const balances = computeBalances({
    members: ctx.members.map((m) => ({ id: m.id, name: m.full_name })), poolHolderId: organiser.id,
    expenses: live.map((e: any) => ({ paidBy: e.paid_by_member_id, fromPool: e.paid_from_pool, kind: e.kind, amount: e.amount, shares: e.shares })),
    payments: payments.map((p: any) => ({ memberId: p.member_id, amount: p.amount })), refunds: refunds.map((r: any) => ({ memberId: r.member_id, amount: r.amount })),
    forfeits: forfeits.map((r: any) => ({ memberId: r.member_id, amount: r.amount })), beneficiaries: confirmedMembers(ctx.members).map((m) => m.id),
  })
  const transfers = minimiseTransfers(balances)
  const group = live.filter((e: any) => e.kind === 'group')
  const sum = (l: any[]) => l.reduce((a, e) => a + e.amount, 0)
  // Personal spending is private to whoever recorded it, except as a trip-level total.
  const personal = live.filter((e: any) => e.kind === 'personal')
  const advances = sum(payments) - sum(refunds)
  const poolSpent = sum(group.filter((e: any) => e.paid_from_pool))
  const headcount = confirmedMembers(ctx.members).reduce((a, m) => a + 1 + m.companions, 0)
  const budget = ctx.trip.budget_per_person * headcount
  const cat = new Map<string, number>()
  for (const e of group) cat.set(e.category, (cat.get(e.category) ?? 0) + e.amount)
  const [{ outstanding }] = await q<{ outstanding: number }>(`select greatest(coalesce((select sum(amount_due) from member_contributions where trip_id = $1 and cancelled_at is null),0)
      - coalesce((select sum(amount) from payment_records where trip_id = $1 and status = 'verified'),0), 0)::int as outstanding`, [tripId])
  const [settlement] = await q<any>(`select s.*, p.full_name as approved_by_name from settlements s left join profiles p on p.id = s.approved_by where s.trip_id = $1 and s.status <> 'superseded' order by s.created_at desc limit 1`, [tripId])
  const settlementTx = settlement ? await q<any>(`select * from settlement_transactions where settlement_id = $1 order by amount desc`, [settlement.id]) : []
  return {
    expenses, balances, transfers, settlement: settlement ?? null, settlementTx,
    totals: { group: sum(group), personal: sum(personal), all: sum(live), advances, poolSpent, poolLeft: advances - poolSpent, outOfPocket: sum(group) - poolSpent, budget, budgetLeft: budget - sum(group), outstanding },
    byCategory: [...cat.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
    myPersonal: sum(personal.filter((e: any) => e.paid_by_member_id === ctx.me.id)),
  }
}

// ---------- Settlement ----------
/** Freezes the current balances and minimal transfers as the final settlement. After approval, expenses are locked by a DB trigger. */
export async function approveSettlement(q: Q, uid: string, tripId: string) {
  const ctx = await loadTrip(q, uid, tripId)
  must(ctx.isOrganiser, 'Only the organiser can approve the final settlement')
  const [pending] = await q<{ n: number }>(`select count(*)::int as n from payment_records where trip_id = $1 and status = 'submitted'`, [tripId])
  must(pending.n === 0, `${pending.n} payment(s) are still waiting for verification. Verify or reject them first so advances are counted correctly.`)
  const [existing] = await q<any>(`select id from settlements where trip_id = $1 and status = 'approved'`, [tripId])
  if (existing) throw new AppError('The settlement is already approved')
  const board = await expenseBoard(q, ctx)
  const [s] = await q<{ id: string }>(`insert into settlements (trip_id, status, snapshot, computed_by, approved_by, approved_at) values ($1,'approved',$2::jsonb,$3,$3,now()) returning id`,
    [tripId, JSON.stringify({ balances: board.balances, totals: board.totals }), uid])
  for (const t of board.transfers) {
    await q(`insert into settlement_transactions (trip_id, settlement_id, from_member_id, to_member_id, amount) values ($1,$2,$3,$4,$5)`, [tripId, s.id, t.from, t.to, t.amount])
  }
  await audit(q, uid, tripId, 'settlement', s.id, 'approved', { transfers: board.transfers.length, group_total: board.totals.group })
  const r = await broadcast(q, tripId, ctx.members.filter((m) => board.balances.some((b) => b.memberId === m.id && b.net !== 0)), 'settlement', 'Final settlement published', 'See who pays whom on the Expenses page.')
  return `Settlement approved with ${board.transfers.length} transfer(s). ${deliveryNote(r)}`
}
export async function markTransferPaid(q: Q, uid: string, tripId: string, txId: string) {
  const r = await q<any>(`update settlement_transactions set status = 'paid', marked_paid_at = now(), marked_paid_by = $3 where id = $1 and trip_id = $2 and status = 'pending' returning amount`, [txId, tripId, uid])
  must(r.length, 'Only the person receiving the money or the organiser can mark a transfer as received')
  await audit(q, uid, tripId, 'settlement_transaction', txId, 'marked_received', { amount: r[0].amount })
}
