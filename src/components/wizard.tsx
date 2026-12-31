'use client'
import { useState } from 'react'
import { ArrowLeft, ArrowRight, CalendarDays, Check, Clock, Compass, MapPin, ShieldCheck, Sparkles, Users, Wallet } from 'lucide-react'
import { TRIP_TYPES } from '@/lib/domain/constants'
import { Button, Field } from './ui'
import { Submit } from './client'
import { cn } from '@/lib/cn'

const STEPS = ['The idea', 'Where & when', 'People & budget', 'Review']

function formatNiceDate(iso?: string) {
  if (!iso) return 'Vote together'
  const d = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}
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
  const destList = (v.destinations ?? '').split(/[,\n]/).map((s) => s.trim()).filter(Boolean)
  const days = Number(v.durationDays) || 1
  const people = Number(v.expectedMembers) || 0
  return (
    <form action={action}>
      <ol className="mb-4 grid grid-cols-4 gap-2" aria-label="Steps">
        {STEPS.map((s, i) => {
          const done = i < step
          const active = i === step
          return (
            <li key={s}>
              <button
                type="button"
                disabled={!done}
                onClick={() => { if (done) { setErr(''); setStep(i) } }}
                className={cn('group w-full text-left', done ? 'cursor-pointer' : 'cursor-default')}
              >
                <div className={cn('h-1 rounded-full transition-all duration-500', i <= step ? 'bg-accent' : 'bg-line')} />
                <span className={cn('mt-1.5 flex items-center gap-1.5 text-[11px] transition-colors', active ? 'font-semibold text-ink' : done ? 'text-accent-deep group-hover:text-ink' : 'text-muted')}>
                  <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold', done ? 'bg-accent text-on-accent' : active ? 'bg-ink text-paper' : 'bg-wash text-muted')}>
                    {done ? <Check className="h-2.5 w-2.5" aria-hidden /> : i + 1}
                  </span>
                  <span className="hidden truncate sm:inline">{s}</span>
                </span>
              </button>
            </li>
          )
        })}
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
        <div className="ticket rise overflow-hidden rounded-[24px] border border-line bg-card shadow-[var(--shadow-card)] [--color-paper:var(--color-raised)]">
          {/* Header band */}
          <div className="bg-gradient-to-br from-accent-soft/80 via-card to-card px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/20 bg-card/85 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-accent-deep backdrop-blur-sm">
                <Sparkles className="h-3 w-3" aria-hidden />
                {TRIP_TYPES[v.tripType] || 'Group trip'}
              </span>
              <span className="eyebrow text-[10px]">Draft boarding pass</span>
            </div>

            <h3 className="mt-2.5 truncate font-display text-[24px] leading-[1.08] tracking-[-0.025em] text-ink sm:text-[28px]">
              {v.name || 'Untitled trip'}
            </h3>

            {/* Origin → Destination route arc */}
            <div className="mt-3 flex items-center gap-2.5">
              <div className="min-w-0">
                <p className="eyebrow text-[10px]">From</p>
                <p className="truncate text-sm font-semibold text-ink">{v.startCity || 'TBD'}</p>
              </div>
              <div className="flex flex-1 items-center gap-1.5 px-1">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                <span className="h-px flex-1 border-t border-dashed border-accent/50" />
                <Compass className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
                <span className="h-px flex-1 border-t border-dashed border-accent/50" />
                <MapPin className="h-3.5 w-3.5 shrink-0 text-accent-deep" aria-hidden />
              </div>
              <div className="min-w-0 text-right">
                <p className="eyebrow text-[10px]">To vote on</p>
                <p className="truncate text-sm font-semibold text-ink">
                  {destList.length === 1 ? destList[0] : destList.length > 1 ? `${destList.length} options` : 'Decide later'}
                </p>
              </div>
            </div>

            {destList.length > 1 && (
              <div className="mt-2.5 flex flex-wrap gap-1">
                {destList.map((d) => (
                  <span key={d} className="inline-flex items-center gap-1 rounded-full border border-line bg-card px-2 py-0.5 text-[11px] font-medium text-ink/80">
                    <MapPin className="h-2.5 w-2.5 text-accent" aria-hidden />
                    {d}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Perforated tear line */}
          <div className="ticket-tear" />

          {/* Compact 4-column metrics strip */}
          <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-4 sm:gap-2.5">
            <div className="rounded-xl border border-line/70 bg-wash/45 p-2.5">
              <div className="flex items-center gap-1.5 text-muted">
                <CalendarDays className="h-3 w-3 shrink-0 text-accent" aria-hidden />
                <span className="text-[10px] font-medium uppercase tracking-[0.12em]">Starts</span>
              </div>
              <p className="mt-1 truncate text-[13px] font-semibold text-ink">{formatNiceDate(v.dateStart)}</p>
              {v.rsvpDeadline && <p className="truncate text-[11px] text-muted">RSVP {formatNiceDate(v.rsvpDeadline)}</p>}
            </div>

            <div className="rounded-xl border border-line/70 bg-wash/45 p-2.5">
              <div className="flex items-center gap-1.5 text-muted">
                <Clock className="h-3 w-3 shrink-0 text-accent" aria-hidden />
                <span className="text-[10px] font-medium uppercase tracking-[0.12em]">Length</span>
              </div>
              <p className="mt-1 text-[13px] font-semibold text-ink">{days} {days === 1 ? 'day' : 'days'}</p>
              <p className="text-[11px] text-muted">{days > 1 ? `${days - 1}N` : 'Day trip'}</p>
            </div>

            <div className="rounded-xl border border-line/70 bg-wash/45 p-2.5">
              <div className="flex items-center gap-1.5 text-muted">
                <Users className="h-3 w-3 shrink-0 text-accent" aria-hidden />
                <span className="text-[10px] font-medium uppercase tracking-[0.12em]">Group</span>
              </div>
              <p className="mt-1 num text-[13px] font-semibold text-ink">{people} people</p>
              <p className="truncate text-[11px] text-muted">{v.allowFamily === 'on' ? 'Family OK' : `Min ${v.minParticipants || 2}`}</p>
            </div>

            <div className="rounded-xl border border-accent/25 bg-accent-soft/55 p-2.5">
              <div className="flex items-center gap-1.5 text-accent-deep">
                <Wallet className="h-3 w-3 shrink-0" aria-hidden />
                <span className="text-[10px] font-medium uppercase tracking-[0.12em]">Budget</span>
              </div>
              <p className="mt-1 num text-[13px] font-semibold text-ink">₹{Number(v.budgetPerPerson || 0).toLocaleString('en-IN')}<span className="text-[11px] font-normal text-muted">/p</span></p>
              <p className="truncate num text-[11px] font-medium text-accent-deep">≈ ₹{total.toLocaleString('en-IN')}</p>
            </div>

            {(v.transportMode || v.accommodationPref || v.specialInstructions) && (
              <div className="col-span-2 flex flex-wrap gap-1.5 pt-0.5 sm:col-span-4">
                {v.transportMode && <span className="rounded-full bg-wash px-2.5 py-0.5 text-[11px] font-medium text-ink/75">{v.transportMode}</span>}
                {v.accommodationPref && <span className="rounded-full bg-wash px-2.5 py-0.5 text-[11px] font-medium text-ink/75">{v.accommodationPref}</span>}
                {v.specialInstructions && <span className="max-w-full truncate rounded-full bg-wash px-2.5 py-0.5 text-[11px] text-muted">“{v.specialInstructions}”</span>}
              </div>
            )}
          </div>

          {/* Reassurance footer */}
          <div className="flex items-center gap-2 border-t border-line/70 bg-wash/35 px-5 py-2.5 text-[11px] leading-snug text-muted">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
            <span>Nothing is locked yet — you&apos;ll get an invite link next to vote and confirm together.</span>
          </div>
        </div>
      )}
      {err && <p role="alert" className="mt-3 text-sm text-bad">{err}</p>}
      <div className="mt-4 flex items-center justify-between">
        <Button type="button" variant="ghost" onClick={() => { setErr(''); setStep(Math.max(step - 1, 0)) }} disabled={step === 0}><ArrowLeft className="h-4 w-4" />Back</Button>
        {step < 3 ? <Button type="button" onClick={next}>Continue<ArrowRight className="arrow h-4 w-4" /></Button> : <Submit>Create trip<ArrowRight className="arrow h-4 w-4" /></Submit>}
      </div>
    </form>
  )
}
