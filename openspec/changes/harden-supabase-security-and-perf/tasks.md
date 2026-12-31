# Tasks

## 1. Hardening migration

- [ ] 1.1 Create `supabase/migrations/0003_hardening.sql` setting `search_path = public` on `set_updated_at`, `trg_expense_balanced`, and `trg_expense_part_balanced`, and rewriting the 20 RLS policies to use `(select auth.uid())`.

## 2. Verification & rollout

- [ ] 2.1 Run `npm.cmd test` to verify all 35 tests pass against embedded Postgres with `0003_hardening.sql` applied.
- [ ] 2.2 Apply `0003_hardening` to live Supabase project `paeaisqoprnzopujhpet` via MCP `apply_migration`.
- [ ] 2.3 Re-run Supabase `security` and `performance` advisors and confirm `function_search_path_mutable` and `auth_rls_initplan` are both `0`.
