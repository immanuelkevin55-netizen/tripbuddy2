import crypto from 'node:crypto'
import type { Q } from '@/lib/db'
import { putObject } from '@/lib/integrations/storage'
import { audit, loadTrip, must, type TripCtx } from './common'
import { cleanName, type Upload } from './files'

const MEDIA_TYPES: Record<string, (b: Buffer) => boolean> = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
  'image/png': (b) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
  'image/gif': (b) => b.subarray(0, 3).toString() === 'GIF',
  'image/webp': (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP',
  'image/heic': (b) => b.subarray(4, 8).toString() === 'ftyp',
  'video/mp4': (b) => b.subarray(4, 8).toString() === 'ftyp',
  'video/quicktime': (b) => b.subarray(4, 8).toString() === 'ftyp' || b.subarray(4, 8).toString() === 'moov',
  'video/webm': (b) => b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
}
export const mediaLimits = () => ({
  maxFileBytes: Number(process.env.MEDIA_MAX_FILE_MB || 25) * 1024 * 1024,
  quotaBytes: Number(process.env.MEDIA_TRIP_QUOTA_MB || 2048) * 1024 * 1024,
  types: Object.keys(MEDIA_TYPES),
})

export async function uploadMedia(q: Q, uid: string, tripId: string, folderId: string, f: Upload, caption?: string) {
  const ctx = await loadTrip(q, uid, tripId)
  const lim = mediaLimits()
  const check = MEDIA_TYPES[f.type]
  must(check, `${f.name}: only photos (JPG, PNG, WebP, HEIC, GIF) and videos (MP4, MOV, WebM) can be uploaded`)
  must(check(f.data), `${f.name}: the file contents do not match its type`)
  must(f.data.length <= lim.maxFileBytes, `${f.name}: larger than the ${lim.maxFileBytes / 1048576} MB per-file limit`)
  const [{ used }] = await q<{ used: number }>(`select coalesce(sum(size_bytes),0)::bigint as used from media_files where trip_id = $1 and deleted_at is null`, [tripId])
  must(Number(used) + f.data.length <= lim.quotaBytes, 'This trip has reached its storage quota')
  const sha = crypto.createHash('sha256').update(f.data).digest('hex')
  const dup = await q<any>(`select filename from media_files where trip_id = $1 and sha256 = $2 and deleted_at is null`, [tripId, sha])
  must(!dup.length, `${f.name}: this exact file is already in the trip library${dup[0] ? ` (as “${dup[0].filename}”)` : ''}. Duplicate skipped.`)
  const path = `${tripId}/media/${crypto.randomUUID()}-${cleanName(f.name)}`
  const r = await q<{ id: string }>(`insert into media_files (trip_id, folder_id, uploader_member_id, path, filename, mime, size_bytes, sha256, caption)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`, [tripId, folderId, ctx.me.id, path, f.name, f.type, f.data.length, sha, caption || null])
  // The row is inserted first so that RLS (folder permission, closed trip) rejects before any bytes are stored.
  await putObject(path, f.data, f.type)
  return r[0].id
}
export async function mediaData(q: Q, ctx: TripCtx) {
  const tripId = ctx.trip.id
  const folders = await q<any>(`select f.*, can_upload_to(f.id) as can_upload, can_view_folder(f.id) as can_view from media_folders f where f.trip_id = $1 order by (kind = 'day') desc, (kind = 'group') desc, position, name`, [tripId])
  const files = await q<any>(`select f.*, p.full_name as uploader,
      exists (select 1 from media_favourites v where v.media_id = f.id and v.member_id = $2) as favourite
    from media_files f join trip_members m on m.id = f.uploader_member_id join profiles p on p.id = m.user_id
    where f.trip_id = $1 and f.deleted_at is null order by f.created_at desc`, [tripId, ctx.me.id])
  const used = files.reduce((a: number, f: any) => a + Number(f.size_bytes), 0)
  return { folders, files, used }
}
export async function toggleFavourite(q: Q, uid: string, tripId: string, mediaId: string) {
  const ctx = await loadTrip(q, uid, tripId)
  const del = await q(`delete from media_favourites where media_id = $1 and member_id = $2 returning media_id`, [mediaId, ctx.me.id])
  if (!del.length) await q(`insert into media_favourites (trip_id, media_id, member_id) values ($1,$2,$3)`, [tripId, mediaId, ctx.me.id])
}
export async function updateCaption(q: Q, tripId: string, mediaId: string, caption: string) {
  const r = await q(`update media_files set caption = $3 where id = $1 and trip_id = $2 returning id`, [mediaId, tripId, caption || null])
  must(r.length, 'Only the uploader or organiser can edit a caption')
}
export async function removeMedia(q: Q, uid: string, tripId: string, mediaId: string) {
  const r = await q(`update media_files set deleted_at = now() where id = $1 and trip_id = $2 returning id`, [mediaId, tripId])
  must(r.length, 'Only the uploader or organiser can remove a file')
  await audit(q, uid, tripId, 'media', mediaId, 'removed')
}
export async function setFolderVisibility(q: Q, uid: string, tripId: string, folderId: string, visible: boolean) {
  const ctx = await loadTrip(q, uid, tripId)
  const [f] = await q<any>(`select * from media_folders where id = $1 and trip_id = $2`, [folderId, tripId])
  must(f && (ctx.isOrganiser), 'Only the organiser can change folder permissions')
  await q(`delete from media_permissions where folder_id = $1 and member_id is null`, [folderId])
  if (!visible) await q(`insert into media_permissions (trip_id, folder_id, member_id, can_view, can_upload) values ($1,$2,null,false,false)`, [tripId, folderId])
  await audit(q, uid, tripId, 'media_folder', folderId, visible ? 'shared_with_members' : 'restricted', { folder: f.name })
}
