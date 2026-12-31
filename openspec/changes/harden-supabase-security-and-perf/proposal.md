# Proposal

## Why

Supabase's live Security & Performance Advisors on `paeaisqoprnzopujhpet` reported two concrete, low-risk sets of warnings: 3 trigger helper functions have a mutable `search_path`, and 20 RLS policies call `auth.uid()` directly (causing per-row re-evaluation instead of a single init-plan evaluation). Fixing both hardens security and speeds up RLS queries with zero behavior change.

## What Changes

- **New migration `supabase/migrations/0003_hardening.sql`**:
  - Set `search_path = public` on `public.set_updated_at()`, `public.trg_expense_balanced()`, and `public.trg_expense_part_balanced()`.
  - Recreate the 20 flagged RLS policies replacing bare `auth.uid()` with `(select auth.uid())` without changing authorization semantics.
- **Keep local and live databases in sync**:
  - Verify all 35 existing Vitest tests (including PGlite RLS workflow tests) pass cleanly.
  - Apply `0003_hardening` to the live Supabase project (`paeaisqoprnzopujhpet`) via MCP.
  - Re-run Supabase Security & Performance Advisors to confirm both lint categories drop to `0` warnings.

## Capabilities

### New Capabilities
- `database/supabase-hardening`: Immutable `search_path` on all public trigger helper functions and init-plan-optimized `(select auth.uid())` predicates across RLS policies.

### Modified Capabilities
<!-- None — new capability. -->

## Impact

- `supabase/migrations/0003_hardening.sql` (new)
- Live Supabase database `paeaisqoprnzopujhpet`
- Zero application code or API changes.
