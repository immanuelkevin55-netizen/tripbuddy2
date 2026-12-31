/**
 * Settlement maths.
 *
 * Model: verified advances go into a pool held by one member (the organiser). Group expenses are
 * either paid from that pool or out of someone's pocket. Personal expenses are ignored entirely.
 *
 *   net(member) = advances paid − refunds received − amount forfeited on withdrawal + share of others' forfeits
 *                 + group expenses paid out of pocket − share of group expenses
 *   net(pool holder) additionally = − (advances collected − refunds paid) + expenses paid from the pool
 *
 * Positive net = the group owes this member. Negative = this member owes. The nets always sum to zero.
 */
export interface LedgerMember { id: string; name: string }
export interface LedgerExpense {
  paidBy: string; fromPool: boolean; kind: 'group' | 'personal'; amount: number; voided?: boolean
  shares: { memberId: string; share: number }[]
}
export interface LedgerInput {
  members: LedgerMember[]
  poolHolderId: string
  expenses: LedgerExpense[]
  payments: { memberId: string; amount: number }[] // verified only
  refunds: { memberId: string; amount: number }[] // paid only
  /** Advance money kept under the cancellation policy; it is shared equally among `beneficiaries`. */
  forfeits?: { memberId: string; amount: number }[]
  beneficiaries?: string[]
}
export interface Balance {
  memberId: string; name: string
  advancePaid: number; refunded: number; forfeited: number; forfeitCredit: number; paidOutOfPocket: number; share: number; personal: number
  poolAdjustment: number; net: number
}
export interface Transfer { from: string; to: string; amount: number }

export function computeBalances(input: LedgerInput): Balance[] {
  const b = new Map<string, Balance>()
  for (const m of input.members) {
    b.set(m.id, { memberId: m.id, name: m.name, advancePaid: 0, refunded: 0, forfeited: 0, forfeitCredit: 0, paidOutOfPocket: 0, share: 0, personal: 0, poolAdjustment: 0, net: 0 })
  }
  const get = (id: string) => {
    const x = b.get(id)
    if (!x) throw new Error(`Ledger references a member that is not part of the trip: ${id}`)
    return x
  }
  let poolIn = 0, poolOut = 0
  for (const p of input.payments) { get(p.memberId).advancePaid += p.amount; poolIn += p.amount }
  for (const r of input.refunds) { get(r.memberId).refunded += r.amount; poolIn -= r.amount }
  for (const e of input.expenses) {
    if (e.voided) continue
    if (e.kind === 'personal') { get(e.paidBy).personal += e.amount; continue }
    const total = e.shares.reduce((a, s) => a + s.share, 0)
    if (total !== e.amount) throw new Error('A group expense is not fully split; fix it before settling')
    for (const s of e.shares) get(s.memberId).share += s.share
    if (e.fromPool) poolOut += e.amount
    else get(e.paidBy).paidOutOfPocket += e.amount
  }
  for (const f of input.forfeits ?? []) {
    const to = (input.beneficiaries ?? []).filter((id) => id !== f.memberId)
    if (!to.length || f.amount <= 0) continue
    get(f.memberId).forfeited += f.amount
    const base = Math.floor(f.amount / to.length)
    let left = f.amount - base * to.length
    for (const id of to) get(id).forfeitCredit += base + (left-- > 0 ? 1 : 0)
  }
  get(input.poolHolderId).poolAdjustment = poolOut - poolIn
  let sum = 0
  for (const x of b.values()) {
    x.net = x.advancePaid - x.refunded - x.forfeited + x.forfeitCredit + x.paidOutOfPocket - x.share + x.poolAdjustment
    sum += x.net
  }
  if (sum !== 0) throw new Error('Ledger does not balance') // cannot happen if shares are exact
  return [...b.values()]
}

function settleGroup(items: { id: string; net: number }[]): Transfer[] {
  const debtors = items.filter((i) => i.net < 0).map((i) => ({ id: i.id, amt: -i.net })).sort((a, b) => b.amt - a.amt)
  const creditors = items.filter((i) => i.net > 0).map((i) => ({ id: i.id, amt: i.net })).sort((a, b) => b.amt - a.amt)
  const out: Transfer[] = []
  let d = 0, c = 0
  while (d < debtors.length && c < creditors.length) {
    const pay = Math.min(debtors[d].amt, creditors[c].amt)
    out.push({ from: debtors[d].id, to: creditors[c].id, amount: pay })
    debtors[d].amt -= pay; creditors[c].amt -= pay
    if (debtors[d].amt === 0) d++
    if (creditors[c].amt === 0) c++
  }
  return out
}

/**
 * Smallest possible number of transfers that clears every balance.
 * A set of k people whose balances sum to zero needs at most k−1 transfers, so the minimum is
 * n − (largest number of zero-sum groups the people can be partitioned into). That partition is
 * found exactly with a bitmask DP for up to 18 non-zero balances; larger groups fall back to the
 * greedy largest-debtor/largest-creditor match (still at most n−1 transfers).
 */
export function minimiseTransfers(balances: { memberId: string; net: number }[]): Transfer[] {
  const items = balances.filter((b) => b.net !== 0).map((b) => ({ id: b.memberId, net: b.net }))
  if (items.reduce((a, i) => a + i.net, 0) !== 0) throw new Error('Balances must sum to zero')
  const n = items.length
  if (n === 0) return []
  if (n > 18) return settleGroup(items)
  const size = 1 << n
  const sum = new Float64Array(size)
  const best = new Int8Array(size)
  const prev = new Int32Array(size)
  for (let mask = 1; mask < size; mask++) {
    const low = mask & -mask
    const i = 31 - Math.clz32(low)
    sum[mask] = sum[mask ^ low] + items[i].net
    let bestVal = -1, bestPrev = 0
    for (let j = 0; j < n; j++) {
      if (!(mask & (1 << j))) continue
      const p = mask ^ (1 << j)
      if (best[p] > bestVal) { bestVal = best[p]; bestPrev = p }
    }
    best[mask] = bestVal + (sum[mask] === 0 ? 1 : 0)
    prev[mask] = bestPrev
  }
  const transfers: Transfer[] = []
  let mask = size - 1, upper = size - 1 // upper = most recent zero-sum mask on the chain
  while (mask !== 0) {
    const p = prev[mask]
    if (p === 0 || sum[p] === 0) {
      const groupMask = upper ^ p
      const group = items.filter((_, i) => groupMask & (1 << i))
      transfers.push(...settleGroup(group))
      upper = p
    }
    mask = p
  }
  return transfers
}

/** Applies transfers to balances; used by tests and by the settlement screen to prove correctness. */
export function applyTransfers(balances: { memberId: string; net: number }[], transfers: Transfer[]) {
  const m = new Map(balances.map((b) => [b.memberId, b.net]))
  for (const t of transfers) {
    m.set(t.from, (m.get(t.from) ?? 0) + t.amount)
    m.set(t.to, (m.get(t.to) ?? 0) - t.amount)
  }
  return m
}
