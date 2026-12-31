import { describe, expect, it } from 'vitest'
import { buildZip, crc32, safeZipName } from '../src/lib/zip'

describe('zip archive builder', () => {
  it('computes standard CRC-32 checksums', () => {
    expect(crc32(Buffer.from('123456789', 'utf8'))).toBe(0xcbf43926)
  })

  it('strips directory paths and unsafe characters from entry names', () => {
    expect(safeZipName('../../etc/passwd')).toBe('passwd')
    expect(safeZipName('folder\\sunset:pic?.jpg')).toBe('sunset_pic_.jpg')
  })

  it('builds a valid stored ZIP with deduplicated filenames', () => {
    const zip = buildZip([
      { name: 'photo.jpg', data: Buffer.from('first') },
      { name: 'photo.jpg', data: Buffer.from('second') },
    ])
    expect(zip.readUInt32LE(0)).toBe(0x04034b50) // Local header
    expect(zip.includes(Buffer.from('photo.jpg'))).toBe(true)
    expect(zip.includes(Buffer.from('photo (2).jpg'))).toBe(true)
    expect(zip.includes(Buffer.from('first'))).toBe(true)
    expect(zip.includes(Buffer.from('second'))).toBe(true)
    const eocdOffset = zip.length - 22
    expect(zip.readUInt32LE(eocdOffset)).toBe(0x06054b50) // EOCD
    expect(zip.readUInt16LE(eocdOffset + 10)).toBe(2) // Total entries
  })
})
