import crypto from 'node:crypto'
import { putObject } from '@/lib/integrations/storage'
import { must } from './common'

export interface Upload { name: string; type: string; data: Buffer }
export const DOC_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
export const cleanName = (n: string) => n.replace(/[^\w.\-]+/g, '_').slice(-80)

export async function storeDocument(tripId: string, folder: string, f: Upload) {
  must(DOC_TYPES.includes(f.type), 'Upload a JPG, PNG, WebP or PDF file')
  must(f.data.length <= 10 * 1024 * 1024, 'Documents must be under 10 MB')
  const path = `${tripId}/${folder}/${crypto.randomUUID()}-${cleanName(f.name)}`
  await putObject(path, f.data, f.type)
  return path
}
export async function fileFromForm(v: FormDataEntryValue | null): Promise<Upload | null> {
  if (!v || typeof v === 'string' || v.size === 0) return null
  return { name: v.name, type: v.type || 'application/octet-stream', data: Buffer.from(await v.arrayBuffer()) }
}
