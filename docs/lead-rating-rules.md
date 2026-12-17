# Lead Rating Rules — Build Plan

> **Status:** built 2026-11-21 (Activities note added 2026-11-25). Code: `backend-crm/src/modules/leads/lead.rating.ts` (rules, pure),
> `lead.followUp.ts` (save rules), `lead.ageing.ts` + `src/jobs/workers/leadRating.worker.ts` (nightly ageing);
> frontend `src/utils/leadRating.ts`, `components/settings/form-customization/RatingRulesPanel.tsx`. Data model in
> [database-design.md](database-design.md), endpoints in [api-plan.md](api-plan.md), the job in
> [system-design.md](system-design.md).

Leads get an automatic **Rating** (Hot / Warm / Cold) worked out by the server from the follow-up the user records.
Admins set the day and attempt limits in Form Builder.

## 1. Terms

| Term | What it is |
| --- | --- |
| **Rating** | `Lead.rating`: `Hot` / `Warm` / `Cold`. Set only by the server. **Not on any form and not a Form Builder field.** Shown in the leads list (column, Hot Leads pill, filter), the drawer badge and the follow-up history. |
| **Lead Type** | `Lead.leadType`: the admin dropdown `lead_type` (Inbound / Outbound / Marketing). Unrelated to Rating, untouched by this work. |
| **Customer Response** | The outcome of a follow-up, picked from **our own dropdown**: whatever list the leads `customerResponse` field is linked to (today `lead_customer_response`, the leads' own list: opportunities and activities have separate lists). Admins add, rename and delete its options; **each option carries its own rating rule**. Code reads the list through the field's link, never a hard-coded key. An **Activity**'s Customer Response (Calendar Phase 1) never changes a lead's Rating, its follow-up or its counter, even when the activity is related to the lead: only a follow-up recorded on the lead itself does. |
| **Status** | The admin dropdown `lead_status`. Each option gets a **"Closes the lead"** switch (Lost). `Converted` (set only by Convert) always closes. A new lead starts in `New`; editing a lead still in `New` moves it to `In Process` (system option, CRM-188). |
| **Follow-up state** | *Scheduled* / *Overdue*: worked out from the next follow-up against now, never stored. A lead can be Hot and Overdue. |
| **Day** | An IST calendar day (`BUSINESS_TIMEZONE`), not 24-hour blocks. Times only decide whether a follow-up is in the future. |

## 2. Rules

### 2.1 Rule types (one per Customer Response option)

| Rule | Counts | Hot | Warm | Cold |
| --- | --- | --- | --- | --- |
| **Follow-up gap** | Days from the day the response is recorded to the next follow-up date | 0 – N days | up to M days | after M |
| **Days since response** | Days since the response was recorded; ages every night | first N days | up to day M | after M |
| **Unanswered calls** | Consecutive responses with this rule, counting this one | 1 – N calls | up to M calls | after M |
| **Always** | — | one fixed Rating | | |

- Hot can be **Off** (the rule starts at Warm). Warm can be **Off** (Hot then straight to Cold) or **No limit** (never Cold).
- **Cold is not a dropdown.** It is "everything after Warm" and shown read-only, so the three ranges never leave a gap
  or overlap.
- Checks on save in Form Builder: Hot's limit is below Warm's; days 0–365, calls 1–50; an Always rule names one Rating.
- An option with no rule yet (for example one an admin just added) uses **Follow-up gap, Hot 0–5 days, Warm no limit**
  until the admin changes it.
- Rule changes apply from the next save. Leads ageing under *Days since response* keep the limits they started with.

### 2.2 New-lead rule

The days from the creation date to the first follow-up date: **Hot 0–5 days, Warm after** (Warm: no limit), editable the
same way. Example: created 20 Nov → follow-up 20–25 Nov is Hot, 26 Nov onwards is Warm.

### 2.3 Starting rules for the leads' Customer Response options

The leads' own list `lead_customer_response`. Opportunities have a separate list with the same starting values
(`opportunity_customer_response`, where each option lists the Sales Stages it fits, Form Builder › Opportunities ›
Response Rules); the two are configured independently. Start-up seeding splits the older shared list
(`shared_customer_response`) into the two, keeping the admin's options and rules. Set in setup; the admin can change all of
them in Form Builder › Leads › Rating Rules.

| Option | Rule | Hot | Warm | Cold | Why |
| --- | --- | --- | --- | --- | --- |
| Interested | Follow-up gap | 0–7 days | 8–30 days | 31+ days | Buying signal; cools if the next step is pushed out |
| Need More Information | Follow-up gap | 0–3 days | 4–15 days | 16+ days | Engaged; the info has to go out quickly |
| Requested Quotation | Days since response | days 0–10 | days 11–30 | day 31+ | Strongest signal; ages nightly until a new response |
| Requested Demo | Follow-up gap | 0–7 days | 8–21 days | 22+ days | Hot when the demo is booked within a week |
| Under Discussion | Days since response | days 0–7 | days 8–21 | day 22+ | Decision in progress; ages if nothing is recorded |
| Call Back Later | Follow-up gap | 0–3 days | 4–30 days | 31+ days | A near call-back keeps it Hot |
| Not Interested | Always | | | Cold | Dead end |
| Price Issue | Follow-up gap | Off | 0–15 days | 16+ days | Objection: never Hot |
| Using Other Software | Always | | | Cold | Lost to a competitor |
| No Requirement | Always | | | Cold | Dead end |
| Requirement in Future | Follow-up gap | Off | 0–60 days | 61+ days | Nurture: Warm while the follow-up is within two months |
| No Response | Unanswered calls | 1–2 | 3–4 | 5+ | Shares the counter with Not Reachable |
| Wrong Number | Always | | | Cold | Bad data |
| Not Reachable | Unanswered calls | 1–2 | 3–4 | 5+ | Shares the counter with No Response |
| Do Not Contact | Always | | | Cold | Customer opted out |

Leads that recorded a response from the old list keep that text on the record and in their history; their Rating keeps
following the rule it was set with until the next follow-up is recorded with one of the options above.

"Closes the lead" starts on for **Dead** (and `Unqualified / Lost` in the seed defaults).

### 2.4 Unanswered-call counter

`Lead.unansweredCalls`. A response with the *Unanswered calls* rule adds 1; **any other response resets it to 0**.
An overdue follow-up, a details-only edit, the nightly job and a rejected save never touch it.

## 3. Save logic (server is the source of truth; one transaction per save)

A rejected save changes nothing: no Rating, counter or history change.

| Save | Rules |
| --- | --- |
| **Create** | Next follow-up **date and time required** and **strictly later than now** while Next Followup Date is required in Form Builder (the default; since CRM-604 an admin may make it optional or hide it, as on opportunities: then it may stay empty, and one that is given must still be later than now; a lead without one rates by the new-lead rule as Warm). Rating from the new-lead rule; `rating` sent by a client is ignored. Counter 0. |
| **Edit, no Customer Response** | Since CRM-540 the lead form has **no details-only edit**: every edit of an open lead (and every close or reopen) must record a follow-up with a Customer Response (*"Customer Response is required."*). The form always sends `customerResponse`; the server refuses it empty. Only a closed lead that stays closed may save without one (follow-up, Rating and counter stay; no history entry). Remarks typed without a response are refused (*"Pick a Customer Response to record these remarks."*). Bulk updates and import updates send no `customerResponse` and still change details only; the server refuses a changed follow-up there (*"Pick a Customer Response to change the next follow-up."*). |
| **Edit, Customer Response picked** (follow-up recorded) | Body carries `followUpDecision: 'keep' \| 'new'` from the existing popup. **keep**: the saved follow-up must still be later than now **at save time**, else 400 *"The current follow-up has passed. Schedule a new one."*; the slot must equal the saved one. **new**: date + time required, later than now (with Next Followup Date optional or hidden in Form Builder, CRM-604, both may stay empty: the lead then has no next follow-up, and a *Follow-up gap* response rates Warm, *"No next follow-up after …"*; the form asks nothing about a hidden field, keeping the saved follow-up while it is still ahead). Then: the response's rule sets the Rating, the counter moves (2.4), the ageing snapshot is set or cleared, and a `FOLLOW_UP` history row is written. |
| **Edit to a closing status** (Lost) | Customer Response + Remarks required. The current Rating is worked out first (applying ageing up to today), then **kept as it is**. Next follow-up cleared, ageing cleared, no Keep/New popup. |
| **Reopen** (closing → open status) | Must record a follow-up with a **new** follow-up (there is nothing to keep); the Rating follows the response's rule. |
| **Convert** (Purchased) | Same as closing: work out the current Rating, keep it, clear ageing. |
| **Import** | Rows are new leads: Rating from the new-lead rule, import date → the row's follow-up date. The template has no follow-up column, so imported leads are due today and rate Hot under the default rule (a past or missing date would give Warm). |

**Follow-up activities** (as of 2026-11-26, Calendar Phase 2 P2-4). A save that sets, moves, keeps or clears the lead's
next follow-up also writes the lead's follow-up activity (Activities, reminders, the calendar). Rating, `ratingReason`,
the unanswered-call counter and the nightly ageing keep reading the lead's own fields: the follow-up activity, and a
move of it in a calendar (P2-5, written back to `nextFollowupDate` / `nextFollowupTime` without a Follow-up History
row), never change the Rating.

### Nightly ageing

A BullMQ repeatable job at **00:05 IST** re-rates open leads whose `ratingAgeingFrom` is set (Hot → Warm → Cold by
their snapshot limits), writes only changed rows and logs each change as `system` in the history. The worker also runs
it once at start-up to catch up (Redis is optional in dev; with no worker running, ratings age at the next run).

## 4. Data model

| Change | Detail |
| --- | --- |
| `Lead.rating` | **Done** (migration `20261120200000_lead_rating`): `NVARCHAR(10)`, indexed. |
| `Lead.unansweredCalls` | `INT NOT NULL DEFAULT 0` |
| `Lead.ratingReason` | `NVARCHAR(200)`, why the current Rating, e.g. *Follow-up in 3 days after "Call Back Later"*. Drawer tooltip and history. |
| `Lead.ratingAgeingFrom`, `ratingAgeingJson` | Snapshot of a *Days since response* rule: the response's IST day (`DATE`) and `{ limits: { hot, warm }, response }`. Both null otherwise. The reason reads *Ageing since "…" on 20 Nov 2026*, so it only changes with the Rating. |
| `ModuleSetting` (new table) | `module`, `key` (unique together), `valueJson`, `updatedBy`, `updatedAt`. Holds the new-lead rule (`leads` / `ratingNewLead`). |
| Customer Response option `metaJson` | `{ "ratingRule": { "rule": "followUpGap" \| "daysSinceResponse" \| "unansweredCalls" \| "always", "hot": n \| null, "warm": n \| "noLimit" \| null, "rating": "Hot" \| "Warm" \| "Cold" } }`. Follows the option on rename; goes away with it on delete. |
| Status option `metaJson` | `{ "closesLead": true }` |
| `AuditLog` action `FOLLOW_UP` | One row per recorded follow-up, written in the save's transaction: the usual field diff plus a `followUp` block with response, remarks, previous and new follow-up, kept or rescheduled, Rating from → to, unanswered calls, reason, employee, time. The audit timeline shows it like an `UPDATE`; the follow-up history reads the block (older rows keep the current diff-based rebuild). |
| Backfill | Open leads get a Rating from the new-lead rule (today → their next follow-up; none or past → Warm). Closed and converted leads stay empty. |

## 5. API

- `POST /api/leads`: the create rules above; new 400 messages for a missing time and a follow-up that isn't later than now.
- `PATCH /api/leads/:id`: optional `followUpDecision`; the edit rules above.
- `POST /api/leads/:id/convert`: freezes the Rating.
- `GET /api/leads`: `rating` filter and sort.
- Form configs: option `meta` validated for `ratingRule` / `closesLead`; the new-lead rule is
  `PUT /api/form-configs/modules/leads/settings/ratingNewLead` `{ value: { hot, warm } }` (admin) and comes back in
  `GET /api/form-configs` as `moduleSettings.leads.ratingNewLead`; audited in the Form Builder trail.

## 6. Frontend

- **Lead form**: no Rating input anywhere. Create: follow-up date + time required, checked against the clock again on
  Save. Edit: Customer Response optional; the follow-up fields stay locked until a response is picked; picking one opens
  the existing Keep/New popup (never preselected, Keep hidden when the follow-up is missing or past). A closing status
  hides and clears the follow-up fields and skips the popup. After saving, the toast names the new Rating.
- **Leads list**: Rating column (Hot red, Warm amber, Cold neutral), Hot Leads pill on `rating` (**done**), new
  **Overdue** pill next to Followup Today, and "today" worked out in IST.
- **Drawer**: Rating badge with the reason as a tooltip; Lead Type as its own plain badge (**done**).
- **Follow-up history panel**: each entry shows Rating from → to and the unanswered-call count.
- **Form Builder → Leads → new "Rating Rules" tab** (next to Dropdowns / Form Fields & Sections / Live Preview):

  ```
  NEW LEADS  (days from creation to first follow-up)
    Hot 0 – [5 v] days    Warm [No limit v]    Cold: never

  FOLLOW-UPS  (one row per Customer Response option, live from Dropdowns)
    Response                     Rule                   Hot        Warm          Cold
    Interested                   [Follow-up gap      v]  0–[7 v]    [30 v]        31+ days
    Requested Quotation          [Days since response v] 0–[10 v]   [30 v]        31+ days
    No Response                  [Unanswered calls   v]  1–[2 v]    [4 v]         5+ calls
    Not interested               [Always             v]  [Cold v]
  ```

  Changes go into the page's existing draft and are saved with **Save Changes**. A "Manage options" link opens the
  Customer Response list in Dropdowns. A third card, "Statuses that close a lead", holds the "Closes the lead" switch
  of each Status option (Converted always on), so all the lead's rules sit in one tab.

## 7. Build order

1. **Rating calculator** — pure module (`backend-crm/src/modules/leads/lead.rating.ts`) with unit tests for every
   boundary in section 8. Frontend reuses the same rules for the Form Builder preview text only.
2. **Schema** — the Lead columns, `ModuleSetting`, the starting rules (2.3), "Closes the lead" on Dead, and the backfill.
3. **Server saves** — create, edit (details-only, follow-up, close, reopen), convert and import; `FOLLOW_UP` history;
   form-config checks for the rule meta; the new-lead rule endpoint.
4. **Nightly ageing job** — queue, worker, start-up catch-up, docs.
5. **Lead form, list, drawer, history panel.**
6. **Form Builder "Rating Rules" tab** and the Status switch.
7. **Docs and checks** — the four living docs plus `field-locking-policy.md`; backend typecheck + tests, frontend
   typecheck; run the section 8 scenarios in the browser.

## 8. Scenarios to test

- Create on 20 Nov with a follow-up on 25 Nov → Hot; on 26 Nov → Warm. A follow-up at the current minute or earlier,
  or with no time, is refused.
- "Call Back Later" with a new follow-up 3 days out → Hot; 4 days → Warm; 31 days → Cold.
- "Requested Quotation" recorded on day 0 → Hot; the nightly job makes it Warm on day 11 and Cold on day 31.
- "No Response", "No Response", "Not Reachable", "No Response", "Not Reachable" in a row → Hot, Hot, Warm, Warm, Cold;
  then any other response resets the count to 0.
- An overdue follow-up alone never changes the counter or the Rating.
- Keep chosen, then the follow-up passes before Save → save refused; switching to a new follow-up saves.
- Editing only the phone number → no history entry; Rating and counter unchanged.
- Status → Dead on an ageing Warm lead → stays Warm, follow-up cleared, no popup; Convert behaves the same.
- A refused save leaves the Rating, counter and history as they were.
- An admin adds a Customer Response option → it rates with the default until a rule is set; renaming keeps the rule;
  deleting removes it without touching existing leads.
