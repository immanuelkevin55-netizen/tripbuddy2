# Design

## Context

See `proposal.md` — Why.

## Goals / Non-Goals

**Goals:**
- Resolve all 3 `function_search_path_mutable` warnings.
- Resolve all 20 `auth_rls_initplan` warnings.
- Preserve exact RLS authorization semantics (verified by `tests/workflow.test.ts`).

**Non-Goals:**
- Restructuring `multiple_permissive_policies` (`member_read` + `organiser_write`) in this pass.
- Changing `anon`/`authenticated` execute grants on intentional RPCs (`invitation_preview`, `accept_invitation`, etc.).
- Toggling Supabase Pro leaked password protection (dashboard plan setting).

## Decisions

1. **Use an additive migration `0003_hardening.sql` with `ALTER FUNCTION ... SET search_path = public` and `DROP POLICY IF EXISTS` / `CREATE POLICY`.**
   - *Why:* Safe to run on both fresh databases (PGlite demo/test) and the already-migrated live Supabase database without rewriting `0001_schema.sql` or `0002_security.sql`.
