import { describe, expect, it } from 'vitest'
import { computeShares } from '@/lib/domain/split'
import { applyTransfers, computeBalances, minimiseTransfers } from '@/lib/domain/settlement'
import { memberLedgers, summariseBudget } from '@/lib/domain/budget'
import { toMinor, inr } from '@/lib/domain/money'
import { analysePreferences } from '@/lib/domain/analysis'
import { recommendDestinations } from '@/lib/domain/recommend'

const ids = (n: number) => Array.from({ length: n }, (_, i) => ({ memberId: `m${i}` }))
const total = (s: { share: number }[]) => s.reduce((a, x) => a + x.share, 0)

describe('money', () => {
  it('parses rupee input to paise without float drift', () => {
    expect(toMinor('1,234.56')).toBe(123456)
    expect(toMinor('₹ 0.1') + toMinor('0.2')).toBe(30)
    expect(inr(13500000)).toBe('₹1,35,000')
    expect(() => toMinor('abc')).toThrow()
  })
})

describe('splits', () => {
  it('equal split always sums to the amount, spreading leftover paise', () => {
    const s = computeShares(100000, 'equal', ids(3))
    expect(s.map((x) => x.share)).toEqual([33334, 33333, 33333])
    for (const n of [1, 2, 7, 13, 15]) expect(total(computeShares(999999, 'equal', ids(n)))).toBe(999999)
  })
  it('custom split must match the amount exactly', () => {
    expect(() => computeShares(126000, 'custom', [{ memberId: 'a', value: 40000 }, { memberId: 'b', value: 43000 }])).toThrow(/add up/)
    expect(total(computeShares(126000, 'custom', [{ memberId: 'a', value: 40000 }, { memberId: 'b', value: 43000 }, { memberId: 'c', value: 43000 }]))).toBe(126000)
  })
  it('percentage split uses largest remainder and needs 100%', () => {
    const s = computeShares(10000, 'percentage', [{ memberId: 'a', value: 33.33 }, { memberId: 'b', value: 33.33 }, { memberId: 'c', value: 33.34 }])
    expect(total(s)).toBe(10000)
    expect(() => computeShares(10000, 'percentage', [{ memberId: 'a', value: 60 }, { memberId: 'b', value: 30 }])).toThrow(/100/)
  })
  it('personal expenses produce no shares; duplicates and empties are rejected', () => {
    expect(computeShares(5000, 'personal', [])).toEqual([])
    expect(() => computeShares(5000, 'selected', [])).toThrow()
    expect(() => computeShares(5000, 'selected', [{ memberId: 'a' }, { memberId: 'a' }])).toThrow(/twice/)
  })
})

describe('settlement', () => {
  const members = ['A', 'B', 'C', 'O'].map((id) => ({ id, name: id }))
  it('example from the brief: dinner 3000 by A, fuel 1500 by B, personal 800 by C', () => {
    const three = members.slice(0, 3).map((m) => ({ memberId: m.id }))
    const b = computeBalances({ members, poolHolderId: 'O', payments: [], refunds: [], expenses: [
      { paidBy: 'A', fromPool: false, kind: 'group', amount: 300000, shares: computeShares(300000, 'selected', three) },
      { paidBy: 'B', fromPool: false, kind: 'group', amount: 150000, shares: computeShares(150000, 'selected', three) },
      { paidBy: 'C', fromPool: false, kind: 'personal', amount: 80000, shares: [] },
    ] })
    const net = Object.fromEntries(b.map((x) => [x.memberId, x.net]))
    expect(net).toEqual({ A: 150000, B: 0, C: -150000, O: 0 }) // personal 800 ignored
    expect(minimiseTransfers(b)).toEqual([{ from: 'C', to: 'A', amount: 150000 }])
  })
  it('advances sit with the pool holder and unspent money flows back', () => {
    const all = members.map((m) => ({ memberId: m.id }))
    const b = computeBalances({ members, poolHolderId: 'O', refunds: [],
      payments: members.map((m) => ({ memberId: m.id, amount: 100000 })), // 4 x 1000 collected
      expenses: [{ paidBy: 'O', fromPool: true, kind: 'group', amount: 240000, shares: computeShares(240000, 'equal', all) }] })
    // each paid 1000, share 600 => +400 each; organiser holds the 1600 left over => owes 1200 net to the others
    expect(Object.fromEntries(b.map((x) => [x.memberId, x.net]))).toEqual({ A: 40000, B: 40000, C: 40000, O: -120000 })
    expect(b.reduce((a, x) => a + x.net, 0)).toBe(0)
  })
  it('withdrawn member: refund pending is owed to them; retained amount is shared by the group', () => {
    const b = computeBalances({ members, poolHolderId: 'O', expenses: [], refunds: [],
      payments: [{ memberId: 'A', amount: 300000 }], forfeits: [{ memberId: 'A', amount: 100000 }], beneficiaries: ['B', 'C', 'O'] })
    const net = Object.fromEntries(b.map((x) => [x.memberId, x.net]))
    expect(net.A).toBe(200000) // still owed the 2000 refund
    expect(net.B + net.C).toBe(66667) // their part of the retained 1000
    expect(b.reduce((a, x) => a + x.net, 0)).toBe(0)
  })
  it('rejects a group expense that is not fully split', () => {
    expect(() => computeBalances({ members, poolHolderId: 'O', payments: [], refunds: [], expenses: [{ paidBy: 'A', fromPool: false, kind: 'group', amount: 1000, shares: [{ memberId: 'B', share: 400 }] }] })).toThrow()
  })
  it('finds the true minimum number of transfers, not just n-1', () => {
    // two independent zero-sum pairs + one triple: optimal is 1 + 1 + 2 = 4, greedy over the whole set could use more
    const bal = [['a', 500], ['b', -500], ['c', 700], ['d', -700], ['e', 300], ['f', 200], ['g', -500]].map(([memberId, net]) => ({ memberId: memberId as string, net: net as number }))
    const t = minimiseTransfers(bal)
    expect(t.length).toBe(4)
    for (const v of applyTransfers(bal, t).values()) expect(v).toBe(0)
  })
  it('random ledgers always clear exactly with at most n-1 transfers', () => {
    let seed = 42
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
    for (let round = 0; round < 200; round++) {
      const n = 2 + Math.floor(rnd() * 14)
      const nets = Array.from({ length: n - 1 }, () => Math.round((rnd() - 0.5) * 2000000))
      nets.push(-nets.reduce((a, b) => a + b, 0))
      const bal = nets.map((net, i) => ({ memberId: `m${i}`, net }))
      const t = minimiseTransfers(bal)
      expect(t.length).toBeLessThanOrEqual(Math.max(bal.filter((b) => b.net !== 0).length - 1, 0))
      expect(t.every((x) => x.amount > 0 && x.from !== x.to)).toBe(true)
      for (const v of applyTransfers(bal, t).values()) expect(v).toBe(0)
    }
  })
})

describe('budget', () => {
  const item = (estimated: number, quoted: number | null = null, actual: number | null = null, is_group = true) => ({ id: 'x', category: 'c', description: 'd', estimated, quoted, actual, amount_stage: 'estimated', is_group })
  it('sample trip: 15 people at 9000 with 3% contingency stays inside 1,35,000', () => {
    const s = summariseBudget([item(3600000, 3800000), item(500000), item(250000), item(4200000, 4500000), item(2700000, 2400000), item(600000), item(200000), item(450000), item(300000)], 15, 900000, 3)
    expect(s.currentTotal).toBe(13000000)
    expect(s.totalWithContingency).toBe(13390000)
    expect(s.perPerson).toBe(892700) // rounded up to the rupee
    expect(s.overBudget).toBe(false)
  })
  it('flags an overrun and ignores personal lines', () => {
    const s = summariseBudget([item(1000000, null, 1500000), item(999900, null, null, false)], 1, 1200000, 0)
    expect(s.currentTotal).toBe(1500000)
    expect(s.overBudget).toBe(true)
    expect(s.variance).toBe(300000)
  })
  it('payment status: only verified money counts', () => {
    const contributions = [{ member_id: 'a', amount_due: 300000, due_date: '2027-01-20', cancelled_at: null }, { member_id: 'a', amount_due: 600000, due_date: '2027-02-05', cancelled_at: null },
      { member_id: 'b', amount_due: 300000, due_date: '2027-01-20', cancelled_at: null }, { member_id: 'c', amount_due: 300000, due_date: '2027-03-01', cancelled_at: null }]
    const payments = [{ member_id: 'a', amount: 300000, status: 'verified' }, { member_id: 'a', amount: 600000, status: 'submitted' }, { member_id: 'b', amount: 300000, status: 'rejected' }]
    const [a, b, c] = memberLedgers(['a', 'b', 'c'], contributions, payments, [], '2027-02-10')
    expect(a).toMatchObject({ paid: 300000, awaitingVerification: 600000, outstanding: 600000, status: 'overdue' })
    expect(b.status).toBe('overdue')
    expect(c.status).toBe('not_due')
    expect(memberLedgers(['a'], contributions, payments, [], '2027-01-25')[0].status).toBe('partially_paid')
  })
})

describe('analysis and recommendation', () => {
  it('turns counts into percentages and never treats protected needs as votes', () => {
    const a = analysePreferences([{ category: 'travel', option: 'Hill station', votes: 12 }, { category: 'travel', option: 'Adventure', votes: 6 }, { category: 'travel', option: 'Relaxation', votes: 11 }], 15, 16,
      [{ budget_min: 600000, budget_max: 800000, has_restrictions: true }, { budget_min: 600000, budget_max: 1000000, has_restrictions: false }], 900000)
    expect(a.stats.find((s) => s.option === 'Hill station')!.pct).toBe(80)
    expect(a.conflicts.some((c) => c.a === 'Relaxation' && c.b === 'Adventure')).toBe(true)
    expect(a.budget.belowTarget).toBe(1)
    expect(a.protectedNeeds).toBe(1)
    expect(a.explanation.join(' ')).toMatch(/constraints, not votes/)
  })
  it('explains destination scores', () => {
    const r = recommendDestinations([
      { id: '1', name: 'Near hill', kind: 'hill', tags: ['Bonfire'], distance_km: 300, travel_hours: 6, est_cost_per_person: 850000, ranks: [1, 1, 2] },
      { id: '2', name: 'Far hill', kind: 'hill', tags: [], distance_km: 600, travel_hours: 11, est_cost_per_person: 1200000, ranks: [2, 2, 1] }],
      [{ category: 'travel', option: 'Hill station', votes: 3, pct: 100 }], 3, 900000, null)
    expect(r.bestOverall!.name).toBe('Near hill')
    expect(r.scores[1].tradeoffs.join(' ')).toMatch(/over the target budget/)
  })
})
