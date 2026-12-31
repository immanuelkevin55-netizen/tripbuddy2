import { NextResponse } from 'next/server'
import { asSystem } from '@/lib/db'
import { extractPaymentLinkPaid, verifyRazorpaySignature } from '@/lib/integrations/razorpay-webhook'

export const runtime = 'nodejs'

export async function POST(req: Request) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET
  if (!secret) {
    return NextResponse.json({ error: 'Razorpay webhook is not configured' }, { status: 503 })
  }

  const signature = req.headers.get('x-razorpay-signature')
  if (!signature) {
    return NextResponse.json({ error: 'Missing webhook signature' }, { status: 400 })
  }

  const rawBody = await req.text()
  if (!verifyRazorpaySignature(rawBody, signature, secret)) {
    return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 })
  }

  let body: unknown
  try {
    body = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 })
  }

  const paid = extractPaymentLinkPaid(body)
  if (!paid) {
    return NextResponse.json({ ok: true, ignored: true })
  }

  const result = await asSystem(async (q) => {
    const existing = await q<{ id: string }>(
      `select id from payment_records where method = 'gateway' and reference = $1 limit 1`,
      [paid.reference],
    )
    if (existing.length > 0) return { ok: true, duplicate: true }

    const rows = await q<{
      contribution_id: string
      trip_id: string
      member_id: string
      member_user_id: string
      organiser_id: string
      closed_at: string | null
    }>(
      `select c.id as contribution_id, c.trip_id, c.member_id, m.user_id as member_user_id,
              t.organiser_id, t.closed_at
       from member_contributions c
       join trip_members m on m.id = c.member_id
       join trips t on t.id = c.trip_id
       where c.id = $1`,
      [paid.contributionId],
    )
    const row = rows[0]
    if (!row) return { ok: true, ignored: true, reason: 'contribution_not_found' }
    if (row.closed_at) return { ok: true, ignored: true, reason: 'trip_closed' }

    await q(
      `insert into payment_records (trip_id, member_id, contribution_id, amount, method, reference, status, note, submitted_by, verified_by, verified_at)
       values ($1, $2, $3, $4, 'gateway', $5, 'verified', 'Verified automatically via Razorpay webhook', $6, $7, now())`,
      [row.trip_id, row.member_id, row.contribution_id, paid.amountMinor, paid.reference, row.member_user_id, row.organiser_id],
    )
    return { ok: true, recorded: true }
  })

  return NextResponse.json(result)
}
