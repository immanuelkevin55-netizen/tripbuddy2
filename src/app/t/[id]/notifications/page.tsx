import Link from 'next/link'
import { Badge, Card, CardTitle, Empty, PageHeader } from '@/components/ui'
import { Submit } from '@/components/client'
import { fmtDateTime } from '@/lib/time'
import { notificationsFor } from '@/server/ops'
import { markReadAction } from '@/app/actions'
import { withTrip, type PageProps } from '../ctx'

const HREF: Record<string, string> = { payment: '/budget#payments', rsvp: '/members', decision: '/members#respond', itinerary: '/itinerary', task: '/bookings#tasks', packing: '/ready', settlement: '/expenses#settlement', poll: '/decide', trip: '/live', announcement: '' }

export default async function Notifications({ params }: PageProps) {
  const { id } = await params
  const { notes, announcements } = await withTrip(id, async (q, ctx) => ({ notes: await notificationsFor(q, ctx.uid, id),
    announcements: await q<any>(`select a.*, p.full_name from announcements a join profiles p on p.id = a.created_by where a.trip_id = $1 order by a.created_at desc limit 20`, [id]) }))
  const unread = notes.filter((n: any) => !n.read_at).length
  return (
    <div className="space-y-6">
      <PageHeader title="Notifications" lead="Reminders and updates for you on this trip." action={unread > 0 && <form action={markReadAction}><input type="hidden" name="tripId" value={id} /><Submit variant="outline" size="sm">Mark all {unread} as read</Submit></form>} />
      <Card>
        {notes.length === 0 ? <Empty title="Nothing yet" /> : (
          <ul className="divide-y divide-line/70">
            {notes.map((n: any) => (
              <li key={n.id}><Link href={`/t/${id}${HREF[n.kind] ?? ''}`} className="flex gap-3 py-3 hover:bg-wash/40">
                <span className={`mt-2 h-2 w-2 shrink-0 rounded-full ${n.read_at ? 'bg-line' : 'bg-accent'}`} aria-label={n.read_at ? 'Read' : 'Unread'} />
                <div className="min-w-0 flex-1"><div className={n.read_at ? '' : 'font-medium'}>{n.title}</div>{n.body && <div className="text-sm text-muted">{n.body}</div>}</div>
                <span className="num shrink-0 text-xs text-muted">{fmtDateTime(n.created_at)}</span></Link></li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <CardTitle>Announcements</CardTitle>
        {announcements.length === 0 ? <Empty title="No announcements" /> : (
          <ul className="space-y-4">{announcements.map((a: any) => <li key={a.id}><div className="flex flex-wrap items-center gap-2"><span className="font-medium">{a.title}</span><Badge>{a.full_name.split(' ')[0]} · {fmtDateTime(a.created_at)}</Badge></div>{a.body && <p className="mt-1 text-sm text-ink/80">{a.body}</p>}</li>)}</ul>
        )}
      </Card>
    </div>
  )
}
