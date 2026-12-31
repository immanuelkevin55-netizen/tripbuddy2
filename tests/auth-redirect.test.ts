import { describe, expect, it } from 'vitest'
import { safeNextPath } from '../src/lib/safe-next'

describe('safeNextPath', () => {
  it('allows relative app paths', () => {
    expect(safeNextPath('/trips')).toBe('/trips')
    expect(safeNextPath('/t/123/members')).toBe('/t/123/members')
    expect(safeNextPath('/join/abc?x=1')).toBe('/join/abc?x=1')
  })

  it('rejects empty, external, and protocol-relative targets', () => {
    expect(safeNextPath('')).toBe('/trips')
    expect(safeNextPath(null)).toBe('/trips')
    expect(safeNextPath('//evil.com')).toBe('/trips')
    expect(safeNextPath('https://evil.com/phish')).toBe('/trips')
    expect(safeNextPath('/\\evil.com')).toBe('/trips')
    expect(safeNextPath('javascript:alert(1)')).toBe('/trips')
  })
})
