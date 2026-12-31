# Proposal

## Why

Two everyday workflow gaps remained in `README.md` that can be solved cleanly without external services: reminders are only sent manually (no scheduler endpoint), and the notification unread badge only refreshes on full page loads.

## What Changes

- **Scheduled reminder endpoint (`POST /api/cron/reminders`)**:
  - Protected by `CRON_SECRET` (`Authorization: Bearer <secret>`, constant-time check; returns `503` if unset, `401` if invalid).
  - Scans open (non-closed) trips for confirmed members with overdue or soon-due (`<= 3 days`) contributions and creates deduplicated in-app payment reminder notifications (at most once per trip/user/day).
- **Live unread notification badge (`GET /api/t/[id]/notifications/count` + `NotificationBell`)**:
  - Adds a lightweight authenticated endpoint returning the signed-in user's unread count for a trip under RLS.
  - Replaces the static bell link in `src/app/t/[id]/layout.tsx` with a client `NotificationBell` component that polls every 30 seconds while the browser tab is visible (pausing when hidden).
- **Docs & config**:
  - Add `CRON_SECRET=` to `.env.example`, document `POST /api/cron/reminders` in `docs/INTEGRATIONS.md`, and update `README.md`.
- **Tests**:
  - Add `tests/cron.test.ts` testing constant-time bearer token verification.

## Capabilities

### New Capabilities
- `notifications/scheduled-reminders`: Secret-protected, deduplicated cron endpoint sending payment due reminders for open trips.
- `notifications/live-badge`: Visibility-aware unread notification badge polling inside the trip workspace.

### Modified Capabilities
<!-- None — new capabilities. -->

## Impact

- `src/lib/cron-auth.ts` (new)
- `src/app/api/cron/reminders/route.ts` (new)
- `src/app/api/t/[id]/notifications/count/route.ts` (new)
- `src/components/notification-bell.tsx` (new)
- `src/app/t/[id]/layout.tsx`
- `tests/cron.test.ts` (new)
- `.env.example`, `docs/INTEGRATIONS.md`, `README.md`
- No DB schema or RLS changes.
