import { ArrowDown, ArrowUp, Lock, LockOpen, MapPin, Sparkles, Ticket, Trash2 } from 'lucide-react'
import { ActivityForm } from '@/components/activity-form'
import { Badge, Card, Empty, Est, Notice, PageHeader } from '@/components/ui'
import { Reveal, Submit } from '@/components/client'
import { inr } from '@/lib/domain/money'
import { fmtDateTime, fmtDay, fmtTime } from '@/lib/time'
import { mapsLink } from '@/lib/integrations/channels'
import { aiConfigured } from '@/server/ai'
import { confirmedMembers } from '@/server/common'
import { itineraryData } from '@/server/ops'
import { generateItineraryAction, lockActivityAction, moveActivityAction, publishItineraryAction, removeActivityAction } from '@/app/actions'
import { withTrip, type PageProps } from '../ctx'

export default async function Itinerary({ params }: PageProps) {
  const { id } = await params
  const { ctx, days } = await withTrip(id, async (q, ctx) => ({ ctx, days: await itineraryData(q, id) }))
  const { trip, isOrganiser } = ctx
  const edit = isOrganiser && !trip.closed_at
  const members = confirmedMembers(ctx.members)
  const count = days.reduce((a: number, d: any) => a + d.activities.length, 0)
  const total = days.reduce((a: number, d: any) => a + d.activities.reduce((x: number, y: any) => x + y.est_cost, 0), 0)
  const Icon = ({ action, name, value, label, children, aid }: { action: (fd: FormData) => Promise<void>; name?: string; value?: string; label: string; children: React.ReactNode; aid: string }) => (
    <form action={action}><input type="hidden" name="tripId" value={id} /><input type="hidden" name="id" value={aid} />{name && <input type="hidden" name={name} value={value} />}
      <button aria-label={label} title={label} className="rounded-lg p-1.5 text-muted hover:bg-wash hover:text-ink">{children}</button></form>
  )
  return (
    <div className="space-y-6">
      <PageHeader title="Itinerary" lead={trip.itinerary_published_at ? `Published ${fmtDateTime(trip.itinerary_published_at)}${trip.itinerary_dirty ? ' · changed since' : ''}` : 'Draft — members have not been notified yet.'}
        action={edit && (
          <div className="flex flex-wrap gap-2">
            <form action={generateItineraryAction}><input type="hidden" name="tripId" value={id} />
              <Submit variant="outline" confirm={count ? 'Regenerate? Locked activities stay; every other activity is replaced by a new draft.' : undefined}><Sparkles className="h-4 w-4" />{count ? 'Regenerate the rest' : 'Draft with Trip Buddy'}</Submit></form>
            {count > 0 && (!trip.itinerary_published_at || trip.itinerary_dirty) && <form action={publishItineraryAction}><input type="hidden" name="tripId" value={id} /><Submit>{trip.itinerary_published_at ? 'Publish update' : 'Publish to the group'}</Submit></form>}
          </div>
        )} />
      {edit && <Notice tone="info">{aiConfigured() ? 'Drafts come from the AI using the group’s preferences, budget and your locked activities.' : 'No AI key is configured, so drafts come from a built-in template shaped by the group’s preferences.'} Either way they are suggestions: times, costs and opening hours are not checked against live data. Lock what is confirmed, edit the rest.</Notice>}
      {trip.itinerary_dirty && <Notice tone="warn">The plan was edited after it was shared. {isOrganiser ? 'Publish the update so members are told.' : 'The organiser has not announced the changes yet.'} Every edit is in the trip’s activity log.</Notice>}
      {!trip.destination && <Empty title="Finalise the destination first">The itinerary is built around the approved dates and place.</Empty>}
      {days.map((d: any) => (
        <Card key={d.id}>
          <div className="mb-4 flex flex-wrap items-baseline gap-x-3"><h2 className="text-2xl">Day {d.day_number}</h2><span className="text-muted">{d.title && d.title !== `Day ${d.day_number}` ? `${d.title} · ` : ''}{d.date ? fmtDay(d.date) : 'Date open'}</span></div>
          {d.activities.length === 0 ? <p className="text-sm text-muted">Nothing planned yet.</p> : (
            <ol className="relative space-y-1 before:absolute before:bottom-3 before:left-[5.4rem] before:top-3 before:w-px before:bg-line max-sm:before:hidden">
              {d.activities.map((a: any, i: number) => (
                <li key={a.id} className="group relative grid gap-x-6 gap-y-1 rounded-2xl px-2 py-3 hover:bg-wash/50 sm:grid-cols-[4.5rem_1fr_auto]">
                  <div className="num text-sm leading-6 text-muted">{fmtTime(a.start_time) || 'Any time'}{a.end_time && <span className="block text-xs max-sm:inline"> – {fmtTime(a.end_time)}</span>}</div>
                  <div className="min-w-0 sm:pl-4">
                    <span className="absolute left-[5.15rem] top-5 h-2.5 w-2.5 rounded-full border-2 border-white bg-accent max-sm:hidden" aria-hidden />
                    <div className="flex flex-wrap items-center gap-2 font-medium">{a.title}{a.locked && <Badge tone="accent"><Lock className="h-3 w-3" />Confirmed</Badge>}{a.booking_required && <Badge tone="warn"><Ticket className="h-3 w-3" />Needs booking</Badge>}</div>
                    <div className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[13px] text-muted">
                      {a.location && <a className="inline-flex items-center gap-1 hover:text-accent" href={mapsLink(a.location)} target="_blank" rel="noreferrer"><MapPin className="h-3.5 w-3.5" />{a.location}</a>}
                      {a.travel_minutes > 0 && <span>~{a.travel_minutes} min to get there</span>}
                      {a.est_cost > 0 && <span>{inr(a.est_cost)}<Est /></span>}
                      {a.responsible_name && <span>{a.responsible_name.split(' ')[0]} is on it</span>}
                    </div>
                    {a.notes && <p className="mt-1 text-sm text-ink/75">{a.notes}</p>}
                    {edit && !a.locked && <Reveal label="Edit" variant="ghost" className="mt-1"><ActivityForm tripId={id} days={days} members={members} a={a} /></Reveal>}
                  </div>
                  {edit && (
                    <div className="flex items-start gap-0.5 sm:opacity-60 sm:group-hover:opacity-100">
                      {i > 0 && <Icon action={moveActivityAction} name="dir" value="up" label="Move earlier" aid={a.id}><ArrowUp className="h-4 w-4" /></Icon>}
                      {i < d.activities.length - 1 && <Icon action={moveActivityAction} name="dir" value="down" label="Move later" aid={a.id}><ArrowDown className="h-4 w-4" /></Icon>}
                      <Icon action={lockActivityAction} label={a.locked ? 'Unlock' : 'Lock as confirmed'} aid={a.id}>{a.locked ? <Lock className="h-4 w-4 text-accent" /> : <LockOpen className="h-4 w-4" />}</Icon>
                      {!a.locked && <Icon action={removeActivityAction} label="Remove" aid={a.id}><Trash2 className="h-4 w-4" /></Icon>}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
          {edit && <Reveal label="Add an activity" className="mt-3"><ActivityForm tripId={id} days={days} members={members} dayId={d.id} /></Reveal>}
        </Card>
      ))}
      {total > 0 && <p className="text-sm text-muted">Activity costs in this plan add up to {inr(total)}<Est />. They are planning figures, not quotes.</p>}
    </div>
  )
}
