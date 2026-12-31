# Proposal

## Why

`README.md` notes that Trip Buddy's Memories library has no "download all" archive, forcing travellers to download trip photos one by one. Adding an RLS-respecting ZIP download lets any trip member save the whole library, a single folder, or their favourites in one click with zero new runtime dependencies.

## What Changes

- **Zero-dependency ZIP archive helper (`src/lib/zip.ts`)**: Builds valid stored-entry (uncompressed, method `0`) ZIP archives with CRC-32 checksums and collision-safe entry names.
- **Authenticated archive endpoint (`GET /api/t/[id]/media/export`)**: Queries `media_files` as the signed-in user via `asUser` (so RLS enforces folder permissions and trip membership), supports optional `?folder=all|fav|<folderId>`, streams a downloadable `.zip` archive, and handles both local demo storage bytes and Supabase signed URLs.
- **Memories UI button (`src/app/t/[id]/memories/page.tsx`)**: Adds a **Download ZIP** button alongside "Copy shared-album link" that downloads the currently viewed selection when at least one file is visible.
- **Unit tests (`tests/zip.test.ts`)**: Verifies CRC-32, ZIP signatures, filenames, deduplication of duplicate names, and empty-archive handling.

## Capabilities

### New Capabilities
- `media/archive-download`: RLS-authorized ZIP archive export for trip memories, individual folders, and member favourites.

### Modified Capabilities
<!-- None — new capability. -->

## Impact

- `src/lib/zip.ts` (new)
- `src/app/api/t/[id]/media/export/route.ts` (new)
- `src/app/t/[id]/memories/page.tsx`
- `tests/zip.test.ts` (new)
- `README.md` (remove outdated "no download all archive" limitation)
- No database schema, RLS, or `package.json` dependency changes.
