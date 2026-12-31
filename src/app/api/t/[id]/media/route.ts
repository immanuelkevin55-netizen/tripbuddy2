import { NextResponse } from 'next/server'
import { currentUserId } from '@/lib/auth'
import { asUser, friendlyDbError } from '@/lib/db'
import { fileFromForm } from '@/server/files'
import { uploadMedia } from '@/server/media'

/** One file per request so the browser can show real upload progress for each. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const uid = await currentUserId()
  if (!uid) return NextResponse.json({ error: 'Sign in required' }, { status: 401 })
  try {
    const fd = await req.formData()
    const file = await fileFromForm(fd.get('file'))
    if (!file) return NextResponse.json({ error: 'No file received' }, { status: 400 })
    const mediaId = await asUser(uid, (q) => uploadMedia(q, uid, id, String(fd.get('folderId') ?? ''), file, String(fd.get('caption') ?? '') || undefined))
    return NextResponse.json({ ok: true, id: mediaId })
  } catch (e) {
    return NextResponse.json({ error: friendlyDbError(e) }, { status: 400 })
  }
}
