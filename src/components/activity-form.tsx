import { Field } from './ui'
import { Submit } from './client'
import { rupees } from '@/lib/domain/money'
import { saveActivityAction } from '@/app/actions'

export function ActivityForm({ tripId, days, members, a, dayId }: { tripId: string; days: any[]; members: { id: string; full_name: string }[]; a?: any; dayId?: string }) {
  return (
    <form action={saveActivityAction} className="grid gap-3 rounded-2xl bg-wash/60 p-4 sm:grid-cols-4">
      <input type="hidden" name="tripId" value={tripId} />{a && <input type="hidden" name="id" value={a.id} />}
      <Field label="Activity" className="sm:col-span-2"><input className="input" name="title" required defaultValue={a?.title} /></Field>
      <Field label="Day"><select className="input" name="dayId" defaultValue={a?.day_id ?? dayId}>{days.map((d) => <option key={d.id} value={d.id}>Day {d.day_number}</option>)}</select></Field>
      <Field label="Who is responsible"><select className="input" name="responsibleMemberId" defaultValue={a?.responsible_member_id ?? ''}><option value="">—</option>{members.map((m) => <option key={m.id} value={m.id}>{m.full_name}</option>)}</select></Field>
      <Field label="Starts"><input className="input" type="time" name="start" defaultValue={a?.start_time?.slice(0, 5)} /></Field>
      <Field label="Ends"><input className="input" type="time" name="end" defaultValue={a?.end_time?.slice(0, 5)} /></Field>
      <Field label="Travel to get there (min)"><input className="input" type="number" min={0} name="travelMinutes" defaultValue={a?.travel_minutes ?? 0} /></Field>
      <Field label="Estimated cost (₹, group)"><input className="input" name="estCost" inputMode="decimal" defaultValue={a ? rupees(a.est_cost) : ''} /></Field>
      <Field label="Location" className="sm:col-span-2"><input className="input" name="location" defaultValue={a?.location ?? ''} /></Field>
      <Field label="Notes" className="sm:col-span-2"><input className="input" name="notes" defaultValue={a?.notes ?? ''} /></Field>
      <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="bookingRequired" defaultChecked={a?.booking_required} className="h-4 w-4 accent-[var(--accent)]" />Needs a booking or tickets</label>
      <div className="sm:col-span-2 sm:text-right"><Submit>{a ? 'Save changes' : 'Add activity'}</Submit></div>
    </form>
  )
}
