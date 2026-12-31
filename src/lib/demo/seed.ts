import type { Q } from '@/lib/db'
import { BUDGET_CATEGORIES, PREF_OPTIONS, STAGES, type PrefCategory } from '@/lib/domain/constants'
import { computeShares } from '@/lib/domain/split'
import { generatePackingList } from '@/lib/domain/packing'
import { putObject } from '@/lib/integrations/storage'

/**
 * SAMPLE DATA. Everything here is fictional: the people, suppliers, booking references, payments
 * and "photos" (generated placeholder images). Nothing has been booked or paid anywhere.
 * The trip is flagged is_sample and the UI shows a "Sample data" banner on every page.
 */
const R = (rupees: number) => rupees * 100
const ist = (d: string, t = '12:00') => new Date(`${d}T${t}:00+05:30`)

export async function seedSampleTrip(q: Q) {
  const ins = async (table: string, row: Record<string, unknown>): Promise<string> => {
    const keys = Object.keys(row)
    const vals = keys.map((k) => { const v = row[k]; return v !== null && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v) ? JSON.stringify(v) : v })
    const [r] = await q<{ id: string }>(`insert into ${table} (${keys.join(',')}) values (${keys.map((_, i) => `$${i + 1}`).join(',')}) returning *`, vals)
    return r?.id
  }
  const people: [string, string, string][] = [
    ['Arun Kumar', '#2f6b4f', 'confirmed'], ['Karthik Selvam', '#8a6d4f', 'confirmed'], ['Vijay Mohan', '#4f6d8a', 'confirmed'],
    ['Rahul Menon', '#8a4f5e', 'confirmed'], ['Priya Nair', '#6a5b8a', 'confirmed'], ['Deepak Suresh', '#4f8a7e', 'confirmed'],
    ['Sneha Iyer', '#a0713a', 'confirmed'], ['Manoj Pillai', '#5b7a6a', 'confirmed'], ['Divya Krishnan', '#7a5b6a', 'confirmed'],
    ['Sanjay Babu', '#5b6a7a', 'confirmed'], ['Lakshmi Narayanan', '#7a6a5b', 'confirmed'], ['Naveen Prasad', '#3f6f8f', 'confirmed'],
    ['Anitha Rajan', '#8f5f3f', 'confirmed'], ['Gokul Ram', '#5f8f3f', 'confirmed'], ['Meera Shankar', '#8f3f6f', 'confirmed'],
    ['Harish Venkat', '#6f6f6f', 'tentative'], ['Nisha Thomas', '#7f5f8f', 'declined'], ['Ashwin Paul', '#5f7f8f', 'withdrawn'],
  ]
  const U: Record<string, string> = {}, M: Record<string, string> = {}
  for (const [name, color] of people) {
    const first = name.split(' ')[0]
    const [u] = await q<{ id: string }>(`insert into auth.users (email, raw_user_meta_data) values ($1,$2::jsonb) returning id`,
      [`${first.toLowerCase()}@example.com`, JSON.stringify({ full_name: name, avatar_color: color })])
    U[first] = u.id
    await q(`update profiles set phone = $2 where id = $1`, [u.id, `+91 90000 0${String(Object.keys(U).length).padStart(4, '0')}`])
  }
  const trip = await ins('trips', {
    code: 'TB-YRCD27', name: 'Chennai Friends Getaway — Yercaud 2027', start_city: 'Chennai', trip_type: 'friends',
    transport_mode: '20-seater Tempo Traveller', duration_days: 3, accommodation_pref: 'Private villa plus dormitory',
    budget_per_person: R(9000), expected_members: 15, organiser_id: U.Arun, stage: 'live', destination: 'Yercaud',
    start_date: '2027-02-12', end_date: '2027-02-14', depart_note: 'Thursday 11 Feb, 10:00 pm from Koyambedu (sample pickup point). Back in Chennai Sunday evening.',
    special_instructions: 'Relaxed trip: bonfire, BBQ, music, light sightseeing and group games.', terms_version: 2, theme: 'hill',
    is_sample: true, simulated_now: ist('2027-02-13', '10:40'), itinerary_published_at: ist('2027-02-06', '19:00'), created_at: ist('2026-12-20', '18:00'),
  })
  await q(`insert into trip_settings (trip_id, rsvp_deadline, confirmation_deadline, advance_deadline, cancellation_deadline, final_payment_deadline, min_participants, advance_amount, instalments, contingency_pct, cancellation_policy, conditions)
    values ($1,'2027-01-10','2027-01-17','2027-01-20','2027-01-31','2027-02-05',10,$2,1,3,$3,$4)`,
    [trip, R(3000), 'Cancel by 31 Jan: advance refunded less ₹1,000 towards non-refundable vehicle and villa advances. After 31 Jan: no refund unless your seat is filled.',
      'Shared rooms and a dormitory. Vegetarian and Jain food arranged separately. No trekking is compulsory. Costs are split equally among confirmed members unless marked otherwise.'])
  for (const [pos, s] of STAGES.entries()) {
    await q(`insert into trip_stages (trip_id, stage_key, position, status, started_at, completed_at) values ($1,$2,$3,$4,$5,$6)`,
      [trip, s.key, pos, pos < 8 ? 'done' : pos === 8 ? 'active' : 'pending', pos <= 8 ? ist('2026-12-20') : null, pos < 8 ? ist('2027-02-10') : null])
  }
  const terms = { version: 2, trip: 'Chennai Friends Getaway — Yercaud 2027', destination: 'Yercaud', start_date: '2027-02-12', end_date: '2027-02-14', budget_per_person: R(9000), transport: '20-seater Tempo Traveller', accommodation: 'Private villa plus dormitory' }
  for (const [i, [name, , status]] of people.entries()) {
    const first = name.split(' ')[0]
    const m = await ins('trip_members', { trip_id: trip, user_id: U[first], role: i === 0 ? 'organiser' : 'member', status: i === 0 ? 'confirmed' : 'invited', joined_at: ist('2026-12-21', `1${i % 10}:00`),
      special_requirements: first === 'Lakshmi' ? 'Knee injury: no steep climbs' : first === 'Anitha' ? 'Jain food' : null,
      availability_note: first === 'Harish' ? 'Waiting for leave approval at work' : null })
    M[first] = m
    if (i === 0) continue
    await ins('participation_responses', { trip_id: trip, member_id: m, status: 'viewed', note: 'Joined through invitation link', created_at: ist('2026-12-21') })
    if (status === 'confirmed' || status === 'withdrawn') {
      await ins('consent_records', { trip_id: trip, member_id: m, terms_version: 2, status: 'accepted', snapshot: terms, created_at: ist('2027-01-12', `1${i % 10}:20`) })
      await q(`update trip_members set status = 'confirmed' where id = $1`, [m])
      await ins('participation_responses', { trip_id: trip, member_id: m, status: 'confirmed', created_at: ist('2027-01-12', `1${i % 10}:20`) })
    }
    if (status !== 'confirmed') {
      await q(`update trip_members set status = $2 where id = $1`, [m, status])
      await ins('participation_responses', { trip_id: trip, member_id: m, status, note: status === 'withdrawn' ? 'Family function on the same weekend' : status === 'declined' ? 'Travelling for work' : 'Will confirm by next week', created_at: ist('2027-01-27') })
    }
  }
  const confirmed = people.filter((p) => p[2] === 'confirmed').map((p) => p[0].split(' ')[0])
  const cm = confirmed.map((n) => M[n])

  // Invitations
  await ins('trip_invitations', { trip_id: trip, token: 'sample-yercaud-open-link', is_open_link: true, created_by: U.Arun })
  await ins('trip_invitations', { trip_id: trip, token: 'sample-invite-bala', invited_name: 'Bala (sample invitee)', email: 'bala@example.com', status: 'sent', created_by: U.Arun })
  await ins('trip_invitations', { trip_id: trip, token: 'sample-invite-farah', invited_name: 'Farah (sample invitee)', status: 'viewed', viewed_at: ist('2026-12-23'), created_by: U.Arun })

  // Preferences: counts chosen to reproduce a realistic spread (80% hill station, 73% private villa, 67% bonfire, 60% sightseeing, 40% adventure)
  const answering = [...confirmed.filter((n) => n !== 'Manoj'), 'Harish'] // 15 people; Manoj has not submitted
  const counts: Record<PrefCategory, Record<string, number>> = {
    travel: { 'Hill station': 12, Relaxation: 11, Nature: 10, Sightseeing: 9, 'Road trip': 7, Adventure: 6, 'Food exploration': 5, Beach: 3, 'Cultural experiences': 3, Nightlife: 2, Shopping: 2 },
    accommodation: { 'Private villa': 11, Bonfire: 10, 'Outdoor gathering area': 8, 'Shared rooms': 7, Pool: 6, Dormitory: 5, 'Individual rooms': 4, Resort: 4, Homestay: 2, Hotel: 1 },
    activity: { Music: 12, BBQ: 11, Campfire: 10, Games: 10, 'Local sightseeing': 9, Photography: 7, Swimming: 5, Trekking: 4, 'Night activities': 4, 'Water sports': 1 },
    food: {},
  }
  const notes: Record<string, { likes?: string; dislikes?: string; restrictions?: string; max?: number }> = {
    Priya: { likes: 'I prefer relaxed trips. I want more time at the accommodation.', dislikes: 'I don’t like long travel schedules.' },
    Vijay: { dislikes: 'I don’t prefer trekking.' }, Karthik: { likes: 'I prefer a private villa.' }, Sanjay: { likes: 'I want a swimming pool.' },
    Lakshmi: { restrictions: 'Knee injury — I cannot do steep treks or long stair climbs.' }, Anitha: { restrictions: 'Jain food: no onion, garlic or root vegetables.' },
    Deepak: { max: 8500 }, Gokul: { max: 8000, likes: 'Happy with dormitory to keep costs down.' },
  }
  const prefId: Record<string, string> = {}
  for (const [i, n] of answering.entries()) {
    const x = notes[n] ?? {}
    prefId[n] = await ins('member_preferences', { trip_id: trip, member_id: M[n], budget_min: R(6000 + (i % 3) * 1000), budget_max: R(x.max ?? 9000 + (i % 4) * 1000),
      comfort_over_cost: i % 4 === 0, prefers_economy: !!x.max, likes: x.likes ?? null, dislikes: x.dislikes ?? null, restrictions: x.restrictions ?? null, submitted_at: ist('2027-01-0' + (1 + (i % 8))) })
    const food = n === 'Anitha' ? ['Jain', 'Vegetarian'] : ['Priya', 'Lakshmi', 'Divya', 'Meera'].includes(n) ? ['Vegetarian'] : ['Non-vegetarian']
    for (const f of food) await ins('preference_answers', { trip_id: trip, preference_id: prefId[n], category: 'food', option: f })
  }
  for (const cat of ['travel', 'accommodation', 'activity'] as PrefCategory[]) {
    for (const opt of PREF_OPTIONS[cat]) {
      const c = counts[cat][opt] ?? 0
      const offset = [...opt].reduce((a, ch) => a + ch.charCodeAt(0), 0) % answering.length
      let picked = 0
      for (let k = 0; picked < c && k < answering.length; k++) {
        const n = answering[(offset + k) % answering.length]
        if (opt === 'Trekking' && ['Vijay', 'Lakshmi', 'Priya'].includes(n)) continue
        await ins('preference_answers', { trip_id: trip, preference_id: prefId[n], category: cat, option: opt }); picked++
      }
    }
  }

  // Date poll
  const dA = await ins('date_options', { trip_id: trip, start_date: '2027-02-12', end_date: '2027-02-14', label: '12–14 Feb (leave Thu night)', is_final: true, created_by: U.Arun })
  const dB = await ins('date_options', { trip_id: trip, start_date: '2027-02-19', end_date: '2027-02-21', label: '19–21 Feb', created_by: U.Arun })
  const dC = await ins('date_options', { trip_id: trip, start_date: '2027-03-05', end_date: '2027-03-07', label: '5–7 Mar', created_by: U.Arun })
  const voters = [...confirmed, 'Harish']
  const pattern: [string, string][] = [[dA, 'aaaaaaaaaaaaaffp'], [dB, 'aaaaaaaafffuuuua'], [dC, 'aaaaaaffffuuuuup']]
  const code: Record<string, string> = { a: 'available', f: 'flexible', u: 'unavailable', p: 'prefer_other' }
  for (const [opt, pat] of pattern) for (const [i, n] of voters.entries()) {
    await ins('date_votes', { trip_id: trip, date_option_id: opt, member_id: M[n], vote: code[pat[(i + (opt === dB ? 5 : opt === dC ? 9 : 0)) % pat.length]], comment: n === 'Harish' && opt === dA ? 'Depends on leave approval' : null })
  }
  // Destination poll (distances, hours and costs are the organiser's rough estimates)
  const dest = {
    Yercaud: await ins('destination_options', { trip_id: trip, name: 'Yercaud', kind: 'hill', description: 'Small, quiet hill station. Easy overnight drive, villas with lawns for a bonfire.', distance_km: 360, travel_hours: 6.5, est_cost_per_person: R(9000), season_note: 'Cool and usually dry in February', tags: ['Bonfire', 'BBQ', 'Relaxation', 'Local sightseeing', 'Private villa'], is_final: true, suggested_by: M.Arun }),
    Kodaikanal: await ins('destination_options', { trip_id: trip, name: 'Kodaikanal', kind: 'hill', description: 'Bigger hill station with more to see, but a much longer drive.', distance_km: 530, travel_hours: 9.5, est_cost_per_person: R(11500), season_note: 'Cold nights in February', tags: ['Sightseeing', 'Nature', 'Photography'], suggested_by: M.Arun }),
    Pondicherry: await ins('destination_options', { trip_id: trip, name: 'Pondicherry', kind: 'beach', description: 'Short drive, beach and cafés.', distance_km: 160, travel_hours: 3.5, est_cost_per_person: R(8000), season_note: 'Warm', tags: ['Beach', 'Food exploration', 'Nightlife'], suggested_by: M.Naveen }),
    Yelagiri: await ins('destination_options', { trip_id: trip, name: 'Yelagiri', kind: 'hill', description: 'Closest hill option; fewer large villas.', distance_km: 230, travel_hours: 4.5, est_cost_per_person: R(7500), season_note: 'Pleasant', tags: ['Trekking', 'Nature'], suggested_by: M.Gokul }),
  }
  const order = ['Yercaud', 'Kodaikanal', 'Pondicherry', 'Yelagiri'] as const
  const ranks = ['1234', '1324', '1243', '2134', '1342', '1234', '3124', '1423', '1234', '2143', '1324', '2314', '1234', '4123', '1243']
  for (const [i, n] of confirmed.entries()) for (const [j, d] of order.entries()) {
    await ins('destination_votes', { trip_id: trip, destination_option_id: dest[d], member_id: M[n], rank: Number(ranks[i][j]), comment: n === 'Priya' && d === 'Kodaikanal' ? 'Too long a drive for two nights' : null })
  }

  // Budget
  const cat: Record<string, string> = {}
  for (const [pos, name] of BUDGET_CATEGORIES.entries()) cat[name] = await ins('budget_categories', { trip_id: trip, name, position: pos })
  const lines: [string, string, number, number | null, string, string][] = [
    ['Transport', 'Tempo Traveller hire, 3 days incl. driver', 36000, 38000, 'booked', 'Rahul'], ['Fuel', 'Fuel top-ups and driver allowance', 5000, null, 'estimated', 'Vijay'],
    ['Tolls', 'Tolls and hill-road entry', 2500, null, 'estimated', 'Rahul'], ['Accommodation', 'Private villa + dormitory, 2 nights', 42000, 45000, 'booked', 'Arun'],
    ['Food', 'Meals at the stay (2 days)', 27000, 24000, 'quoted', 'Arun'], ['BBQ', 'BBQ meat, paneer, charcoal', 6000, null, 'estimated', 'Karthik'],
    ['Bonfire', 'Firewood and setup', 2000, null, 'estimated', 'Divya'], ['Activities', 'Boating and entry tickets', 4500, null, 'estimated', 'Sanjay'],
    ['Miscellaneous', 'Snacks, water, first-aid kit', 3000, null, 'estimated', 'Priya'],
  ]
  for (const [c, description, est, quoted, stage, who] of lines) {
    await ins('budget_items', { trip_id: trip, category_id: cat[c], description, estimated: R(est), quoted: quoted ? R(quoted) : null, amount_stage: stage, responsible_member_id: M[who] })
  }

  // Contributions and payments (all "verified" rows were verified by the fictional organiser)
  const pay = (n: string, amount: number, date: string, method: string, status = 'verified', reference: string | null = null) => ins('payment_records', {
    trip_id: trip, member_id: M[n], amount: R(amount), method, reference: reference ?? (method === 'cash' ? null : `SAMPLE-UPI-${n.toUpperCase().slice(0, 4)}-${date.slice(5).replace('-', '')}`),
    paid_on: date, status, submitted_by: U[n], verified_by: status === 'verified' ? U.Arun : null, verified_at: status === 'verified' ? ist(date, '21:00') : null, created_at: ist(date, '18:00') })
  for (const [i, n] of [...confirmed, 'Ashwin'].entries()) {
    await ins('member_contributions', { trip_id: trip, member_id: M[n], label: 'Advance', kind: 'advance', amount_due: R(3000), due_date: '2027-01-20' })
    await pay(n, 3000, `2027-01-${String(13 + (i % 7)).padStart(2, '0')}`, i % 5 === 4 ? 'bank_transfer' : 'upi')
    if (n === 'Ashwin') continue
    await ins('member_contributions', { trip_id: trip, member_id: M[n], label: 'Balance', kind: 'final', amount_due: R(6000), due_date: '2027-02-05' })
    if (n === 'Manoj') continue
    if (n === 'Deepak') await pay(n, 3000, '2027-02-04', 'upi')
    else if (n === 'Sneha') await pay(n, 6000, '2027-02-11', 'upi', 'submitted')
    else await pay(n, 6000, `2027-02-0${1 + (i % 5)}`, n === 'Gokul' ? 'cash' : 'upi')
  }
  await q(`update member_contributions set cancelled_at = $2 where member_id = $1 and kind = 'final'`, [M.Ashwin, ist('2027-01-27')])
  await ins('refunds', { trip_id: trip, member_id: M.Ashwin, amount: R(2000), reason: 'Withdrew before the cancellation deadline', status: 'pending', created_by: U.Arun, created_at: ist('2027-01-28') })
  await ins('refunds', { trip_id: trip, member_id: M.Ashwin, amount: R(1000), reason: 'Retained under the cancellation policy', status: 'retained', created_by: U.Arun, created_at: ist('2027-01-28') })

  // Bookings (fictional suppliers and references)
  await ins('bookings', { trip_id: trip, type: 'accommodation', title: 'Villa with dormitory, 2 nights', supplier_name: 'Mist Valley Villa (fictional sample)', supplier_contact: '+91 90000 11111', reference: 'SAMPLE-VILLA-0127', amount: R(45000), advance_paid: R(45000), status: 'booked', cancellation_terms: 'Advance non-refundable within 14 days', confirmed_by: U.Arun, confirmed_at: ist('2027-01-23'), notes: 'Bonfire allowed on the lawn until 11 pm.' })
  await ins('bookings', { trip_id: trip, type: 'vehicle', title: '20-seater Tempo Traveller', supplier_name: 'Sample Travels (fictional)', supplier_contact: '+91 90000 22222', reference: 'SAMPLE-TT-4471', amount: R(38000), advance_paid: R(15000), payment_deadline: '2027-02-14', status: 'booked', cancellation_terms: 'Advance forfeited if cancelled within 7 days', confirmed_by: U.Arun, confirmed_at: ist('2027-01-22'), notes: 'Balance ₹23,000 payable to the driver on return.' })
  await ins('bookings', { trip_id: trip, type: 'restaurant', title: 'Sunday lunch stop near Salem', supplier_name: 'Highway restaurant (to be chosen)', amount: R(6000), status: 'quote_received', notes: 'Needs a place with Jain options.' })
  await ins('bookings', { trip_id: trip, type: 'ticket', title: 'Lake boating tickets', amount: R(2400), status: 'researching', notes: 'Bought at the counter; no advance booking found.' })

  // Itinerary
  const day: string[] = []
  for (let n = 1; n <= 3; n++) {
    day[n] = await ins('itinerary_days', { trip_id: trip, day_number: n, date: `2027-02-${11 + n}`, title: ['', 'Arrive and unwind', 'Lake and viewpoints', 'Pack up and head home'][n] })
    await ins('media_folders', { trip_id: trip, name: `Day ${n}`, kind: 'day', position: n })
  }
  const acts: [number, string, string, string, string, number, number, boolean, string | null, string, boolean][] = [
    [1, 'Arrive in Yercaud, check in and freshen up', '06:00', '07:30', 'Mist Valley Villa (sample)', 0, 0, false, 'Arun', 'Early check-in agreed with the stay.', true],
    [1, 'Breakfast at the villa', '08:00', '09:00', 'Villa dining area', 0, 0, false, null, 'Jain and vegetarian plates served separately.', false],
    [1, 'Rest and settle in', '09:30', '12:30', 'Villa', 0, 0, false, null, 'Kept free after the overnight drive.', false],
    [1, 'Lunch', '13:00', '14:00', 'Villa dining area', 0, 0, false, null, '', false],
    [1, 'Sunset at Lady’s Seat viewpoint', '16:00', '18:00', 'Lady’s Seat, Yercaud', 20, 0, false, 'Meera', 'Short walk from parking. Timings to be confirmed locally.', false],
    [1, 'Bonfire, BBQ and music night', '19:30', '23:00', 'Villa lawn', 0, 7500, false, 'Karthik', 'Separate vegetarian grill. Bonfire until 11 pm as agreed with the stay.', true],
    [2, 'Breakfast', '08:00', '09:00', 'Villa dining area', 0, 0, false, null, '', false],
    [2, 'Yercaud Lake boating and lakeside walk', '09:30', '12:30', 'Yercaud Lake', 15, 2400, true, 'Sanjay', 'Tickets at the counter. Boating is optional; the walk is flat.', false],
    [2, 'Lunch at the villa', '13:00', '14:00', 'Villa dining area', 15, 0, false, null, '', false],
    [2, 'Free time', '14:00', '16:00', 'Villa', 0, 0, false, null, 'Buffer so the day does not overrun.', false],
    [2, 'Pagoda Point and group photos', '16:30', '18:30', 'Pagoda Point, Yercaud', 25, 0, false, 'Meera', 'Viewpoint by road; no climbing needed.', false],
    [2, 'Games night and dinner', '19:30', '22:30', 'Villa hall', 0, 0, false, 'Vijay', 'Vijay is bringing the games.', false],
    [3, 'Breakfast and pack up', '08:00', '09:00', 'Villa', 0, 0, false, null, '', false],
    [3, 'Group photo and check-out', '09:30', '10:30', 'Villa lawn', 0, 0, false, 'Arun', 'Check-out time to be confirmed with the stay.', false],
    [3, 'Optional: Kiliyur Falls viewpoint', '10:30', '12:00', 'Kiliyur Falls, Yercaud', 20, 0, false, null, 'Steep steps down to the falls: optional. Those skipping can wait at the top café.', false],
    [3, 'Lunch stop near Salem', '13:00', '14:00', 'Salem (restaurant to be chosen)', 60, 6000, true, 'Rahul', 'Needs Jain options.', false],
    [3, 'Drive back to Chennai', '14:00', '20:00', 'Chennai', 360, 0, false, 'Rahul', 'Arrival time is an estimate.', false],
  ]
  const actId: Record<string, string> = {}
  for (const [pos, [d, title, s, e, loc, tm, cost, br, who, notesTxt, locked]] of acts.entries()) {
    actId[title] = await ins('itinerary_activities', { trip_id: trip, day_id: day[d], title, start_time: s, end_time: e, location: loc, travel_minutes: tm, est_cost: R(cost), booking_required: br, responsible_member_id: who ? M[who] : null, notes: notesTxt, locked, source: 'manual', position: pos })
  }

  // Tasks
  const task = async (title: string, who: string, status: string, due: string) => {
    const id = await ins('tasks', { trip_id: trip, title, status, due_date: due, remind_at: due, created_by: U.Arun })
    await q(`insert into task_assignments (trip_id, task_id, member_id) values ($1,$2,$3)`, [trip, id, M[who]])
  }
  await task('Confirm accommodation and check-in time', 'Arun', 'done', '2027-01-23'); await task('Coordinate vehicle and driver', 'Rahul', 'done', '2027-02-10')
  await task('Arrange BBQ supplies', 'Karthik', 'done', '2027-02-12'); await task('Collect everyone’s preferences', 'Priya', 'done', '2027-01-08')
  await task('Buy firewood', 'Divya', 'done', '2027-02-12'); await task('Prepare games for Saturday night', 'Vijay', 'doing', '2027-02-13')
  await task('Buy boating tickets at the counter', 'Sanjay', 'doing', '2027-02-13'); await task('Pick a Sunday lunch stop with Jain options', 'Rahul', 'todo', '2027-02-14')
  await task('Pay the Tempo Traveller balance to the driver', 'Arun', 'todo', '2027-02-14')

  // Packing lists
  const tpl = await ins('checklists', { trip_id: trip, member_id: null, title: 'Group packing list' })
  const packing = generatePackingList({ kind: 'hill', days: 3, activities: ['Bonfire', 'BBQ', 'Music', 'Games', 'Photography'], transport: '20-seater Tempo Traveller', accommodation: 'Private villa plus dormitory', needs: [] })
  for (const [pos, it] of packing.entries()) await ins('checklist_items', { trip_id: trip, checklist_id: tpl, label: it.label, category: it.category, position: pos })
  for (const [i, n] of confirmed.entries()) {
    if (n === 'Manoj') continue
    const c = await ins('checklists', { trip_id: trip, member_id: M[n] })
    for (const [pos, it] of packing.entries()) await ins('checklist_items', { trip_id: trip, checklist_id: c, label: it.label, category: it.category, position: pos, done: i % 4 === 3 ? pos % 3 !== 0 : true })
  }

  // Expenses
  const exp = async (title: string, amount: number, when: Date, by: string, category: string, o: { pool?: boolean; personal?: boolean; selected?: string[]; custom?: [string, number][]; voided?: string } = {}) => {
    const kind = o.personal ? 'personal' : 'group'
    const method = o.personal ? 'personal' : o.custom ? 'custom' : o.selected ? 'selected' : 'equal'
    const parts = o.custom ? o.custom.map(([n, v]) => ({ memberId: M[n], value: R(v) })) : (o.selected ?? confirmed).map((n) => ({ memberId: M[n] }))
    const id = await ins('expenses', { trip_id: trip, title, amount: R(amount), spent_at: when, paid_by_member_id: M[by], paid_from_pool: !!o.pool, category, kind, split_method: method, created_by: U[by], created_at: when,
      voided_at: o.voided ? when : null, void_reason: o.voided ?? null })
    if (!o.personal) for (const s of computeShares(R(amount), method as any, parts)) await q(`insert into expense_participants (trip_id, expense_id, member_id, share) values ($1,$2,$3,$4)`, [trip, id, s.memberId, s.share])
    return id
  }
  await exp('Tempo Traveller advance', 15000, ist('2027-01-22', '11:00'), 'Arun', 'Transport', { pool: true })
  await exp('Villa advance (50%)', 22500, ist('2027-01-23', '16:30'), 'Arun', 'Accommodation', { pool: true })
  await exp('Tolls, Chennai to Salem', 1180, ist('2027-02-12', '01:10'), 'Rahul', 'Tolls')
  await exp('Midnight tea and snacks stop', 1350, ist('2027-02-12', '01:40'), 'Priya', 'Food')
  await exp('Diesel top-up at Salem', 4200, ist('2027-02-12', '04:30'), 'Vijay', 'Fuel')
  await exp('Diesel top-up at Salem', 4200, ist('2027-02-12', '04:35'), 'Vijay', 'Fuel', { voided: 'Entered twice by mistake' })
  await exp('Villa balance', 22500, ist('2027-02-12', '08:10'), 'Arun', 'Accommodation', { pool: true })
  await exp('Firewood for the bonfire', 1500, ist('2027-02-12', '15:20'), 'Divya', 'Bonfire')
  await exp('BBQ meat, paneer and charcoal', 5600, ist('2027-02-12', '16:45'), 'Karthik', 'BBQ')
  await exp('Soft drinks and beer', 3600, ist('2027-02-12', '18:30'), 'Naveen', 'Miscellaneous', { selected: ['Naveen', 'Arun', 'Karthik', 'Vijay', 'Rahul', 'Deepak', 'Manoj', 'Sanjay', 'Gokul'] })
  await exp('Meals at the stay, day 1', 12000, ist('2027-02-12', '21:30'), 'Arun', 'Food', { pool: true })
  await exp('Pharmacy', 240, ist('2027-02-12', '17:10'), 'Arun', 'Miscellaneous', { personal: true })
  await exp('Spices and homemade chocolates', 800, ist('2027-02-12', '17:30'), 'Sneha', 'Shopping', { personal: true })
  await exp('Café lunch for three', 1260, ist('2027-02-12', '13:20'), 'Meera', 'Food', { custom: [['Meera', 400], ['Anitha', 430], ['Lakshmi', 430]] })
  await exp('Lake boating tickets', 2400, ist('2027-02-13', '09:40'), 'Sanjay', 'Activities', { selected: ['Sanjay', 'Arun', 'Karthik', 'Rahul', 'Sneha', 'Divya', 'Naveen', 'Meera'] })

  // Memories: generated placeholder images, clearly marked as samples
  const group = await ins('media_folders', { trip_id: trip, name: 'Group Memories', kind: 'group', position: 0 })
  const folder: Record<string, string> = {}
  for (const [name] of people) { const f = name.split(' ')[0]; folder[f] = await ins('media_folders', { trip_id: trip, name, kind: 'member', owner_member_id: M[f], position: 100 }) }
  const [d1] = await q<{ id: string }>(`select id from media_folders where trip_id = $1 and kind = 'day' and position = 1`, [trip])
  const [d2] = await q<{ id: string }>(`select id from media_folders where trip_id = $1 and kind = 'day' and position = 2`, [trip])
  const shots: [string, string, string, string, string, string][] = [
    [d1.id, 'Meera', 'Sunrise on the ghat road', '#f3c9a0', '#6f8fa8', '2027-02-12T06:10'], [d1.id, 'Rahul', 'Villa lawn', '#cfe3c4', '#4f7a5a', '2027-02-12T08:40'],
    [d1.id, 'Priya', 'Lady’s Seat at sunset', '#f6b98a', '#7a4f6a', '2027-02-12T17:40'], [d1.id, 'Karthik', 'Bonfire and BBQ', '#2a2330', '#e0762f', '2027-02-12T20:30'],
    [d2.id, 'Sanjay', 'Boats on the lake', '#bfe0e8', '#3f7f8f', '2027-02-13T10:05'], [d2.id, 'Divya', 'Lakeside walk', '#d8ecd0', '#5f8f6f', '2027-02-13T10:20'],
    [group, 'Arun', 'Everyone at the villa gate', '#e8dcc8', '#6a5b4a', '2027-02-12T09:10'], [group, 'Arun', 'Group selfie in the van', '#d9d2e8', '#5a4f7a', '2027-02-11T22:20'],
    [folder.Meera, 'Meera', 'Mist over the valley', '#e4ecec', '#7f9aa0', '2027-02-12T06:40'], [folder.Meera, 'Meera', 'Coffee blossoms', '#f0ead8', '#6f8f4f', '2027-02-12T16:20'],
  ]
  const crypto = await import('node:crypto')
  for (const [i, [folderId, who, caption, a, b, when]] of shots.entries()) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
<rect width="800" height="600" fill="url(#g)"/><path d="M0 ${400 - i * 6} L160 ${300 + i * 5} L300 ${380 - i * 4} L470 ${270 + i * 7} L640 ${370 - i * 3} L800 ${310 + i * 4} V600 H0Z" fill="${b}" opacity=".55"/>
<path d="M0 470 L200 ${410 + i * 3} L420 480 L600 ${420 + i * 2} L800 470 V600 H0Z" fill="#1d2420" opacity=".35"/><circle cx="${620 - i * 30}" cy="${130 + i * 8}" r="46" fill="#fff" opacity=".55"/>
<text x="40" y="560" font-family="sans-serif" font-size="26" fill="#fff" opacity=".9">Sample image · ${caption.replace(/&/g, 'and')}</text></svg>`
    const data = Buffer.from(svg)
    const path = `${trip}/media/sample-${i + 1}.svg`
    await putObject(path, data, 'image/svg+xml')
    const id = await ins('media_files', { trip_id: trip, folder_id: folderId, uploader_member_id: M[who], path, filename: `sample-${i + 1}.svg`, mime: 'image/svg+xml', size_bytes: data.length,
      sha256: crypto.createHash('sha256').update(data).digest('hex'), caption, is_sample: true, created_at: ist(when.slice(0, 10), when.slice(11)) })
    if (i % 3 === 0) await q(`insert into media_favourites (trip_id, media_id, member_id) values ($1,$2,$3)`, [trip, id, M.Arun])
  }

  // Announcements, notifications, assistant log, audit trail
  await ins('announcements', { trip_id: trip, title: 'Pickup at 10:00 pm sharp', body: 'Koyambedu, near the metro entrance (sample pickup point). The van leaves at 10:15.', created_by: U.Arun, created_at: ist('2027-02-11', '09:00') })
  await ins('announcements', { trip_id: trip, title: 'Saturday: boating is optional', body: 'If you would rather skip the boats, the lakeside walk is flat and shaded. Lunch is back at the villa at 1.', created_by: U.Arun, created_at: ist('2027-02-13', '08:15') })
  const note = (user: string, kind: string, title: string, body: string, when: Date, read = false) => ins('notifications', { trip_id: trip, user_id: U[user], kind, title, body, created_at: when, read_at: read ? when : null })
  await note('Arun', 'payment', 'Payment to verify', 'Sneha Iyer recorded ₹6,000 (upi). Check your account, then verify or reject it.', ist('2027-02-11', '18:05'))
  await note('Arun', 'rsvp', 'Ashwin Paul: withdrawn', 'They had confirmed earlier. Review their advance and any refund on the Budget page.', ist('2027-01-27', '10:00'), true)
  await note('Arun', 'trip', 'Chennai Friends Getaway — Yercaud 2027 is live', 'Live Trip Mode is on.', ist('2027-02-11', '22:00'), true)
  for (const n of confirmed.slice(1)) {
    await note(n, 'announcement', 'Saturday: boating is optional', 'If you would rather skip the boats, the lakeside walk is flat and shaded.', ist('2027-02-13', '08:15'))
    await note(n, 'itinerary', 'Itinerary published', 'The day-by-day plan is ready to view.', ist('2027-02-06', '19:00'), true)
  }
  await note('Manoj', 'payment', 'Final payment reminder', 'You have ₹6,000 outstanding. Pay the organiser and record it on the Budget page.', ist('2027-02-08', '10:00'))
  await note('Deepak', 'payment', 'Final payment reminder', 'You have ₹3,000 outstanding. Pay the organiser and record it on the Budget page.', ist('2027-02-08', '10:00'))
  await ins('ai_action_logs', { trip_id: trip, requested_by: U.Arun, action_type: 'send_reminder', summary: 'Send final payment reminders to 3 members with an outstanding balance', payload: { type: 'final_payment' }, status: 'executed', decided_by: U.Arun, decided_at: ist('2027-02-08', '10:00'), result: 'Final payment reminder delivered in-app to 3 member(s) with an outstanding amount.', created_at: ist('2027-02-08', '09:58') })
  await ins('ai_action_logs', { trip_id: trip, requested_by: U.Vijay, action_type: 'update_activity', summary: 'Three members would rather skip the falls: change Sunday’s falls stop to an optional café break at the viewpoint',
    payload: { activity_id: actId['Optional: Kiliyur Falls viewpoint'], title: 'Café break near Kiliyur Falls viewpoint (steps optional)', notes: 'Suggested by Trip Buddy after 3 members said they would skip the steps. No change to timing or budget.' }, status: 'pending_approval', created_at: ist('2027-02-13', '09:05') })
  const log = (actor: string, entity: string, action: string, detail: unknown, when: Date) => ins('audit_logs', { trip_id: trip, actor_id: U[actor], entity, action, detail, created_at: when })
  await log('Arun', 'trip', 'created', { name: 'Chennai Friends Getaway — Yercaud 2027' }, ist('2026-12-20', '18:00'))
  await log('Arun', 'trip', 'finalised', { after: { destination: 'Yercaud', start_date: '2027-02-12', end_date: '2027-02-14' } }, ist('2027-01-11', '20:00'))
  await log('Arun', 'member_contribution', 'advance_requested', { amount: R(3000), instalments: 1, members: 16 }, ist('2027-01-12', '09:00'))
  await log('Ashwin', 'trip_member', 'responded', { from: 'confirmed', to: 'withdrawn' }, ist('2027-01-27', '10:00'))
  await log('Arun', 'refund', 'withdrawal_processed', { member: 'Ashwin Paul', paid: R(3000), refundAmount: R(2000), retained: R(1000) }, ist('2027-01-28', '11:00'))
  await log('Arun', 'booking', 'status_changed', { title: 'Villa with dormitory, 2 nights', to: 'booked', verified_manually: true }, ist('2027-01-23', '17:00'))
  await log('Arun', 'itinerary', 'published', {}, ist('2027-02-06', '19:00'))
  await log('Vijay', 'expense', 'voided', { title: 'Diesel top-up at Salem', amount: R(4200), reason: 'Entered twice by mistake' }, ist('2027-02-12', '04:40'))
  return { tripId: trip, users: U, members: M }
}
