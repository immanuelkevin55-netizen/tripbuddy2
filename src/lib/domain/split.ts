export type SplitMethod = 'equal' | 'selected' | 'custom' | 'percentage' | 'personal'
export interface SplitInput { memberId: string; value?: number }
export interface Share { memberId: string; share: number }

/**
 * Turns an amount (paise) into exact per-member shares that always add up to the amount.
 * - equal / selected: even split; leftover paise go one each to the first members listed.
 * - custom: `value` is each member's amount in paise and must total the amount.
 * - percentage: `value` is a percentage (decimals allowed) and must total 100; largest-remainder rounding.
 * - personal: no shares at all — personal spending never enters the group ledger.
 */
export function computeShares(amount: number, method: SplitMethod, participants: SplitInput[]): Share[] {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error('Amount must be a positive number')
  if (method === 'personal') return []
  const ids = new Set(participants.map((p) => p.memberId))
  if (participants.length === 0) throw new Error('Choose at least one member to share this expense')
  if (ids.size !== participants.length) throw new Error('A member is listed twice in the split')

  if (method === 'equal' || method === 'selected') {
    const base = Math.floor(amount / participants.length)
    let left = amount - base * participants.length
    return participants.map((p) => ({ memberId: p.memberId, share: base + (left-- > 0 ? 1 : 0) }))
  }
  if (method === 'custom') {
    const shares = participants.map((p) => ({ memberId: p.memberId, share: Math.round(p.value ?? 0) }))
    if (shares.some((s) => s.share < 0)) throw new Error('Shares cannot be negative')
    const total = shares.reduce((a, s) => a + s.share, 0)
    if (total !== amount) throw new Error(`Custom shares add up to ${(total / 100).toFixed(2)} but the expense is ${(amount / 100).toFixed(2)}`)
    return shares.filter((s) => s.share > 0)
  }
  // percentage
  const pct = participants.map((p) => p.value ?? 0)
  if (pct.some((v) => v < 0)) throw new Error('Percentages cannot be negative')
  const pctTotal = pct.reduce((a, b) => a + b, 0)
  if (Math.abs(pctTotal - 100) > 0.001) throw new Error(`Percentages add up to ${pctTotal}, not 100`)
  const exact = pct.map((v) => (amount * v) / 100)
  const floors = exact.map(Math.floor)
  let left = amount - floors.reduce((a, b) => a + b, 0)
  const order = exact.map((v, i) => ({ i, frac: v - Math.floor(v) })).sort((a, b) => b.frac - a.frac || a.i - b.i)
  for (const o of order) { if (left <= 0) break; floors[o.i]++; left-- }
  return participants.map((p, i) => ({ memberId: p.memberId, share: floors[i] })).filter((s) => s.share > 0)
}
