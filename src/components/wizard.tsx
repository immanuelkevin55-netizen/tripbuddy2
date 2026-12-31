'use client'
import { useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { TRIP_TYPES } from '@/lib/domain/constants'
import { Button, Field } from './ui'
import { Submit } from './client'
import { cn } from '@/lib/cn'

const STEPS = ['The idea', 'Where & when', 'People & budget', 'Review']
export function CreateTripWizard({ action }: { action: (fd: FormData) => Promise<void> }) {
  const [step, setStep] = useState(0)
  const [v, setV] = useState<Record<string, string>>({ tripType: 'friends', durationDays: '3', expectedMembers: '10', minParticipants: '4' })
  const [err, setErr] = useState('')
  const bind = (name: string) => ({ name, value: v[name] ?? '', onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV({ ...v, [name]: e.target.value }) })
  const next = () => {
    const need: Record<number, [string, string][]> = { 0: [['name', 'Give the trip a name'], ['startCity', 'Where does the group start from?']], 2: [['budgetPerPerson', 'Enter a rough budget per person (you can change it later)']] }
    const miss = (need[step] ?? []).find(([k]) => !(v[k] ?? '').trim())
    if (miss) return setErr(miss[1])
    setErr(''); setStep(step + 1)
  }
  const total = (Number(v.budgetPerPerson) || 0) * (Number(v.expectedMembers) || 0)
  return (
    <form action={action}>
      <ol className="mb-6 flex gap-2" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className="flex-1">
            <div className={cn('h-1.5 rounded-full', i <= step ? 'bg-accent' : 'bg-line')} />
            <span className={cn('mt-2 hidden text-xs sm:block', i === step ? 'font-medium text-ink' : 'text-muted')}>{i + 1}. {s}</span>
          </li>
        ))}
      </ol>
      <div className={cn('space-y-4', step !== 0 && 'hidden')}>
        <Field label="Trip name"><input className="input" {...bind('name')} placeholder="Chennai Friends Getaway" maxLength={120} /></Field>
        <div>
          <span className="label">What kind of trip?</span>
          <div className="flex flex-wrap gap-2">
            {Object.entries(TRIP_TYPES).map(([k, label]) => (
              <label key={k} className="chip"><input type="radio" name="tripType" value={k} checked={v.tripType === k} onChange={() => setV({ ...v, tripType: k })} />{label}</label>
            ))}
          </div>
        </div>
        <Field label="Starting city"><input className="input" {...bind('startCity')} placeholder="Chennai" /></Field>
        <Field label="Anything the group should know?" hint="Optional"><textarea className="input" rows={2} {...bind('specialInstructions')} placeholder="Relaxed trip, bonfire and music" /></Field>
      </div>
      <div className={cn('space-y-4', step !== 1 && 'hidden')}>
        <Field label="Possible destinations" hint="Comma separated. Members will vote and can suggest more."><input className="input" {...bind('destinations')} placeholder="Yercaud, Kodaikanal, Pondicherry" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tentative start date" hint="Optional — becomes the first option in the date poll"><input className="input" type="date" {...bind('dateStart')} /></Field>
          <Field label="Number of days"><input className="input" type="number" min={1} max={60} {...bind('durationDays')} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Preferred transport"><input className="input" {...bind('transportMode')} placeholder="Tempo Traveller, train, own cars…" /></Field>
          <Field label="Stay preference"><input className="input" {...bind('accommodationPref')} placeholder="Private villa, resort, homestay…" /></Field>
        </div>
      </div>
      <div className={cn('space-y-4', step !== 2 && 'hidden')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Expected number of people"><input className="input" type="number" min={1} max={200} {...bind('expectedMembers')} /></Field>
          <Field label="Budget per person (₹)"><input className="input" inputMode="decimal" {...bind('budgetPerPerson')} placeholder="9000" /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="RSVP deadline" hint="Optional"><input className="input" type="date" {...bind('rsvpDeadline')} /></Field>
          <Field label="Minimum people for the trip to happen"><input className="input" type="number" min={1} {...bind('minParticipants')} /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="allowFamily" className="h-4 w-4 accent-[var(--accent)]" checked={v.allowFamily === 'on'} onChange={(e) => setV({ ...v, allowFamily: e.target.checked ? 'on' : '' })} />Members may bring family members</label>
      </div>
      {step === 3 && (
        <dl className="grid gap-x-6 gap-y-3 rounded-2xl bg-wash/70 p-5 text-sm sm:grid-cols-2">
          {[['Trip', v.name], ['Type', TRIP_TYPES[v.tripType]], ['From', v.startCity], ['Destinations to vote on', v.destinations || 'Decide later'], ['Tentative start', v.dateStart || 'Decide later'], ['Length', `${v.durationDays} day(s)`],
            ['People', v.expectedMembers], ['Budget', `₹${Number(v.budgetPerPerson || 0).toLocaleString('en-IN')} per person · about ₹${total.toLocaleString('en-IN')} in total`]].map(([k, val]) => (
            <div key={k}><dt className="text-xs uppercase tracking-wide text-muted">{k}</dt><dd className="font-medium">{val}</dd></div>
          ))}
          <p className="text-muted sm:col-span-2">Nothing is final yet. You will get an invitation link next; dates, destination and cost are confirmed with the group later.</p>
        </dl>
      )}
      {err && <p role="alert" className="mt-4 text-sm text-bad">{err}</p>}
      <div className="mt-6 flex justify-between">
        <Button type="button" variant="ghost" onClick={() => { setErr(''); setStep(Math.max(step - 1, 0)) }} disabled={step === 0}><ArrowLeft className="h-4 w-4" />Back</Button>
        {step < 3 ? <Button type="button" onClick={next}>Continue<ArrowRight className="h-4 w-4" /></Button> : <Submit>Create trip</Submit>}
      </div>
    </form>
  )
}
