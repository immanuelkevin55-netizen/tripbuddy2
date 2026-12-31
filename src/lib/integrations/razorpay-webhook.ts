import { createHmac, timingSafeEqual } from 'node:crypto'

export type PaymentLinkPaidEvent = {
  contributionId: string
  reference: string
  amountMinor: number
}

/** Constant-time HMAC-SHA256 verification for Razorpay webhook payloads. */
export function verifyRazorpaySignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature || !secret) return false
  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(signature.trim().toLowerCase(), 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

/** Extract contribution reference, gateway payment reference, and amount from a `payment_link.paid` payload. */
export function extractPaymentLinkPaid(payload: unknown): PaymentLinkPaidEvent | null {
  if (!payload || typeof payload !== 'object') return null
  const evt = payload as {
    event?: unknown
    payload?: {
      payment_link?: { entity?: { id?: unknown; reference_id?: unknown; amount_paid?: unknown; amount?: unknown } }
      payment?: { entity?: { id?: unknown; amount?: unknown } }
    }
  }
  if (evt.event !== 'payment_link.paid') return null
  const link = evt.payload?.payment_link?.entity
  const payment = evt.payload?.payment?.entity
  const contributionId = typeof link?.reference_id === 'string' ? link.reference_id.trim() : ''
  const reference =
    typeof payment?.id === 'string' && payment.id.trim()
      ? payment.id.trim()
      : typeof link?.id === 'string'
        ? link.id.trim()
        : ''
  const rawAmount = payment?.amount ?? link?.amount_paid ?? link?.amount
  const amountMinor = typeof rawAmount === 'number' && Number.isInteger(rawAmount) ? rawAmount : 0
  if (!contributionId || !reference || amountMinor <= 0) return null
  return { contributionId, reference, amountMinor }
}
