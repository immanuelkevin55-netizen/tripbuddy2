import { NextResponse } from 'next/server'
import { currentUserId } from '@/lib/auth'
import { asUser } from '@/lib/db'
import { readObject } from '@/lib/integrations/storage'
import { buildZip, type ZipEntry } from '@/lib/zip'

export const runtime = 'nodejs'

const MAX_EXPORT_BYTES = Number(process.env.MEDIA_EXPORT_MAX_BYTES || 100 * 1024 * 1024)

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: tripId } = await params
  const uid = await currentUserId()
  if (!uid) return new NextResponse('Sign in required', { status: 401 })
  if (!/^[0-9a-f-]{36}$/.test(tripId)) return new NextResponse('Not found', { status: 404 })

  const folder = new URL(req.url).searchParams.get('folder') || 'all'
  const isFolderUuid = /^[0-9a-f-]{36}$/.test(folder)
  if (folder !== 'all' && folder !== 'fav' && !isFolderUuid) {
    return new NextResponse('Invalid folder selection', { status: 400 })
  }

  const rows = await asUser(uid, async (q) => {
    if (folder === 'fav') {
      return q<{ path: string; filename: string; size_bytes: number }>(
        `select f.path, f.filename, f.size_bytes
         from media_files f
         join media_favourites v on v.media_id = f.id and v.member_id = my_member_id(f.trip_id)
         where f.trip_id = $1 and f.deleted_at is null
         order by f.created_at asc`,
        [tripId],
      )
    }
    if (isFolderUuid) {
      return q<{ path: string; filename: string; size_bytes: number }>(
        `select path, filename, size_bytes
         from media_files
         where trip_id = $1 and folder_id = $2 and deleted_at is null
         order by created_at asc`,
        [tripId, folder],
      )
    }
    return q<{ path: string; filename: string; size_bytes: number }>(
      `select path, filename, size_bytes
       from media_files
       where trip_id = $1 and deleted_at is null
       order by created_at asc`,
      [tripId],
    )
  })

  if (rows.length === 0) {
    return new NextResponse('No files available to download in this selection', { status: 404 })
  }

  const totalBytes = rows.reduce((sum, r) => sum + Number(r.size_bytes || 0), 0)
  if (totalBytes > MAX_EXPORT_BYTES) {
    return new NextResponse('This selection exceeds the 100 MB archive limit. Please download one folder at a time.', { status: 413 })
  }

  const entries: ZipEntry[] = []
  for (const row of rows) {
    try {
      const obj = await readObject(row.path)
      if ('data' in obj) {
        entries.push({ name: row.filename, data: obj.data })
      } else {
        const res = await fetch(obj.signedUrl)
        if (!res.ok) continue
        entries.push({ name: row.filename, data: Buffer.from(await res.arrayBuffer()) })
      }
    } catch {
      // Skip missing storage objects so remaining valid memories still export cleanly.
    }
  }

  if (entries.length === 0) {
    return new NextResponse('No stored files could be read for this selection', { status: 404 })
  }

  const zip = buildZip(entries)
  const label = folder === 'fav' ? 'favourites' : isFolderUuid ? 'folder' : 'all'
  return new NextResponse(new Uint8Array(zip), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Length': String(zip.length),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `attachment; filename="trip-memories-${label}.zip"`,
    },
  })
}
