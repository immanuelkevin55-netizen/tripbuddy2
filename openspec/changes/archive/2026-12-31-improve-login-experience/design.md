# Design

## Context

See `proposal.md` — Why.

## Goals / Non-Goals

**Goals:**
- Make sign-in, sign-up, and password reset immediately obvious and pleasant on both desktop and mobile.
- Keep auth error/success states persistently visible inline inside the card.
- Eliminate open-redirect edge cases in `next` handling.

**Non-Goals:**
- Changing the demo-mode persona picker (still used when Supabase env vars are unset).
- Adding OAuth social providers (Google/GitHub) without user OAuth app credentials.

## Decisions

1. **Extract `safeNextPath(raw)` helper in `src/lib/safe-next.ts`.**
   - *Why:* Single tested source of truth reused by `/login`, `passwordAuthAction`, and `/auth/callback`.
2. **Use URL query params (`?mode=`, `?error=`, `?message=`, `?next=`) for inline auth feedback.**
   - *Why:* Works reliably across Server Action redirects on both localhost and Vercel without ephemeral cookie races.
3. **Pass `emailRedirectTo` built from `appUrl()`.**
   - *Why:* Ensures Supabase confirmation & reset emails always redirect back to the active deployment URL (`NEXT_PUBLIC_APP_URL`).
