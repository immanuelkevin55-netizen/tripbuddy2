# Proposal

## Why

The real-account login experience in `src/app/login/page.tsx` mixes sign-in and sign-up fields into one confusing form, lacks a password visibility toggle, lacks password reset ("Forgot password?"), shows errors only in a disappearing toast, omits `emailRedirectTo` on signup confirmation emails, and leaves `next` redirect validation incomplete in `auth/callback` and `passwordAuthAction`.

## What Changes

- **Clean tabbed `AuthForm` client component (`src/components/auth-form.tsx`)**:
  - Separate **Sign in** and **Create account** tabs with a calm pill toggle (matching Trip Buddy's design system).
  - Show **Your name** only in Create account mode, with proper `autoComplete` attributes (`current-password` vs `new-password`).
  - Add an accessible **show/hide password** eye toggle button.
  - Add a **Forgot password?** mode that sends a real Supabase password reset email (`resetPasswordForEmail`).
  - Render clear **inline error and confirmation banners** inside the form (from query params `error` / `message` / `mode`) so messages stay visible instead of vanishing in a 30s toast.
- **Hardened auth actions & callback (`src/app/actions.ts`, `src/app/auth/callback/route.ts`)**:
  - Pass `emailRedirectTo` pointing to `${appUrl()}/auth/callback?next=...` on `signUp` and `resetPasswordForEmail`.
  - Sanitize `next` strictly (`startsWith('/') && !startsWith('//')`) in both `passwordAuthAction` and `GET /auth/callback` to prevent open redirects.
  - Surface `exchangeCodeForSession` errors back to `/login?error=...` instead of silently swallowing them.

## Capabilities

### New Capabilities
- `auth/login-experience`: Tabbed sign-in / sign-up / forgot-password experience with password visibility toggle, inline error/status feedback, proper email confirmation redirects, and safe relative redirect validation.

### Modified Capabilities
<!-- None — new capability. -->

## Impact

- `src/components/auth-form.tsx` (new)
- `src/app/login/page.tsx`
- `src/app/actions.ts`
- `src/app/auth/callback/route.ts`
- `src/lib/safe-next.ts` (new helper + `tests/auth-redirect.test.ts` unit test)
- No DB schema or RLS changes.
