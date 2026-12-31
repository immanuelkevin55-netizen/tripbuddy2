import { MessageCircle } from 'lucide-react'
import { Avatar, Badge, Card, CardTitle, Field, Notice, PageHeader, Stat, buttonClass } from '@/components/ui'
import { CopyButton, Reveal, Submit } from '@/components/client'
import { MEMBER_STATUS } from '@/lib/domain/constants'
import { inr } from '@/lib/domain/money'
import { fmtDate, fmtDateTime, fmtRange } from '@/lib/time'
import { whatsappShareLink } from '@/lib/integrations/channels'
import { inviteMessage, inviteUrl, memberDirectory } from '@/server/members'
import { confirmedMembers } from '@/server/common'
import { inviteAction, organiserStatusAction, respondAction, revokeInviteAction } from '@/app/actions'
import { withTrip, type PageProps } from '../ctx'

export default async function Members({ params, searchParams }: PageProps) {
  const { id } = await params
  const { welcome } = await searchParams
  const { ctx, dir } = await withTrip(id, async (q, ctx) => ({ ctx, dir: await memberDirectory(q, id) }))
  const { trip, settings, members, me, isOrganiser } = ctx
  const closed = !!trip.closed_at
  const pendingInv = dir.invitations.filter((i: any) => !i.is_open_link && ['sent', 'viewed'].includes(i.status))
  const n = (f: (m: (typeof members)[number]) => boolean) => members.filter(f).length
  const tiles: [string, number][] = [
    ['Invited', members.length + pendingInv.length], ['Confirmed', confirmedMembers(members).length], ['Tentative', n((m) => m.status === 'tentative')],
    ['Declined', n((m) => ['declined', 'withdrawn'].includes(m.status))], ['No response', n((m) => ['invited', 'viewed', 'interested'].includes(m.status)) + pendingInv.length],
  ]
  const open = dir.invitations.find((i: any) => i.is_open_link && i.status !== 'revoked')
  const consentOf = (mid: string) => dir.consents.find((c: any) => c.member_id === mid)
  const terms: [string, string][] = [
    ['Dates', fmtRange(trip.start_date, trip.end_date)], ['Destination', trip.destination ?? 'Not decided yet'], ['Expected cost', `${inr(trip.budget_per_person)} per person`],
    ['Transport', trip.transport_mode ?? 'Not decided yet'], ['Stay', trip.accommodation_pref ?? 'Not decided yet'], ['Advance', settings.advance_amount ? `${inr(settings.advance_amount)} per person` : 'Not requested yet'],
  ]
  return (
    <div className="space-y-6">
      <PageHeader title="Members" lead="Who is invited, who is in, and what each person has agreed to." />
      {welcome && <Notice tone="good">Welcome to the trip. Tell the organiser whether you are in — and share your preferences next.</Notice>}

      {!isOrganiser && !closed && (
        <Card id="respond" className="scroll-mt-20 border-accent/30">
          <CardTitle hint={`Trip details, version ${trip.terms_version}. If the dates, destination or cost change later, you will be asked again.`}>Your response</CardTitle>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            Current status: <Badge tone={me.needs_reconfirmation ? 'warn' : MEMBER_STATUS[me.status].tone}>{me.needs_reconfirmation ? 'Needs to reconfirm' : MEMBER_STATUS[me.status].label}</Badge>
            {consentOf(me.id) && <span className="text-muted">Last accepted: version {consentOf(me.id).terms_version} on {fmtDateTime(consentOf(me.id).created_at)}</span>}
          </div>
          <dl className="grid gap-x-6 gap-y-3 rounded-2xl bg-wash/70 p-4 text-sm sm:grid-cols-3">
            {terms.map(([k, v]) => <div key={k}><dt className="text-xs uppercase tracking-wide text-muted">{k}</dt><dd className="font-medium">{v}</dd></div>)}
            <div className="sm:col-span-3"><dt className="text-xs uppercase tracking-wide text-muted">Trip conditions</dt><dd>{settings.conditions || 'None added yet.'}</dd></div>
            <div className="sm:col-span-3"><dt className="text-xs uppercase tracking-wide text-muted">Cancellation &amp; refunds{settings.cancellation_deadline ? ` (deadline ${fmtDate(settings.cancellation_deadline)})` : ''}</dt><dd>{settings.cancellation_policy || 'No policy added yet.'}</dd></div>
          </dl>
          <form action={respondAction} className="mt-5 space-y-4">
            <input type="hidden" name="tripId" value={id} />
            <div className="flex flex-wrap gap-2">
              {[['confirmed', 'I’m in — confirm'], ['tentative', 'Maybe'], ['interested', 'Interested, tell me more'], ['declined', me.status === 'confirmed' ? 'Withdraw' : 'Can’t make it']].map(([v, label]) => (
                <label key={v} className="chip"><input type="radio" name="status" value={v} required defaultChecked={me.status === v && !me.needs_reconfirmation} />{label}</label>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {settings.allow_family && <Field label="Family members coming with you"><input className="input" type="number" name="companions" min={0} max={10} defaultValue={me.companions} /></Field>}
              <Field label="Availability note" hint="Optional"><input className="input" name="availabilityNote" defaultValue={me.availability_note ?? ''} placeholder="e.g. waiting for leave approval" /></Field>
              <Field label="Special requirements" hint="Shown to the organiser"><input className="input" name="specialRequirements" defaultValue={me.special_requirements ?? ''} placeholder="Dietary, accessibility, medical…" /></Field>
            </div>
            <label className="flex items-start gap-2 rounded-2xl border border-line p-3 text-sm"><input type="checkbox" name="acceptTerms" className="mt-0.5 h-4 w-4 accent-[var(--accent)]" />
              <span>I have read the trip details above, including the expected cost and the cancellation and refund policy, and I accept them. <span className="text-muted">(Required to confirm. Recorded with the date and version.)</span></span></label>
            <Submit>Save my response</Submit>
          </form>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {tiles.map(([label, value]) => <Card key={label} className="p-4 sm:p-4"><Stat label={label} value={value} /></Card>)}
      </div>

      <Card>
        <CardTitle hint="“Confirmed” always means the member accepted the current trip details themselves.">Everyone</CardTitle>
        <ul className="divide-y divide-line/70">
          {members.map((m) => {
            const c = consentOf(m.id)
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
                <Avatar name={m.full_name} color={m.avatar_color} />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{m.full_name}{m.user_id === ctx.uid && <span className="font-normal text-muted"> (you)</span>}{m.companions > 0 && <span className="font-normal text-muted"> +{m.companions}</span>}</div>
                  <div className="truncate text-sm text-muted">{[m.availability_note, isOrganiser && m.special_requirements, isOrganiser && c && `Accepted v${c.terms_version}`].filter(Boolean).join(' · ') || (m.role === 'organiser' ? 'Organiser' : '')}</div>
                </div>
                {m.role === 'organiser' ? <Badge tone="accent">Organiser</Badge> : <Badge tone={m.needs_reconfirmation ? 'warn' : MEMBER_STATUS[m.status].tone}>{m.needs_reconfirmation ? 'Needs to reconfirm' : MEMBER_STATUS[m.status].label}</Badge>}
                {isOrganiser && m.role !== 'organiser' && !closed && (
                  <form action={organiserStatusAction} className="flex items-center gap-1">
                    <input type="hidden" name="tripId" value={id} /><input type="hidden" name="memberId" value={m.id} />
                    <select name="status" defaultValue="" aria-label={`Change status for ${m.full_name}`} className="input h-8 w-auto py-0 text-[13px]"><option value="" disabled>Set…</option><option value="tentative">Tentative</option><option value="declined">Declined</option><option value="withdrawn">Withdrawn</option></select>
                    <Submit size="sm" variant="ghost">Apply</Submit>
                  </form>
                )}
              </li>
            )
          })}
        </ul>
        {isOrganiser && <p className="mt-3 text-[13px] text-muted">You can mark someone tentative, declined or withdrawn, but not confirmed: only the member can confirm, after accepting the details.</p>}
      </Card>

      {isOrganiser && !closed && (
        <Card>
          <CardTitle hint="No app to install. Anyone with the link can view the headline details and join.">Invite people</CardTitle>
          {open && (
            <div className="rounded-2xl bg-wash/70 p-4">
              <div className="text-sm font-medium">Group invitation link</div>
              <code className="mt-1 block break-all text-[13px] text-muted">{inviteUrl(open.token)}</code>
              <div className="mt-3 flex flex-wrap gap-2">
                <CopyButton text={inviteUrl(open.token)} label="Copy link" />
                <CopyButton text={inviteMessage(trip, inviteUrl(open.token), me.full_name)} label="Copy invitation message" />
                <a className={buttonClass({ variant: 'outline', size: 'sm' })} href={whatsappShareLink(inviteMessage(trip, inviteUrl(open.token), me.full_name))} target="_blank" rel="noreferrer"><MessageCircle className="h-3.5 w-3.5" />Share on WhatsApp</a>
              </div>
            </div>
          )}
          <Reveal label="Add personal invitations" className="mt-4">
            <form action={inviteAction} className="space-y-3">
              <input type="hidden" name="tripId" value={id} />
              <Field label="One person per line" hint="Add an email after the name to email the link (only sent if email is configured; otherwise you share the link yourself).">
                <textarea className="input" name="people" rows={5} placeholder={'Karthik\nPriya, priya@example.com'} required /></Field>
              <Submit>Create invitation links</Submit>
            </form>
          </Reveal>
          {dir.invitations.filter((i: any) => !i.is_open_link).length > 0 && (
            <ul className="mt-5 divide-y divide-line/70 border-t border-line">
              {dir.invitations.filter((i: any) => !i.is_open_link).map((i: any) => (
                <li key={i.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                  <span className="min-w-0 flex-1 truncate"><span className="font-medium">{i.invited_name}</span>{i.email && <span className="text-muted"> · {i.email} ({i.email_delivery === 'sent' ? 'emailed' : 'not emailed'})</span>}</span>
                  <Badge tone={i.status === 'accepted' ? 'good' : i.status === 'revoked' ? 'bad' : 'muted'}>{i.status === 'sent' ? 'Not opened' : i.status === 'viewed' ? 'Viewed invitation' : i.status}</Badge>
                  {['sent', 'viewed'].includes(i.status) && <><CopyButton text={inviteUrl(i.token)} label="Link" />
                    <form action={revokeInviteAction}><input type="hidden" name="tripId" value={id} /><input type="hidden" name="id" value={i.id} /><Submit size="sm" variant="ghost">Revoke</Submit></form></>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      {isOrganiser && dir.history.length > 0 && (
        <Card>
          <CardTitle>Recent responses</CardTitle>
          <ul className="space-y-1.5 text-sm">{dir.history.slice(0, 12).map((h: any) => <li key={h.id} className="flex gap-3"><span className="num w-32 shrink-0 text-muted">{fmtDateTime(h.created_at)}</span><span><span className="font-medium">{h.full_name}</span> → {MEMBER_STATUS[h.status]?.label ?? h.status}{h.note && <span className="text-muted"> — {h.note}</span>}</span></li>)}</ul>
        </Card>
      )}
    </div>
  )
}
