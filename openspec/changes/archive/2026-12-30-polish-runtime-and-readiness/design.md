# Design

## Context

See `proposal.md` — Why. The existing app uses Next.js 16 App Router with Tailwind CSS 4, editorial fonts (`Geist` and `Fraunces`), and a calm surface design system (`bg-paper`, `glass`, rounded containers).

## Goals / Non-Goals

**Goals:**
- Eliminate every Next.js runtime warning observed during navigation (`/`, `/login`, `/trips`).
- Give every route transition immediate visual feedback and recoverable error states using Next.js App Router conventions (`loading.tsx`, `error.tsx`).
- Provide a single, accurate `.env.example` matching all code and docs.

**Non-Goals:**
- Changing database schema, RLS policies, or server actions.
- Implementing live external service adapters (Supabase, Razorpay webhooks, Google Maps ETA, Resend, WhatsApp, Claude). Those belong in dedicated future OpenSpec changes.

## Decisions

1. **Wrap `<Image fill>` in `SplitShell` with an inner `absolute inset-0 -z-10 overflow-hidden` container (or keep `relative` on an inner wrapper inside `lg:sticky`).**
   - *Why:* `lg:sticky` is needed for the editorial desktop sidebar behavior. Putting `fill` inside an `absolute inset-0 -z-10` wrapper gives `<Image fill>` a valid positioned containing block (`position: absolute` is allowed by Next.js) without breaking the sticky sidebar or changing visual layout.
2. **Use subtle, layout-matched skeletons for `loading.tsx` rather than blocking spinners.**
   - *Why:* Matches Trip Buddy's calm editorial aesthetic and avoids layout shift when Server Components finish streaming.
3. **Keep `error.tsx` client components minimal with a clear message, retry button (`reset()`), and safe navigation link (`/` or `/trips`).**
   - *Why:* Never leak raw stack traces or internal errors in the UI while letting users recover in one click.
4. **Keep `.env.example` strictly comment-grouped with blank values for secrets.**
   - *Why:* Ensures zero secret leakage and makes demo mode (all empty) immediately obvious.

## Risks / Trade-offs

- **Risk:** Adding `overflow-hidden` to a nested wrapper in `SplitShell` could clip rounded corners differently. → *Mitigation:* Keep `overflow-hidden rounded-[32px] lg:rounded-[40px]` on the outer `<aside>` and test `/login` at both desktop and mobile viewports.
- **Risk:** Root `error.tsx` cannot catch errors thrown inside `layout.tsx`. → *Mitigation:* Keep `layout.tsx` defensive (it already wraps cookie parsing in `try/catch`).
