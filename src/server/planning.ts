import type { Q } from '@/lib/db'
import { analysePreferences } from '@/lib/domain/analysis'
import { PREF_OPTIONS, type PrefCategory } from '@/lib/domain/constants'
import { recommendDestinations, scoreDates } from '@/lib/domain/recommend'
import { fmtRange } from '@/lib/time'
import { activeMembers, audit, loadTrip, must, notify, type TripCtx } from './common'

// ---------- Preferences ----------
export interface PrefInput {
  answers: Partial<Record<PrefCategory, string[]>>
  budgetMin?: number | null; budgetMax?: number | null; comfortOverCost?: boolean; prefersEconomy?: boolean
  likes?: string; dislikes?: string; restrictions?: string
}
export async function savePreferences(q: Q, uid: string, tripId: string, i: PrefInput) {
  const ctx = await loadTrip(q, uid, tripId)
  must(!['declined', 'withdrawn'].includes(ctx.me.status), 'You are not part of this trip any more')
  if (i.budgetMin != null && i.budgetMax != null) must(i.budgetMin <= i.budgetMax, 'Minimum budget cannot be above the maximum')
  const [p] = await q<{ id: string }>(
    `insert into member_preferences (trip_id, member_id, budget_min, budget_max, comfort_over_cost, prefers_economy, likes, dislikes, restrictions)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     on conflict (member_id) do update set budget_min = excluded.budget_min, budget_max = excluded.budget_max,
       comfort_over_cost = excluded.comfort_over_cost, prefers_economy = excluded.prefers_economy, likes = excluded.likes,
       dislikes = excluded.dislikes, restrictions = excluded.restrictions, submitted_at = now()
     returning id`,
    [tripId, ctx.me.id, i.budgetMin ?? null, i.budgetMax ?? null, !!i.comfortOverCost, !!i.prefersEconomy, i.likes || null, i.dislikes || null, i.restrictions || null])
  await q(`delete from preference_answers where preference_id = $1`, [p.id])
  for (const cat of Object.keys(PREF_OPTIONS) as PrefCategory[]) {
    for (const opt of new Set(i.answers[cat] ?? [])) {
      if (!(PREF_OPTIONS[cat] as readonly string[]).includes(opt)) continue
      await q(`insert into preference_answers (trip_id, preference_id, category, option) values ($1,$2,$3,$4)`, [tripId, p.id, cat, opt])
    }
  }
}
export async function myPreferences(q: Q, ctx: TripCtx) {
  const [pref] = await q<any>(`select * from member_preferences where member_id = $1`, [ctx.me.id])
  const answers = pref ? await q<{ category: PrefCategory; option: string }>(`select category, option from preference_answers where preference_id = $1`, [pref.id]) : []
  return { pref: pref ?? null, answers }
}
export async function preferenceAnalysis(q: Q, ctx: TripCtx) {
  const counts = await q<any>(`select * from trip_preference_counts($1)`, [ctx.trip.id])
  const budgets = await q<any>(`select * from trip_preference_budgets($1)`, [ctx.trip.id])
  const eligible = activeMembers(ctx.members)
  const submittedIds = new Set(budgets.map((b: any) => b.member_id))
  const analysis = analysePreferences(counts, budgets.length, eligible.length, budgets, ctx.trip.budget_per_person)
  // Individual free-text answers are visible to the organiser only (enforced by RLS).
  const details = ctx.isOrganiser ? await q<any>(
    `select p.member_id, pr.full_name, p.likes, p.dislikes, p.restrictions, p.budget_min, p.budget_max
     from member_preferences p join trip_members m on m.id = p.member_id join profiles pr on pr.id = m.user_id where p.trip_id = $1 order by pr.full_name`, [ctx.trip.id]) : []
  return { analysis, missing: eligible.filter((m) => !submittedIds.has(m.id)), details }
}

// ---------- Date poll ----------
export async function addDateOption(q: Q, uid: string, tripId: string, start: string, end: string, label?: string) {
  must(start && end && end >= start, 'The end date must be on or after the start date')
  const r = await q(`insert into date_options (trip_id, start_date, end_date, label, created_by) values ($1,$2,$3,$4,$5) returning id`, [tripId, start, end, label || null, uid])
  must(r.length, 'Only the organiser can propose dates')
}
export async function removeDateOption(q: Q, uid: string, tripId: string, id: string) {
  const r = await q(`delete from date_options where id = $1 and trip_id = $2 and not is_final returning id`, [id, tripId])
  must(r.length, 'That option is final or does not exist')
}
export async function voteDate(q: Q, uid: string, tripId: string, optionId: string, vote: string, comment?: string) {
  const ctx = await loadTrip(q, uid, tripId)
  await q(`insert into date_votes (trip_id, date_option_id, member_id, vote, comment) values ($1,$2,$3,$4,$5)
           on conflict (date_option_id, member_id) do update set vote = excluded.vote, comment = excluded.comment`,
    [tripId, optionId, ctx.me.id, vote, comment || null])
}

// ---------- Destination poll ----------
export interface DestinationInput { name: string; kind?: string; description?: string; distanceKm?: number | null; travelHours?: number | null; estCost?: number | null; seasonNote?: string; tags?: string[] }
export async function addDestination(q: Q, uid: string, tripId: string, i: DestinationInput) {
  const ctx = await loadTrip(q, uid, tripId)
  must(i.name?.trim(), 'Name the destination')
  await q(`insert into destination_options (trip_id, name, kind, description, distance_km, travel_hours, est_cost_per_person, season_note, tags, suggested_by)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9::text[],$10)`,
    [tripId, i.name.trim(), i.kind || 'other', i.description || null, i.distanceKm ?? null, i.travelHours ?? null, i.estCost ?? null, i.seasonNote || null, i.tags ?? [], ctx.me.id])
  if (!ctx.isOrganiser) await notify(q, tripId, [ctx.trip.organiser_id], 'poll', 'New destination suggested', `${ctx.me.full_name} suggested ${i.name.trim()}.`)
}
export async function updateDestination(q: Q, uid: string, tripId: string, id: string, i: DestinationInput) {
  const r = await q(`update destination_options set name = $3, kind = $4, description = $5, distance_km = $6, travel_hours = $7, est_cost_per_person = $8, season_note = $9, tags = $10::text[]
     where id = $1 and trip_id = $2 returning id`, [id, tripId, i.name.trim(), i.kind || 'other', i.description || null, i.distanceKm ?? null, i.travelHours ?? null, i.estCost ?? null, i.seasonNote || null, i.tags ?? []])
  must(r.length, 'Only the organiser can edit destination details')
}
export async function rankDestinations(q: Q, uid: string, tripId: string, ranks: { optionId: string; rank: number; comment?: string }[]) {
  const ctx = await loadTrip(q, uid, tripId)
  const used = ranks.filter((r) => r.rank > 0)
  must(new Set(used.map((r) => r.rank)).size === used.length, 'Give each destination a different rank')
  await q(`delete from destination_votes where trip_id = $1 and member_id = $2`, [tripId, ctx.me.id])
  for (const r of used) {
    await q(`insert into destination_votes (trip_id, destination_option_id, member_id, rank, comment) values ($1,$2,$3,$4,$5)`, [tripId, r.optionId, ctx.me.id, r.rank, r.comment || null])
  }
}

export async function decisionData(q: Q, ctx: TripCtx) {
  const tripId = ctx.trip.id
  const dateOptions = await q<any>(`select * from date_options where trip_id = $1 order by start_date`, [tripId])
  const dateVotes = await q<any>(`select v.*, p.full_name from date_votes v join trip_members m on m.id = v.member_id join profiles p on p.id = m.user_id where v.trip_id = $1`, [tripId])
  const destOptions = await q<any>(`select * from destination_options where trip_id = $1 order by created_at`, [tripId])
  const destVotes = await q<any>(`select v.*, p.full_name from destination_votes v join trip_members m on m.id = v.member_id join profiles p on p.id = m.user_id where v.trip_id = $1`, [tripId])
  const eligible = activeMembers(ctx.members)
  const dateScores = scoreDates(dateOptions.map((o: any) => ({ id: o.id, label: o.label || fmtRange(o.start_date, o.end_date), votes: dateVotes.filter((v: any) => v.date_option_id === o.id) })), eligible.length)
  const { analysis } = await preferenceAnalysis(q, ctx)
  const voters = new Set(destVotes.map((v: any) => v.member_id)).size
  const report = recommendDestinations(destOptions.map((o: any) => ({ ...o, ranks: destVotes.filter((v: any) => v.destination_option_id === o.id).map((v: any) => v.rank) })),
    analysis.stats, voters, ctx.trip.budget_per_person, analysis.budget.lowestMax)
  return { dateOptions, dateVotes, destOptions, destVotes, dateScores, report, eligible, analysis }
}
export { audit }
