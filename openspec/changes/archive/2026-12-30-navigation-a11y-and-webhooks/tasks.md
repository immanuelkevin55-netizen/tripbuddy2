# Tasks

## 1. Trip navigation smoothness and accessibility

- [x] 1.1 Add a keyboard-focusable "Skip to content" link targeting `#main-content` and `id="main-content" tabIndex={-1}` on `<main>` in `src/app/t/[id]/layout.tsx`; verify the link and anchor exist in the rendered markup.
- [x] 1.2 Update `src/components/trip-nav.tsx` to close the mobile "More" dialog on `Escape` key press and replace `el.scrollIntoView(...)` with horizontal-only `rail.scrollTo(...)`; verify TypeScript typecheck passes.

## 2. Razorpay payment webhook

- [x] 2.1 Create `src/lib/integrations/razorpay-webhook.ts` with `verifyRazorpaySignature` (HMAC-SHA256 + `crypto.timingSafeEqual`) and `extractPaymentLinkPaid` payload parser; verify unit tests in `tests/webhook.test.ts` pass.
- [x] 2.2 Create `src/app/api/webhooks/razorpay/route.ts` handling signature validation (`503`/`400`/`401`), unsupported events (`200 ignored`), closed trips, idempotent duplicate check, and trusted `asSystem` insert into `payment_records` (`method = 'gateway'`, `status = 'verified'`).
- [x] 2.3 Add `RAZORPAY_WEBHOOK_SECRET=` to `.env.example` and document `POST /api/webhooks/razorpay` in `docs/INTEGRATIONS.md`.

## 3. Verification

- [x] 3.1 Run `npm.cmd run typecheck`, `npm.cmd test`, and `npm.cmd run build`, confirming all existing and new tests pass with zero errors.
- [x] 3.2 Restart the production server (`npm.cmd run start`) and confirm `POST /api/webhooks/razorpay` returns `503` when `RAZORPAY_WEBHOOK_SECRET` is unset and `/` still returns HTTP `200`.

## Workflow follow-up

- Run `openspec validate navigation-a11y-and-webhooks --strict`.
- Archive the change once verified (`openspec-archive-change`).
