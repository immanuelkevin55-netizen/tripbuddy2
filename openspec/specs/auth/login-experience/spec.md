# auth/login-experience Specification

## Purpose

Provides a clear, reliable, and secure email/password authentication experience with separated Sign in, Create account, and Forgot password flows plus safe redirect handling.

## Requirements

### Requirement: Tabbed sign-in and create-account modes
The non-demo login page MUST separate Sign in and Create account into distinct modes, showing the name input only during account creation and using matching `autoComplete` hints.

#### Scenario: User switches to Create account
- **WHEN** a user selects the Create account tab on `/login`
- **THEN** the name field is displayed, the password field uses `autoComplete="new-password"`, and the primary submit button creates a new account

### Requirement: Password visibility toggle and forgot-password flow
The authentication form MUST include an accessible show/hide password toggle and a Forgot password mode that requests a password reset email through Supabase Auth.

#### Scenario: User toggles password visibility
- **WHEN** a user clicks the show/hide password button
- **THEN** the input toggles between masked (`password`) and visible (`text`) with an updated `aria-label`

#### Scenario: User requests a password reset
- **WHEN** a user submits an email in Forgot password mode
- **THEN** the system calls Supabase `resetPasswordForEmail` with a valid callback redirect and shows an inline confirmation message

### Requirement: Inline auth feedback and safe redirects
Authentication errors, confirmation notices, and callback failures MUST be shown inline on `/login`, and post-auth `next` redirects MUST only allow same-origin relative paths (rejecting protocol-relative `//` or external URLs).

#### Scenario: Invalid redirect target
- **WHEN** a caller passes `next=//evil.com` or `next=https://evil.com` to `/login`, `passwordAuthAction`, or `/auth/callback`
- **THEN** the redirect falls back safely to `/trips`
