# Tasks

## 1. ZIP builder helper and tests

- [x] 1.1 Create `src/lib/zip.ts` implementing CRC-32, safe filename normalization, duplicate-name disambiguation, and `buildZip(entries)` producing valid stored-entry ZIP buffers.
- [x] 1.2 Add unit tests in `tests/zip.test.ts` verifying ZIP local/central/EOCD headers, CRC-32 accuracy, duplicate entry renaming, and path-separator stripping.

## 2. Export route and Memories UI

- [x] 2.1 Create `GET /api/t/[id]/media/export/route.ts` enforcing authentication (`401`), RLS filtering via `asUser`, `?folder=all|fav|<folderId>` selection, `404` when empty, `413` above the 100 MB cap, and returning a downloadable `.zip` attachment.
- [x] 2.2 Add a **Download ZIP** button next to "Copy shared-album link" in `src/app/t/[id]/memories/page.tsx` when the current view has at least one visible file.
- [x] 2.3 Update the Media bullet in `README.md` Known limitations to reflect the new download-all archive support (noting the 100 MB per-archive cap).

## 3. Verification

- [x] 3.1 Run `npm.cmd run typecheck`, `npm.cmd test`, and `npm.cmd run build` and confirm all tests and builds pass cleanly.
- [x] 3.2 Restart the production server (`npm.cmd run start`) and confirm unauthenticated `GET /api/t/00000000-0000-0000-0000-000000000000/media/export` returns `401` and `GET /` returns `200`.

## Workflow follow-up

- Run `openspec validate media-archive-download --strict`.
- Archive the change once verified (`openspec-archive-change`).
