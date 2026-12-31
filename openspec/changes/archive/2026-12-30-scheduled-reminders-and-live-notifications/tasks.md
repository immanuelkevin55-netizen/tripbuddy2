# Tasks

## 1. Scheduled reminders endpoint

- [x] 1.1 Create `src/lib/cron-auth.ts` with `verifyBearerToken` using `crypto.timingSafeEqual` and add unit tests in `tests/cron.test.ts`.
- [x] 1.2 Create `POST /api/cron/reminders/route.ts` failing closed (`503` unset / `401` invalid), scanning open trips for unpaid contributions due within 3 days, and inserting deduplicated in-app payment reminders.

## 2. Live unread notification badge

- [x] 2.1 Create `GET /api/t/[id]/notifications/count/route.ts` returning `{ count }` for the signed-in user under RLS (`401` unauthenticated).
- [x] 2.2 Create `src/components/notification-bell.tsx` polling every 30s when the tab is visible and wire it into `src/app/t/[id]/layout.tsx`.

## 3. Docs & verification

- [x] 3.1 Add `CRON_SECRET=` to `.env.example`, document `POST /api/cron/reminders` in `docs/INTEGRATIONS.md`, and update `README.md` Known limitations.
- [x] 3.2 Run `npm.cmd run typecheck`, `npm.cmd test`, and `npm.cmd run build` and confirm zero errors.
- [x] 3.3 Restart the production server (`npm.cmd run start`) and verify `POST /api/cron/reminders` returns `503` and unauthenticated `GET /api/t/00000000-0000-0000-0000-000000000000/notifications/count` returns `401`.
