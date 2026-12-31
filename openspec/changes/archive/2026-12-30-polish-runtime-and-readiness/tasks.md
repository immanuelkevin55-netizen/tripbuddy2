# Tasks

## 1. Runtime warning fixes

- [x] 1.1 Add `data-scroll-behavior="smooth"` to the `<html>` element in `src/app/layout.tsx` and verify the root HTML attribute is present without Next.js's scroll-behavior warning.
- [x] 1.2 Wrap the fill `<Image>` background in `src/components/split-shell.tsx` inside an `absolute inset-0 -z-10` container inside the `<aside>` so `position: sticky` is no longer the direct fill parent; verify `/login` renders cleanly with no invalid `position: sticky` warning in Next.js output.

## 2. Loading and error boundaries

- [x] 2.1 Create `src/app/loading.tsx` and `src/app/error.tsx` (client component with `reset()` retry button and link to `/`) matching the calm paper surface aesthetic, and verify TypeScript typecheck passes.
- [x] 2.2 Create `src/app/t/[id]/loading.tsx` and `src/app/t/[id]/error.tsx` (client component with `reset()` retry button and link to `/trips`) matching the trip workspace card layout, and verify TypeScript typecheck passes.

## 3. Environment configuration template

- [x] 3.1 Create `.env.example` at the repository root listing demo-mode defaults and every environment variable documented in `docs/INTEGRATIONS.md` and read via `process.env` in `src/`, with blank values for secrets, and verify all 19 variables are present.

## 4. Verification

- [x] 4.1 Run `npm.cmd run typecheck`, `npm.cmd test`, and `npm.cmd run build` and verify all pass cleanly with zero errors.
- [x] 4.2 Restart the production server (`npm.cmd run start`) and confirm `/`, `/login`, and `/trips` serve HTTP 200 without runtime warnings.

## Workflow follow-up

- Run `openspec validate polish-runtime-and-readiness --strict` and verify all delta specs are valid.
- Archive the change once verified and ready (`openspec-archive-change`).
