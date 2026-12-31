/** Money is always an integer number of paise. Never floats past the input boundary. */
export function toMinor(input: string | number | null | undefined): number {
  if (input === null || input === undefined || input === '') return 0
  const n = typeof input === 'number' ? input : Number(String(input).replace(/[₹,\s]/g, ''))
  if (!Number.isFinite(n)) throw new Error('Enter a valid amount')
  return Math.round(n * 100)
}
export function inr(minor: number | null | undefined, opts: { paise?: boolean } = {}): string {
  const v = (minor ?? 0) / 100
  const frac = opts.paise ?? !Number.isInteger(v)
  return '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: frac ? 2 : 0, maximumFractionDigits: frac ? 2 : 0 })
}
export const rupees = (minor: number | null | undefined) => (minor ?? 0) / 100
