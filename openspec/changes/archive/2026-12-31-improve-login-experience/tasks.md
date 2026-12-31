# Tasks

## 1. Safe redirect helper & tests

- [x] 1.1 Create `src/lib/safe-next.ts` with `safeNextPath` rejecting empty, external, and protocol-relative (`//`) targets, and add unit tests in `tests/auth-redirect.test.ts`.

## 2. Tabbed AuthForm & hardened auth actions

- [x] 2.1 Create `src/components/auth-form.tsx` with Sign in / Create account pill tabs, password show/hide toggle, Forgot password mode, proper `autoComplete` hints, and inline error/message banners.
- [x] 2.2 Update `src/app/login/page.tsx` to render `<AuthForm>` in real mode with query param feedback (`mode`, `error`, `message`, `next`).
- [x] 2.3 Update `passwordAuthAction` in `src/app/actions.ts` and `GET /auth/callback` in `src/app/auth/callback/route.ts` to use `safeNextPath`, pass `emailRedirectTo` on signup/reset, handle `mode=reset`, and redirect inline errors/messages back to `/login`.

## 3. Verification & deploy

- [x] 3.1 Run `npm.cmd run typecheck`, `npm.cmd test`, and `npm.cmd run build` cleanly.
- [x] 3.2 Commit, push to GitHub (`main`), and verify Vercel production deploy updates cleanly on `https://tripbuddy2.vercel.app/login`.
