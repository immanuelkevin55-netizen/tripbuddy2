/** Allow only same-origin relative redirect paths (rejects external and protocol-relative URLs). */
export function safeNextPath(raw: string | null | undefined, fallback = '/trips'): string {
  if (!raw) return fallback
  const trimmed = raw.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) return fallback
  return trimmed
}
