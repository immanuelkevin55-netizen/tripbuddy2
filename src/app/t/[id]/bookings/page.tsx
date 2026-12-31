import { FileText, Paperclip } from 'lucide-react'
import { Badge, Card, CardTitle, Empty, Field, Notice, PageHeader, buttonClass } from '@/components/ui'
import { Reveal, Submit } from '@/components/client'
import { BOOKING_STATUS, BOOKING_TYPES } from '@/lib/domain/constants'
import { inr, rupees } from '@/lib/domain/money'
import { fmtDate, fmtDay } from '@/lib/time'
import { activeMembers } from '@/server/common'
import { bookingData, taskData } from '@/server/ops'
import { addTaskAction, bookingDocAction, bookingStatusAction, removeTaskAction, saveBookingAction, taskStatusAction } from '@/app/actions'
import { withTrip, type PageProps } from '../ctx'

const TONE: Record<string, string> = { researching: 'muted', quote_received: 'info', awaiting_approval: 'warn', approved: 'warn', booked: 'good', cancelled: 'bad' }

function BookingForm({ tripId, b }: { tripId: string; b?: any }) {
  return (
    <form action={saveBookingAction} className="grid gap-3 rounded-2xl bg-wash/60 p-4 sm:grid-cols-3">
      <input type="hidden" name="tripId" value={tripId} />{b && <input type="hidden" name="id" value={b.id} />}
      <Field label="What"><input className="input" name="title" required defaultValue={b?.title} /></Field>
      <Field label="Type"><select className="input" name="type" defaultValue={b?.type ?? 'accommodation'}>{Object.entries(BOOKING_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="Supplier"><input className="input" name="supplierName" defaultValue={b?.supplier_name ?? ''} /></Field>
      <Field label="Supplier contact"><input className="input" name="supplierContact" defaultValue={b?.supplier_contact ?? ''} /></Field>
      <Field label="Booking reference" hint="Needed before it can be marked as booked"><input className="input" name="reference" defaultValue={b?.reference ?? ''} /></Field>
      <Field label="Payment deadline"><input className="input" type="date" name="paymentDeadline" defaultValue={b?.payment_deadline ?? ''} /></Field>
      <Field label="Total amount (₹)"><input className="input" name="amount" inputMode="decimal" defaultValue={b ? rupees(b.amount) : ''} /></Field>
      <Field label="Advance paid (₹)"><input className="input" name="advancePaid" inputMode="decimal" defaultValue={b ? rupees(b.advance_paid) : ''} /></Field>
      <Field label="Cancellation conditions"><input className="input" name="cancellationTerms" defaultValue={b?.cancellation_terms ?? ''} /></Field>
      <Field label="Notes" className="sm:col-span-2"><input className="input" name="notes" defaultValue={b?.notes ?? ''} /></Field>
      <div className="self-end sm:text-right"><Submit>{b ? 'Save' : 'Add booking'}</Submit></div>
    </form>
  )
}

export default async function Bookings({ params }: PageProps) {
  const { id } = await params
  const { ctx, bookings, tasks } = await withTrip(id, async (q, ctx) => ({ ctx, bookings: await bookingData(q, id), tasks: await taskData(q, id) }))
  const { isOrganiser, me, trip } = ctx
  const edit = isOrganiser && !trip.closed_at
  const people = activeMembers(ctx.members)
  return (
    <div className="space-y-6">
      <PageHeader title="Bookings & Tasks" lead="What needs to be reserved, who is doing what, and how far along each thing really is." />
      <Notice tone="info">Trip Buddy does not make reservations. Each status below is the organiser’s own record; “Booked” needs the supplier’s reference and shows who confirmed it.</Notice>
      <Card>
        <CardTitle hint="Researching → Quote received → Awaiting approval → Approved → Booked">Bookings</CardTitle>
        {bookings.length === 0 ? <Empty title="No bookings tracked yet" /> : (
          <ul className="space-y-3">
            {bookings.map((b: any) => (
              <li key={b.id} className="rounded-2xl border border-line p-4">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{b.title}</span><Badge>{BOOKING_TYPES[b.type]}</Badge><Badge tone={TONE[b.status]}>{BOOKING_STATUS[b.status]}</Badge></div>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[13px] text-muted">
                      {b.supplier_name && <span>{b.supplier_name}{b.supplier_contact ? ` · ${b.supplier_contact}` : ''}</span>}
                      {b.reference && <span>Ref {b.reference}</span>}
                      {b.amount > 0 && <span className="num">{inr(b.amount)} total · {inr(b.advance_paid)} paid · {inr(b.amount - b.advance_paid)} balance</span>}
                      {b.payment_deadline && <span>Pay by {fmtDate(b.payment_deadline)}</span>}
                    </div>
                    {b.status === 'booked' && b.confirmed_by_name && <p className="mt-1 text-[13px] text-good">Marked as booked by {b.confirmed_by_name}{b.confirmed_at ? ` on ${fmtDate(new Date(b.confirmed_at).toISOString())}` : ''} (manual confirmation).</p>}
                    {b.cancellation_terms && <p className="mt-1 text-sm"><span className="text-muted">Cancellation: </span>{b.cancellation_terms}</p>}
                    {b.notes && <p className="mt-1 text-sm text-ink/75">{b.notes}</p>}
                    {b.docs.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{b.docs.map((d: any) => <a key={d.id} href={`/api/files/booking/${d.id}`} target="_blank" className={buttonClass({ variant: 'outline', size: 'sm' })}><FileText className="h-3.5 w-3.5" />{d.filename}</a>)}</div>}
                  </div>
                  {edit && (
                    <form action={bookingStatusAction} className="flex items-center gap-1.5">
                      <input type="hidden" name="tripId" value={id} /><input type="hidden" name="id" value={b.id} />
                      <select name="status" defaultValue={b.status} className="input h-8 w-auto py-0 text-[13px]" aria-label="Booking status">{Object.entries(BOOKING_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                      <Submit size="sm" variant="outline">Update</Submit>
                    </form>
                  )}
                </div>
                {edit && (
                  <div className="mt-3 flex flex-wrap gap-4">
                    <Reveal label="Edit details" variant="ghost"><BookingForm tripId={id} b={b} /></Reveal>
                    <form action={bookingDocAction} className="flex items-center gap-2 text-sm">
                      <input type="hidden" name="tripId" value={id} /><input type="hidden" name="bookingId" value={b.id} />
                      <label className={buttonClass({ variant: 'ghost', size: 'sm' }, 'cursor-pointer')}><Paperclip className="h-3.5 w-3.5" />Attach voucher / receipt<input type="file" name="file" required accept="image/jpeg,image/png,image/webp,application/pdf" className="ml-2 w-44 text-xs" /></label>
                      <Submit size="sm" variant="outline">Upload</Submit>
                    </form>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {edit && <Reveal label="Track a new booking" className="mt-4"><BookingForm tripId={id} /></Reveal>}
      </Card>

      <Card id="tasks" className="scroll-mt-20">
        <CardTitle hint="Assignees are notified and can update their own tasks.">Tasks</CardTitle>
        {tasks.length === 0 ? <Empty title="No tasks yet" /> : (
          <ul className="divide-y divide-line/70">
            {tasks.map((t: any) => {
              const mineTask = t.assignees.some((a: any) => a.member_id === me.id), can = (isOrganiser || mineTask) && !trip.closed_at
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <div className="min-w-0 flex-1"><span className={t.status === 'done' ? 'text-muted line-through' : 'font-medium'}>{t.title}</span>
                    <div className="text-[13px] text-muted">{t.assignees.map((a: any) => a.full_name).join(', ') || 'Unassigned'}{t.due_date && ` · due ${fmtDay(t.due_date)}`}</div></div>
                  {can ? (
                    <form action={taskStatusAction} className="flex items-center gap-1.5"><input type="hidden" name="tripId" value={id} /><input type="hidden" name="id" value={t.id} />
                      <select name="status" defaultValue={t.status} className="input h-8 w-auto py-0 text-[13px]" aria-label="Task status"><option value="todo">To do</option><option value="doing">In progress</option><option value="done">Done</option></select><Submit size="sm" variant="outline">Save</Submit></form>
                  ) : <Badge tone={t.status === 'done' ? 'good' : t.status === 'doing' ? 'info' : 'muted'}>{t.status === 'done' ? 'Done' : t.status === 'doing' ? 'In progress' : 'To do'}</Badge>}
                  {edit && <form action={removeTaskAction}><input type="hidden" name="tripId" value={id} /><input type="hidden" name="id" value={t.id} /><Submit size="sm" variant="ghost" confirm="Delete this task?">Delete</Submit></form>}
                </li>
              )
            })}
          </ul>
        )}
        {edit && (
          <Reveal label="Assign a task" className="mt-4">
            <form action={addTaskAction} className="space-y-3 rounded-2xl bg-wash/60 p-4">
              <input type="hidden" name="tripId" value={id} />
              <div className="grid gap-3 sm:grid-cols-[1fr_12rem]"><Field label="Task"><input className="input" name="title" required placeholder="Arrange BBQ supplies" /></Field><Field label="Due (reminder date)"><input className="input" type="date" name="dueDate" /></Field></div>
              <fieldset><legend className="label">Assign to</legend><div className="flex flex-wrap gap-2">{people.map((m) => <label key={m.id} className="chip text-[13px]"><input type="checkbox" name="assignee" value={m.id} />{m.full_name.split(' ')[0]}</label>)}</div></fieldset>
              <Submit>Create task</Submit>
            </form>
          </Reveal>
        )}
      </Card>
    </div>
  )
}
