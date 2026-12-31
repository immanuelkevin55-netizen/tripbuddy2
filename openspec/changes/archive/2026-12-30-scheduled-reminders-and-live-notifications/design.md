# Design

## Context

See `proposal.md` — Why.

## Goals / Non-Goals

**Goals:**
- Provide a real, secure cron endpoint compatible with Vercel Cron / GitHub Actions / curl.
- Update unread badges smoothly without WebSockets or third-party push brokers.

**Non-Goals:**
- Running an in-process background timer inside the Next.js server (incompatible with serverless deployments).
- Adding browser Web Push / service workers.

## Decisions

1. **Constant-time Bearer check in `src/lib/cron-auth.ts`.**
   - *Why:* Reuses Node `crypto.timingSafeEqual` and makes auth easy to unit test in `tests/cron.test.ts`.
2. **Daily deduplication via `notifications` lookup (`type = 'payment'`, `title = 'Payment reminder'`, `created_at::date = current_date`).**
   - *Why:* Zero schema changes needed while guaranteeing idempotent daily runs.
3. **30s visibility-aware polling in `NotificationBell`.**
   - *Why:* Negligible load, works identically in demo PGlite and production Supabase, stops polling immediately when the tab is hidden or unmounted.

## Risks / Trade-offs

- **Risk:** Demo sample trip is in `live` stage with fixed sample clock. → *Mitigation:* Only open, non-closed trips with `due_date <= current_date + 3` are reminded; repeated calls on the same day are safely deduplicated.
