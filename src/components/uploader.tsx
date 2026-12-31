'use client'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, UploadCloud, XCircle } from 'lucide-react'
import { Button, Field, Progress } from './ui'

interface Item { name: string; pct: number; state: 'waiting' | 'uploading' | 'done' | 'error'; error?: string }

export function MediaUploader({ tripId, folders, defaultFolder, maxMb, accept }: { tripId: string; folders: { id: string; name: string }[]; defaultFolder?: string; maxMb: number; accept: string }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [folder, setFolder] = useState(defaultFolder && folders.some((f) => f.id === defaultFolder) ? defaultFolder : folders[0]?.id ?? '')
  const [caption, setCaption] = useState('')
  const [items, setItems] = useState<Item[]>([])
  const [busy, setBusy] = useState(false)
  const patch = (i: number, p: Partial<Item>) => setItems((list) => list.map((x, j) => (j === i ? { ...x, ...p } : x)))

  const send = (file: File, i: number) => new Promise<void>((resolve) => {
    if (file.size > maxMb * 1024 * 1024) { patch(i, { state: 'error', error: `Larger than ${maxMb} MB` }); return resolve() }
    const fd = new FormData(); fd.set('file', file); fd.set('folderId', folder); fd.set('caption', caption)
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api/t/${tripId}/media`)
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) patch(i, { state: 'uploading', pct: Math.round((e.loaded / e.total) * 100) }) }
    xhr.onload = () => { let j: any = {}; try { j = JSON.parse(xhr.responseText) } catch { /* not json */ }
      if (xhr.status < 300 && j.ok) patch(i, { state: 'done', pct: 100 }); else patch(i, { state: 'error', error: j.error || `Upload failed (${xhr.status})` }); resolve() }
    xhr.onerror = () => { patch(i, { state: 'error', error: 'Network error' }); resolve() }
    xhr.send(fd)
  })
  async function start(files: FileList | null) {
    if (!files?.length || !folder) return
    const list = [...files]
    setItems(list.map((f) => ({ name: f.name, pct: 0, state: 'waiting' }))); setBusy(true)
    for (const [i, f] of list.entries()) await send(f, i)
    setBusy(false); if (input.current) input.current.value = ''
    router.refresh()
  }
  if (!folders.length) return <p className="text-sm text-muted">You cannot upload to any folder on this trip.</p>
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[14rem_1fr]">
        <Field label="Upload to"><select className="input" value={folder} onChange={(e) => setFolder(e.target.value)}>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></Field>
        <Field label="Caption (optional, applied to this batch)"><input className="input" value={caption} onChange={(e) => setCaption(e.target.value)} /></Field>
      </div>
      <input ref={input} type="file" multiple accept={accept} className="sr-only" id="media-files" onChange={(e) => start(e.target.files)} />
      <Button type="button" disabled={busy} onClick={() => input.current?.click()}><UploadCloud className="h-4 w-4" />{busy ? 'Uploading…' : 'Choose photos or videos'}</Button>
      <span className="ml-3 text-xs text-muted">Up to {maxMb} MB each. Duplicates are detected and skipped.</span>
      {items.length > 0 && (
        <ul className="space-y-2" aria-live="polite">
          {items.map((it, i) => (
            <li key={i} className="rounded-xl border border-line px-3 py-2 text-sm">
              <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate">{it.name}</span>
                {it.state === 'done' && <CheckCircle2 className="h-4 w-4 text-good" aria-label="Uploaded" />}{it.state === 'error' && <XCircle className="h-4 w-4 text-bad" aria-label="Failed" />}
                {(it.state === 'uploading' || it.state === 'waiting') && <span className="num text-xs text-muted">{it.pct}%</span>}</div>
              {it.state === 'error' ? <p className="mt-1 text-[13px] text-bad">{it.error}</p> : <Progress value={it.pct} tone={it.state === 'done' ? 'good' : 'accent'} className="mt-1.5 h-1.5" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
