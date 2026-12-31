# Design

## Context

See `proposal.md` — Why. The existing `payment_records` schema (`supabase/migrations/0001_schema.sql`) already supports `method = 'gateway'`, and `guard_payment()` (`supabase/migrations/0002_security.sql`) allows trusted server inserts (`auth.uid() is null`) when `verified_by` is populated.

## Goals / Non-Goals

**Goals:**
- Keep trip tab navigation smooth and free of vertical scroll jumps.
- Make the trip shell keyboard-friendly with a skip link and `Escape` dismissal for the mobile dialog.
- Provide a production-safe, constant-time verified, idempotent Razorpay webhook route.

**Non-Goals:**
- Adding live Razorpay API keys or altering manual proof/verification flows when `RAZORPAY_WEBHOOK_SECRET` is unset.
- Modifying database tables or RLS policies.

## Decisions

1. **Horizontal-only rail scrolling via `rail.scrollTo`.**
   - *Why:* `el.scrollIntoView(...)` can scroll ancestor scrollable containers (including the window) vertically. Computing `left = el.offsetLeft - (rail.clientWidth - el.offsetWidth) / 2` keeps scrolling strictly inside the tab rail.
2. **Isolate signature verification in `src/lib/integrations/razorpay-webhook.ts`.**
   - *Why:* Pure Node `crypto` helper can be exhaustively unit-tested without spinning up Next.js or Postgres.
3. **Fail closed with `503` when `RAZORPAY_WEBHOOK_SECRET` is absent.**
   - *Why:* Matches Trip Buddy's honest integration model in `docs/INTEGRATIONS.md` — never accept unverified payment writes.
4. **Use trip organiser as `verified_by` and member's `user_id` as `submitted_by`.**
   - *Why:* Satisfies `guard_payment()` trigger invariants cleanly while leaving an accurate audit trail noting gateway webhook verification.

## Risks / Trade-offs

- **Risk:** Webhook payload arrives for a closed/archived trip. → *Mitigation:* Check `trips.closed_at is null` before inserting; return `409` or `200 { ignored: true, reason: 'trip_closed' }` (we'll return `200 { ok: true, ignored: true, reason: 'trip_closed' }` so Razorpay stops retrying).
- **Risk:** `contribution_id` does not exist. → *Mitigation:* Return `200 { ok: true, ignored: true, reason: 'contribution_not_found' }` and never throw an unhandled 500.
