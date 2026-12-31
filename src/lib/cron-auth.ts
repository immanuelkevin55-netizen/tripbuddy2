import { timingSafeEqual } from 'node:crypto'

/** Constant-time check for `Authorization: Bearer <secret>`. */
export function verifyBearerToken(authHeader: string | null, secret: string | undefined): boolean {
  if (!secret || !authHeader) return false
  const expected = Buffer.from(`Bearer ${secret}`, 'utf8')
  const actual = Buffer.from(authHeader.trim(), 'utf8')
  if (expected.length !== actual.length) return false
  return timingSafeEqual(expected, actual)
}
