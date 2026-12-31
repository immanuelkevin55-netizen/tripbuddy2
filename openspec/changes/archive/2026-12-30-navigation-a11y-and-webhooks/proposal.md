# Proposal

## Why

Two concrete quality gaps remain in Trip Buddy's core experience: keyboard/navigation smoothness in the 14-tab trip shell (`TripNav` scrolls vertically via `scrollIntoView` on tab changes, its mobile menu lacks `Escape` dismissal, and there is no skip link past the tab rail), and the missing Razorpay payment webhook explicitly noted in `docs/INTEGRATIONS.md`.

## What Changes

- **Trip navigation smoothness & accessibility**
  - Add a keyboard-accessible "Skip to content" link targeting `#main-content` in `src/app/t/[id]/layout.tsx`.
  - Update `src/components/trip-nav.tsx` to close the mobile "More" sheet on `Escape`, and replace vertical-capable `scrollIntoView` with horizontal-only rail scrolling so switching tabs never jumps the page vertically.
- **Razorpay payment webhook**
  - Add HMAC-SHA256 signature verification helper (`src/lib/integrations/razorpay-webhook.ts`) using constant-time comparison (`crypto.timingSafeEqual`).
  - Add `POST /api/webhooks/razorpay` (`src/app/api/webhooks/razorpay/route.ts`) that verifies the webhook signature, handles `payment_link.paid` idempotently, and inserts a verified `payment_records` row (`method = 'gateway'`) via `asSystem` inside an open trip.
  - Document `RAZORPAY_WEBHOOK_SECRET` in `.env.example` and update `docs/INTEGRATIONS.md`.
  - Add unit tests in `tests/webhook.test.ts`.

## Capabilities

### New Capabilities
- `app-shell/trip-navigation-a11y`: Keyboard skip-to-content navigation, `Escape` dismissal for the mobile trip menu, and horizontal-only active-tab scrolling without vertical page jumps.
- `payments/razorpay-webhook`: Signature-verified, idempotent webhook ingestion for Razorpay payment link confirmations into `payment_records`.

### Modified Capabilities
<!-- None — both capabilities are newly specified. -->

## Impact

- `src/app/t/[id]/layout.tsx`
- `src/components/trip-nav.tsx`
- `src/lib/integrations/razorpay-webhook.ts` (new)
- `src/app/api/webhooks/razorpay/route.ts` (new)
- `tests/webhook.test.ts` (new)
- `.env.example`
- `docs/INTEGRATIONS.md`
- No database schema or RLS migration changes (reuses existing `payment_records.method = 'gateway'` and `guard_payment()` trigger).
