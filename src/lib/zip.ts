export type ZipEntry = { name: string; data: Buffer }

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    table[i] = c >>> 0
  }
  return table
})()

export function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Strip directory separators and unsafe characters from a zip entry filename. */
export function safeZipName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? 'file'
  const cleaned = base.replace(/[^\w.\- ()]+/g, '_').replace(/^\.+/, '').trim()
  return cleaned || 'file'
}

/** Disambiguate duplicate entry names (e.g. `photo.jpg`, `photo (2).jpg`). */
function uniqueName(raw: string, used: Set<string>): string {
  const safe = safeZipName(raw)
  if (!used.has(safe.toLowerCase())) {
    used.add(safe.toLowerCase())
    return safe
  }
  const dot = safe.lastIndexOf('.')
  const stem = dot > 0 ? safe.slice(0, dot) : safe
  const ext = dot > 0 ? safe.slice(dot) : ''
  let n = 2
  while (used.has(`${stem} (${n})${ext}`.toLowerCase())) n++
  const candidate = `${stem} (${n})${ext}`
  used.add(candidate.toLowerCase())
  return candidate
}

/** Build a valid ZIP archive using STORE (method 0 — ideal for already-compressed photos/videos). */
export function buildZip(entries: ZipEntry[]): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  const usedNames = new Set<string>()
  let offset = 0

  for (const entry of entries) {
    const name = uniqueName(entry.name, usedNames)
    const nameBuf = Buffer.from(name, 'utf8')
    const data = entry.data
    const crc = crc32(data)
    const size = data.length

    const local = Buffer.alloc(30 + nameBuf.length)
    local.writeUInt32LE(0x04034b50, 0) // Local file header signature
    local.writeUInt16LE(20, 4) // Version needed (2.0)
    local.writeUInt16LE(0x0800, 6) // UTF-8 flag
    local.writeUInt16LE(0, 8) // Method: STORE
    local.writeUInt16LE(0, 10) // Mod time
    local.writeUInt16LE(0, 12) // Mod date
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(size, 18) // Compressed size
    local.writeUInt32LE(size, 22) // Uncompressed size
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28) // Extra field length
    nameBuf.copy(local, 30)

    const central = Buffer.alloc(46 + nameBuf.length)
    central.writeUInt32LE(0x02014b50, 0) // Central directory header signature
    central.writeUInt16LE(20, 4) // Version made by
    central.writeUInt16LE(20, 6) // Version needed
    central.writeUInt16LE(0x0800, 8) // UTF-8 flag
    central.writeUInt16LE(0, 10) // Method: STORE
    central.writeUInt16LE(0, 12)
    central.writeUInt16LE(0, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(size, 20)
    central.writeUInt32LE(size, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt16LE(0, 30) // Extra length
    central.writeUInt16LE(0, 32) // Comment length
    central.writeUInt16LE(0, 34) // Disk start
    central.writeUInt16LE(0, 36) // Internal attrs
    central.writeUInt32LE(0, 38) // External attrs
    central.writeUInt32LE(offset, 42) // Relative offset of local header
    nameBuf.copy(central, 46)

    localParts.push(local, data)
    centralParts.push(central)
    offset += local.length + size
  }

  const centralBuf = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0) // End of central directory signature
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, centralBuf, eocd])
}
