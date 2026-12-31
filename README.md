# Trip Buddy

**Your Trip. Your People. One Smart Buddy.** A group-trip platform covering the whole lifecycle: invite and RSVP, preferences, date and destination polls, budget and advances, itinerary, bookings and tasks, readiness, Live Trip Mode, expenses and settlement, shared memories, and a closing report.

Stack: Next.js 16 (App Router, server actions), React 19, TypeScript, Tailwind CSS 4, Recharts, Lucide, PostgreSQL with Row Level Security, Supabase (Auth, Storage, Postgres), Anthropic Claude API.

## Run it now (demo mode, no accounts or keys)

```bash
npm install
npm run build && npm start        # or: npm run dev
# open http://localhost:3000
```

Needs Node.js 20 or newer. With no environment variables set the app runs in **demo mode**:

- an embedded Postgres (PGlite) in `./.demo-data`, created from the same migrations and RLS policies used in production;
- a seeded, clearly labelled **sample trip** (Chennai Friends Getaway — Yercaud 2027, 18 fictional people) in Live Trip Mode with a fixed sample clock;
- passwordless demo sign-in: pick any sample person on `/login`, or add yourself;
- the offline assistant, local file storage, and manual payment verification.

Sign in as **Arun Kumar** to see the organiser view, and as anyone else (for example **Priya Nair** or **Manoj Pillai**, who still owes money) for the member view. `npm run demo:reset` wipes the demo data.

To try the full journey from scratch: add yourself on `/login`, create a trip, copy the invitation link, open it in a private window, add a second person and join.

## Use real services (Supabase)

1. Create a Supabase project. In the SQL editor run `supabase/migrations/0001_schema.sql`, then `0002_security.sql` (or `supabase db push`).
2. Create a **private** Storage bucket called `trip-media`.
3. Copy `.env.example` to `.env.local` and set `DATABASE_URL` (the transaction pooler string), `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
4. In Supabase Auth, add `<your-url>/auth/callback` as a redirect URL. Sign-in is email + password.

With all of `DATABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` set, demo mode and demo sign-in switch off. The sample trip is only seeded in demo mode.

## Deploy (Vercel + Supabase)

Import the repository in Vercel, add the variables from `.env.example`, deploy. Demo mode is not suitable for Vercel (the embedded database lives on local disk), so configure Supabase first. Uploads go through the app server, so the practical per-file limit on Vercel is its request-body limit; lower `MEDIA_MAX_FILE_MB` to match (see Known limitations).

## How it is put together

| Path | What lives there |
| --- | --- |
| `supabase/migrations` | Schema (43 tables, plus Supabase `auth.users`) and security: RLS policies, guard triggers, SECURITY DEFINER entry points |
| `src/lib/domain` | Pure logic with unit tests: money, splits, settlement, budget, preference analysis, destination scoring, packing, itinerary template |
| `src/lib/db` | One query interface over PGlite (demo) or Postgres (Supabase). Every request runs in a transaction as the signed-in user, so RLS applies to every statement |
| `src/lib/integrations` | Storage, email (Resend), WhatsApp, Razorpay payment links, maps links. Each reports honestly when it is not configured |
| `src/server` | Services for each module. Server actions in `src/app/actions.ts` are thin wrappers |
| `src/app` | Pages. `/t/[id]/…` is one trip: overview, members, preferences, decide, budget, itinerary, bookings, ready, live, expenses, memories, ai, report, notifications, manage |
| `tests` | Unit tests and an end-to-end workflow test against a real embedded Postgres with RLS |

**Security model.** Authorisation is in the database, not the UI. The app connects as Postgres role `authenticated` with the user's id in the JWT claims. Policies decide who reads and writes each table; triggers enforce the rules that must hold whichever client writes: only the member can confirm (and only after accepting the current terms); changing dates, destination or cost re-opens consent; only the organiser verifies payments; "booked" needs a reference and a named verifier; group expenses must be split exactly; an approved settlement freezes the ledger; a closed trip is read-only. Personal expenses and individual preference answers are private.

**Money.** Integer paise everywhere. Advances are held by the organiser as a pool. Settlement: each balance = verified advances − refunds − amounts kept on withdrawal (shared out to the group) + group expenses paid personally − share of group expenses; the organiser also carries the unspent pool. The transfer list is the true minimum (exact search for up to 18 non-zero balances, greedy beyond).

**AI.** With `ANTHROPIC_API_KEY`, chat uses Claude with two tools: `record_expense` (runs as the user) and `propose_action` (creates an approval request). Itinerary drafts use a forced tool call validated with zod. Governed actions are executed only after the organiser approves, and every proposal, decision and result is in the assistant activity log. Without a key, a labelled offline assistant answers a fixed set of questions from the same trip snapshot, and itineraries come from a built-in template.

## Tests

```bash
npm test          # 27 tests
npm run typecheck
```

See `docs/TEST-RESULTS.md` for what is covered and what was checked by hand in a browser.

## Known limitations

- **Not verified against live services.** Everything was built and tested in demo mode. The Supabase Auth path, Supabase Storage, the Claude API calls, Resend, WhatsApp Cloud API and Razorpay code is written but has not been run against the real services. Expect to debug configuration on first connect.
- **Payments are manual.** Razorpay payment links can be created when keys are set, but there is no webhook: a payment still counts only after the organiser verifies it.
- **No live data.** No weather, traffic, places, prices or availability. Travel times and costs are the organiser's estimates and are labelled as such. Maps are plain search/directions links.
- **No reservations.** Bookings are a tracker; statuses are the organiser's own record.
- **Live location sharing is not implemented.** The app never tracks location. A time-limited consent column exists for a future version.
- **Reminders** can be sent on demand by the organiser or triggered on a schedule via `POST /api/cron/reminders` (protected by `CRON_SECRET`).
- **Media.** Uploads pass through the app server (no direct-to-storage or resumable uploads), and there are no thumbnails. Download-all ZIP export is available per album, folder, or favourites (up to 100 MB per archive). Google Drive is not integrated. In demo mode downloads are authenticated streams; with Supabase they are 5-minute signed URLs.
- **Notifications** render immediately on page load and auto-refresh every 30 seconds while the tab is visible; there is no Web Push / WebSocket server.
- **One organiser per trip**, no co-organisers. One currency (INR) and one timezone (`APP_TIMEZONE`, default Asia/Kolkata).
- **Percentage-based budget allocation** exists for expenses, not for budget lines or advance schedules (advances are equal per head, multiplied by companions).
- **Demo sign-in is not secure** (a plain cookie naming the user). It is disabled as soon as Supabase is configured.
- UI primitives follow shadcn/ui conventions but are hand-written in `src/components/ui.tsx`; the shadcn CLI was not used.
