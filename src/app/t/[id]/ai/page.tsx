import { ShieldCheck } from 'lucide-react'
import { AiChat } from '@/components/ai-chat'
import { Badge, Card, CardTitle, Empty, Notice, PageHeader } from '@/components/ui'
import { Submit } from '@/components/client'
import { fmtDateTime } from '@/lib/time'
import { GOVERNED, actionLog, aiConfigured, conversation } from '@/server/ai'
import { decideActionAction } from '@/app/actions'
import { withTrip, type PageProps } from '../ctx'

const TONE: Record<string, string> = { pending_approval: 'warn', executed: 'good', approved: 'info', rejected: 'muted', failed: 'bad', recommended: 'muted' }
const LABEL: Record<string, string> = { pending_approval: 'Waiting for approval', executed: 'Done', approved: 'Approved — manual step needed', rejected: 'Rejected', failed: 'Failed', recommended: 'Suggestion' }

export default async function Ai({ params, searchParams }: PageProps) {
  const { id } = await params
  const { q: ask } = await searchParams
  const { ctx, conv, log } = await withTrip(id, async (q, ctx) => ({ ctx, conv: await conversation(q, ctx.uid, id), log: await actionLog(q, id) }))
  const online = aiConfigured()
  const pending = log.filter((a: any) => a.status === 'pending_approval')
  const suggestions = ctx.isOrganiser
    ? ['Who has not paid the advance?', 'Remind people to pay', 'What is our next activity?', 'What is the remaining group budget?', 'Can we reduce the budget?', 'Create a packing reminder for everyone', 'Who owes whom?']
    : ['What is our next activity?', 'What are the plans for tonight?', 'Who is confirmed?', 'What is the remaining group budget?', 'Who owes whom?', 'What happens if it rains?']
  return (
    <div className="space-y-6">
      <PageHeader title="Trip Buddy AI" lead="A coordinator that reads this trip’s data. It recommends, drafts and calculates; it does not act on the group’s behalf without approval." />
      {!online && <Notice tone="warn">Offline assistant: no AI key is configured, so replies are rule-based answers built from this trip’s data (payments, itinerary, budget, bookings, tasks, preferences). Set ANTHROPIC_API_KEY to enable Claude with tool calling.</Notice>}
      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card><AiChat tripId={id} initial={conv.messages.map((m: any) => ({ role: m.role, content: m.content, engine: m.engine }))} suggestions={suggestions} ask={ask} online={online} /></Card>
        <div className="space-y-6">
          <Card className={pending.length ? 'border-warn/40' : ''}>
            <CardTitle hint="Anything that changes what the group agreed to waits here for the organiser."><span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-accent" />Approvals</span></CardTitle>
            {pending.length === 0 ? <Empty title="Nothing waiting" /> : (
              <ul className="space-y-3">
                {pending.map((a: any) => (
                  <li key={a.id} className="rounded-2xl bg-warn-soft/50 p-4 text-sm">
                    <div className="font-medium">{GOVERNED[a.action_type]?.label ?? a.action_type}</div>
                    <p className="mt-1">{a.summary}</p>
                    {a.payload?.title && <p className="mt-1 text-ink/75">New title: “{a.payload.title}”{a.payload.notes ? ` — ${a.payload.notes}` : ''}</p>}
                    {a.payload?.body && <p className="mt-1 text-ink/75">“{a.payload.body}”</p>}
                    <p className="mt-1 text-xs text-muted">Requested by {a.requested_by_name} · {fmtDateTime(a.created_at)}{GOVERNED[a.action_type]?.executable ? '' : ' · approving records your decision; the step itself is manual'}</p>
                    {ctx.isOrganiser && !ctx.trip.closed_at ? (
                      <form action={decideActionAction} className="mt-3 flex gap-2"><input type="hidden" name="tripId" value={id} /><input type="hidden" name="id" value={a.id} />
                        <Submit size="sm" name="decision" value="approve">Approve</Submit><Submit size="sm" variant="outline" name="decision" value="reject">Reject</Submit></form>
                    ) : <p className="mt-2 text-xs text-warn">Only the organiser can approve this.</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardTitle hint="What was suggested, who decided, what happened.">Assistant activity log</CardTitle>
            {log.filter((a: any) => a.status !== 'pending_approval').length === 0 ? <Empty title="No actions yet" /> : (
              <ul className="divide-y divide-line/70 text-sm">
                {log.filter((a: any) => a.status !== 'pending_approval').map((a: any) => (
                  <li key={a.id} className="py-3">
                    <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{GOVERNED[a.action_type]?.label ?? (a.action_type === 'record_expense' ? 'Record expense' : a.action_type)}</span><Badge tone={TONE[a.status]}>{LABEL[a.status]}</Badge></div>
                    <p className="mt-0.5 text-ink/80">{a.summary}</p>
                    {a.result && <p className="mt-0.5 text-muted">Result: {a.result}</p>}
                    <p className="mt-0.5 text-xs text-muted">Requested by {a.requested_by_name}{a.decided_by_name ? ` · decided by ${a.decided_by_name} on ${fmtDateTime(a.decided_at)}` : ''}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
