import type { InterestStat } from './analysis'

export interface DestinationInput {
  id: string; name: string; kind: string; tags: string[]
  distance_km: number | null; travel_hours: number | null; est_cost_per_person: number | null
  ranks: number[] // every member's rank for this option (1 = first choice)
}
export interface DestinationScore {
  id: string; name: string; total: number
  parts: { votes: number; budget: number; convenience: number; interests: number }
  reasons: string[]; tradeoffs: string[]
}
export interface DestinationReport {
  scores: DestinationScore[]
  bestOverall?: DestinationScore; mostEconomical?: DestinationScore; bestForInterests?: DestinationScore; mostConvenient?: DestinationScore
  method: string
}
const KIND_INTEREST: Record<string, string[]> = {
  hill: ['Hill station', 'Nature', 'Relaxation', 'Bonfire', 'Campfire'], beach: ['Beach', 'Swimming', 'Water sports', 'Relaxation'],
  adventure: ['Adventure', 'Trekking', 'Nature'], city: ['Sightseeing', 'Shopping', 'Nightlife', 'Food exploration', 'Cultural experiences'],
  nature: ['Nature', 'Photography', 'Relaxation'], other: [],
}
/**
 * Transparent weighted score, each part 0–100:
 * votes 35% (Borda count of member rankings), interests 30% (overlap between the option's tags and
 * what members asked for), budget 20% (estimate vs target), convenience 15% (travel time).
 * Costs and travel times are the organiser's estimates — nothing here is live data.
 */
export function recommendDestinations(options: DestinationInput[], interests: InterestStat[], voters: number, targetPerPerson: number, lowestMaxBudget: number | null): DestinationReport {
  const n = options.length
  const ceiling = lowestMaxBudget && lowestMaxBudget < targetPerPerson ? lowestMaxBudget : targetPerPerson
  const scores = options.map((o): DestinationScore => {
    const borda = o.ranks.reduce((a, r) => a + Math.max(n - r + 1, 0), 0)
    const votes = voters && n ? Math.round((borda / (voters * n)) * 100) : 0
    const wanted = new Set([...(KIND_INTEREST[o.kind] ?? []), ...o.tags])
    const matched = interests.filter((s) => wanted.has(s.option))
    const interestsScore = matched.length ? Math.min(100, Math.round(matched.reduce((a, s) => a + s.pct, 0) / Math.max(Math.min(matched.length, 4), 1))) : 0
    let budget = 50
    if (o.est_cost_per_person != null && ceiling > 0) {
      const ratio = o.est_cost_per_person / ceiling
      budget = ratio <= 0.8 ? 100 : ratio <= 1 ? Math.round(100 - (ratio - 0.8) * 150) : Math.max(0, Math.round(70 - (ratio - 1) * 300))
    }
    const convenience = o.travel_hours == null ? 50 : Math.max(0, Math.min(100, Math.round(100 - (o.travel_hours - 3) * 10)))
    const total = Math.round(votes * 0.35 + interestsScore * 0.3 + budget * 0.2 + convenience * 0.15)
    const reasons: string[] = [], tradeoffs: string[] = []
    const firsts = o.ranks.filter((r) => r === 1).length
    if (firsts) reasons.push(`${firsts} first-choice vote${firsts > 1 ? 's' : ''} from ${o.ranks.length} ranking${o.ranks.length > 1 ? 's' : ''}`)
    if (matched.length) reasons.push(`Matches group interests: ${matched.slice(0, 3).map((m) => `${m.option} (${m.pct}%)`).join(', ')}`)
    if (o.est_cost_per_person != null) {
      const diff = o.est_cost_per_person - ceiling
      if (diff <= 0) reasons.push(`Estimated cost is within budget by ₹${Math.round(-diff / 100).toLocaleString('en-IN')} per person`)
      else tradeoffs.push(`Estimated ₹${Math.round(diff / 100).toLocaleString('en-IN')} per person over the ${ceiling < targetPerPerson ? 'lowest stated maximum budget' : 'target budget'}`)
    } else tradeoffs.push('No cost estimate entered yet')
    if (o.travel_hours != null) (o.travel_hours <= 6 ? reasons : tradeoffs).push(`About ${o.travel_hours} h travel${o.distance_km ? ` (${o.distance_km} km)` : ''} — organiser estimate`)
    if (!o.ranks.length) tradeoffs.push('No member has ranked this option yet')
    return { id: o.id, name: o.name, total, parts: { votes, budget, convenience, interests: interestsScore }, reasons, tradeoffs }
  }).sort((a, b) => b.total - a.total)
  const by = (k: keyof DestinationScore['parts']) => [...scores].sort((a, b) => b.parts[k] - a.parts[k])[0]
  return {
    scores, bestOverall: scores[0], mostEconomical: by('budget'), bestForInterests: by('interests'), mostConvenient: by('convenience'),
    method: 'Score = 35% member rankings + 30% interest match + 20% budget fit + 15% travel convenience. Based on member votes and the organiser’s estimates; weather, prices and availability are not checked live.',
  }
}

export interface DateOptionInput { id: string; label: string; votes: { vote: string }[] }
export function scoreDates(options: DateOptionInput[], eligible: number) {
  return options.map((o) => {
    const c = { available: 0, flexible: 0, prefer_other: 0, unavailable: 0 }
    for (const v of o.votes) if (v.vote in c) c[v.vote as keyof typeof c]++
    const can = c.available + c.flexible
    return { id: o.id, label: o.label, ...c, can, noVote: Math.max(eligible - o.votes.length, 0), score: eligible ? Math.round(((c.available + c.flexible * 0.8 + c.prefer_other * 0.3) / eligible) * 100) : 0 }
  }).sort((a, b) => b.score - a.score)
}
