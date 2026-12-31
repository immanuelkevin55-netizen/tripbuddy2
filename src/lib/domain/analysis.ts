import { PREF_OPTIONS, type PrefCategory } from './constants'

export interface PrefCount { category: string; option: string; votes: number }
export interface InterestStat { category: PrefCategory; option: string; votes: number; pct: number }
export interface PreferenceAnalysis {
  submitted: number; eligible: number
  stats: InterestStat[]
  top: InterestStat[]
  byCategory: Record<PrefCategory, InterestStat[]>
  conflicts: { a: string; b: string; aPct: number; bPct: number; note: string }[]
  budget: { buckets: { label: string; count: number }[]; medianMax: number | null; lowestMax: number | null; belowTarget: number }
  protectedNeeds: number
  explanation: string[]
}
const OPPOSED: [string, string, string][] = [
  ['Relaxation', 'Adventure', 'Keep adventure optional and leave free time at the stay.'],
  ['Relaxation', 'Trekking', 'Offer the trek as an opt-in morning activity with a relaxed alternative.'],
  ['Nightlife', 'Relaxation', 'Plan evenings at the stay (bonfire, music) rather than going out late.'],
  ['Dormitory', 'Individual rooms', 'Look for a stay that mixes private rooms with a dormitory.'],
  ['Shared rooms', 'Individual rooms', 'Price both room types so members can choose.'],
  ['Hill station', 'Beach', 'Put both kinds of destination on the destination poll.'],
  ['Vegetarian', 'BBQ', 'Make sure the BBQ has a separate vegetarian grill and menu.'],
]

export function analysePreferences(counts: PrefCount[], submitted: number, eligible: number,
  budgets: { budget_min: number | null; budget_max: number | null; has_restrictions: boolean }[], targetPerPerson: number): PreferenceAnalysis {
  const pct = (v: number) => (submitted ? Math.round((v / submitted) * 100) : 0)
  const byCategory = {} as Record<PrefCategory, InterestStat[]>
  const stats: InterestStat[] = []
  for (const cat of Object.keys(PREF_OPTIONS) as PrefCategory[]) {
    byCategory[cat] = PREF_OPTIONS[cat].map((option) => {
      const votes = counts.find((c) => c.category === cat && c.option === option)?.votes ?? 0
      return { category: cat, option, votes, pct: pct(votes) }
    }).sort((a, b) => b.votes - a.votes)
    stats.push(...byCategory[cat])
  }
  const top = stats.filter((s) => s.category !== 'food' && s.votes > 0).sort((a, b) => b.votes - a.votes).slice(0, 6)
  const find = (o: string) => stats.find((s) => s.option === o)
  const conflicts = OPPOSED.flatMap(([a, b, note]) => {
    const sa = find(a), sb = find(b)
    return sa && sb && sa.pct >= 20 && sb.pct >= 20 ? [{ a, b, aPct: sa.pct, bPct: sb.pct, note }] : []
  })
  const maxes = budgets.map((b) => b.budget_max).filter((v): v is number => v != null).sort((a, b) => a - b)
  const edges = [0, 600000, 800000, 1000000, 1200000]
  const buckets = edges.map((lo, i) => {
    const hi = edges[i + 1]
    const label = hi ? (lo ? `₹${lo / 100000}k–${hi / 100000}k` : `Under ₹${hi / 100000}k`) : `₹${lo / 100000}k+`
    return { label, count: maxes.filter((m) => m >= lo && (hi === undefined || m < hi)).length }
  })
  const belowTarget = maxes.filter((m) => m < targetPerPerson).length
  const protectedNeeds = budgets.filter((b) => b.has_restrictions).length
  const explanation: string[] = []
  if (submitted === 0) explanation.push('No preferences submitted yet, so there is nothing to analyse.')
  else {
    explanation.push(`Based on ${submitted} of ${eligible} members. Percentages are the share of members who picked each option.`)
    if (top[0]) explanation.push(`Strongest shared interest: ${top[0].option} (${top[0].pct}%).`)
    if (belowTarget) explanation.push(`${belowTarget} member${belowTarget > 1 ? 's have' : ' has'} a maximum budget below the trip target — treat the target as a ceiling, not a midpoint.`)
    if (protectedNeeds) explanation.push(`${protectedNeeds} member${protectedNeeds > 1 ? 's have' : ' has'} listed accessibility, dietary or safety requirements. These are constraints, not votes: the plan must work for them even where the majority prefers otherwise.`)
    const minority = stats.filter((s) => s.category === 'food' && s.votes > 0 && s.pct < 50)
    if (minority.length) explanation.push(`Food: ${minority.map((s) => `${s.option} (${s.votes})`).join(', ')} must be catered for at every group meal.`)
  }
  return {
    submitted, eligible, stats, top, byCategory, conflicts, protectedNeeds, explanation,
    budget: { buckets, medianMax: maxes.length ? maxes[Math.floor((maxes.length - 1) / 2)] : null, lowestMax: maxes[0] ?? null, belowTarget },
  }
}
