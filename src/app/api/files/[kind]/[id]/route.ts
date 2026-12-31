import { NextResponse } from 'next/server'
import { currentUserId } from '@/lib/auth'
import { asUser } from '@/lib/db'
import { readObject } from '@/lib/integrations/storage'

const SQL: Record<string, string> = {
  // Every lookup runs as the signed-in user, so Row Level Security decides whether the row (and so the file) exists for them.
  media: `select path, filename, mime from media_files where id = $1 and deleted_at is null`,
  receipt: `select r.path, r.filename from expense_receipts r join expenses e on e.id = r.expense_id where r.id = $1`,
  booking: `select path, filename from booking_documents where id = $1`,
  proof: `select proof_path as path, proof_filename as filename from payment_records where id = $1 and proof_path is not null
          and (is_trip_organiser(trip_id) or member_id = my_member_id(trip_id))`,
}
const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf', svg: 'image/svg+xml' }

export async function GET(req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params
  const uid = await currentUserId()
  if (!uid) return new NextResponse('Sign in required', { status: 401 })
  if (!SQL[kind] || !/^[0-9a-f-]{36}$/.test(id)) return new NextResponse('Not found', { status: 404 })
  const [row] = await asUser(uid, (q) => q<{ path: string; filename: string; mime?: string }>(SQL[kind], [id]))
  if (!row) return new NextResponse('Not found', { status: 404 })
  let obj: Awaited<ReturnType<typeof readObject>>
  try { obj = await readObject(row.path) } catch { return new NextResponse('File is missing from storage', { status: 404 }) }
  if ('signedUrl' in obj) return NextResponse.redirect(obj.signedUrl) // short-lived signed URL from Supabase Storage
  const download = new URL(req.url).searchParams.has('download')
  const mime = row.mime || MIME[row.filename.split('.').pop()?.toLowerCase() ?? ''] || 'application/octet-stream'
  return new NextResponse(new Uint8Array(obj.data), { headers: {
    'Content-Type': mime, 'Content-Length': String(obj.data.length), 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${row.filename.replace(/[^\w.\- ]+/g, '_')}"`,
  } })
}
