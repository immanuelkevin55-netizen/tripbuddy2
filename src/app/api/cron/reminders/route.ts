import { NextResponse } from 'next/server'
import { asSystem } from '@/lib/db'
import { verifyBearerToken } from '@/lib/cron-auth'
import { inr } from '@/lib/domain/money'

export const runtime = 'nodejs'

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) {
    return NextResponse.json({ error: 'CRON_SECRET is not configured' }, { status: 503 })
  }
  if (!verifyBearerToken(req.headers.get('authorization'), secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const sent = await asSystem(async (q) => {
    const due = await q<{
      trip_id: string
      trip_name: string
      user_id: string
      outstanding: number
    }>(
      `with due_totals as (
         select c.trip_id, c.member_id, sum(c.amount_due)::int as due
         from member_contributions c
         where c.cancelled_at is null and c.due_date is not null and c.due_date <= current_date + 3
         group by c.trip_id, c.member_id
       ),
       paid_totals as (
         select p.trip_id, p.member_id, sum(p.amount)::int as paid
         from payment_records p
         where p.status = 'verified'
         group by p.trip_id, p.member_id
       )
       select d.trip_id, t.name as trip_name, m.user_id, (d.due - coalesce(p.paid, 0))::int as outstanding
       from due_totals d
       join trip_members m on m.id = d.member_id
       join trips t on t.id = d.trip_id
       left join paid_totals p on p.trip_id = d.trip_id and p.member_id = d.member_id
       where t.closed_at is null
         and m.status = 'confirmed'
         and d.due > coalesce(p.paid, 0)
         and not exists (
           select 1 from notifications n
           where n.trip_id = d.trip_id
             and n.user_id = m.user_id
             and n.type = 'payment'
             and n.title = 'Payment reminder'
             and n.created_at::date = current_date
         )`,
    )

    for (const row of due) {
      await q(
        `insert into notifications (trip_id, user_id, channel, type, title, body)
         values ($1, $2, 'in_app', 'payment', 'Payment reminder', $3)`,
        [row.trip_id, row.user_id, `You have ${inr(row.outstanding)} due soon or overdue for ${row.trip_name}. Check the Budget page to pay or record your transfer.`],
      )
    }
    return due.length
  })

  return NextResponse.json({ ok: true, remindersSent: sent })
}
