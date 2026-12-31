import { notFound } from 'next/navigation'
import { Card, CardTitle, Field, Notice, PageHeader } from '@/components/ui'
import { Submit } from '@/components/client'
import { STAGES, THEMES } from '@/lib/domain/constants'
import { setStageAction, updateSettingsAction, updateTripAction } from '@/app/actions'
import { tripCtx, type PageProps } from '../ctx'

export default async function Manage({ params }: PageProps) {
  const { id } = await params
  const { trip, settings: s, isOrganiser } = await tripCtx(id)
  if (!isOrganiser) notFound()
  if (trip.closed_at) return <Notice>This trip is closed. Settings are read-only.</Notice>
  return (
    <div className="space-y-6">
      <PageHeader title="Trip settings" lead="Only you, as organiser, can see and change this page. The database enforces that, not just the menu." />
      <Card>
        <CardTitle>Trip details</CardTitle>
        <form action={updateTripAction} className="grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="tripId" value={id} />
          <Field label="Trip name"><input className="input" name="name" defaultValue={trip.name} required /></Field>
          <Field label="Starting city"><input className="input" name="start_city" defaultValue={trip.start_city} required /></Field>
          <Field label="Transport"><input className="input" name="transport_mode" defaultValue={trip.transport_mode ?? ''} /></Field>
          <Field label="Stay"><input className="input" name="accommodation_pref" defaultValue={trip.accommodation_pref ?? ''} /></Field>
          <Field label="Departure and pickup" hint="Shown on the overview and in Live Trip Mode" className="sm:col-span-2"><input className="input" name="depart_note" defaultValue={trip.depart_note ?? ''} placeholder="Thursday 10 pm from…" /></Field>
          <Field label="Accent theme" hint="Changes the accent colour and illustration only"><select className="input" name="theme" defaultValue={trip.theme}>{Object.entries(THEMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Notes for the group"><input className="input" name="special_instructions" defaultValue={trip.special_instructions ?? ''} /></Field>
          <div className="sm:col-span-2"><Submit>Save details</Submit></div>
        </form>
      </Card>
      <Card>
        <CardTitle hint="Members see the conditions and cancellation policy before they confirm, and a copy is stored with their acceptance.">Deadlines and commitment</CardTitle>
        <form action={updateSettingsAction} className="grid gap-4 sm:grid-cols-3">
          <input type="hidden" name="tripId" value={id} />
          {([['rsvp_deadline', 'RSVP deadline'], ['confirmation_deadline', 'Final confirmation'], ['advance_deadline', 'Advance payment'], ['final_payment_deadline', 'Final payment'], ['cancellation_deadline', 'Cancellation']] as const).map(([k, label]) => (
            <Field key={k} label={label}><input className="input" type="date" name={k} defaultValue={(s as any)[k] ?? ''} /></Field>
          ))}
          <Field label="Minimum participants"><input className="input" type="number" min={1} name="min_participants" defaultValue={s.min_participants} /></Field>
          <Field label="Contingency (%)"><input className="input" type="number" min={0} max={50} name="contingency_pct" defaultValue={s.contingency_pct} /></Field>
          <label className="flex items-center gap-2 self-end pb-2.5 text-sm sm:col-span-2"><input type="checkbox" name="allow_family" defaultChecked={s.allow_family} className="h-4 w-4 accent-[var(--accent)]" />Members may bring family members</label>
          <Field label="Important trip conditions" className="sm:col-span-3"><textarea className="input" name="conditions" rows={2} defaultValue={s.conditions ?? ''} /></Field>
          <Field label="Cancellation and refund policy" className="sm:col-span-3"><textarea className="input" name="cancellation_policy" rows={2} defaultValue={s.cancellation_policy ?? ''} /></Field>
          <div className="sm:col-span-3"><Submit>Save</Submit></div>
        </form>
      </Card>
      <Card>
        <CardTitle hint="Stages are a shared signpost; every page stays available whichever stage is active.">Trip stage</CardTitle>
        <form action={setStageAction} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="tripId" value={id} />
          <Field label="Current stage"><select className="input" name="stage" defaultValue={trip.stage}>{STAGES.slice(1, -1).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></Field>
          <Submit variant="outline">Set stage</Submit>
        </form>
      </Card>
    </div>
  )
}
