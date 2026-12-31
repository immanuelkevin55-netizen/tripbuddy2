import Link from 'next/link'
import { Star } from 'lucide-react'
import { MoneyBars } from '@/components/charts'
import { Badge, Card, CardTitle, Empty, Field, Notice, PageHeader, Stat, LinkButton } from '@/components/ui'
import { Submit } from '@/components/client'
import { BOOKING_STATUS } from '@/lib/domain/constants'
import { inr } from '@/lib/domain/money'
import { fmtDateTime, fmtDay, fmtRange, fmtTime } from '@/lib/time'
import { reportData } from '@/server/closure'
import { closeTripAction, feedbackAction } from '@/app/actions'
import { withTrip, type PageProps } from '../ctx'

export default async function Report({ params }: PageProps) {
  const { id } = await params
  const { ctx, r } = await withTrip(id, async (q, ctx) => ({ ctx, r: await reportData(q, ctx) }))
  const { trip, isOrganiser, me, members } = ctx
  const who = (mid: string) => members.find((m) => m.id === mid)?.full_name ?? '—'
  const t = r.board.totals, v = r.variance
  const mine = r.feedback.find((f: any) => f.member_id === me.id)
  const finished = ['settle', 'memories', 'closed'].includes(trip.stage)
  const canClose = isOrganiser && !trip.closed_at && (t.group === 0 || r.board.settlement?.status === 'approved')
  return (
    <div className="space-y-6">
      <PageHeader title="Trip report" lead={trip.closed_at ? `Closed on ${fmtDateTime(trip.closed_at)}. This is the permanent, read-only record.` : finished ? 'The trip’s final record. It keeps updating until the organiser closes the trip.' : 'A running summary. It becomes the final report once the trip is closed.'} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4 sm:p-5"><Stat label="Travellers" value={r.participants.length} sub={`${trip.destination ?? 'Destination open'} · ${fmtRange(trip.start_date, trip.end_date)}`} /></Card>
        <Card className="p-4 sm:p-5"><Stat label="Planned budget" value={inr(v.planned)} sub={`Group target ${inr(v.target)}`} /></Card>
        <Card className="p-4 sm:p-5"><Stat label="Actual group spending" value={inr(v.actual)} sub={t.group ? `${inr(Math.round(v.actual / Math.max(r.participants.length, 1)))} per traveller` : 'Nothing spent yet'} /></Card>
        <Card className="p-4 sm:p-5"><Stat label="Variance vs target" value={`${v.vsTarget > 0 ? '+' : v.vsTarget < 0 ? '−' : ''}${inr(Math.abs(v.vsTarget))}`} sub={v.vsTarget > 0 ? 'over the target' : 'under the target'} tone={v.vsTarget > 0 ? 'bad' : 'good'} /></Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardTitle hint="Group expenses, by category">Expense breakdown</CardTitle>
          {r.board.byCategory.length === 0 ? <Empty title="No group expenses" /> : <MoneyBars data={r.board.byCategory.map((c) => ({ name: c.category, a: c.amount / 100 }))} aLabel="Spent" />}
        </Card>
        <Card>
          <CardTitle hint={r.board.settlement?.status === 'approved' ? 'From the approved settlement' : 'Provisional — the settlement is not approved yet'} action={<Link className="text-sm text-accent underline" href={`/t/${id}/expenses#settlement`}>Details</Link>}>Settlements still to pay</CardTitle>
          {r.pendingTransfers.length === 0 ? <Notice tone="good">Nothing outstanding between members.</Notice> : (
            <ul className="space-y-1.5 text-sm">{r.pendingTransfers.map((x: any, i: number) => <li key={i} className="flex justify-between gap-3 rounded-xl bg-wash/70 px-3 py-2"><span>{who(x.from_member_id ?? x.from)} → {who(x.to_member_id ?? x.to)}</span><span className="num font-medium">{inr(x.amount)}</span></li>)}</ul>
          )}
        </Card>
      </div>

      <Card>
        <CardTitle hint="Verified advances, money paid for the group, share of costs and final balance">Per-member contributions</CardTitle>
        <div className="overflow-x-auto">
          <table className="table-clean w-full min-w-[560px] text-sm">
            <thead><tr><th>Member</th><th className="text-right">Advance paid</th><th className="text-right">Paid for group</th><th className="text-right">Share of costs</th><th className="text-right">Balance</th></tr></thead>
            <tbody>{r.board.balances.filter((b) => b.advancePaid || b.share || b.paidOutOfPocket).map((b) => (
              <tr key={b.memberId}><td>{b.name}</td><td className="num text-right">{inr(b.advancePaid - b.refunded)}</td><td className="num text-right">{inr(b.paidOutOfPocket)}</td><td className="num text-right">{inr(b.share)}</td><td className="num text-right font-medium">{b.net > 0 ? '+' : ''}{inr(b.net)}</td></tr>))}</tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardTitle action={<Link className="text-sm text-accent underline" href={`/t/${id}/itinerary`}>Open</Link>}>Final itinerary</CardTitle>
          {r.itinerary.every((d: any) => !d.activities.length) ? <Empty title="No itinerary recorded" /> : (
            <div className="space-y-4">{r.itinerary.map((d: any) => (
              <div key={d.id}><div className="text-sm font-semibold">Day {d.day_number} · {fmtDay(d.date)}</div>
                <ul className="mt-1 space-y-0.5 text-sm text-ink/80">{d.activities.map((a: any) => <li key={a.id} className="flex gap-3"><span className="num w-16 shrink-0 text-muted">{fmtTime(a.start_time)}</span>{a.title}</li>)}</ul></div>))}</div>
          )}
        </Card>
        <div className="space-y-6">
          <Card>
            <CardTitle action={<Link className="text-sm text-accent underline" href={`/t/${id}/bookings`}>Open</Link>}>Bookings and receipts</CardTitle>
            {r.bookings.length === 0 ? <Empty title="No bookings recorded" /> : (
              <ul className="divide-y divide-line/70 text-sm">{r.bookings.map((b: any) => <li key={b.id} className="flex flex-wrap items-center gap-2 py-2"><span className="min-w-0 flex-1 truncate">{b.title}</span><span className="num text-muted">{inr(b.amount)}</span><Badge tone={b.status === 'booked' ? 'good' : 'muted'}>{BOOKING_STATUS[b.status]}</Badge>{b.docs.length > 0 && <span className="text-xs text-muted">{b.docs.length} document(s)</span>}</li>)}</ul>
            )}
          </Card>
          <Card>
            <CardTitle>Shared memories</CardTitle>
            <p className="text-sm">{r.media.files} file(s){r.media.videos ? `, including ${r.media.videos} video(s)` : ''} in the trip library, visible to trip members only.</p>
            <LinkButton href={`/t/${id}/memories`} variant="soft" className="mt-3">Open the album</LinkButton>
          </Card>
        </div>
      </div>

      <Card>
        <CardTitle hint={r.avgRating != null ? `${r.feedback.length} response(s) · average ${r.avgRating.toFixed(1)} of 5` : 'Open to every member, even after the trip is closed'}>Highlights and feedback</CardTitle>
        {r.feedback.length > 0 && (
          <ul className="mb-5 space-y-3">{r.feedback.map((f: any) => (
            <li key={f.id} className="rounded-2xl bg-wash/60 p-4 text-sm"><div className="flex items-center gap-2"><span className="font-medium">{f.full_name}</span><span className="flex" aria-label={`${f.rating} of 5`}>{Array.from({ length: 5 }, (_, i) => <Star key={i} className={`h-3.5 w-3.5 ${i < f.rating ? 'fill-warn text-warn' : 'text-line'}`} />)}</span></div>
              {f.highlights && <p className="mt-1"><span className="text-muted">Highlight: </span>{f.highlights}</p>}{f.feedback && <p className="mt-1">{f.feedback}</p>}{f.improvements && <p className="mt-1"><span className="text-muted">Next time: </span>{f.improvements}</p>}</li>))}</ul>
        )}
        {me.status === 'confirmed' ? (
          <form action={feedbackAction} className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="tripId" value={id} />
            <fieldset className="sm:col-span-2"><legend className="label">Your rating</legend><div className="flex gap-2">{[1, 2, 3, 4, 5].map((n) => <label key={n} className="chip"><input type="radio" name="rating" value={n} required defaultChecked={mine?.rating === n} />{n}★</label>)}</div></fieldset>
            <Field label="Best moment"><input className="input" name="highlights" defaultValue={mine?.highlights ?? ''} /></Field>
            <Field label="What would make the next trip better?"><input className="input" name="improvements" defaultValue={mine?.improvements ?? ''} /></Field>
            <Field label="Anything else" className="sm:col-span-2"><textarea className="input" name="feedback" rows={2} defaultValue={mine?.feedback ?? ''} /></Field>
            <div><Submit>{mine ? 'Update my feedback' : 'Share feedback'}</Submit></div>
          </form>
        ) : <p className="text-sm text-muted">Feedback is open to members who travelled.</p>}
      </Card>

      <Card>
        <CardTitle hint="Decisions, money and plan changes, most recent first. Entries cannot be edited or deleted.">Activity log</CardTitle>
        <ul className="max-h-80 space-y-1.5 overflow-auto text-sm">
          {r.activity.map((a: any) => <li key={a.id} className="flex gap-3"><span className="num w-28 shrink-0 text-xs leading-5 text-muted">{fmtDateTime(a.created_at)}</span><span><span className="font-medium">{a.full_name.split(' ')[0]}</span> · {a.entity.replace(/_/g, ' ')} {a.action.replace(/_/g, ' ')}{a.detail?.title ? ` — ${a.detail.title}` : a.detail?.member ? ` — ${a.detail.member}` : ''}{typeof a.detail?.amount === 'number' ? ` (${inr(a.detail.amount)})` : ''}</span></li>)}
        </ul>
      </Card>

      {isOrganiser && !trip.closed_at && (
        <Card className="border-bad/20">
          <CardTitle hint="Closing is permanent. Everything becomes read-only; members can still view the report, download memories and leave feedback.">Close the trip</CardTitle>
          {canClose ? <form action={closeTripAction}><input type="hidden" name="tripId" value={id} /><Submit variant="danger" confirm="Close this trip permanently? It becomes a read-only archive.">Close trip and archive</Submit></form>
            : <p className="text-sm text-muted">Approve the final settlement on the <Link className="underline" href={`/t/${id}/expenses#settlement`}>Expenses page</Link> first.</p>}
        </Card>
      )}
    </div>
  )
}
