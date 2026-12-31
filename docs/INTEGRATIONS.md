# Integrations

All configuration is by environment variable (`.env.example`). Nothing is hard-coded. When a service is not configured the app says so in the UI and uses the fallback below; it never reports a send, payment or booking that did not happen. Current status is shown under **Profile & settings → Integrations**.

| Service | Variables | Code | When not configured |
| --- | --- | --- | --- |
| Supabase Postgres + Auth | `DATABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `src/lib/db`, `src/lib/auth.ts`, `src/proxy.ts` | Demo mode: embedded PGlite, demo sign-in |
| Supabase Storage | `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` | `src/lib/integrations/storage.ts` | Local disk under `.demo-data/storage` |
| Claude API | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | `src/server/ai.ts` | Offline assistant, template itinerary |
| Email (Resend) | `RESEND_API_KEY`, `EMAIL_FROM` | `sendEmail` in `channels.ts` | In-app only; result text says "Email: not configured" |
| WhatsApp Cloud API | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | `sendWhatsApp` | `wa.me` share links the user sends themselves |
| Razorpay | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `ORGANISER_UPI_ID` | `createPaymentLink`, `upiLink`, `POST /api/webhooks/razorpay` | Manual proof + organiser verification |
| Maps | `GOOGLE_MAPS_API_KEY` | `mapsLink`, `directionsLink` | Plain Google Maps links (this is also what is used today when the key is set: the key is reserved for a future distance/ETA lookup) |
| Scheduled reminders | `CRON_SECRET` | `POST /api/cron/reminders` | Endpoint returns `503`; manual reminders on the Ready page still work |

## Database access and RLS

`asUser(userId, fn)` opens a transaction, runs `set local role authenticated` and sets `request.jwt.claims`, then runs the service. This is the same mechanism Supabase's API uses, so `auth.uid()` and every policy behave identically. `asSystem` (no RLS) is used only for demo sign-in, seeding and the public invitation preview.

Supabase's service-role key is used only for Storage uploads and signed URLs, after the database has already authorised the row.

## Files

`GET /api/files/{media|receipt|booking|proof}/{id}` looks the row up as the signed-in user. If RLS hides the row the response is 404. Demo mode streams the bytes; Supabase mode redirects to a signed URL valid for 5 minutes. Payment proofs are limited to the payer and the organiser.

`POST /api/t/{tripId}/media` accepts one file per request (so the browser can show per-file progress). Checks: type allow-list, magic bytes, per-file size, trip quota, SHA-256 duplicate, folder permission (RLS).

## AI tools

| Tool | Effect |
| --- | --- |
| `record_expense` | Adds an expense as the current user through the normal service (same validation and RLS), logged as executed |
| `propose_action` | Inserts an `ai_action_logs` row with status `pending_approval`. Types: `send_announcement`, `send_reminder`, `update_activity`, `change_budget_per_person` (executed on approval); `change_dates`, `change_destination`, `make_booking`, `cancel_reservation`, `initiate_payment`, `close_settlement` (approval is recorded, the step stays manual and the log says so) |
| `submit_itinerary` | Forced tool call for itinerary drafts; output validated with zod, fitted around locked activities |

To add a payment webhook: verify the Razorpay signature in a route handler, then insert a `payment_records` row with `method = 'gateway'` and set it verified from a trusted server context.
