# Test results

Run on 29 Dec 2026, Node 22, demo mode (embedded Postgres with the production migrations and RLS).

| Check | Result |
| --- | --- |
| `npm test` | 27 of 27 passed (16 unit, 11 workflow) |
| `npm run typecheck` | clean |
| `npm run build` | succeeds, 26 routes |
| Browser sweep, organiser, 1440 px, all 15 trip pages | HTTP 200, no script errors, no horizontal overflow |
| Browser sweep, member, 390 px, all trip pages | same; `/manage` correctly returns 404 for a member |
| Browser walk-through of a brand-new trip (below) | all 21 steps behaved as expected |

## Automated: `tests/engine.test.ts`

Money parsing; equal, selected, custom and percentage splits always summing to the amount; the brief's own example (dinner ₹3,000, fuel ₹1,500, personal ₹800); the advance pool; a withdrawn member with a pending refund and a retained amount; rejection of an unsplit expense; minimum-transfer search beating the greedy answer; 200 random ledgers that must clear exactly in at most n−1 transfers; budget summary and overrun; payment status from verified money only; preference percentages and protected needs; destination scoring explanations.

## Automated: `tests/workflow.test.ts`

Every call runs as a specific signed-in user under RLS.

1. Organiser creates a trip and 15 personal invitations; 15 members join by link. A non-member cannot see the trip; a used personal link is refused; members cannot read invitation tokens.
2. Confirmation without accepting terms is refused. Tentative is never counted. The organiser cannot confirm for someone, through the service or with raw SQL. A member cannot promote themselves or edit another member. Consent records are visible only to their owner and the organiser.
3. Preferences: totals are the same for members and organiser; individual answers and restrictions are organiser-only.
4. Date and destination votes; declined members cannot vote; only the organiser finalises. Finalising re-opens consent for confirmed members. **Edge: a confirmed date changes** — terms version increments, 13 members flagged to reconfirm, three audit entries.
5. Budget maths (quoted beats estimated, personal lines excluded, contingency, per-person). Advance requests. A submitted payment with proof is not counted until verified. Members cannot verify, self-insert a verified payment, or record for someone else. Verified amounts are immutable. **Edge: partial payment**, rejected payment, audit trail counts.
6. Itinerary draft; a locked activity survives regeneration; members cannot edit. **Edge: organiser edits a published itinerary** — flagged and audited. "Booked" without a reference is refused by service and database. Task status limited to assignee or organiser. Packing list. Reminders go only to people who owe; inboxes are private.
7. Live mode. **Edge: member withdraws after paying an advance** (refund capped at what was paid; ₹2,000 pending, ₹1,000 retained and shared). **Edge: member joins late** (one new schedule, nobody else touched). Equal split; **edge: selected-members split**; **edge: one member pays for several with custom amounts**; percentage split; pool spending organiser-only; bad splits refused by service and by the database constraint trigger; personal expenses invisible to everyone else including the organiser; correction with before/after audit; void instead of delete. Balances sum to zero and specific balances match hand calculations. **Edge: group exceeds the budget.** Settlement cannot be approved by a member or while payments await verification; after approval the stored transfers clear every balance and the ledger is frozen.
8. Media: upload to group and own folder; **edge: duplicate file** refused; other member's folder refused; wrong magic bytes and disallowed types refused; non-member sees nothing; a restricted folder is hidden from other members but not its owner.
9. Assistant (offline engine): answers from trip data; a governed action becomes an approval request; a member cannot approve; organiser approval executes it and is logged; conversations are private.
10. Feedback, report figures, closure by organiser only; after closing every write is refused while feedback stays open.
11. Sample trip seed: 15 confirmed, ₹1,35,000 target, ₹1,23,000 verified, ₹93,090 group spend, ₹51,000 left in the pool, preference percentages 80/73/67/60/40, settlement clears exactly.

## By hand, in a real browser (Chrome, Playwright-driven)

Create persona → 4-step wizard → invitation link → public preview → second persona joins on a phone-sized screen → confirm refused without consent, accepted with it → preferences → date vote and ranking → member blocked from organiser settings (404) → organiser approves plan, member sees the reconfirm banner and reconfirms → advance request → member records payment (no Verify button for them) → organiser verifies → template itinerary, publish → Live stage → quick expense from Live page → settlement figure → offline assistant answer → photo upload with progress → duplicate rejected → settlement approved → trip closed and shown as read-only archive.

## Not tested

Anything that needs a real external account: Supabase Auth and Storage, a hosted Postgres, the Claude API (chat tools and AI itinerary), Resend, WhatsApp, Razorpay, Vercel deployment. Also not tested: Safari and Firefox, screen readers, very large trips (more than 18 non-zero balances uses the greedy settlement path, covered only by the random test's smaller sizes), and concurrent edits by several people at once.
