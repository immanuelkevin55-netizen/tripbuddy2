# Spec Delta

## Purpose

Hardens database trigger functions against search-path injection and optimizes RLS policy evaluation so auth lookups run once per statement instead of once per row.

## ADDED Requirements

### Requirement: Fixed search_path on trigger helper functions
All public trigger helper functions (`set_updated_at`, `trg_expense_balanced`, `trg_expense_part_balanced`) MUST declare an explicit `search_path = public`.

#### Scenario: Supabase security advisor runs
- **WHEN** the Supabase security linter checks `public` schema functions
- **THEN** `function_search_path_mutable` reports zero warnings

### Requirement: Init-plan auth lookups in RLS policies
The 20 flagged RLS policies MUST wrap `auth.uid()` inside `(select auth.uid())` while preserving identical access control rules.

#### Scenario: Supabase performance advisor runs
- **WHEN** the Supabase performance linter checks RLS policies
- **THEN** `auth_rls_initplan` reports zero warnings and all workflow RLS tests still pass
