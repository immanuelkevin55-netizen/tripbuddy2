export interface BudgetItemRow {
  id: string; category: string; description: string; estimated: number; quoted: number | null; actual: number | null
  amount_stage: string; is_group: boolean
}
/** Best known figure for a line: actual beats quoted beats estimated. */
export const effectiveAmount = (i: Pick<BudgetItemRow, 'estimated' | 'quoted' | 'actual'>) => i.actual ?? i.quoted ?? i.estimated

export interface BudgetSummary {
  estimatedTotal: number; currentTotal: number; contingency: number; totalWithContingency: number
  headcount: number; perPerson: number; targetPerPerson: number; targetTotal: number
  variance: number; overBudget: boolean
  byCategory: { category: string; estimated: number; current: number }[]
  byStage: Record<string, number>
}
export function summariseBudget(items: BudgetItemRow[], headcount: number, targetPerPerson: number, contingencyPct: number): BudgetSummary {
  const group = items.filter((i) => i.is_group)
  const estimatedTotal = group.reduce((a, i) => a + i.estimated, 0)
  const currentTotal = group.reduce((a, i) => a + effectiveAmount(i), 0)
  const contingency = Math.round((currentTotal * contingencyPct) / 100)
  const totalWithContingency = currentTotal + contingency
  const n = Math.max(headcount, 1)
  const perPerson = Math.ceil(totalWithContingency / n / 100) * 100 // round up to the rupee
  const targetTotal = targetPerPerson * headcount
  const cat = new Map<string, { category: string; estimated: number; current: number }>()
  const byStage: Record<string, number> = { estimated: 0, quoted: 0, approved: 0, booked: 0, paid: 0 }
  for (const i of group) {
    const c = cat.get(i.category) ?? { category: i.category, estimated: 0, current: 0 }
    c.estimated += i.estimated; c.current += effectiveAmount(i); cat.set(i.category, c)
    byStage[i.amount_stage] = (byStage[i.amount_stage] ?? 0) + effectiveAmount(i)
  }
  return {
    estimatedTotal, currentTotal, contingency, totalWithContingency, headcount, perPerson, targetPerPerson, targetTotal,
    variance: totalWithContingency - targetTotal, overBudget: headcount > 0 && totalWithContingency > targetTotal,
    byCategory: [...cat.values()].sort((a, b) => b.current - a.current), byStage,
  }
}

export interface ContributionRow { member_id: string; amount_due: number; due_date: string | null; cancelled_at: unknown }
export interface PaymentRow { member_id: string; amount: number; status: string }
export type PaymentStatus = 'not_due' | 'pending' | 'partially_paid' | 'paid' | 'overdue' | 'refunded'
export interface MemberLedger {
  memberId: string; due: number; dueNow: number; paid: number; awaitingVerification: number; refunded: number
  outstanding: number; status: PaymentStatus; nextDue: string | null
}
/** One row per member. Only organiser-verified payments count as paid. */
export function memberLedgers(memberIds: string[], contributions: ContributionRow[], payments: PaymentRow[],
  refunds: { member_id: string; amount: number; status: string }[], today: string): MemberLedger[] {
  return memberIds.map((id) => {
    const cs = contributions.filter((c) => c.member_id === id && !c.cancelled_at)
    const due = cs.reduce((a, c) => a + c.amount_due, 0)
    const dueNow = cs.filter((c) => !c.due_date || c.due_date <= today).reduce((a, c) => a + c.amount_due, 0)
    const mine = payments.filter((p) => p.member_id === id)
    const paid = mine.filter((p) => p.status === 'verified').reduce((a, p) => a + p.amount, 0)
    const awaitingVerification = mine.filter((p) => p.status === 'submitted').reduce((a, p) => a + p.amount, 0)
    const refunded = refunds.filter((r) => r.member_id === id && r.status === 'paid').reduce((a, r) => a + r.amount, 0)
    const outstanding = Math.max(due - paid, 0)
    const nextDue = cs.map((c) => c.due_date).filter((d): d is string => !!d && d > today).sort()[0] ?? null
    const pastDue = cs.filter((c) => c.due_date && c.due_date < today).reduce((a, c) => a + c.amount_due, 0)
    let status: PaymentStatus
    if (refunded > 0 && refunded >= paid) status = 'refunded'
    else if (due === 0) status = 'not_due'
    else if (paid >= due) status = 'paid'
    else if (paid < pastDue) status = 'overdue' // a due date has passed with money still owed
    else if (paid > 0) status = 'partially_paid'
    else status = dueNow === 0 ? 'not_due' : 'pending'
    return { memberId: id, due, dueNow, paid, awaitingVerification, refunded, outstanding, status, nextDue }
  })
}
export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  not_due: 'Not due', pending: 'Pending', partially_paid: 'Partially paid', paid: 'Paid', overdue: 'Overdue', refunded: 'Refunded',
}
