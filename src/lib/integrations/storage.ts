import fs from 'node:fs/promises'
import path from 'node:path'
import { demoDataDir, isDemoMode } from '@/lib/db'

/** Storage abstraction: local disk in demo mode, a private Supabase Storage bucket otherwise. */
const bucket = () => process.env.SUPABASE_STORAGE_BUCKET || 'trip-media'
const localRoot = () => path.join(demoDataDir(), 'storage')

async function supabaseAdmin() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) throw new Error('File storage is not configured: set SUPABASE_SERVICE_ROLE_KEY')
  const { createClient } = await import('@supabase/supabase-js')
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false } })
}
const safe = (p: string) => {
  const full = path.join(localRoot(), p)
  if (!full.startsWith(localRoot())) throw new Error('Bad path')
  return full
}
export async function putObject(objectPath: string, data: Buffer, mime: string) {
  if (isDemoMode()) {
    await fs.mkdir(path.dirname(safe(objectPath)), { recursive: true })
    await fs.writeFile(safe(objectPath), data)
    return
  }
  const sb = await supabaseAdmin()
  const { error } = await sb.storage.from(bucket()).upload(objectPath, data, { contentType: mime, upsert: false })
  if (error) throw new Error(`Upload failed: ${error.message}`)
}
/** Demo: file bytes (streamed by an authenticated route). Supabase: a signed URL valid for 5 minutes. */
export async function readObject(objectPath: string): Promise<{ data: Buffer } | { signedUrl: string }> {
  if (isDemoMode()) return { data: await fs.readFile(safe(objectPath)) }
  const sb = await supabaseAdmin()
  const { data, error } = await sb.storage.from(bucket()).createSignedUrl(objectPath, 300)
  if (error || !data) throw new Error(`Could not sign download: ${error?.message}`)
  return { signedUrl: data.signedUrl }
}
export async function removeObject(objectPath: string) {
  if (isDemoMode()) { await fs.rm(safe(objectPath), { force: true }); return }
  const sb = await supabaseAdmin()
  await sb.storage.from(bucket()).remove([objectPath])
}
