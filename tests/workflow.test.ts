/**
 * End-to-end workflow against a real (embedded) Postgres with the production migrations and RLS.
 * Every call runs as a specific signed-in user, exactly like the app does.
 */
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { beforeAll, describe, expect, it } from 'vitest'
import { applyMigrations, asSystem, asUser, createPgliteDriver, setDriverForTests, type Q } from '@/lib/db'
import { loadTrip, confirmedMembers } from '@/server/common'
import { createTrip, finalise, setStage, updateSettings, updateTrip } from '@/server/trips'
import { createInvitations, organiserSetStatus, respond } from '@/server/members'
import { addDateOption, addDestination, decisionData, preferenceAnalysis, rankDestinations, savePreferences, voteDate } from '@/server/planning'
import { addBudgetItem, addExpense, approveSettlement, budgetData, correctExpense, expenseBoard, ledgerData, markRefundPaid, processWithdrawal, requestAdvances, reviewPayment, submitPayment, voidExpense } from '@/server/finance'
import { addTask, generatePackingTemplate, generateTemplateItinerary, itineraryData, myChecklist, notificationsFor, publishItinerary, readinessData, saveActivity, saveBooking, sendReminder, setBookingStatus, setTaskStatus, toggleLock } from '@/server/ops'
import { mediaData, setFolderVisibility, uploadMedia } from '@/server/media'
import { closeTrip, reportData, submitFeedback } from '@/server/closure'
import { actionLog, chat, decideAction } from '@/server/ai'
import { applyTransfers } from '@/lib/domain/settlement'
import { seedSampleTrip } from '@/lib/demo/seed'

const R = (n: number) => n * 100
const users: Record<string, string> = {}
const names = ['Organiser', ...Array.from({ length: 15 }, (_, i) => `Member${i + 1}`), 'Late', 'Outsider']
let tripId = ''
const as = <T>(who: string, fn: (q: Q, uid: string) => Promise<T>) => asUser(users[who], (q) => fn(q, users[who]))
const ctxOf = (who: string) => as(who, (q, uid) => loadTrip(q, uid, tripId))
const memberId = async (who: string) => (await ctxOf('Organiser')).members.find((m) => m.user_id === users[who])!.id

function png(seed: number): Buffer { // a tiny valid PNG, unique per seed
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body) >>> 0); return Buffer.concat([len, body, crc]) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 2
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.from([0, seed & 255, (seed >> 8) & 255, 7]))), chunk('IEND', Buffer.alloc(0))])
}

beforeAll(async () => {
  process.env.TB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-test-'))
  const driver = await createPgliteDriver()
  await applyMigrations(driver)
  setDriverForTests(driver)
  for (const n of names) {
    const [u] = await asSystem((q) => q<{ id: string }>(`insert into auth.users (email, raw_user_meta_data) values ($1,$2::jsonb) returning id`, [`${n.toLowerCase()}@example.com`, JSON.stringify({ full_name: n })]))
    users[n] = u.id
  }
})

describe('acceptance workflow', () => {
  it('1-3. organiser creates a trip, invites 15 members, they join by link', async () => {
    tripId = await as('Organiser', (q, uid) => createTrip(q, uid, { name: 'Test Getaway', startCity: 'Chennai', tripType: 'friends', durationDays: 3, budgetPerPerson: R(9000), expectedMembers: 15, transportMode: 'Tempo Traveller', destinations: ['Yercaud'], dateStart: '2027-02-12' }))
    const msg = await as('Organiser', (q, uid) => createInvitations(q, uid, tripId, Array.from({ length: 15 }, (_, i) => ({ name: `Member${i + 1}`, email: i === 0 ? 'member1@example.com' : undefined }))))
    expect(msg).toMatch(/15 personal invitation/)
    expect(msg).toMatch(/NOT emailed/) // email is not configured and the app says so
    const invs = await as('Organiser', (q) => q<any>(`select token from trip_invitations where trip_id = $1 and not is_open_link order by created_at`, [tripId]))
    expect(invs).toHaveLength(15)
    // an outsider cannot see the trip, and a member cannot read invitation tokens
    await expect(as('Outsider', (q, uid) => loadTrip(q, uid, tripId))).rejects.toThrow(/not found/i)
    for (let i = 0; i < 15; i++) {
      const joined = await as(`Member${i + 1}`, (q) => q<any>(`select accept_invitation($1) as id`, [invs[i].token]))
      expect(joined[0].id).toBe(tripId)
    }
    await expect(as('Outsider', (q) => q(`select accept_invitation($1)`, [invs[0].token]))).rejects.toThrow(/already been used/)
    expect(await as('Member1', (q) => q(`select * from trip_invitations where trip_id = $1`, [tripId]))).toHaveLength(0)
    const ctx = await ctxOf('Member1')
    expect(ctx.members).toHaveLength(16)
    expect(ctx.me.status).toBe('viewed')
  })

  it('4. members confirm, decline or stay tentative; confirmation needs explicit consent', async () => {
    await expect(as('Member1', (q, uid) => respond(q, uid, tripId, { status: 'confirmed' }))).rejects.toThrow(/accept the trip details/)
    for (let i = 1; i <= 13; i++) await as(`Member${i}`, (q, uid) => respond(q, uid, tripId, { status: 'confirmed', acceptTerms: true }))
    await as('Member14', (q, uid) => respond(q, uid, tripId, { status: 'tentative', availabilityNote: 'Waiting for leave' }))
    await as('Member15', (q, uid) => respond(q, uid, tripId, { status: 'declined' }))
    const ctx = await ctxOf('Organiser')
    expect(confirmedMembers(ctx.members)).toHaveLength(14) // 13 + organiser; tentative is never counted
    // the organiser cannot confirm on someone's behalf, even with raw SQL
    const m14 = await memberId('Member14')
    await expect(as('Organiser', (q, uid) => organiserSetStatus(q, uid, tripId, m14, 'confirmed'))).rejects.toThrow()
    await expect(as('Organiser', (q) => q(`update trip_members set status = 'confirmed' where id = $1`, [m14]))).rejects.toThrow(/accept the current trip terms/)
    // a member cannot promote themselves or edit someone else's row
    await expect(as('Member1', (q) => q(`update trip_members set role = 'organiser' where user_id = $1 and trip_id = $2`, [users.Member1, tripId]))).rejects.toThrow()
    expect(await as('Member1', (q) => q(`update trip_members set status = 'declined' where id = $1 returning id`, [m14]))).toHaveLength(0)
    const consents = await as('Organiser', (q) => q(`select * from consent_records where trip_id = $1`, [tripId]))
    expect(consents).toHaveLength(13)
    expect(await as('Member2', (q) => q(`select * from consent_records where trip_id = $1`, [tripId]))).toHaveLength(1) // only their own
  })

  it('5-6. preferences are analysed; individual answers stay private', async () => {
    for (let i = 1; i <= 12; i++) {
      await as(`Member${i}`, (q, uid) => savePreferences(q, uid, tripId, {
        answers: { travel: i <= 10 ? ['Hill station', 'Relaxation'] : ['Beach', 'Adventure'], accommodation: i <= 9 ? ['Private villa', 'Bonfire'] : ['Dormitory'], activity: i <= 8 ? ['BBQ', 'Music'] : ['Trekking'], food: i === 3 ? ['Jain'] : ['Non-vegetarian'] },
        budgetMin: R(6000), budgetMax: i === 5 ? R(8000) : R(10000), restrictions: i === 7 ? 'Wheelchair user' : undefined, likes: 'Relaxed trips' }))
    }
    const org = await as('Organiser', async (q, uid) => preferenceAnalysis(q, await loadTrip(q, uid, tripId)))
    expect(org.analysis.submitted).toBe(12)
    expect(org.analysis.stats.find((s) => s.option === 'Hill station')!.pct).toBe(83)
    expect(org.analysis.protectedNeeds).toBe(1)
    expect(org.analysis.budget.belowTarget).toBe(1)
    expect(org.missing.map((m) => m.full_name)).toContain('Member13')
    expect(org.details.some((d: any) => d.restrictions === 'Wheelchair user')).toBe(true)
    const mem = await as('Member2', async (q, uid) => preferenceAnalysis(q, await loadTrip(q, uid, tripId)))
    expect(mem.analysis.stats.find((s) => s.option === 'Hill station')!.votes).toBe(10) // same totals
    expect(mem.details).toHaveLength(0)
    expect(await as('Member2', (q) => q(`select * from member_preferences where trip_id = $1`, [tripId]))).toHaveLength(1)
  })

  it('7-8. date and destination voting, then the organiser finalises (and consent re-opens)', async () => {
    await as('Organiser', (q, uid) => addDateOption(q, uid, tripId, '2027-02-19', '2027-02-21', 'Alt weekend'))
    await expect(as('Member1', (q, uid) => addDateOption(q, uid, tripId, '2027-03-01', '2027-03-03'))).rejects.toThrow()
    await as('Organiser', (q, uid) => addDestination(q, uid, tripId, { name: 'Kodaikanal', kind: 'hill', travelHours: 9.5, estCost: R(11500), tags: ['Sightseeing'] }))
    await as('Member3', (q, uid) => addDestination(q, uid, tripId, { name: 'Pondicherry', kind: 'beach', travelHours: 3.5, estCost: R(8000) })) // members may suggest
    let d = await as('Organiser', async (q, uid) => decisionData(q, await loadTrip(q, uid, tripId)))
    const yercaud = d.destOptions.find((o: any) => o.name === 'Yercaud')
    await as('Organiser', (q) => q(`update destination_options set kind = 'hill', travel_hours = 6.5, est_cost_per_person = $2, tags = $3::text[] where id = $1`, [yercaud.id, R(9000), ['Bonfire', 'BBQ']]))
    for (let i = 1; i <= 13; i++) {
      await as(`Member${i}`, (q, uid) => voteDate(q, uid, tripId, d.dateOptions[0].id, i <= 11 ? 'available' : 'flexible'))
      await as(`Member${i}`, (q, uid) => voteDate(q, uid, tripId, d.dateOptions[1].id, i <= 4 ? 'available' : 'unavailable'))
      await as(`Member${i}`, (q, uid) => rankDestinations(q, uid, tripId, d.destOptions.map((o: any, j: number) => ({ optionId: o.id, rank: o.name === 'Yercaud' ? 1 : j + 2 }))))
    }
    await expect(as('Member15', (q, uid) => voteDate(q, uid, tripId, d.dateOptions[0].id, 'available'))).rejects.toThrow() // declined members cannot vote
    d = await as('Organiser', async (q, uid) => decisionData(q, await loadTrip(q, uid, tripId)))
    expect(d.dateScores[0].id).toBe(d.dateOptions[0].id)
    expect(d.report.bestOverall!.name).toBe('Yercaud')
    expect(d.report.mostConvenient!.name).toBe('Pondicherry')
    await expect(as('Member1', (q, uid) => finalise(q, uid, tripId, d.dateOptions[0].id, yercaud.id))).rejects.toThrow(/Only the organiser/)
    const msg = await as('Organiser', (q, uid) => finalise(q, uid, tripId, d.dateOptions[0].id, yercaud.id))
    expect(msg).toMatch(/13 confirmed member\(s\) were asked to reconfirm/)
    let ctx = await ctxOf('Organiser')
    expect(ctx.trip).toMatchObject({ destination: 'Yercaud', start_date: '2027-02-12', end_date: '2027-02-14', terms_version: 2, theme: 'hill' })
    expect(confirmedMembers(ctx.members)).toHaveLength(1) // everyone must reconfirm against the approved details
    for (let i = 1; i <= 13; i++) await as(`Member${i}`, (q, uid) => respond(q, uid, tripId, { status: 'confirmed', acceptTerms: true }))
    ctx = await ctxOf('Organiser')
    expect(confirmedMembers(ctx.members)).toHaveLength(14)
    // EDGE: a confirmed date changes -> approvals re-open, the change is audited
    await as('Organiser', (q, uid) => finalise(q, uid, tripId, d.dateOptions[1].id, null))
    ctx = await ctxOf('Organiser')
    expect(ctx.trip.terms_version).toBe(3)
    expect(ctx.members.filter((m) => m.needs_reconfirmation)).toHaveLength(13)
    await as('Organiser', (q, uid) => finalise(q, uid, tripId, d.dateOptions[0].id, null)) // change back
    for (let i = 1; i <= 13; i++) await as(`Member${i}`, (q, uid) => respond(q, uid, tripId, { status: 'confirmed', acceptTerms: true }))
    const audits = await as('Member1', (q) => q<any>(`select action from audit_logs where trip_id = $1 and action = 'finalised'`, [tripId]))
    expect(audits).toHaveLength(3)
  })

  it('9-11. budget, advance requests, payments recorded and verified', async () => {
    const cats = await as('Organiser', (q) => q<any>(`select * from budget_categories where trip_id = $1`, [tripId]))
    const cat = (n: string) => cats.find((c: any) => c.name === n).id
    await as('Organiser', (q, uid) => addBudgetItem(q, uid, tripId, { categoryId: cat('Transport'), description: 'Van', estimated: R(36000), quoted: R(38000), amountStage: 'quoted' }))
    await as('Organiser', (q, uid) => addBudgetItem(q, uid, tripId, { categoryId: cat('Accommodation'), description: 'Villa', estimated: R(45000) }))
    await as('Organiser', (q, uid) => addBudgetItem(q, uid, tripId, { categoryId: cat('Shopping'), description: 'Souvenirs', estimated: R(5000), isGroup: false }))
    await expect(as('Member1', (q, uid) => addBudgetItem(q, uid, tripId, { categoryId: cat('Food'), description: 'x', estimated: 1 }))).rejects.toThrow()
    const b = await as('Member1', async (q, uid) => budgetData(q, await loadTrip(q, uid, tripId)))
    expect(b.headcount).toBe(14)
    expect(b.summary.currentTotal).toBe(R(83000)) // quoted beats estimated; personal line excluded
    expect(b.summary.contingency).toBe(R(4150))
    expect(b.summary.perPerson).toBe(R(6225))
    expect(b.summary.targetTotal).toBe(R(126000))

    await expect(as('Member1', (q, uid) => requestAdvances(q, uid, tripId, { amount: R(3000), instalments: 2, firstDue: '2027-01-20' }))).rejects.toThrow(/Only the organiser/)
    await as('Organiser', (q, uid) => requestAdvances(q, uid, tripId, { amount: R(3000), instalments: 2, firstDue: '2027-01-20' }))
    let l = await as('Organiser', async (q, uid) => ledgerData(q, await loadTrip(q, uid, tripId)))
    expect(l.totals.due).toBe(R(3000) * 14)
    // member records a payment with proof: it is NOT counted until verified
    const p1 = await as('Member1', (q, uid) => submitPayment(q, uid, tripId, { amount: R(3000), method: 'upi', reference: 'UPI123', proof: { name: 'proof.png', type: 'image/png', data: png(1) } }))
    l = await as('Organiser', async (q, uid) => ledgerData(q, await loadTrip(q, uid, tripId)))
    expect(l.totals.paid).toBe(0)
    expect(l.totals.awaiting).toBe(R(3000))
    // members cannot verify, cannot self-insert a verified payment, cannot touch each other's payments
    await expect(as('Member1', (q, uid) => reviewPayment(q, uid, tripId, p1, 'verified'))).rejects.toThrow()
    const m1 = await memberId('Member1'), m2 = await memberId('Member2')
    await expect(as('Member1', (q, uid) => q(`insert into payment_records (trip_id, member_id, amount, status, submitted_by) values ($1,$2,100,'verified',$3)`, [tripId, m1, uid]))).rejects.toThrow()
    await expect(as('Member1', (q, uid) => q(`insert into payment_records (trip_id, member_id, amount, submitted_by) values ($1,$2,100,$3)`, [tripId, m2, uid]))).rejects.toThrow()
    await as('Organiser', (q, uid) => reviewPayment(q, uid, tripId, p1, 'verified'))
    await expect(as('Organiser', (q) => q(`update payment_records set amount = 1 where id = $1`, [p1]))).rejects.toThrow(/cannot be edited/)
    // EDGE: partial payment
    const p2 = await as('Member2', (q, uid) => submitPayment(q, uid, tripId, { amount: R(1000), method: 'cash' }))
    await as('Organiser', (q, uid) => reviewPayment(q, uid, tripId, p2, 'verified'))
    const p3 = await as('Member3', (q, uid) => submitPayment(q, uid, tripId, { amount: R(3000), method: 'upi' }))
    await as('Organiser', (q, uid) => reviewPayment(q, uid, tripId, p3, 'rejected', 'Not received'))
    for (let i = 4; i <= 13; i++) { const p = await as(`Member${i}`, (q, uid) => submitPayment(q, uid, tripId, { amount: R(3000), method: 'upi' })); await as('Organiser', (q, uid) => reviewPayment(q, uid, tripId, p, 'verified')) }
    l = await as('Member5', async (q, uid) => ledgerData(q, await loadTrip(q, uid, tripId)))
    const row = (id: string) => l.ledgers.find((x) => x.memberId === id)!
    expect(row(m1)).toMatchObject({ paid: R(3000), outstanding: 0, status: 'paid' })
    expect(row(m2)).toMatchObject({ paid: R(1000), outstanding: R(2000), status: 'partially_paid' })
    expect(row(await memberId('Member3'))).toMatchObject({ paid: 0, outstanding: R(3000) })
    expect(l.totals.paid).toBe(R(3000) * 11 + R(1000))
    const trail = await as('Organiser', (q) => q<any>(`select action from audit_logs where trip_id = $1 and entity = 'payment'`, [tripId]))
    expect(trail.filter((t: any) => t.action === 'verified')).toHaveLength(12)
    expect(trail.filter((t: any) => t.action === 'rejected')).toHaveLength(1)
  })

  it('12-14. itinerary generation, locking, bookings, tasks, reminders', async () => {
    const msg = await as('Organiser', (q, uid) => generateTemplateItinerary(q, uid, tripId))
    expect(msg).toMatch(/Template draft/)
    let days = await as('Member1', (q) => itineraryData(q, tripId))
    expect(days).toHaveLength(3)
    expect(days.every((d: any) => d.activities.length >= 3)).toBe(true)
    const first = days[0].activities[0]
    await as('Organiser', (q, uid) => toggleLock(q, uid, tripId, first.id))
    await as('Organiser', (q, uid) => generateTemplateItinerary(q, uid, tripId))
    days = await as('Member1', (q) => itineraryData(q, tripId))
    expect(days[0].activities.find((a: any) => a.id === first.id)?.locked).toBe(true) // locked survives regeneration
    expect(days[0].activities.filter((a: any) => a.title === first.title)).toHaveLength(1)
    await expect(as('Member1', (q, uid) => saveActivity(q, uid, tripId, null, { dayId: days[0].id, title: 'Sneaky edit' }))).rejects.toThrow()
    await as('Organiser', (q, uid) => publishItinerary(q, uid, tripId))
    // EDGE: organiser edits a previously approved itinerary -> flagged + audited
    await as('Organiser', (q, uid) => saveActivity(q, uid, tripId, null, { dayId: days[1].id, title: 'Extra stop', start: '11:00', end: '11:30' }))
    const ctx = await ctxOf('Member1')
    expect(ctx.trip.itinerary_dirty).toBe(true)
    const edits = await as('Member1', (q) => q<any>(`select detail from audit_logs where trip_id = $1 and action = 'activity_added'`, [tripId]))
    expect(edits[0].detail.after_publication).toBe(true)

    await as('Organiser', (q, uid) => saveBooking(q, uid, tripId, null, { type: 'accommodation', title: 'Villa', amount: R(45000) }))
    const [bk] = await as('Member1', (q) => q<any>(`select * from bookings where trip_id = $1`, [tripId]))
    expect(bk.status).toBe('researching')
    await expect(as('Organiser', (q, uid) => setBookingStatus(q, uid, tripId, bk.id, 'booked'))).rejects.toThrow(/booking reference/)
    await expect(as('Organiser', (q) => q(`update bookings set status = 'booked' where id = $1`, [bk.id]))).rejects.toThrow(/booking reference/) // DB refuses too
    await expect(as('Member1', (q, uid) => setBookingStatus(q, uid, tripId, bk.id, 'approved'))).rejects.toThrow()
    await as('Organiser', (q, uid) => saveBooking(q, uid, tripId, bk.id, { type: 'accommodation', title: 'Villa', amount: R(45000), reference: 'REF-1' }))
    await as('Organiser', (q, uid) => setBookingStatus(q, uid, tripId, bk.id, 'booked'))
    const [bk2] = await as('Member1', (q) => q<any>(`select * from bookings where id = $1`, [bk.id]))
    expect(bk2.confirmed_by).toBe(users.Organiser)

    const m4 = await memberId('Member4')
    await as('Organiser', (q, uid) => addTask(q, uid, tripId, { title: 'Arrange BBQ', dueDate: '2027-02-10', assignees: [m4] }))
    const [task] = await as('Member4', (q) => q<any>(`select * from tasks where trip_id = $1`, [tripId]))
    await expect(as('Member5', (q, uid) => setTaskStatus(q, uid, tripId, task.id, 'done'))).rejects.toThrow() // not assigned
    await as('Member4', (q, uid) => setTaskStatus(q, uid, tripId, task.id, 'done'))

    await as('Organiser', (q, uid) => generatePackingTemplate(q, uid, tripId))
    const mine = await as('Member1', async (q, uid) => myChecklist(q, await loadTrip(q, uid, tripId)))
    expect(mine.items.length).toBeGreaterThan(8)
    const r = await as('Organiser', (q, uid) => sendReminder(q, uid, tripId, 'advance'))
    expect(r).toMatch(/3 member\(s\)/) // Member2 (partial), Member3 (rejected) and the organiser's own unpaid share
    const pack = await as('Organiser', (q, uid) => sendReminder(q, uid, tripId, 'packing'))
    expect(pack).toMatch(/Email: not configured/)
    const inbox = await as('Member3', (q, uid) => notificationsFor(q, uid, tripId))
    expect(inbox.some((n: any) => /Advance payment reminder/.test(n.title))).toBe(true)
    expect(await as('Member3', (q) => q(`select * from notifications where user_id <> $1`, [users.Member3]))).toHaveLength(0) // own inbox only
    const ready = await as('Organiser', async (q, uid) => readinessData(q, await loadTrip(q, uid, tripId)))
    expect(ready.issues.join(' ')).toMatch(/still owe an advance/)
  })

  it('15-17. live mode, expenses with every split type, withdrawal, late joiner, settlement', async () => {
    await expect(as('Member1', (q, uid) => setStage(q, uid, tripId, 'live'))).rejects.toThrow()
    await as('Organiser', (q, uid) => setStage(q, uid, tripId, 'live'))
    const ids: string[] = []
    for (let n = 1; n <= 15; n++) ids[n] = await memberId(`Member${n}`)
    const id = (n: number) => ids[n] // resolved up front: never open a second transaction inside one

    // EDGE: a member withdraws after paying an advance
    await as('Member13', (q, uid) => respond(q, uid, tripId, { status: 'withdrawn' }))
    const m13 = id(13)
    await expect(as('Organiser', (q, uid) => processWithdrawal(q, uid, tripId, m13, R(5000)))).rejects.toThrow(/cannot exceed/)
    await as('Organiser', (q, uid) => processWithdrawal(q, uid, tripId, m13, R(2000), 'Cancellation charge 1000'))
    // EDGE: a member joins late and gets an advance schedule without touching anyone else's
    const open = await as('Organiser', (q) => q<any>(`select token from trip_invitations where trip_id = $1 and is_open_link`, [tripId]))
    await as('Late', (q) => q(`select accept_invitation($1)`, [open[0].token]))
    await as('Late', (q, uid) => respond(q, uid, tripId, { status: 'confirmed', acceptTerms: true }))
    const before = await as('Organiser', (q) => q<any>(`select count(*)::int as n from member_contributions where trip_id = $1`, [tripId]))
    await as('Organiser', (q, uid) => requestAdvances(q, uid, tripId, { amount: R(3000), instalments: 1, firstDue: '2027-02-01' }))
    const after = await as('Organiser', (q) => q<any>(`select count(*)::int as n from member_contributions where trip_id = $1`, [tripId]))
    expect(after[0].n - before[0].n).toBe(1)
    const ctx = await ctxOf('Organiser')
    expect(confirmedMembers(ctx.members)).toHaveLength(14) // 14 - withdrawn + late joiner

    // group expense, equal split among the 14 confirmed
    await as('Member1', (q, uid) => addExpense(q, uid, tripId, { title: 'Group dinner', amount: R(3000), kind: 'group', category: 'Food' }))
    // EDGE: shared only by selected members
    await as('Member2', async (q, uid) => addExpense(q, uid, tripId, { title: 'Fuel', amount: R(1500), kind: 'group', splitMethod: 'selected', participants: [{ memberId: id(1) }, { memberId: id(2) }, { memberId: id(3) }] }))
    // personal expense stays out of the ledger and out of other people's sight
    await as('Member3', (q, uid) => addExpense(q, uid, tripId, { title: 'Shopping', amount: R(800), kind: 'personal' }))
    // EDGE: one member pays for multiple people with custom amounts
    const e4 = await as('Member4', async (q, uid) => addExpense(q, uid, tripId, { title: 'Cafe', amount: R(1260), kind: 'group', splitMethod: 'custom', participants: [{ memberId: id(4), value: R(400) }, { memberId: id(5), value: R(430) }, { memberId: id(6), value: R(430) }] }))
    await as('Member5', async (q, uid) => addExpense(q, uid, tripId, { title: 'Tickets', amount: R(1000), kind: 'group', splitMethod: 'percentage', participants: [{ memberId: id(5), value: 50 }, { memberId: id(6), value: 25 }, { memberId: id(7), value: 25 }] }))
    // organiser pays the villa from the advance pool; members cannot spend the pool
    await as('Organiser', (q, uid) => addExpense(q, uid, tripId, { title: 'Villa', amount: R(30000), kind: 'group', paidFromPool: true, category: 'Accommodation' }))
    await expect(as('Member1', (q, uid) => addExpense(q, uid, tripId, { title: 'x', amount: R(1), kind: 'group', paidFromPool: true }))).rejects.toThrow(/Only the organiser/)
    // invalid splits are refused by the service and by the database
    await expect(as('Member1', async (q, uid) => addExpense(q, uid, tripId, { title: 'Bad', amount: R(100), kind: 'group', splitMethod: 'custom', participants: [{ memberId: id(1), value: R(40) }] }))).rejects.toThrow(/add up/)
    await expect(as('Member1', async (q, uid) => { await q(`insert into expenses (trip_id, title, amount, paid_by_member_id, created_by) values ($1,'Raw',5000,$2,$3)`, [tripId, id(1), uid]) })).rejects.toThrow(/must be split exactly/)
    // declined members cannot add expenses
    await expect(as('Member15', (q, uid) => addExpense(q, uid, tripId, { title: 'Nope', amount: R(10), kind: 'personal' }))).rejects.toThrow()
    // privacy + permissions
    expect((await as('Member1', (q) => q<any>(`select title from expenses where trip_id = $1`, [tripId]))).map((e: any) => e.title)).not.toContain('Shopping')
    expect((await as('Organiser', (q) => q<any>(`select title from expenses where trip_id = $1`, [tripId]))).map((e: any) => e.title)).not.toContain('Shopping')
    await expect(as('Member9', (q, uid) => voidExpense(q, uid, tripId, e4, 'not mine'))).rejects.toThrow()
    // correction with audit trail
    await as('Member4', async (q, uid) => correctExpense(q, uid, tripId, e4, { title: 'Cafe', amount: R(1290), kind: 'group', splitMethod: 'custom', participants: [{ memberId: id(4), value: R(430) }, { memberId: id(5), value: R(430) }, { memberId: id(6), value: R(430) }] }, 'Forgot the tip'))
    const corr = await as('Member1', (q) => q<any>(`select detail from audit_logs where trip_id = $1 and action = 'corrected'`, [tripId]))
    expect(corr[0].detail.before.amount).toBe(R(1260))
    // duplicate entry gets voided, not deleted
    const dup = await as('Member1', (q, uid) => addExpense(q, uid, tripId, { title: 'Group dinner', amount: R(3000), kind: 'group' }))
    await as('Member1', (q, uid) => voidExpense(q, uid, tripId, dup, 'Entered twice'))

    const board = await as('Member3', async (q, uid) => expenseBoard(q, await loadTrip(q, uid, tripId)))
    expect(board.totals.group).toBe(R(3000 + 1500 + 1290 + 1000 + 30000))
    expect(board.myPersonal).toBe(R(800))
    const net = async (n: string) => board.balances.find((b) => b.memberId === ctx.members.find((m) => m.user_id === users[n])!.id)!
    expect(board.balances.reduce((a, b) => a + b.net, 0)).toBe(0)
    // Member13 withdrew: 3000 paid, 2000 refund pending, 1000 retained and shared out
    expect((await net('Member13')).net).toBe(R(2000))
    // Member3: no verified advance, shares: dinner 3000/14, fuel 500, villa 30000/14, plus a slice of the retained 1000
    const m3 = await net('Member3')
    expect(m3.advancePaid).toBe(0)
    expect(m3.share).toBe(21429 + 50000 + 214286)
    expect(m3.personal).toBe(R(800))
    expect(m3.net).toBe(-(21429 + 50000 + 214286) + m3.forfeitCredit)
    for (const v of applyTransfers(board.balances, board.transfers).values()) expect(v).toBe(0)
    expect(board.transfers.length).toBeLessThanOrEqual(board.balances.filter((b) => b.net !== 0).length - 1)
    // EDGE: the group exceeds the original budget
    await as('Organiser', (q, uid) => addExpense(q, uid, tripId, { title: 'Emergency van repair', amount: R(100000), kind: 'group' }))
    const over = await as('Organiser', async (q, uid) => expenseBoard(q, await loadTrip(q, uid, tripId)))
    expect(over.totals.budgetLeft).toBeLessThan(0)

    // settlement approval rules
    await expect(as('Member1', (q, uid) => approveSettlement(q, uid, tripId))).rejects.toThrow(/Only the organiser/)
    const pend = await as('Late', (q, uid) => submitPayment(q, uid, tripId, { amount: R(3000), method: 'upi' }))
    await expect(as('Organiser', (q, uid) => approveSettlement(q, uid, tripId))).rejects.toThrow(/waiting for verification/)
    await as('Organiser', (q, uid) => reviewPayment(q, uid, tripId, pend, 'verified'))
    const refund = await as('Organiser', (q) => q<any>(`select id from refunds where trip_id = $1 and status = 'pending'`, [tripId]))
    await as('Organiser', (q, uid) => markRefundPaid(q, uid, tripId, refund[0].id, 'UPI-REFUND'))
    await as('Organiser', (q, uid) => approveSettlement(q, uid, tripId))
    const fin = await as('Member1', async (q, uid) => expenseBoard(q, await loadTrip(q, uid, tripId)))
    expect(fin.settlement.status).toBe('approved')
    expect(fin.balances.find((b) => b.memberId === m13)!.net).toBe(0) // refund paid, nothing more owed
    const txSum = new Map<string, number>()
    for (const t of fin.settlementTx) { txSum.set(t.from_member_id, (txSum.get(t.from_member_id) ?? 0) + t.amount); txSum.set(t.to_member_id, (txSum.get(t.to_member_id) ?? 0) - t.amount) }
    for (const b of fin.balances) expect((txSum.get(b.memberId) ?? 0) + b.net).toBe(0)
    // the ledger is frozen once approved
    await expect(as('Member1', (q, uid) => addExpense(q, uid, tripId, { title: 'Late', amount: R(10), kind: 'group' }))).rejects.toThrow(/settlement is approved/)
  })

  it('18-19. memories: uploads, duplicates, permissions', async () => {
    let data = await as('Member1', async (q, uid) => mediaData(q, await loadTrip(q, uid, tripId)))
    const group = data.folders.find((f: any) => f.kind === 'group'), mine = data.folders.find((f: any) => f.name === 'Member1'), other = data.folders.find((f: any) => f.name === 'Member2')
    expect(data.folders.filter((f: any) => f.kind === 'day')).toHaveLength(3)
    await as('Member1', (q, uid) => uploadMedia(q, uid, tripId, group.id, { name: 'a.png', type: 'image/png', data: png(10) }, 'Group shot'))
    await as('Member1', (q, uid) => uploadMedia(q, uid, tripId, mine.id, { name: 'b.png', type: 'image/png', data: png(11) }))
    // EDGE: duplicate upload
    await expect(as('Member2', (q, uid) => uploadMedia(q, uid, tripId, group.id, { name: 'copy.png', type: 'image/png', data: png(10) }))).rejects.toThrow(/already in the trip library/)
    await expect(as('Member1', (q, uid) => uploadMedia(q, uid, tripId, other.id, { name: 'c.png', type: 'image/png', data: png(12) }))).rejects.toThrow() // someone else's folder
    await expect(as('Member1', (q, uid) => uploadMedia(q, uid, tripId, group.id, { name: 'evil.png', type: 'image/png', data: Buffer.from('<script>') }))).rejects.toThrow(/do not match/)
    await expect(as('Member1', (q, uid) => uploadMedia(q, uid, tripId, group.id, { name: 'x.exe', type: 'application/x-msdownload', data: Buffer.from('MZ') }))).rejects.toThrow(/only photos/)
    expect(await as('Outsider', (q) => q(`select * from media_files where trip_id = $1`, [tripId]))).toHaveLength(0)
    data = await as('Member2', async (q, uid) => mediaData(q, await loadTrip(q, uid, tripId)))
    expect(data.files).toHaveLength(2)
    await as('Organiser', (q, uid) => setFolderVisibility(q, uid, tripId, mine.id, false)) // restrict Member1's folder
    data = await as('Member2', async (q, uid) => mediaData(q, await loadTrip(q, uid, tripId)))
    expect(data.files).toHaveLength(1)
    data = await as('Member1', async (q, uid) => mediaData(q, await loadTrip(q, uid, tripId)))
    expect(data.files).toHaveLength(2) // the owner still sees their own
  })

  it('AI assistant: answers from trip data, proposes governed actions, organiser approval is logged', async () => {
    const a = await chat(users.Member1, tripId, 'Who has not paid the advance?')
    expect(a.engine).toBe('offline')
    expect(a.reply).toMatch(/Member3/)
    const b = await chat(users.Organiser, tripId, 'Create a packing reminder for everyone')
    expect(b.reply).toMatch(/approval request/)
    let log = await as('Organiser', (q) => actionLog(q, tripId))
    expect(log[0]).toMatchObject({ action_type: 'send_reminder', status: 'pending_approval' })
    await expect(as('Member1', (q, uid) => decideAction(q, uid, tripId, log[0].id, true))).rejects.toThrow(/Only the organiser/)
    const res = await as('Organiser', (q, uid) => decideAction(q, uid, tripId, log[0].id, true))
    expect(res).toMatch(/Delivered in-app/)
    log = await as('Member1', (q) => actionLog(q, tripId))
    expect(log[0]).toMatchObject({ status: 'executed', decided_by: users.Organiser })
    expect(await as('Member2', (q) => q(`select * from ai_messages where trip_id = $1`, [tripId]))).toHaveLength(0) // conversations are private
  })

  it('20. feedback, final report, closure makes the trip a read-only archive', async () => {
    await as('Member1', (q, uid) => submitFeedback(q, uid, tripId, { rating: 5, highlights: 'Bonfire' }))
    await as('Member2', (q, uid) => submitFeedback(q, uid, tripId, { rating: 4 }))
    await expect(as('Member1', (q, uid) => closeTrip(q, uid, tripId))).rejects.toThrow(/Only the organiser/)
    await as('Organiser', (q, uid) => closeTrip(q, uid, tripId))
    const rep = await as('Member1', async (q, uid) => reportData(q, await loadTrip(q, uid, tripId)))
    expect(rep.avgRating).toBe(4.5)
    expect(rep.participants).toHaveLength(14)
    expect(rep.variance.actual).toBe(rep.board.totals.group)
    expect(rep.media.files).toBe(2)
    // archive: nothing can be written any more, by anyone
    await expect(as('Organiser', (q, uid) => updateTrip(q, uid, tripId, { name: 'Renamed' }))).rejects.toThrow()
    await expect(as('Organiser', (q, uid) => updateSettings(q, uid, tripId, { min_participants: 3 }))).rejects.toThrow()
    await expect(as('Member1', (q, uid) => respond(q, uid, tripId, { status: 'withdrawn' }))).rejects.toThrow()
    await expect(as('Member1', async (q, uid) => uploadMedia(q, uid, tripId, (await mediaData(q, await loadTrip(q, uid, tripId))).folders[0].id, { name: 'z.png', type: 'image/png', data: png(99) }))).rejects.toThrow()
    await as('Member3', (q, uid) => submitFeedback(q, uid, tripId, { rating: 5 })) // feedback stays open
  })
})

describe('sample data', () => {
  it('seeds a consistent Yercaud trip', async () => {
    const { tripId: sample, users: U } = await asSystem((q) => seedSampleTrip(q))
    const ctx = await asUser(U.Arun, (q) => loadTrip(q, U.Arun, sample))
    expect(ctx.trip.is_sample).toBe(true)
    expect(confirmedMembers(ctx.members)).toHaveLength(15)
    const b = await asUser(U.Arun, (q) => budgetData(q, ctx))
    expect(b.summary.targetTotal).toBe(R(135000))
    expect(b.summary.overBudget).toBe(false)
    const l = await asUser(U.Priya, async (q) => ledgerData(q, await loadTrip(q, U.Priya, sample)))
    expect(l.totals.paid).toBe(R(123000))
    expect(l.totals.awaiting).toBe(R(6000))
    const board = await asUser(U.Arun, (q) => expenseBoard(q, ctx))
    expect(board.totals.group).toBe(R(93090))
    expect(board.totals.poolLeft).toBe(R(51000))
    for (const v of applyTransfers(board.balances, board.transfers).values()) expect(v).toBe(0)
    const prefs = await asUser(U.Arun, (q) => preferenceAnalysis(q, ctx))
    const pct = (o: string) => prefs.analysis.stats.find((s) => s.option === o)!.pct
    expect([pct('Hill station'), pct('Private villa'), pct('Bonfire'), pct('Sightseeing'), pct('Adventure')]).toEqual([80, 73, 67, 60, 40])
    const reply = await chat(U.Arun, sample, 'What is our next activity?')
    expect(reply.reply).toMatch(/Lunch at the villa/)
  })
})
