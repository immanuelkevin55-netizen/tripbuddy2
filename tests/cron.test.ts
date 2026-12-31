import { describe, expect, it } from 'vitest'
import { verifyBearerToken } from '../src/lib/cron-auth'

describe('cron bearer auth', () => {
  it('accepts exact bearer token and rejects missing, wrong, or unconfigured secrets', () => {
    expect(verifyBearerToken('Bearer super-secret', 'super-secret')).toBe(true)
    expect(verifyBearerToken('Bearer wrong', 'super-secret')).toBe(false)
    expect(verifyBearerToken('Basic super-secret', 'super-secret')).toBe(false)
    expect(verifyBearerToken(null, 'super-secret')).toBe(false)
    expect(verifyBearerToken('Bearer super-secret', undefined)).toBe(false)
    expect(verifyBearerToken('Bearer super-secret', '')).toBe(false)
  })
})
