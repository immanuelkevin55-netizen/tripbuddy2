# Design

## Context

See `proposal.md` — Why. Trip Buddy stores photos/videos (JPEG, PNG, WebP, HEIC, MP4, etc.) which are already compressed formats.

## Goals / Non-Goals

**Goals:**
- Zero external npm dependencies.
- Fast archive assembly that respects RLS and member folder visibility.
- Safe entry filenames (strip path separators, disambiguate duplicate names like `photo.jpg` and `photo (2).jpg`).

**Non-Goals:**
- Deflate compression (photos/videos are already compressed, so ZIP method `0` / STORE is faster and uses less CPU).
- Background async ZIP generation for multi-GB archives.

## Decisions

1. **Pure Node `buildZip(entries)` helper using ZIP STORE (method `0`) + standard CRC-32.**
   - *Why:* Standard across Windows Explorer, macOS Finder, and `unzip`; zero dependencies; minimal CPU overhead for already-compressed media.
2. **Enforce a safe per-request cap (`MEDIA_EXPORT_MAX_BYTES`, default 100 MB) and fetch bytes only after `asUser` returns authorized rows.**
   - *Why:* Keeps serverless/Node memory bounded while reusing the exact authorization pattern of `GET /api/files/[kind]/[id]`.
3. **Use `readObject(row.path)` and fall back to `fetch(res.signedUrl)` in Supabase mode.**
   - *Why:* Works identically in local demo mode and production Supabase Storage.

## Risks / Trade-offs

- **Risk:** A very large trip album exceeds memory limits when zipped in-memory. → *Mitigation:* Cap single-archive export at 100 MB and return HTTP `413` asking the user to export one folder at a time.
- **Risk:** Two uploaded files share the same display filename. → *Mitigation:* Deduplicate entry names inside `buildZip` with numeric suffixes.
