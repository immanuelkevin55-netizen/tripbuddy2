import { ArrowRight, Paperclip } from 'lucide-react'
import { MoneyBars } from '@/components/charts'
import { ExpenseForm } from '@/components/expense-form'
import { Avatar, Badge, Card, CardTitle, Empty, Field, Notice, PageHeader, Stat, buttonClass } from '@/components/ui'
import { Reveal, Submit } from '@/components/client'
import { BUDGET_CATEGORIES } from '@/lib/domain/constants'
import { inr } from '@/lib/domain/money'
import { fmtDateTime } from '@/lib/time'
import { confirmedMembers } from '@/server/common'
import { expenseBoard } from '@/server/finance'
import { addExpenseAction, approveSettlementAction, correctExpenseAction, transferPaidAction, voidExpenseAction } from '@/app/actions'
import { withTrip, type PageProps } from '../ctx'

export default async function Expenses({ params }: PageProps) {
  const { id } = await params
  const { ctx, b } = await withTrip(id, async (q, ctx) => ({ ctx, b: await expenseBoard(q, ctx) }))
  const { trip, members, me, isOrganiser } = ctx
  const t = b.totals
  const people = confirmedMembers(members).map((m) => ({ id: m.id, name: m.full_name }))
  const who = (mid: string) => members.find((m) => m.id === mid)!
  const approved = b.settlement?.status === 'approved'
  const open = !trip.closed_at && !approved
  const canAdd = open && people.some((p) => p.id === me.id)
  const transfers = approved ? b.settlementTx.map((x: any) => ({ id: x.id, from: x.from_member_id, to: x.to_member_id, amount: x.amount, status: x.status })) : b.transfers.map((x) => ({ ...x, id: '', status: 'draft' }))
  const balances = (approved ? b.settlement.snapshot.balances : b.balances).filter((x: any) => x.advancePaid || x.share || x.paidOutOfPocket || x.net || x.forfeited)
  const splitText = (e: any) => e.kind === 'personal' ? 'Personal' : e.split_method === 'equal' ? `Split equally · ${e.shares.length} people` : e.split_method === 'selected' ? `Shared by ${e.shares.length}: ${e.shares.map((s: any) => who(s.memberId).full_name.split(' ')[0]).join(', ')}`
    : `${e.split_method === 'custom' ? 'Custom' : 'Percentage'} split: ${e.shares.map((s: any) => `${who(s.memberId).full_name.split(' ')[0]} ${inr(s.share)}`).join(', ')}`
  return (
    <div className="space-y-6">
      <PageHeader title="Expenses" lead="Group spending, kept apart from personal spending, and settled in as few transfers as possible."
        action={canAdd && <a href="#add" className={buttonClass()}>Add expense</a>} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4 sm:p-5"><Stat label="Group spending" value={inr(t.group)} sub={`${inr(t.poolSpent)} from advances · ${inr(t.outOfPocket)} out of pocket`} /></Card>
        <Card className="p-4 sm:p-5"><Stat label={t.budgetLeft < 0 ? 'Over budget' : 'Budget remaining'} value={inr(Math.abs(t.budgetLeft))} sub={`of ${inr(t.budget)} group budget`} tone={t.budgetLeft < 0 ? 'bad' : 'good'} /></Card>
        <Card className="p-4 sm:p-5"><Stat label="Advances collected" value={inr(t.advances)} sub={`${inr(t.poolLeft)} unspent with the organiser · ${inr(t.outstanding)} still to collect`} /></Card>
        <Card className="p-4 sm:p-5"><Stat label="Your personal spending" value={inr(b.myPersonal)} sub="Private to you. Not in the settlement." /></Card>
      </div>
      {t.budgetLeft < 0 && <Notice tone="bad">The group has spent {inr(-t.budgetLeft)} more than the original budget of {inr(t.budget)}. The extra is shared through the settlement below.</Notice>}

      <div className="grid gap-6 2xl:grid-cols-2">
        <Card>
          <CardTitle hint="Group expenses only">Spending by category</CardTitle>
          {b.byCategory.length === 0 ? <Empty title="No group expenses yet" /> : <MoneyBars data={b.byCategory.map((c) => ({ name: c.category, a: c.amount / 100 }))} aLabel="Spent" />}
        </Card>
        <Card>
          <CardTitle hint="Positive balance = the group owes them. Negative = they owe.">Per-member position</CardTitle>
          {balances.length === 0 ? <Empty title="Nothing to show yet" /> : (
            <div className="max-h-[420px] overflow-auto">
              <table className="table-clean w-full min-w-[400px] text-sm">
                <thead className="sticky top-0 bg-card"><tr><th>Member</th><th className="text-right">Advance</th><th className="text-right">Paid for group</th><th className="text-right">Their share</th><th className="text-right">Balance</th></tr></thead>
                <tbody>
                  {[...balances].sort((x: any, y: any) => y.net - x.net).map((x: any) => (
                    <tr key={x.memberId}><td>{x.name.split(' ')[0]}{x.memberId === me.id && <span className="text-muted"> (you)</span>}{x.poolAdjustment !== 0 && <span className="block text-[11px] text-muted">holds the advance pool</span>}{x.forfeited > 0 && <span className="block text-[11px] text-muted">{inr(x.forfeited)} kept under cancellation policy</span>}</td>
                      <td className="num text-right">{inr(x.advancePaid - x.refunded)}</td><td className="num text-right">{inr(x.paidOutOfPocket)}</td><td className="num text-right">{inr(x.share)}</td>
                      <td className={`num text-right font-medium ${x.net > 0 ? 'text-good' : x.net < 0 ? 'text-bad' : 'text-muted'}`}>{x.net > 0 ? '+' : ''}{inr(x.net)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Card id="settlement" className="scroll-mt-20 border-accent/25">
        <CardTitle hint={approved ? `Approved by ${b.settlement.approved_by_name} on ${fmtDateTime(b.settlement.approved_at)}. The ledger is now frozen.` : 'Live calculation from the ledger. It becomes final when the organiser approves it.'}
          action={<Badge tone={approved ? 'good' : 'warn'}>{approved ? 'Final' : 'Not final'}</Badge>}>Who pays whom</CardTitle>
        {transfers.length === 0 ? <Notice tone="good">Everyone is square. Nobody owes anybody.</Notice> : (
          <ul className="space-y-2">
            {transfers.map((x: any, i: number) => (
              <li key={x.id || i} className="flex flex-wrap items-center gap-3 rounded-2xl bg-wash/70 px-4 py-3">
                <span className="flex items-center gap-2"><Avatar name={who(x.from).full_name} color={who(x.from).avatar_color} size={26} /><span className={x.from === me.id ? 'font-semibold' : ''}>{x.from === me.id ? 'You' : who(x.from).full_name}</span></span>
                <ArrowRight className="h-4 w-4 text-muted" aria-label="pays" />
                <span className="flex items-center gap-2"><Avatar name={who(x.to).full_name} color={who(x.to).avatar_color} size={26} /><span className={x.to === me.id ? 'font-semibold' : ''}>{x.to === me.id ? 'you' : who(x.to).full_name}</span></span>
                <span className="num ml-auto font-display text-xl">{inr(x.amount)}</span>
                {x.status === 'paid' && <Badge tone="good">Received</Badge>}
                {x.status === 'pending' && (isOrganiser || x.to === me.id) && !trip.closed_at && <form action={transferPaidAction}><input type="hidden" name="tripId" value={id} /><input type="hidden" name="id" value={x.id} /><Submit size="sm" variant="outline">Mark received</Submit></form>}
                {x.status === 'pending' && !(isOrganiser || x.to === me.id) && <Badge tone="warn">Pending</Badge>}
              </li>
            ))}
          </ul>
        )}
        <details className="mt-4 text-sm text-muted"><summary className="text-accent underline">How this is worked out</summary>
          <p className="mt-2">Each person’s balance = verified advances − refunds + group expenses they paid from their own pocket − their share of every group expense. Advances sit with the organiser, so the organiser’s balance also carries the unspent pool. Personal expenses are left out. The transfers shown are the smallest number that brings every balance to zero ({transfers.length} for {balances.filter((x: any) => x.net !== 0).length} people with a non-zero balance).</p></details>
        {isOrganiser && !approved && !trip.closed_at && t.group > 0 && (
          <form action={approveSettlementAction} className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 text-sm">
            <input type="hidden" name="tripId" value={id} /><span className="text-muted">Approve once the trip’s spending is complete. Expenses cannot be added or corrected afterwards.</span>
            <Submit confirm="Approve the final settlement? The expense ledger will be locked and everyone with a balance will be notified.">Approve final settlement</Submit>
          </form>
        )}
      </Card>

      {canAdd && (
        <Card id="add" className="scroll-mt-20"><CardTitle>Add an expense</CardTitle>
          <ExpenseForm action={addExpenseAction} tripId={id} people={people} meId={me.id} isOrganiser={isOrganiser} categories={BUDGET_CATEGORIES} /></Card>
      )}

      <Card>
        <CardTitle hint="Removed entries stay visible, struck through, with the reason.">Transaction ledger</CardTitle>
        {b.expenses.length === 0 ? <Empty title="No expenses yet">Anyone on the trip can add one, from here or from Live Trip Mode.</Empty> : (
          <ul className="divide-y divide-line/70">
            {b.expenses.map((e: any) => {
              const mine = e.created_by === ctx.uid, canEdit = open && !e.voided_at && (mine || (isOrganiser && e.kind === 'group'))
              return (
                <li key={e.id} className="py-3.5">
                  <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
                    <div className="min-w-0 flex-1">
                      <div className={`flex flex-wrap items-center gap-2 ${e.voided_at ? 'text-muted line-through' : 'font-medium'}`}>{e.title}
                        {e.kind === 'personal' ? <Badge tone="info">Personal</Badge> : e.paid_from_pool ? <Badge tone="accent">From advances</Badge> : null}{e.voided_at && <Badge tone="bad">Removed</Badge>}</div>
                      <div className="text-[13px] text-muted">{e.paid_from_pool ? 'Paid from the advance pool' : `Paid by ${e.paid_by_name}`} · {e.category} · {fmtDateTime(e.spent_at)}</div>
                      <div className="text-[13px] text-ink/70">{e.voided_at ? `Removed: ${e.void_reason}` : splitText(e)}</div>
                      {e.notes && <div className="text-[13px] text-ink/70">{e.notes}</div>}
                    </div>
                    <span className={`num font-display text-xl ${e.voided_at ? 'text-muted line-through' : ''}`}>{inr(e.amount)}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-start gap-3">
                    {e.receipt_id && <a className={buttonClass({ variant: 'ghost', size: 'sm' })} href={`/api/files/receipt/${e.receipt_id}`} target="_blank"><Paperclip className="h-3.5 w-3.5" />Receipt</a>}
                    {canEdit && <Reveal label="Correct" variant="ghost"><div className="rounded-2xl bg-wash/60 p-4"><ExpenseForm action={correctExpenseAction} tripId={id} people={people} meId={me.id} isOrganiser={isOrganiser} categories={BUDGET_CATEGORIES}
                      expense={{ id: e.id, title: e.title, amount: e.amount, kind: e.kind, split_method: e.split_method, category: e.category, notes: e.notes, shares: e.shares }} /></div></Reveal>}
                    {canEdit && <Reveal label="Remove" variant="ghost"><form action={voidExpenseAction} className="flex flex-wrap items-end gap-2"><input type="hidden" name="tripId" value={id} /><input type="hidden" name="id" value={e.id} />
                      <Field label="Reason"><input className="input h-9" name="reason" required placeholder="Entered twice" /></Field><Submit size="sm" variant="danger">Remove from ledger</Submit></form></Reveal>}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
