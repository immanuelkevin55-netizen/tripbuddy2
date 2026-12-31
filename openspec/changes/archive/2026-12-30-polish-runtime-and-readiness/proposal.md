# Proposal

## Why

Trip Buddy's 26 routes and 43-table RLS database already pass all 27 unit and workflow tests in demo mode, but running the app revealed concrete runtime warnings, missing resilience boundaries during navigation/errors, and a missing `.env.example` referenced by both `README.md` and `docs/INTEGRATIONS.md`. Fixing these first establishes a clean, warning-free, smooth baseline with durable OpenSpec coverage before tackling larger feature additions.

## What Changes

- **Runtime warning fixes**
  - Add `data-scroll-behavior="smooth"` to `<html>` in `src/app/layout.tsx` to eliminate Next.js's smooth-scrolling route-transition warning.
  - Fix `SplitShell` in `src/components/split-shell.tsx` so the `<Image fill>` background lives inside a `position: relative` wrapper inside the `lg:sticky` aside, eliminating Next.js's invalid `position: sticky` parent warning on `/images/hill.png` (and every themed split-screen route using `SplitShell`).
- **Navigation smoothness & resilient boundaries**
  - Add root `loading.tsx` and `error.tsx` boundaries under `src/app/`.
  - Add trip-workspace `loading.tsx` and `error.tsx` boundaries under `src/app/t/[id]/` so switching between the 15 trip pages shows a calm layout-matched loading state instead of freezing on the previous page, and unexpected errors offer a retry action without losing the shell.
- **Environment configuration template**
  - Create `.env.example` at the repository root documenting every environment variable referenced in code (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `APP_TIMEZONE`, `MEDIA_MAX_FILE_MB`, `MEDIA_TRIP_QUOTA_MB`, `NEXT_PUBLIC_APP_URL`) and integration docs (`RESEND_API_KEY`, `EMAIL_FROM`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `ORGANISER_UPI_ID`, `GOOGLE_MAPS_API_KEY`).

## Capabilities

### New Capabilities
- `app-shell/runtime-polish`: Clean rendering of global layout and split-shell imagery without Next.js runtime warnings, plus smooth route-transition scroll behavior.
- `app-shell/loading-and-error-boundaries`: Layout-matched loading states and recoverable error boundaries at the application root and trip workspace levels.
- `config/environment-template`: A complete `.env.example` documenting demo-mode defaults and all supported external integration variables.

### Modified Capabilities
<!-- None — this is the first OpenSpec change in the repository. -->

## Impact

- `src/app/layout.tsx`
- `src/components/split-shell.tsx`
- `src/app/loading.tsx` (new)
- `src/app/error.tsx` (new)
- `src/app/t/[id]/loading.tsx` (new)
- `src/app/t/[id]/error.tsx` (new)
- `.env.example` (new)
- No database schema, RLS policy, or server-action contract changes.
