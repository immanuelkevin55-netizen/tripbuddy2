import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { extractPaymentLinkPaid, verifyRazorpaySignature } from '../src/lib/integrations/razorpay-webhook'

const sign = (body: string, secret: string) => createHmac('sha256', secret).update(body, 'utf8').digest('hex')

describe('razorpay webhook helpers', () => {
  it('accepts a valid HMAC-SHA256 signature and rejects missing or tampered ones', () => {
    const body = JSON.stringify({ event: 'payment_link.paid' })
    const secret = 'whsec_test_123'
    expect(verifyRazorpaySignature(body, sign(body, secret), secret)).toBe(true)
    expect(verifyRazorpaySignature(body, null, secret)).toBe(false)
    expect(verifyRazorpaySignature(body, 'deadbeef', secret)).toBe(false)
    expect(verifyRazorpaySignature(body + ' ', sign(body, secret), secret)).toBe(false)
  })

  it('extracts contribution, reference, and amount from payment_link.paid', () => {
    const parsed = extractPaymentLinkPaid({
      event: 'payment_link.paid',
      payload: {
        payment_link: { entity: { id: 'plink_123', reference_id: 'contrib-uuid-1', amount_paid: 300000 } },
        payment: { entity: { id: 'pay_456', amount: 300000 } },
      },
    })
    expect(parsed).toEqual({
      contributionId: 'contrib-uuid-1',
      reference: 'pay_456',
      amountMinor: 300000,
    })
  })

  it('falls back to payment link id when payment entity id is absent', () => {
    const parsed = extractPaymentLinkPaid({
      event: 'payment_link.paid',
      payload: {
        payment_link: { entity: { id: 'plink_789', reference_id: 'contrib-uuid-2', amount: 150000 } },
      },
    })
    expect(parsed).toEqual({
      contributionId: 'contrib-uuid-2',
      reference: 'plink_789',
      amountMinor: 150000,
    })
  })

  it('ignores unsupported events and incomplete payloads', () => {
    expect(extractPaymentLinkPaid({ event: 'payment_link.cancelled' })).toBeNull()
    expect(extractPaymentLinkPaid({ event: 'payment_link.paid', payload: {} })).toBeNull()
    expect(extractPaymentLinkPaid(null)).toBeNull()
  })
})
