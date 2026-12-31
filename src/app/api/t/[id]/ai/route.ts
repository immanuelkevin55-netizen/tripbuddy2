import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { currentUserId } from '@/lib/auth'
import { friendlyDbError } from '@/lib/db'
import { chat } from '@/server/ai'

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const uid = await currentUserId()
  if (!uid) return NextResponse.json({ error: 'Sign in required' }, { status: 401 })
  try {
    const { message } = await req.json()
    const out = await chat(uid, id, String(message ?? '').slice(0, 2000))
    revalidatePath(`/t/${id}`, 'layout')
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json({ error: friendlyDbError(e) }, { status: 400 })
  }
}
