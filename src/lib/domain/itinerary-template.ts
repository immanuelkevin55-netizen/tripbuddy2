export interface DraftActivity {
  day: number; title: string; start: string; end: string; location: string; travelMinutes: number
  estCost: number; bookingRequired: boolean; notes: string
}
export interface TemplateContext {
  days: number; destination: string; startCity: string; kind: string; headcount: number
  popular: string[] // interests picked by at least ~40% of members
  avoid: string[] // activities to leave out (e.g. few people want them)
  overnightDeparture: boolean
}
/**
 * Offline itinerary draft used when no AI key is configured. It deliberately names no real
 * venues, prices or opening hours: every cost is 0 until the organiser enters an estimate, and
 * the notes say what has to be checked. It keeps days light: at most one outing per half-day.
 */
export function templateItinerary(c: TemplateContext): DraftActivity[] {
  const out: DraftActivity[] = []
  const likes = (re: RegExp) => c.popular.some((p) => re.test(p)) && !c.avoid.some((p) => re.test(p))
  const add = (day: number, start: string, end: string, title: string, o: Partial<DraftActivity> = {}) =>
    out.push({ day, title, start, end, location: o.location ?? c.destination, travelMinutes: o.travelMinutes ?? 0, estCost: 0, bookingRequired: o.bookingRequired ?? false, notes: o.notes ?? '' })
  const evening = likes(/bonfire|campfire/i) ? (likes(/bbq/i) ? 'Bonfire & BBQ night' : 'Bonfire evening') : likes(/music|game/i) ? 'Music and games night' : 'Dinner and free evening'
  for (let d = 1; d <= c.days; d++) {
    const first = d === 1, last = d === c.days
    if (first) {
      if (c.overnightDeparture) add(d, '06:00', '08:00', `Arrive in ${c.destination} and freshen up`, { notes: 'Early check-in is not guaranteed — confirm with the stay.' })
      else add(d, '07:00', '12:00', `Travel from ${c.startCity} to ${c.destination}`, { location: c.startCity, notes: 'Travel time is an estimate; add stops.' })
      add(d, c.overnightDeparture ? '08:30' : '12:30', c.overnightDeparture ? '09:30' : '13:30', c.overnightDeparture ? 'Breakfast' : 'Lunch', { notes: 'Check vegetarian / Jain options with the kitchen.' })
      add(d, '10:00', '13:00', likes(/relax/i) ? 'Settle in and relax at the stay' : 'Easy walk around the area', { notes: 'Kept light after the journey.' })
      if (c.overnightDeparture) add(d, '13:00', '14:00', 'Lunch')
      add(d, '16:00', '18:00', likes(/sightseeing|photo/i) ? 'Light sightseeing — sunset viewpoint' : 'Tea and free time', { travelMinutes: 20, notes: 'Organiser to pick the spot; check timings locally.' })
      add(d, '19:30', '22:30', evening, { bookingRequired: /Bonfire/.test(evening), notes: /Bonfire/.test(evening) ? 'Needs the property’s permission and firewood — confirm when booking.' : '' })
    } else if (!last) {
      add(d, '08:00', '09:00', 'Breakfast')
      if (likes(/trek/i)) add(d, '09:30', '12:30', 'Optional trek (relaxed alternative: stay back)', { travelMinutes: 30, bookingRequired: true, notes: 'Opt-in only. Check trail conditions and whether a guide is required.' })
      else add(d, '09:30', '12:30', likes(/sightseeing/i) ? 'Local sightseeing loop' : likes(/swim|water/i) ? 'Pool / water time' : 'Slow morning at the stay', { travelMinutes: 25, notes: 'Two or three nearby spots at most; confirm opening hours locally.' })
      add(d, '13:00', '14:00', 'Lunch')
      add(d, '14:00', '16:00', 'Rest / free time', { notes: 'Buffer so the day does not overrun.' })
      add(d, '16:30', '18:30', likes(/game/i) ? 'Group games' : likes(/photo/i) ? 'Golden-hour photo walk' : 'Local market or café visit', { travelMinutes: 15 })
      add(d, '19:30', '22:30', evening === 'Bonfire & BBQ night' ? 'Music night with dinner' : evening)
    } else {
      add(d, '08:00', '09:00', 'Breakfast and pack up')
      add(d, '09:30', '11:00', 'Group photo and check-out', { notes: 'Confirm check-out time with the stay.' })
      add(d, '11:30', '18:30', `Return to ${c.startCity}`, { location: c.startCity, notes: 'Lunch stop on the way. Arrival time is an estimate.' })
    }
  }
  return out
}
