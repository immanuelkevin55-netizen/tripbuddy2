/**
 * Outbound channels and third-party services. Every function reports honestly whether it did
 * anything: 'not_configured' means nothing was sent and the UI says so.
 */
export type Delivery = 'sent' | 'not_configured' | 'failed'

export const integrationStatus = () => ({
  ai: !!process.env.ANTHROPIC_API_KEY,
  email: !!process.env.RESEND_API_KEY,
  whatsapp: !!(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
  payments: !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
  maps: !!process.env.GOOGLE_MAPS_API_KEY,
  supabase: !!(process.env.DATABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_URL),
})

export async function sendEmail(to: string, subject: string, text: string): Promise<Delivery> {
  if (!process.env.RESEND_API_KEY) return 'not_configured'
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.EMAIL_FROM || 'Trip Buddy <onboarding@resend.dev>', to, subject, text }),
    })
    return res.ok ? 'sent' : 'failed'
  } catch { return 'failed' }
}

export async function sendWhatsApp(phone: string, text: string): Promise<Delivery> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN, id = process.env.WHATSAPP_PHONE_NUMBER_ID
  if (!token || !id) return 'not_configured'
  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: phone.replace(/\D/g, ''), type: 'text', text: { body: text } }),
    })
    return res.ok ? 'sent' : 'failed'
  } catch { return 'failed' }
}
/** Works with no configuration: opens WhatsApp with the text pre-filled for the user to send themselves. */
export const whatsappShareLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`

/** Navigation link. Without an API key this is a plain Google Maps search — no distance or ETA is claimed. */
export const mapsLink = (place: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`
export const directionsLink = (from: string, to: string) =>
  `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}`

/** Razorpay Payment Links. Returns null when not configured; callers fall back to manual proof + verification. */
export async function createPaymentLink(input: { amountMinor: number; description: string; referenceId: string; name?: string; email?: string }):
  Promise<{ id: string; url: string } | null> {
  const id = process.env.RAZORPAY_KEY_ID, secret = process.env.RAZORPAY_KEY_SECRET
  if (!id || !secret) return null
  const res = await fetch('https://api.razorpay.com/v1/payment_links', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: input.amountMinor, currency: 'INR', description: input.description, reference_id: input.referenceId,
      customer: { name: input.name, email: input.email }, upi_link: false }),
  })
  if (!res.ok) throw new Error(`Razorpay refused the payment link (${res.status})`)
  const j = await res.json()
  return { id: j.id, url: j.short_url }
}
/** UPI deep link for manual transfers. Only an ID and amount — never credentials. */
export const upiLink = (amountMinor: number, note: string) => process.env.ORGANISER_UPI_ID
  ? `upi://pay?pa=${encodeURIComponent(process.env.ORGANISER_UPI_ID)}&am=${(amountMinor / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(note)}` : null
