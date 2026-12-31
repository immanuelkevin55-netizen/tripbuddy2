# media/archive-download Specification

## Purpose

Lets authorized trip members download visible photos and videos from the Memories library, a single folder, or their favourites as a single ZIP archive.

## Requirements

### Requirement: Authorized ZIP export of visible memories
The media export endpoint MUST query media rows under the signed-in user's RLS context so restricted folders and other trips are never included, and MUST reject unauthenticated requests.

#### Scenario: Unauthenticated export request
- **WHEN** an unauthenticated caller requests `GET /api/t/[id]/media/export`
- **THEN** the endpoint responds with HTTP `401` and returns no files

#### Scenario: Member exports trip memories
- **WHEN** a signed-in trip member requests `GET /api/t/[id]/media/export`
- **THEN** the endpoint responds with `Content-Type: application/zip`, a `Content-Disposition: attachment` header, and a valid ZIP archive containing only the non-deleted files visible to that member

### Requirement: Folder and favourites filtering
The export endpoint MUST accept an optional `folder` query parameter (`all`, `fav`, or a folder id) to export the matching subset of visible files.

#### Scenario: Exporting favourites
- **WHEN** a member requests `GET /api/t/[id]/media/export?folder=fav`
- **THEN** only files favourited by that member are included in the archive

#### Scenario: No matching visible files
- **WHEN** the requested selection contains zero visible files
- **THEN** the endpoint responds with HTTP `404` and a plain message instead of an empty download
