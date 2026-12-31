# Nandini CRM — API Plan

> **Status:** living document. Lists every endpoint of `backend-crm` as of 2026-12-31 (CRM-761: tickets sort by number through a stored value, `GET /tickets?sortBy=ticketNumber` included, §1.2a; CRM-764: an organization’s opportunities by product; CRM-747: `/api/employee-360/…/away`, `/hand-over` and `/hand-over/undo` (§2.34), `handed` in `away` of the list, notification `work_handed_over`; CRM-745 and CRM-746: Employee 360, §2.34: `/api/employee-360`, `employees` in the `access` of `/auth/me`; CRM-742: `GET /pulse/signed-in-as` (§2.32), `signedInAs` and `signedInAsTotal` on `GET /pulse/people/:username/day`; CRM-729 to CRM-731: `GET /pulse/overview`, `GET /pulse/exports` and `POST /pulse/print` (§2.32), `level` high \| medium \| low \| inactive and `limits` on `GET /pulse/usage`; CRM-728: `/api/pulse/location` (§2.32), `locating` and `locates` on `GET /pulse/me`, `location` in a role's `pulse`; CRM-725: `GET /pulse/people/:username/day` takes `from` and `to`, and answers `period`, `rows`, `open` and `momentsTotal`; CRM-724: no Pulse route, nor the alerts `many_records` and `new_device`, tells of somebody above the caller; CRM-721: Pulse recording is auto-on for everyone, `notice` dropped from `GET /pulse/me`, `POST /pulse/notice/accept` and `GET /pulse/notice/people` removed; as of 2026-12-26 CRM-719: `years` and `notBought` on the 360; CRM-718: `GET /customer-360/health` and `/health/export`, `health` on the 360; CRM-717: Customer 360, §2.33: `/api/customer-360`; CRM-715: `GET /pulse/neglected`, `POST /pulse/people/:username/remind` takes a neglected record; CRM-714: `GET /pulse/usage`; CRM-713: `GET` / `PUT /pulse/goals`, `setsGoals` on `/pulse/me`, `goals` on the Pulse screens; CRM-712: rules `recordsOpened` and `newDevice` in `security.alertRules`, alerts `many_records` and `new_device`, notification and email `new_sign_in`; CRM-711: `GET /pulse/views`, `canExport` / `manages` on `/pulse/me`, `pulse` on roles and `access`; as of 2026-12-25: CRM-707: `POST /sub-opportunities/:id/close-won` takes no invoice number or date; as of 2026-12-24: Pulse, §2.32: `/api/pulse`; as of 2026-12-23: dashlets, §2.21: `boards` in `GET /dashboards`, the built-in tabs in `/dashboards/:id/layout`, `POST /dashboards/widget-export`, periods ahead of today; as of 2026-12-22: the redesigned Dashboard page, §2.21: `/dashboards/screens/:key` and `/dashboards/records` replace `/home` (GET), `/my-day`, `/team-board`, `/pipeline`, `/billing`, `/renewals` and `/goals/progress`; as of 2026-12-16: CRM-583/584: catalog fields carry `from`, at most 10 custom fields on per module; CRM-574: `GET /search/settings`, `GET /admin/global-search/catalog`, setting `customization.globalSearch`, `/search` `modules` and per-module suggestions; CRM-572: company setting `documents.fileNames`, record PDF file names; as of 2026-12-08: CRM-311: `/development-projects/:id/close`, `/reopen` and `/timeline`; CRM-310: development project bell kinds, `developmentProjects.reminders` setting, `dev_project_update` / `dev_project_reminder` email templates; CRM-309: `/development-projects` version loop; CRM-307: `/development-projects`, `/files` module `development-projects`; earlier, as of 2026-12-05: DAT-05 PR A: `/admin/exports`, role `exportRowLimit`; DAT-04 PR E: `/import/mappings`; DAT-04 PR C: `POST /import/:entity/preview`; DAT-04 PR D: "Undo this import",
> `GET|POST /api/admin/imports/:id/undo`, `POST /:id/undo/cancel` (§2.11), `actions.undoImport` on IMPORT audit entries;
> DAT-04 PR A: Import history
> `/api/admin/imports` (§2.11), `POST /import/:entity` takes `headers` / `mapping` / `mappingId`, import job status
> answered from the ImportRun once the job is gone, `updatedCount` / `unchangedCount`; earlier, as of 2026-12-04, DAT-01 PR B: `POST /import/:entity` takes `duplicates.onWarn`, results carry `skipped` / `warnedCreated`, import jobs `skippedCount`; earlier, as of 2026-11-27: Products: `GET /products/manufacturers`, `category` → `productCategory`, no `taxType`, new manufacturers join the Manufacturer dropdown; Referrals: Company Name replaces Organization Name; through Calendar Phase 2 P2-2b, admin-managed calendar
> connections: `/api/calendar-connections` is read-only own status, the per-user OAuth routes and the admin connection
> routes are gone, People gained the calendar routes; P2-4: lead / opportunity follow-ups create activities
> (`origin`, `lockedFields`, `409 FOLLOW_UP_ACTIVITY_LOCKED`, the follow-up side effects of lead / opportunity saves); P2-3b: `ActivityView.calendar`, the
> `calendar_sync_error` / `calendar_invites_held` / `integration_secret_expiring` notifications, the calendar worker's heartbeat; P2-3c: the activity calendar actions (`/calendar-sync/retry`, `/calendar-sync/send-invites`), `CalendarItem.syncState`, own calendar `backfill`, admin `workerStatus` / `syncEnabled`; P2-1: `/api/admin/integrations`, Admin › API
> Integrations; Profile Phase 1: `/api/me` (My Profile), `/api/user-photos` and `POST /api/auth/change-password`; and
> Profile Phase 2: `/api/admin/users` (Admin › Users) with the must-change-password claim; Profile Phase 3:
> `/api/me/preferences` (My Profile › Notifications); Profile Phase 5: `/api/company-formats` (Admin › Company formats), with PR5b's audit field values in the company formats; P2-6: `GET /api/activities/busy`, colleagues' busy times; Calendar Phase 4: booking links, `/api/booking-links` and the public
> `/api/public/booking`; P2-5: calendar changes come back (`POST /api/calendar-connections/sync`, admin
> `POST /api/admin/integrations/people/:username/calendar/sync`, own calendar `syncHours`); P2-7: calendar webhooks `/api/webhooks/*` and the admin webhook status fields; P2-8: customer meetings from the calendar, replies both ways, `EXTERNAL_EVENT_LOCKED`, the per-person `importMeetings`; Calendar Phase 3 P3-1: video meetings, `videoMeeting` on activity writes, `GET /api/activities/video-options`, `POST /api/activities/:id/conference/retry`; Calendar Phase 4: recurring activities, `repeat` on activity writes, `?scope=this|following|all`,
> `ActivityView.series`, `CalendarItem.seriesId`; P2-8 merged with P3-1 and recurring activities (`videoMeeting` locked on meetings organized outside the CRM, imported meetings never repeat); Calendar Phase 4
> email logging: `/api/email-logs` and `/api/admin/email-logging`; booking links' default video meeting: `videoMeeting` on
> `/api/booking-links`, `videoMeeting` / `video` on the public booking page, as of 2026-11-27; SEC-11c "Sign in as":
> `POST /api/admin/users/:id/impersonate`, `POST /api/auth/impersonation/return`, `impersonator` on `/auth/me`, the
> `imp` claim, `impersonatedBy` on sessions and audit entries, `403 IMPERSONATION_FORBIDDEN`, as of 2026-12-02)
> plus the planned ones.
> When you add, change or remove a route, update this file in the same change (the route files'
> header comments are the per-module source of truth; keep them in step too).
> Related: [System design](system-design.md) · [Database design](database-design.md) · [Build plan](build-plan.md)

---

## 1. Conventions

| Topic | Rule |
| --- | --- |
| Base URL | `http(s)://<host>:8008/api`. The web app calls `/api` on its own origin and Next.js forwards it to the API (CRM-154, no CORS preflight); `NEXT_PUBLIC_API_URL` or `NEXT_PUBLIC_API_MODE=direct` call the API directly ([system design §2](system-design.md#2-high-level-architecture)) |
| Compression | Responses of 1 KB and more are compressed when the client sends `Accept-Encoding` (`br`, `gzip` or `deflate`); never `text/event-stream`, PDFs, Office files, zips, images, audio or video. Cross-origin preflights answer `Access-Control-Max-Age: 7200` |
| Format | JSON in and out. PDFs and images are binary |
| Auth | httpOnly cookie `token` (JWT) set by login; `Authorization: Bearer <jwt>` also accepted. All routes except `/auth/login`, `/auth/logout`, `/health`, `/config-version`, the public booking page (`/public/booking`) and the calendar webhooks (`/webhooks/*`, P2-7: no session, no CSRF, but **signature-verified**, §2.8) require it |
| Start-up reads | The web app sends `GET /auth/me` and its configuration reads (`/form-configs`, `/scorecards`, `/document-series/shown-modules`, `/lookups/*`, `/company-formats`) in parallel at start-up, all cookie-authenticated (CRM-158); a `401` on any of them is the signed-out answer, which the app does not retry |
| Web app pages | Not API routes, but they read the same cookie: the Next.js proxy (`frontend-crm/src/proxy.ts`, CRM-155) redirects a page request without the `token` cookie to `/login?next=<path and query>` before rendering; `/`, `/login`, `/forgot-password`, `/set-password` and `/book/<slug>` are public. Renaming the cookie (`COOKIE.NAME`) means changing it there too |
| Roles | 🔐 = roles with the admin panel only (Admin › Roles). Each module route needs the role's permission for its action, and at **Own** data is row-scoped to the records the user is assigned to or created; a "global role" below means a role at **All** for that action (see §2.7 Roles and [system design §3.6](system-design.md#36-security-model)) |
| Body limits | 1 MB default; `/webhooks/microsoft/*` 256 KB JSON, `/webhooks/google/calendar` 16 KB (no body read); `/import` 10 MB; `/files` 25 MB + 64 KB (a multipart form, streamed; `413 PAYLOAD_TOO_LARGE` over it); `/pdf-templates`, `/pdf-assets`, `/pdf-saved-items` 2 MB |
| Validation | Zod; unknown sort fields fall back to the default instead of erroring |
| IDs | UUID strings (users: integer) |
| Deletes | Soft deletes for business records (`isDeleted`), hard deletes only for personal / config data where noted |
| Updates | `PUT /:id` takes a **partial** record merged onto the stored one; `PATCH /:id` is an alias |
| Time zone | Wall-clock inputs (ticket due dates, contract renewal reminders) and audit display times use `BUSINESS_TIMEZONE` (default `Asia/Kolkata`). Activities are the exception: their times are true instants, sent and returned as ISO strings with a zone (`…Z` or `+05:30`), and all-day ones as business-timezone days (§2.2a) |
| Request id | Every response carries `X-Request-Id` (exposed to the browser); the same id is the log line's `req.id` and every audit entry the request wrote |
| Audit headers | The web app sends `X-CRM-Client: web` (audit `source` = `UI`, otherwise `API`) and `X-CRM-Page: <screen path>` (audit `page`; path only, no query string) |

### 1.1 Response envelopes

```jsonc
// Single item / mutation
{ "success": true, "data": { … }, "message": "Lead updated successfully" }

// Paginated list
{ "success": true, "data": [ … ], "total": 412, "page": 1, "limit": 25 }

// Error (any status ≥ 400)
{ "status": "error", "code": "VALIDATION_ERROR", "message": "GST No is required.",
  "errors": [ { "message": "GST Number is required.", "path": ["gstNumber"] } ] }

// A lead, contact or organization merged into another (DAT-02): GET /:id answers 404 with where it went
{ "status": "error", "code": "RECORD_MERGED", "message": "LD-0012 was merged into LD-0007.",
  "merged": { "module": "leads", "id": "<survivor id>", "code": "LD-0007", "fromCode": "LD-0012" } }
```

`duplicates` (409 `DUPLICATE_RECORD` / `DUPLICATE_WARNING`, §2.9), `merged` (404 `RECORD_MERGED`, §2.10) and
`approval` (`{ reasons, discounts }`, 409 `APPROVAL_REQUIRED` when closing a deal as won, §2.27) are the
optional extras of the error body.

### 1.1a Long text

Long text fields (descriptions, remarks, notes, terms, reasons, line item Description / Note, ticket case notes,
admin-added Long Text fields) take **any length**: no `400` for length, NVARCHAR(MAX) columns. The 1 MB JSON body
limit is the only cap. Other text fields keep their `FIELD_MAX_LENGTH` limits.

### 1.2 List query parameters (all CRUD lists)

| Param | Default | Notes |
| --- | --- | --- |
| `page` | 1 | |
| `limit` | 25 | max 100 |
| `search` | – | ≤ 100 chars; entity codes, phone numbers and GST Numbers are detected and matched by prefix / equality |
| `sortBy` | `createdAt` | whitelisted per module (`createdAt`, `updatedAt`, code, name, …) |
| `sortOrder` | `desc` | `asc` / `desc` |
| `mine` | – | only records assigned to the caller |
| `createdWithinDays` | – | created in the last N days |

Plus module filters listed below. Multi-value filters accept repeated params or comma lists.

### 1.2a Server-side lists (CRM-152, CRM-153)

Every list screen pages, filters, counts, sorts, searches and exports in SQL through these endpoints, built for each
module by the shared engine `backend-crm/src/modules/shared/listQuery/listEngine.ts` (`createListQueries` +
`registerListQueryRoutes`, mounted before the CRUD routes). The screens no longer download the whole table; the
plain `GET /` lists stay for other callers. Pickers and forms resolve records with `/rows`, `/resolve` and
`GET /lookups/*` instead of downloading a module (CRM-153).

| Endpoint | Permission | Body → response |
| --- | --- | --- |
| `POST /query` | View | `{ page, limit ≤ 100, search, sortBy, sortOrder, criteria: { conditions } \| null, pill, bucket, card: { fieldKey, value } \| null }` → `{ data, total, page, limit }` |
| `POST /summary` | View | `{ criteria, pill, groupBy, sumBy? }` → `{ groupBy, total, pills: { <pill>: n }, groups: [{ value, count, amount }], groupTotal, groupTotalAmount }` |
| `POST /lookup` | Open (View, Edit or Delete) | the `/query` body → `{ data, total, page, limit }`: the same page, but over the live records the caller may **open** (`openLevel`), for a form's lookup popups and referral suggestions, so they still offer records when the role hides the list (View `none`; CRM-494). With `search` and no `sortBy`, the best label matches come first, then the caller's recently viewed records (a picker's top N, CRM-496) |
| `POST /lookup/summary` | Open | the `/summary` body → the same counts over the records the caller may open (the Product Catalog popup's Product Category filter; CRM-494) |
| `POST /lookup/recent` | Open | `{ criteria?, pill? }` → `{ data: Dto[], total }`: the caller's recently viewed records of the module (most recent first, at most the `customization.recordPickers` Records shown; none while Recently viewed is off) that are live, may be opened and that `criteria` / `pill` keep; `total` = how many such were found. Organizations, contacts, opportunities, products, referrals only (CRM-496) |
| `POST /lookup/picked` | Open | `{ id }` → `{ recorded }`: a record picked in a picker counts as a view (only one the caller may open; CRM-496) |
| `POST /export` | Export | the query body (+ `ids` for a selection) → `{ data, total, truncated }` (≤ 10,000 rows, the list's order; a selection is limited only by row-level access). Audited (SEC-12, 2026-12-04): one EXPORT entry on entity `ListExport` (id = the Audit Log module key, e.g. `leads`, filed under that module, category Security) with `{ module, rows, total, truncated, selection: 'ids' \| 'view' }`, and checked against the large export security alert; both best effort, after the rows are read (they never fail or slow the answer) |
| `POST /ids` | View | the query body → `{ ids, total, truncated }` (≤ 10,000, "Select all matching") |
| `POST /count` | View | `{ criteria }` → `{ total }`: live records the user may view that the criteria keep (the Filter dialog's live "N matching records"; CRM-153) |
| `POST /rows` | Open | `{ ids: string[] (≤ 1,000, each ≤ 64) }` → `Dto[]`: the list rows (same shape as `/query`, derived fields included) of the ids that are live and the caller may open (CRM-494: also with the list hidden), in the order asked; unknown / deleted / hidden ids are left out (CRM-153) |
| `POST /resolve` | Open | `{ value (trimmed, 1–200), criteria?, prefer?, limit? (1–5, default 1) }` → `Dto[]`: the records whose picker label is exactly `value` (trimmed, case-insensitive), best first (records `prefer` keeps, then the module's tie-break, then newest), among the live records the caller may open (CRM-494) that `criteria` keeps. Only on modules with a label (below); not cached (CRM-153) |

- `criteria` is the Filter dialog's (≤ 50 conditions, ≤ 1,000 picked values), compiled by `criteriaSql.ts`; unknown
  fields and incomplete conditions are ignored. Form fields, custom fields (`OPENJSON` on `customDataJson`),
  "Any Number" / "Any Email", Date Created / Modified, Created By, Age and Unmodified Since are filterable everywhere;
  each module adds its column filters.
- `pill` (`all` = none) and `bucket` (built-in cards, `all` = none; ignored when `card` is set) take the module's keys
  below; an unknown key means `all`. Pills count the filtered rows; `groups` count the rows in the active pill.
- `groupBy` is a dropdown field (form or custom); an unknown one falls back to the module default and is echoed.
  `sumBy` is an amount form field, or a scorecard built-in total (`builtin.grandTotal`, `builtin.subtotalPlusTax`,
  …; `scorecard.validator.ts`).
- `sortBy` is a column, a form field (custom number fields sort as numbers) or a module sort key; ties break by id.
- Row-level access is the module's (`accessScopeSql`); "today" is the business timezone's.
- `/resolve` labels (what a lookup field holds; replaces matching typed text against whole downloaded lists):
  organizations `organizationName`, and when none matches exactly, the same legal name written differently
  (`canonicalizeOrgName`: "ABC Private Limited" → "ABC Pvt Ltd"); contacts `name`, contacts still in their job
  (`leftJob` ≠ `Yes`) first; opportunities the picker label (name, else product categories joined by `, `, else
  organization, clipped to 200 like `opportunityLabel`); referrals `name`, Active referrals only; products
  `productName` (any status).
- **Lean rows (CRM-159).** `POST /query`, `/rows` and `/resolve` rows carry what the table and the drawer's first
  paint use; the drawer then loads the record (`GET /:id`) with the row as placeholder. Opportunity and quotation
  rows leave out `lineItems` (opportunities carry `lineItemProducts: [{ productId, productName }]` instead, for the
  Products column and its filter); line items come only with `GET /:id`, global search hits (`POST
  /search/records`) and `POST /export`, which keeps full rows (every column, line items included; `fullRowsByIds`
  in the engine). `GET /api/related` reads the record's full row too (the engine's `fullRows`), as it does an
  organization's Closed Won opportunities (CRM-394), so its Products tab still lists the lines. Long text, custom fields (`customFields`)
  and audit fields stay on the rows of every module: any form field, long text and custom ones included, can be
  switched on as a column, and the Revised column and audit footer read `createdBy` / `updatedBy` / `updatedAt`.

| Module | Pills | Buckets | Default `groupBy` | Notes |
| --- | --- | --- | --- | --- |
| `/leads` | `hot`, `followup_today`, `overdue`, `my_leads` | `new`, `in_process`, `converted`, `lost` | `status` | |
| `/opportunities` | `open`, `followup_today`, `high_value`, `my_deals` | | `salesStage` | Rows carry `quoteCreated` / `quoteSent` (quotations the viewer may see) and `lineItemProducts` instead of `lineItems` (export rows keep `lineItems`); `sortBy: subtotal` = Actual (Before Tax); filters `outcome`, `closedWonAt` (Closed Won On, a date; also a sort key), `products`, `quoteCreated`, `quoteSent`, `opportunityContact` (contact person's exact name, `in`; the contract form's Opportunity picker, CRM-563); `builtin.commissionAmount` counts Commission = Yes only |
| `/quotations` | `high_value`, `my_quotes` | | `quoteStage` | `high_value` and the `builtin.*` summary totals are in rupees: each quotation's amount × its `exchangeRate` (1 for INR; a non-INR quotation without a rate adds 0), CRM-292. Rows without `lineItems` (export rows keep them); filters `revised`, `grandTotal`, `quotationCode`, `productCategory` (element by element); the search box also matches Product Category |
| `/contacts` | `primary`, `my_contacts`, `recently_added` | | `designation` | Rows carry `location` (from the contact's organization) and `organizationCustomerType` (that organization's Customer Type, same matching: by `organizationId`, else by trimmed name, oldest wins, only organizations the viewer may view; `''` when none; CRM-153); `location` / `organizationCustomerType` filters (text / options) and sort keys; `contactOrganization` filter (options, `in`: the contact's organization name exactly, trimmed, case-insensitive), sent by the Contact Search popup of a form tied to an organization (quotation, opportunity, contract, ticket), whose Organization Name filter is then locked to it (CRM-244) |
| `/organizations` | `recent` (the viewer's recently viewed), `my`, `distributor`, `enduser` | | `accountStatus` | |
| `/products` | `recently_added`, `type:<value>` and `status:<value>` per active dropdown option | | `status` | Not row-scoped; rows carry the viewer's `usage`; `usage` filter |
| `/tickets` | `my`, `team_queue` (unassigned in the reader's helpdesk teams), `open`, `high_priority`, `recently_added` | | `ticketStatus` | `sortBy: ticketNumber` (also the order with no `sortBy`) goes by the number's digits read as one number (`TKT-10000` after `TKT-9999`), from the stored `ticketNumberSort` (CRM-761); `GET /tickets?sortBy=ticketNumber` does the same; Priority and Status sort in workflow order, Assigned To by full name |
| `/contracts` | `my_contracts`, `expiring_soon` (ends within 30 days, not Expired) | | `status` | Manager / Created By sort by full name |
| `/development-projects` | `my_projects` (Developer or creator is the viewer), `overdue` (Expected Close Date passed, not Deployed, Project Closed or Cancelled) | `running` (not Project Closed / Cancelled), `pending_testing` (Testing In Progress / Final Testing), `pending_developer` (Requirement Verification / Rework In Progress), `closed` | `status` | Search: a `DP-` / series number by prefix, else number, organization, contact, Tally serial no., Developer name |
| `/referrals` | `active`, `inactive`, `my_referrals` | | `status` | Status normalised as shown (blank = Active) |
| `/documents` | `my_documents`, `recent` | | `salesStage` | Access through the document's opportunity. Also `POST /files { ids }` → `[{ id, documentFile }]` of the visible ones, for "Download Selected Files" (View) |
| `/activities` | `mine`, `today`, `overdue`, `next7`, `type:<value>` per active Followup Type option (`shared_followup_type`) | | `status` | CRM-153, `activity.listQuery.ts`. Rows are the GET list's views (with `viewer`); access = Activities › View scope **or** invited as an attendee (`activityScopeWhere`). The load window is the filter condition `window: { op: 'between', value: <first day>, value2: <last day> }` (business days, inclusive): activities overlapping it, and notes written in it (as `GET /?from&to`). Pills as the list computed them: `today` not a note, all-day spanning today or timed starting today; `overdue` Planned, not a note, end (else start) before now; `next7` Planned, not a note, starting in the next 7 × 24 h. Search: subject, type, related record label / number, organization, contact, location, remarks, owner (username, full name), attendees (name, email, colleague's full name). Sort keys: `startAt` (a note by `createdAt`), `endAt`, `assignedTo` / `createdBy` (full name), `attendees` (count) |

### 1.3 Standard CRUD block

Modules marked **CRUD** expose (`modules/shared/crud.ts` → `registerCrudRoutes`):

| Method | Path | Result |
| --- | --- | --- |
| GET | `/` | paginated list |
| GET | `/:id` | one record (404 when missing or deleted, 403 outside the caller's scope) |
| POST | `/` | 201 created record |
| PUT / PATCH | `/:id` | updated record |
| DELETE | `/:id` | `{ id }` (soft delete) |
| POST | `/bulk-delete` | body `{ ids }` → `{ deleted, ids, notFound }` |

## 2. Endpoint catalogue

### 2.1 System & auth

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/health` | – | `{ status: 'ok', redis: 'connected' \| 'unavailable' }` |
| GET | `/config-version` | – | **Config version** (CRM-554, no sign-in): `{ version }`, a random token that changes after every successful save (non-GET, status < 400) under `/form-configs`, `/drawer-layouts`, `/drawer-pieces`, `/scorecards`, `/company-formats`, `/company-settings`, `/document-series`, `/admin/currencies` (`services/configVersion.service.ts`). Open tabs read it every minute and on focus and refetch their configuration when it changed. Kept in Redis (`crm:config-version`), per process while Redis is down. `Cache-Control: no-store` |
| POST | `/auth/login` | – | `{ username, password }` → `{ status: 'ok', message, user }` + sets cookie. `user` has the same shape as `/auth/me`; the JWT is `{ id, username, role, tracked, jti }` (a "Sign in as" session's also carries `imp: { id, username, jti }`, the admin and their own session; a malformed `imp`, or one on an untracked token, is refused with `401`). A user who hasn't set a password from their invite link yet (`Users.invitePending`) gets `403 INVITE_PENDING` "Your account isn’t set up yet. Use the link in your invite email to set your password, or ask your administrator to send a new invite." (only after a correct password; audited as `LOGIN_FAILED`). The user row is read again after the session is recorded, so a deactivation that commits during the sign-in still applies (`403 ACCOUNT_INACTIVE` / `401 INVALID_CREDENTIALS`, the new session deleted). Tokens that still carry the retired `mcp` claim (temporary-password sessions) are refused (`401`). 429 after `LOGIN_RATE_LIMIT_MAX` failures per IP per window. **Account lockout**: N wrong passwords in a row (within the counting window of each other) lock the account for the lock length (Admin › Password & Sign-in, `security.passwordPolicy`; built in 5 / 15 min / 15 min, `auth/accountLockout.ts`); the one that reaches the limit and every attempt while locked answer `423 ACCOUNT_LOCKED` "Too many wrong passwords. This account is locked for N more minutes. Try again later, use “Forgot password?” to choose a new one, or ask your administrator to unlock it." (the password isn't checked while locked). The lock is audited `ACCOUNT_LOCKED`; a successful sign-in resets the count. **Expired password** (SEC-01, `expiryDays` > 0 and `passwordChangedAt` / `createdAt` older than that): after a correct password and every check above, `200 { status: 'ok', message: 'Your password has expired. Choose a new one.', passwordExpired: true, setPasswordToken }`, `Cache-Control: no-store`, **no cookie**; the token is a 15-minute `expired` set-password link for `/set-password` (`invite/verify` / `invite/accept`); audited `LOGIN_FAILED` (`reason: Password expired: asked to choose a new one`). **Session rules** (SEC-02, Admin › Sessions › Session rules): when the person's rules limit sessions and refuse at the limit, a correct password with that many live sessions answers `409 SESSION_LIMIT` “You’re already signed in on N devices, the most allowed. Sign out there first, or ask your administrator to sign you out.” (audited `LOGIN_FAILED`, `reason: Session limit reached`); under sign-out-oldest the oldest sessions beyond the limit are signed out (the `LOGIN` audit records `signedOutOldest`). The JWT, the cookie's `maxAge` and the session end at the rules' longest session; an idle timeout ends a session with no request from the person for that long (401 on the next request; requests the web app sends while nobody uses the page carry `X-CRM-Idle: 1` and don't count). Same for `invite/accept` |
| GET | `/auth/password-policy` | – | Public. `{ status: 'ok', policy: { minLength, requireLetter, requireDigit, requireUppercase, requireLowercase, requireSymbol, blockUsername, historyCount, expiryDays } }`: the company's password rules (Admin › Password & Sign-in; the built-in ones until saved) without the lockout numbers, for the checklist under a password field |
| POST | `/auth/logout` | – | Revokes the Redis session (if tracked), clears cookie → `{ status: 'ok', message }`. While an admin is signed in as someone (SEC-11c) it works as **Return to your account**: only the "Sign in as" session ends (audited `IMPERSONATE_END`, not `LOGOUT`); when the admin's own session is still signed in its cookie is set again → `{ status: 'ok', message: 'Returned to your account', returnedToAccount: true, user }` (the admin, as `/auth/me`), else the cookie is just cleared. A "Sign in as" token whose session has already ended (signed out from My Profile or Who's signed in, already returned, or unknown while Redis is down) is never swapped for the admin's session: the cookie is just cleared, with no audit entry |
| GET | `/auth/me` | ✔ | `{ status: 'ok', user: { id, username, role, fullName, firstName, lastName, photoUrl, access } }`, with `access` = `{ adminPanel, adminAreas, fullAdmin, superAdmin, permissions, teammates, pulse, employees }`: what the role allows (`employees` = they look after people, so the menu offers Employees, CRM-746; `pulse` = `{ view, export }`, CRM-711; `adminPanel` = holds at least one admin area; `adminAreas` = the area keys it holds, every key for a full admin; SEC-10) (Admin › Roles; `permissions` = `{ <module>: { <action>: all\|group\|own\|none } }`, see §2.7 Roles; `teammates` = the usernames a Group level covers, Admin › Security Groups, the user included). The app hides what it doesn't allow; the API enforces the same rules. Read read from the database (not the JWT) so a name or photo change shows at once; `photoUrl` is `/api/user-photos/<id>` or `null`. `firstName` / `lastName` are split from `fullName` when the stored parts are missing or out of date (users created or renamed outside the app). `impersonator`: `{ id, username, name }` of the admin while they are signed in as this user (SEC-11c, `name` = full name, else username), `null` otherwise. `401` when the account no longer exists; when the database can't answer, `200` with the token's `{ id, username, role }`, that role's `access`, `fullName: ''`, `firstName` / `lastName` / `photoUrl` `null` and the token's `imp` as `impersonator` (`name` = the username) (a database outage never signs the user out) |
| POST | `/auth/change-password` | ✔ | `{ currentPassword, newPassword }` (strings, ≤ 128, both required) → `{ success, data: { passwordChangedAt, signedOutSessions }, message }`; `signedOutSessions` is `null` when the other sessions could not be signed out (Redis down or failing; the password is still changed, and the UI asks the user to sign them out from My Profile). Checks the current password (bcrypt or a legacy plain-text row), then the company's password rules (Admin › Password & Sign-in, `modules/auth/passwordPolicy.ts`; built in: 8–128 characters, a letter and a digit, not the username in any case), not the current password and not one of the last `historyCount` passwords (`PasswordHistory`), keeps the replaced hash, revokes the user's outstanding set-password links and stores the bcrypt hash and `passwordChangedAt` under the per-user lock `user:id:<id>` (the stored hash is re-checked inside it, so two concurrent changes from the same old password can't both succeed: the second gets `WRONG_PASSWORD`), audits `PASSWORD_CHANGE` (only the timestamp), then signs out every **other** session of the user (this one stays). `403 ACCOUNT_INACTIVE` for a deactivated user whose session is still valid (nothing is changed); `400 WRONG_PASSWORD` "Current password is incorrect." (path `currentPassword`); `400 WEAK_PASSWORD` with the rule's message (path `newPassword`); 429 after 10 requests per 15 min per user ("Too many password attempts. Please wait a few minutes."); `403 IMPERSONATION_FORBIDDEN` while signed in as someone (SEC-11c) |
| POST | `/auth/impersonation/return` | ✔ | **Return to your account** (Admin › Users › Sign in as, SEC-11c) → `{ status: 'ok', message: 'Returned to your account', user }` (the admin, as `/auth/me`, `impersonator: null`) + sets the admin's cookie. Signs the "Sign in as" session out, then signs the admin's own session back in: the **same** session id (`jti`), the admin's current role read from the database, and what is left of that session (its `endsAt`) as the token's and cookie's life. Audited `IMPERSONATE_END` on `User:<the user>` with `changedBy` = the admin, `{ asUsername, asUserId, sessionId, durationSeconds }`. `400 VALIDATION_ERROR` when the session isn't a "Sign in as" one; `401` (cookie cleared, nothing audited) when the "Sign in as" session can't be confirmed as still signed in (Redis down); `401` (cookie cleared) when the admin's own session has ended or they were deactivated. `Cache-Control: no-store` |
| POST | `/auth/invite/verify` | – | `{ token }` → `{ success, data: { username, name, purpose: 'invite' \| 'reset' \| 'expired', expiresAt } }`: checks an emailed set-password link without using it (`name` = the first name, or the full name / username). `400 INVALID_INVITE` "This link is no longer valid. It may have expired or already been used. Request a new one with “Forgot password?” on the sign-in page, or ask your administrator." for every bad link (malformed, unknown, expired or replaced before use, account deactivated): one answer, so it says nothing about which. `400 INVITE_USED` "Your password is already set: this link was used, or a new password was chosen after it was sent. Sign in with your username and password." for a link of an active account that was used, or whose user has set a password (`passwordChangedAt`) since the link was sent, even after it expired (CRM-485): the page then offers only Sign in, never a new link. Only the holder of the token learns this. No route turns a token into a new link (a new one comes only from `/forgot-password`, which answers the same whether or not an account exists). `Cache-Control: no-store`, `Referrer-Policy: no-referrer`. Shares the per-IP limit below |
| POST | `/auth/invite/accept` | – | `{ token, newPassword }` → `{ status: 'ok', message: 'Password set', user }` + sets cookie (as `/login`). Checks the company's password rules with the username (a reset or expired link also refuses the current password and the last `historyCount` passwords, `400 WEAK_PASSWORD` "Choose a password you haven’t used recently…"; the replaced hash is kept in `PasswordHistory`), then in one transaction under `user:id:<id>`: burns the link (`usedAt`, a conditional update, so two tabs can't both use it), revokes the user's other outstanding links, stores the hash and `passwordChangedAt`, clears `invitePending` and any account lockout, audits `PASSWORD_SET` (`{ purpose }`, never the password). After commit every existing session of the user is revoked, a new session is opened, `lastLoginAt` set and `LOGIN` audited (`via: set_password_link`). `400 INVALID_INVITE` / `400 INVITE_USED` (as verify; a link another tab just used answers `INVITE_USED`); `400 WEAK_PASSWORD` (path `newPassword`; the link keeps working). Both link routes: 30 requests / 15 min per IP, counted for every request (`ratelimit:set-password-link:ip:<ip>`; an in-process counter while Redis can't count, so never unlimited), `429 RATE_LIMITED` "Too many attempts. Please wait a few minutes and try again."; the token is compared as a SHA-256 hash in constant time and never logged |

The auth endpoints use the older `{ status: 'ok', … }` envelope rather than `{ success, data }`; the frontend's
`auth.service.ts` expects it. `change-password` and `invite/verify` are the exceptions: they are newer and use `{ success, data }`.
| POST | `/auth/forgot-password` | – | `{ identifier }` (the username typed on the sign-in page, or on the Forgot password page when it was empty; a work email also works; 1–120, empty → `400 VALIDATION_ERROR` "Enter your username.") → always `{ success, data: { message, sentTo }, message }` "If this account exists, we’ve emailed a reset link to a***@company.com. The link works once, within 72 hours." `sentTo` is the account's work email masked (first character + domain), or a stand-in built the same way (first letter typed + the company mail domain) for an unknown, deactivated or email-less account, so the answer never reveals whether the account exists. An active account with a work email (found by username, or by an email held by exactly one active non-group user) is emailed a reset link (§ Set-password links; an Invited user gets the invite again), audited `INVITE_SENT` with `requestedBy: 'self'`. 5 requests / 15 min per IP (`429 RATE_LIMITED` "Too many reset requests. Please wait a few minutes and try again."); at most 3 self-service links per account per hour (further requests are dropped quietly). `Cache-Control: no-store` |

**Set-password links** (no temporary passwords). A user added in Admin › Users, or sent a password reset link, gets
an email with `${APP_PUBLIC_URL}/set-password?token=<43 base64url characters>` (256 random bits). Only the token's
SHA-256 is stored (`UserInvites`), with a 72-hour expiry, single use, and revoked by a newer link, an email change or a
deactivation. The page verifies it, asks for the new password twice (the app's rules), and `invite/accept` signs the
user in. Retired: the must-change-password gate, the `mcp` claim and `403 PASSWORD_CHANGE_REQUIRED`.

### 2.2 Sales & customer records

| Base | Type | Extra endpoints | List filters |
| --- | --- | --- | --- |
| `/leads` | CRUD | **Server-side list** (CRM-152, `lead.listQuery.ts`, §1.2a): `POST /query`, `/summary`, `/export`, `/ids` · `GET /check-duplicates?mobile&emails&excludeId&excludeType` — informational matches in leads/contacts/organizations (**deprecated**, DAT-01: answered by the duplicate rules `leads.mobile` / `.email`, or `contacts.…` for `excludeType=contact`, disabled ones included; needs Create or Edit on that module (`403`); records the caller can't open are left out; lead targets are **open** leads only and phone numbers match on their E.164 forms, the last-10-digits rule now only for +91; nothing in the app calls it any more) · `POST /:id/convert/preview` `{ organizationName?, existingOrganizationId?, contactMobile?, existingContactId? }` → `{ organization: { visible: true, id, code, name, matchKind: 'selected'\|'exact'\|'canonical', matchedField } \| { visible: false, matchKind } \| null, contact: { visible: true, id, code, name } \| { visible: false } \| null, contactCandidates: [{ id, code, name, organizationName }] (≤ 5 visible live contacts with exactly this mobile) }`: read-only, what Convert would link (Leads › Edit on the lead; `Cache-Control: no-store`; a mobile that isn't a valid number yet counts as none) · `POST /:id/convert` — atomic conversion → `{ organization, contact, opportunity, organizationCreated, contactCreated }` (`organization` / `contact` are the full records with `visible: true`, except a linked record the caller can't open, which comes back as `{ visible: false, id }` only; with a hidden organization a new contact's `organizationName` in the response is the typed name); the new organization, contact and opportunity are assigned to the lead's own `assignedTo` (the body takes no Assigned To fields); `createOpportunity: false` (default `true`) converts without creating an opportunity — the opportunity fields are then ignored (not validated), `opportunity` is `null` and the lead's `convertedOpportunityId` stays empty; body also takes `extraFields: { contacts, organizations, opportunities }` (fieldKey → value) for the other fields an admin shows on Convert Lead (`isVisibleInConvert`; custom fields included, saved on the new records). Every field shown there is checked by its record's form rules, with Convert Lead's own "required" (`convertIsRequired`) where set (`400` with the convert form's field name, or `extraFields.<module>.<fieldKey>`, in `errors[].path`), except for a contact or organization that already exists and is linked as it is. **Which records are linked (DAT-01, `resolveConversionLinks`, the same function as `/convert/preview`):** an `existingOrganizationId` / `existingContactId` must be a record the caller may view (`403 FORBIDDEN` on `organizationName` / `contactMobile`; a deleted one is ignored); otherwise the organization is linked by name: an exact live legal name always, an exact trade name or the same legal name written differently ("Pvt Ltd" / "Private Limited") only while the duplicate rule `organizations.name` blocks (the default) and its targets include the column that matched (Trade name for a trade-name match), even an organization the caller can't open; the contact is linked by its exact (E.164) mobile: while a block rule on the mobile targets contacts' Mobile (`contacts.mobile` raised to block, or an admin rule like it) the **oldest** live contact with it, even one the caller can't open; otherwise only when exactly **one** live contact the caller may view has it. Otherwise the record is created and its duplicate rules apply (`409 DUPLICATE_WARNING`: send the tokens of both warnings, organization and contact, in `X-Duplicate-Ack`, §2.9). The lead being converted, and the organization the conversion links or creates for the contact, are never reported as duplicates. Each new record's Field Rules apply to the fields Convert Lead shows (e.g. Nature of Partner for a Partner organization, `referredBy` (+ `referredById`, an active referral; the lead's own unlinked legacy value is carried over as it is) for an `opportunityLeadSource` CA / Reference, `opportunityPartnerCompany` for Partner; `400` on that field), and values they hide with clearing are stored empty. Leads: `referredBy` is shown and required for `leadSource` CA or Reference by a starting Field Rule (CRM-410, editable) and must be an **Active referral** (`/referrals`): send `referredById` (the API stores the referral's name in `referredBy`), or a `referredBy` that names exactly one active referral (imports); a value typed before the Referrals module existed is accepted only unchanged, and a referral already on the record stays when it goes Inactive (`400` on `referredBy`: "Pick Referred By from the active Referrals." / "This referral is Inactive…" / "The selected referral no longer exists."). Also `partnerCompany` (a partner organization's name, stored uppercase) for Partner, and `gstNumber` (a valid GST Number) for a GST Registration Type, by Field Rules that also empty them otherwise (`400` on that field). The lead import takes `referredBy` and `partnerCompany` columns under the same rules. `followupType` `Task` / `Note` (Activities-only Followup Types) is refused on create and when an update changes it (`400` on `followupType`: "Task and Note can only be used on Activities."; a lead already storing one keeps it); likewise on Convert Lead's new opportunity | `status`, `excludeStatus`, `leadType`, `rating` (Hot / Warm / Cold), `leadSource`, `organizationName`, `assignedTo`, `nextFollowupDate` |
| `/opportunities` | CRUD | – (`hasSubOpportunities: true` when it has a sub-opportunity, absent otherwise; a `PATCH` / `PUT` of such an opportunity needs the role's Edit after sub-opportunity right, else `403 PARENT_LOCKED`, CRM-694; `closedWonAt`: Closed Won On, when the deal was won, read-only and set with `salesStage`, null in any other stage, CRM-671; line-item totals computed server-side; line items replaced only when sent; see **Line items** below; no `currency` or `groupName`). At least one filled line item is required on `POST` and on a `PATCH` that sends `lineItems` (`400` on `lineItems`, "At least one line item is required to save the opportunity."); a `PATCH` without `lineItems` (stage change, follow-up) still works on an opportunity with none. Convert Lead and opportunity imports create opportunities without line items (they have no product inputs). **Tally Serial No per line item** (CRM-390 to CRM-394, `opportunity.tallySerials.ts`): `lineItems[].tallySerialNo` (the opportunity-level `tallySerialNo` is gone; a sent one is ignored), exactly 9 digits starting with 7 unless the opportunity's lines or its organization's stored serials already hold that value (`400` on `lineItems.<n>.tallySerialNo`); a line whose product has `showTallySerial` and `tallySerialRequired` both `Yes` needs one at every save (CRM-445 / CRM-537, `400` "Tally Serial No is required for <product>."); a line whose product has `multipleTallySerials` `Yes` may hold several, comma separated (`"712345678, 712345679"`, each checked; ≤ 1,000 chars), any other line one (`400` "<product> takes one Tally Serial No …", CRM-443). Checked on `POST`, on a `PATCH` that sends `lineItems`, and on a `PATCH` that moves `salesStage` to Closed Won. After every save, delete and restore the organization's stored serials follow the opportunity (`OrganizationTallySerial`: stored while Closed Won, taken back otherwise). Documentation, commission and Lead Source follow-up are the form's Field Rules (CRM-410, editable in Form Builder › Field Rules; seeded as: `addDocument` `Yes` and locked at `salesStage` PO, `Yes` shows `documentNo` / `documentDate` / `documentFile` and needs `documentFile` (an uploaded `/files` id, or the `{ id, … }` object the API returns); `commission` `Yes` shows `commissionAmount` (required, above 0) and `commissionType`, `commissionType` Other shows and requires the payee's `accountName`, `accountNo`, `bankName`, `ifscCode` and `panNumber`; `referredBy` (+ `referredById`, an active referral, same rules as leads) for `leadSource` CA / Reference, `partnerCompany` for Partner; each emptied while hidden), `400` on the field. `commission` left out of a `POST` (and on Convert Lead) starts on the admin's default option of the Commission dropdown, or stays empty when the dropdown has none; a blank `commission` is stored empty, never turned into `No` (CRM-495, `opportunity.defaults.ts`). `commissionType` is filled in and locked by the Field Rules (CRM-607, seeded: `Self` while the amount is above 0 and up to 1,000, `Other` above 1,000): a save that leaves it out or empty gets the rule's value (POST, PATCH of the amount, imports, Convert Lead, mass update), a different value sent is `400` on `commissionType` ("Commission Type must be Self here."); with the rules off it is an ordinary Self / Other field. The document is stored as the opportunity's `Document`, listed by `/documents`; responses carry `documentFile: { id, fileName, mimeType, sizeBytes, url } \| null`. **Customer Response by Sales Stage** (`opportunity.followUp.ts`, Form Builder › Opportunities › Response Rules): a non-empty `customerResponse` sent with the save records a follow-up and must be an active option of the field's list that fits the `salesStage` (option meta `opportunityStages`; none = every open stage and Closed Lost), else `400` on `customerResponse`; it then needs `nextFollowupDate` + `nextFollowupTime` later than now (`400` on that field), unless the option has `noFollowUp` (Do Not Contact: kept, follow-up cleared). `salesStage` Closed Won / Closed Lost stores no follow-up (cleared, also on a stage-only `PATCH`); Closed Won clears the response too, Closed Lost keeps the last one, or takes the one sent (an option that fits Closed Lost, else `400` on `customerResponse`, CRM-708), as what the deal was lost on: the standard report "Lost reasons" counts by it (a rule or filter on Customer Response alone therefore also finds lost deals); an undo of a change (Audit Log, "Undo this import") puts response, remarks and follow-up back as they were, without the rules for recording a follow-up; `remarks` sent with a move to a closed stage are stored without a response. **Edit flow (CRM-608, the lead flow of CRM-605):** a `PATCH` with a non-empty `customerResponse` at an open stage records a follow-up and writes a `FOLLOW_UP` audit row (field diff + `followUp` summary: response, remarks, previous and next slot, `decision` `keep` / `new`, `stage` from / to), even when nothing else changed. A `PATCH` without a response changes details only: the stored response is kept (an empty `customerResponse` is ignored), `remarks` are kept (typed ones are `400` on `customerResponse` "Pick a Customer Response to record these remarks.", except with a move to a closed stage), and changing the next follow-up is `400` on `customerResponse` ("Pick a Customer Response to change the next follow-up."); no follow-up history. The edit form also asks for a response when its Sales Stage changes to another open stage (reopening a closed deal included); the API doesn't, so mass updates, imports and workflow actions can still move the stage. `followupType` `Task` / `Note` refused as on leads. A `salesStage` change to Negotiation / On Hold / Closed Won / Closed Lost moves the opportunity's quotations to the matching Quote Stage (see `/quotations`, CRM-102). A change of `assignedTo` (form, mass update, workflow Assign, import) moves the opportunity's quotations still assigned to the previous owner (every version, any stage) to the new one in the same save, audited per quotation with reason "Opportunity reassigned"; quotations given to someone else keep their owner (Jira CRM-379, `quotations/quotation.ownerFollow.ts`). **Create Quote prerequisites** (CRM-279, `opportunity.quoteReadiness.ts`): `GET /:id/quote-readiness` (View) → `{ ready, missing: string[] }`, what the opportunity still needs before a quotation can be made from it. A closed deal (Sales Stage Closed Won / Closed Lost, any case) takes no new quotation: `missing` is then only "Reopen the opportunity first: it is <stage>, and a closed deal takes no new quotation" (CRM-585), and the drawer and record page show no Create Quote on it (View Quote stays), nor Create Development Project or Create Sub-opportunity. Otherwise: the linked organization's complete billing address (Street, City, State, PIN code; by `organizationId`, else the live organization of that exact name), at least one line item, and every field its form requires (Form Builder `isRequired` on active, visible fields, built-in and custom; not the follow-up fields Customer Response, Remarks, Next Followup) plus what its Field Rules require or refuse (`fieldRuleProblems`: Lead Source details, payee bank details, Documentation, …). The Create Quote button (drawer and record page, shared `useOpportunityQuoteAction`, CRM-378) is red and lists them on hover while any are missing | `salesStage`, `excludeSalesStage`, `organizationId`, `contactId`, `productId`, `assignedTo`, `minGrandTotal`, `nextFollowupDate`, `withLineItems` (rows are lean by default, CRM-159: no `lineItems`, each line's product in `lineItemProducts`; `true` returns full line items) |
| `/sub-opportunities` | List, read, update, delete, actions | **Sub-opportunities** (Jira CRM-472, plan CRM-389; `modules/sub-opportunities/`, system design §8.51): invoices raised against part of an opportunity's line items. Their own **Sub-opportunities** permissions (Admin › Roles, CRM-639; every right since CRM-693), checked at the parent's owner / creator since a sub-opportunity has none of its own (`GET /` asks View, the list; `GET /:id` opening one; never part of the `/opportunities` list). Made from the parent: `POST /opportunities/:id/sub-opportunities` (Sub-opportunities Create, plus their Edit at the parent's owner) `{ lineItems?: [{ parentLineItemId, quantity?, amount?, tallySerialNo?, description?, note? }], invoiceNo?, invoiceDate? }` → `201` an In Process one numbered from the Sub-opportunities document series, or `<parent>-S<n>` without one (CRM-592); no `lineItems` = every parent line still left to bill, at what is left. `409 NOT_BILLABLE` when the parent has its own `invoiceNo` (billed in full), is not at Sales Stage PO / Advance Received (a closed deal, Closed Won / Closed Lost, never is: CRM-585), or has nothing left. Lines: Product, Rate, Discount and GST come from the parent line (a percentage discount stays the same, an amount discount is shared in proportion); a line split by quantity takes `quantity`, one split by amount (its product's Product Type is **Service**, CRM-614) takes `amount` (rupees of the line's Gross Amount, stored as Quantity 1 × Rate = amount, `billBy: 'amount'`): > 0 and at most what is left on the parent line after its other sub-opportunities (`400` on `lineItems.<n>.quantity` / `.amount`); a parent line with several Tally serials needs the picked ones (`400` on `lineItems.<n>.tallySerialNo` unless it bills the rest of the line, which takes the serials left); at least one line. The parent's Lump Sum Discount is shared in proportion to the Total Taxable Amount, Round Off and GST split are the parent's; the part that bills the last of the parent takes what is left of the Lump Sum Discount and its Round Off the rounding gap (≤ ₹1), so the parts add up to the parent's Grand Total; a part that would go over what is left is refused `409 OVER_BILLED`. `POST /opportunities/:id/sub-opportunities/preview` (Sub-opportunities Edit at the parent's owner; CRM-473, the editor's live totals) `{ lineItems, subOpportunityId? }` → `{ parentLines: [{ id, billBy, productName, quantity, rate, discount, discountType, taxRate, description, note, tallySerialNo, ordered, billed, left, serialsLeft }], lineItems, …totals, issues: [{ path, message }] }`: what a sub-opportunity with those lines would store, nothing saved; `subOpportunityId` = the one being edited (its own lines not counted as billed); line problems and going over the parent come back in `issues` instead of a `400` / `409`. `GET /opportunities/:id/billing` (Opportunities View; `subOpportunities` is empty for a role that can't open this parent's sub-opportunities, CRM-639) → `{ dealValue, closedWon, inProcess, leftToBill, billingStatus: 'Not billed'\|'Partly billed'\|'Fully billed', billedInFull, lines: [{ parentLineItemId, productName, billBy, ordered, billed, closedWon, left, serialsLeft }] (amount lines in rupees), canCreate, reason, subOpportunities: [list rows] }`. `GET /` `?page&limit&search&sortBy&sortOrder&status=In Process,Closed Won&opportunityId` → rows `{ id, subOpportunityCode, opportunityId, opportunityCode, organizationName, organizationId, status, invoiceNo, invoiceDate, …totals, assignedTo, opportunityCreatedBy (the parent's owner and creator, whom Own / Group look at) }` (search: number, Invoice No, the parent's number / name / organization). `GET /:id` → the record with `lineItems` (+ `parentLineItemId`) and `details` (the parent opportunity's fields without lines and totals: without Commission / Documentation (CRM-617); live while In Process, frozen once Closed Won). `PUT` / `PATCH /:id` (Sub-opportunities Edit) `{ lineItems?, invoiceNo?, invoiceDate? }`, In Process only (`409 NOT_IN_PROCESS`); other fields are ignored. `POST /:id/close-won` (Sub-opportunities Edit) `{ sendForApproval? }`: In Process → Closed Won (`closedWonAt` / `closedWonBy`); its Invoice No and Date stay as saved and may be empty (CRM-707); lines and totals are worked out again against the parent and the parent's details frozen. A parent that needs approval to be Closed Won needs it first (CRM-700, built-in workflow rule `subOpportunity.askDealApproval`): `409 APPROVAL_REQUIRED` with `approval: { reasons, discounts }`, or `409 APPROVAL_PENDING` while it waits; with `sendForApproval: true` the parent is sent and the answer carries `parentSentForApproval: true`, the sub-opportunity still In Process. When that bills the last of the parent (Billing Status Fully billed) and the built-in workflow rule `subOpportunity.closeParentWhenBilled` is on (CRM-661), the parent is saved to `salesStage` Closed Won as the user `workflow`; the response then carries `parentClosedWon: { opportunityId, opportunityCode, closed, reason? }` (`closed: false` with the opportunity save's refusal, e.g. its approval hold; the sub-opportunity stays Closed Won). `DELETE /:id` (Delete) and `POST /bulk-delete` `{ ids }` (Delete and Bulk action; all or none) → soft delete in either status (CRM-693): what it billed can be billed again; restored from the Recycle Bin or Audit Log unless its lines are billed since, the prices changed or the parent is deleted, Closed Lost or billed in full (refused with the reason). No PDF (CRM-618) and no cancel (CRM-624: `POST /:id/cancel` and the Cancelled status were removed; `status` filters take In Process / Closed Won). **The parent while it has a sub-opportunity** (`subOpportunity.core.ts`, on every `/opportunities` save path: form, mass update, workflows): `salesStage` Closed Lost, a non-empty `invoiceNo` / `invoiceDate` (billed in parts), dropping a billed line, lowering its quantity below what is billed (an amount line: its Gross Amount below the amount billed), changing its product / Rate / Discount / GST or taking off a serial a sub-opportunity carries are refused (`400` on the field); once one is Closed Won, `lumpSumDiscount` and `roundOff` can't change; `DELETE` / `bulk-delete` are refused `409 HAS_SUB_OPPORTUNITIES`. A parent save re-works its In Process sub-opportunities' totals. An `invoiceNo` isn't checked against other opportunities or sub-opportunities (the CRM-477 duplicate rule was removed in CRM-664), and the duplicate endpoints don't take these modules. Audit entity `SubOpportunity` (trail: Sub-opportunities access at the parent's owner); create is also noted on the parent. `GET /api/lookups/record-targets?module=sub-opportunities` lists sub-opportunities for Record Link fields; global search's Opportunities results also match sub-opportunity numbers and Invoice Nos (the parent is returned) | `status`, `opportunityId` |
| `/quotations` | CRUD | **Revisions** (Jira CRM-235 / CRM-236 / CRM-237 / CRM-206, `quotations/quotation.revisions.ts`): `POST /:id/revise` (Create permission and View access to `:id`; no Edit needed) takes a quotation body like `POST /` and saves it as the next version of `:id`: number `<original code>-R<n>` (the chain's original number, `n` one above the highest version made so far, deleted ones included), `revisionOfId` = `:id`, `revisionRootId` = the original, on `:id`'s opportunity whatever `opportunityId` is sent, at `Draft`; `productCategory` is taken as sent (as on create, below; the opportunity is never changed); `:id` moves to `Revised` (with the opportunity's other quotations, as below). `409 QUOTATION_NOT_REVISABLE` when `:id` is not the latest version (a live quotation revises it, or it is at the `revised` option) or is at the `confirmed` / `closed_lost` option; `404`; `403`. `GET /:id/versions` (View) → `[{ id, quotationCode, revisionNumber, quoteStage, grandTotal, currency, createdAt, createdBy }]`, every live version of the chain the user may view, oldest first. An older version (a live quotation revises it, or it is at the `revised` option) can't be changed: `PUT` / `PATCH` returns `409 QUOTATION_REVISED` unless only `assignedTo` changes (fields sent with their stored value pass). Rows carry `revisionOfId`, `revisionRootId` (`''` when none) and `revisionNumber`. Revisions are made from the Quotations side only (drawer and page); the opportunity drawer's quote button is Create Quote until the opportunity has a quotation, then "View Quote", which opens its latest one (Jira CRM-289, frontend only: the newest of `GET /quotations?opportunityId=…&sortBy=createdAt&sortOrder=desc&limit=1`). `POST /` with an `opportunityId` is refused with `409 OPPORTUNITY_NOT_QUOTE_READY` (one `errors[]` entry per missing item, path `opportunityId`) while that opportunity misses any Create Quote prerequisite (`GET /opportunities/:id/quote-readiness`, CRM-279); revisions and imports aren't checked. Same line items as opportunities (see **Line items** below), at least one required (`400` on `lineItems`); `currency` is a quotation field (opportunities have none): an ISO code (`INR`, `USD`; a currency name or an old label such as `US Dollar: $` is accepted and stored as its code, anything else `400` "Pick a currency from the list."), INR or one the admin offers (Admin › Company Formats › Currencies; the currency a quotation was saved in stays allowed on its updates and revisions), else `400` on `currency`; a quotation made from an opportunity starts at `INR`. `exchangeRate` (CRM-291): rupees for one unit, more than 0, at most 1,000,000, rounded to 2 decimals (6 for a rate below 1, so JPY / KRW / IDR keep their value; CRM-382); stored as 1 for INR, required for any other currency whenever the lines are written (create, revise, import, a `PATCH` that sends `lineItems` or changes `currency`; `400` on `exchangeRate`); rows carry it (`null` for an older non-INR quotation saved without one). A quotation outside INR carries no GST: its lines are saved at Tax Rate `0%`, `gstType` is null, and a newly linked product's Rate is its MRP divided by the rate. Quotation imports are in rupees. `GET /:id/pdf?templateId&disposition=inline\|attachment` → `application/pdf` (30/min/user, Redis-cached). Creating a quotation advances the linked opportunity's stage, so `POST /` with an `opportunityId` needs Edit on that opportunity (CRM-489, `403`); a revision doesn't. **Automatic Quote Stage** (Jira CRM-102, `quotations/quotation.stageRules.ts`, on every path: form, drawer, import, API): a quotation created on an opportunity that already has a live quotation is a revision: it is saved at `Draft` whatever `quoteStage` was sent, and the opportunity's earlier quotations move to `Revised` (audited per quotation, reason "Revised by QT-…"). An opportunity `PATCH` that changes `salesStage` to Negotiation / On Hold / Closed Won / Closed Lost moves its live quotations (except `Revised` ones) to Negotiation / On Hold / Confirmed / Closed Lost (audited, reason "Opportunity moved to …"). `quoteStage` is set only by these rules (Jira CRM-246): its six built-in options are Draft / Negotiation / Confirmed / On Hold / Closed Lost / Revised, every new quotation (any path) is saved at `Draft`, a `quoteStage` sent on create or `PATCH` is ignored, imports don't take it, and the form shows it locked. The options are not locked (Jira CRM-239): Admin › Dropdown Manager may rename, delete, reorder and add them. Each built-in option carries its rule in option meta `quoteStageRule` (`draft` / `negotiation` / `confirmed` / `on_hold` / `closed_lost` / `revised`, validated on `PATCH /options/:id`), which stays with it when renamed; the rules find the option by that key (`Draft` above means the option with `draft`, else the dropdown's default, else `Draft`), a rule whose option was deleted does nothing, and an option an admin added is never set automatically. Opportunity Quote Sent (quotation moved past the `draft` option) and the leaver "Open records" (not `confirmed` / `closed_lost` / `revised`) follow the same options. Rows carry `productCategory` (string[], Jira CRM-190 / CRM-253): the forms send it (it starts as the opportunity's) and the server takes it as sent on `POST`, `PATCH` / `PUT` and revise, with the opportunity's Product Category rules (see **Line items** below: `400` on `lineItems.<n>.productName` for a product outside the categories, a selected category no line holds is dropped and named in `removedProductCategories`, the Form Builder's Required switch applies, on by default). When it isn't sent it is copied from the opportunity on create and when `opportunityId` changes (cleared without an opportunity). Quotation imports don't take it (copied from the row's opportunity, lines not checked). `gstNumber` is read-only (Jira CRM-207): the linked organization's GST Number, copied by the server on create and when `organizationId` changes, blank when the organization has none (unregistered) or no organization is linked; on any other update the stored value is kept, whatever the client sends, so older quotations keep the GST Number they were saved with. The form shows it locked and follows the organization; quotation imports take it from the row's organization only. The billing and shipping address are read-only on the form the same way (Jira CRM-245, frontend only: the API still takes them as sent): picking an organization fills them from its billing / shipping address (shipping falls back to billing, blank where it has nothing), and they stay locked while an organization record is linked and the billing address is complete; they are editable when no organization record is linked or the organization has no complete address on file. A saved quotation keeps the address it was saved with until the organization is changed. The revise form (Jira CRM-349, frontend only) starts from the linked organization's and contact's current values instead of the revised version's copy: Organization Name, Mailing Name, GST Number and (when the organization has a complete billing address) the billing / shipping address from `GET /organizations/:organizationId`, Contact name and its mobile / primary email (when set) from `GET /contacts/:contactId`; fields without a linked record keep the copied value, and the revised version keeps its own (PDFs read the saved quotation). Rows also carry `tradeName` (Jira CRM-242): the linked organization's Trade Name, read from the organization on every read and never stored on the quotation (blank without a linked organization); the form shows it locked between Organization Name and Mailing Name, it isn't importable or mass-editable, and the admin's form settings (e.g. Required) don't apply to it | `quoteStage`, `opportunityId`, `organizationId`, `contactId`, `productId`, `assignedTo`, `withLineItems` (the legacy `status` filter and sort went with its column, CRM-588; rows are lean by default, CRM-159: no `lineItems`; `true` returns them) |
| `/organizations` | CRUD | `GET /check-unique?organizationName&gstNumber&excludeId` → `{ exists, field?, matchKind?, id?, accountCode?, organizationName?, matchedField?, tradeName?, message?, action?: 'block'\|'warn', visible?, warning?: { field, message, matchKind }, matches?: DuplicateMatch[], suggestions? }` (**deprecated**, DAT-01: the verdict comes from the duplicate rules `organizations.legalName` / `.name` / `.gstNumber`: `exists: true` only for a **block**; a warn match returns `exists: false` with `warning`; a verdict on an organization the caller can't open leaves out `id`, `accountCode`, `organizationName` and `tradeName` and says "An organization with this name already exists (you can't open it)."; `matches` lists the verdict's records on its field and action, as a 409 lists them, CRM-360; `suggestions` are unchanged and may still name organizations the caller can't open) · `PATCH /bulk-status` `{ ids, status: 'Active'\|'Inactive', inactivityReason? }`. `GET /:id` records a "recently viewed" entry. `natureOfPartner` is shown, required and emptied otherwise for `customerType` Partner, and `gstNumber` for a GST `registrationType` (Registered / SEZ), by the form's starting Field Rules (CRM-410; `400` on the field). Lead Source works as on leads (CRM-657): `referredBy` (+ `referredById`, an active referral, same rules and `400` messages as leads) for `leadSource` CA / Reference and `partnerCompany` (a partner organization's name, stored uppercase) for Partner, by the same starting Field Rules, each emptied while hidden; imports take both columns, and Convert Lead gives a new organization the Referred By / Partner Company it gives the opportunity (else the lead's own). A `gstNumber` that is sent must be a valid GST Number. **Inactive lock:** `PUT` / `PATCH /:id` and `PATCH /bulk-status` on an organization whose saved `accountStatus` is `Inactive` need a role with the admin panel (Admin › Roles, always on for Super Admin), as the app's form and list do (`organization.lock.ts`): otherwise `403 FORBIDDEN` "This organization is inactive. Only an admin can edit it." (a bulk request touching one such row changes none). An active organization can still be set to Inactive by any role that may edit it, and an admin can reactivate one; `DELETE` follows the Delete permission alone | `accountStatus`, `customerType`, `natureOfBusiness`, `assignedTo`, `parentOrganizationId`, `recent` |
| `/contacts` | CRUD | – | `organizationId`, `assignedTo`, `isPrimaryContact` |

**Line items** (opportunities and quotations, Jira CRM-111; `modules/shared/lineItems.ts`). Each line is
`{ id?, productId?, productName, quantity, rate, discount?, discountType?, taxRate, description?, note? }`; responses add the computed
`grossAmount` (quantity × rate), `discountAmount` (gross × discount %, or the amount) and `taxableAmount` (gross − discount amount).
`productName` (Product), `quantity` (≥ 1), `rate` (> 0) and `taxRate` (GST, such as `18%`, an option of the
`product_tax_rate` dropdown) are required, `discount` (default 0) is a percentage 0–100 when `discountType` is `percentage` (the default) or an amount off the line, at most quantity × rate ("Discount cannot exceed the Gross Amount."), when it is `amount`; errors are `400` on
`lineItems.<n>.<field>`. A line with nothing entered is dropped. The same product may be on several lines (CRM-166). Opportunity lines follow the
opportunity's `productCategory` (CRM-173, system design §8.12): a save is refused (`400` on `lineItems.<n>.productName`, "X is in Product Category C, which
isn't selected. Add C to Product Category first.", or "X has no Product Category in the Product Catalog…") when it newly links a product outside the selected
categories, or removes a category while its lines stay (an edit sending `lineItems` or `productCategory`); lines the opportunity already had that were
outside its saved categories keep saving. A selected category that no line's catalog product belongs to is dropped
from the saved `productCategory` (CRM-191, create and edits sending `lineItems`; not when there are no lines or no line
holds any selected category) and the response carries `removedProductCategories: string[]` (only when some were dropped). A product newly put on a line sets its `rate` from the
catalog MRP (when above 0) and its `taxRate` from the product's Tax Rate (when set); lines that already held the
product keep their saved values. Lines in the format before CRM-111 are still accepted: `amount` is read as `rate`, a
`discountType: 'direct'` (per unit) discount becomes an `amount` discount of per unit × quantity, `GST 18%` / `--None--` become `18%` / `0%`,
and derived values (`salePrice`, `taxAmount`, `total`, the three amounts above) are ignored. Summary Breakdown (Jira CRM-111): requests send
`lumpSumDiscount` (≥ 0, at most the Total Taxable Amount, else `400` on `lumpSumDiscount` "Lump Sum Discount cannot
exceed the Total Taxable Amount.") and `roundOff` (boolean, default `true`). Responses add, to the paisa: `totalAmount`
(Gross Amount), `totalDiscount`, `subtotal` (Total Taxable Amount), `actualBeforeTax` (subtotal − lump sum),
`totalTax` (GST over all rates), `gstType` (`IGST` | `CGST_SGST` | `null`, set by the API from the Company State and the
customer's shipping state, else billing state, on every save: IGST when they differ, CGST + SGST when they match; `null` = plain GST while either state is unknown, no state is assumed, CRM-168), `roundOff`, `roundOffAmount` (signed) and
`grandTotal` (actual + GST, rounded to the rupee while `roundOff`). Math in `docs/database-design.md` §4.6 "Summary
Breakdown". A quotation `POST` / `PATCH` that sends totals disagreeing with its lines is `400`.

### 2.2a Activities (calls, meetings, tasks, notes)

`/activities` — `backend-crm/src/modules/activities` (route header comment = source of truth). Unnumbered records,
not in global search, row-scoped by owner **and** attendance: a user sees activities they own (`assignedTo`), created
or are invited to as a colleague; only the owner, the creator or a global role may change or delete one (`403`
"Only the activity's owner can change it. Invitees can reply to the invitation."). Invitees reply with
`POST /:id/response`.

**Follow-up activities** (as of 2026-11-26, Calendar Phase 2 P2-4, `activity.followUp.ts`). Every open lead /
opportunity with a next follow-up has exactly one Planned activity with `origin: 'followup'`, related to it: type =
the record's Followup Type (blank / Task / Note → Call), subject `"<Type> follow-up: <code> <name>"`, owner = the
record's `assignedTo` (kept even when inactive), `createdBy` = the record's creator, the slot at the record's 12-hour
time in the business timezone for the type's default length (all-day when the time is blank), reminder = the company
"Reminder on follow-up activities". It is written by lead / opportunity saves (below), never by `POST /activities`, and
moves with its record. `ActivityDto.origin`: `crm` (made in the CRM), `followup`, `calendar` (P2-8).

**Meetings from the calendar** (as of 2026-11-26, Calendar Phase 2 P2-8, `calendar-sync/sync.import.ts`). While the company
switch `allowMeetingImport` and the person's admin-set `importMeetings` are on, the pull imports a customer meeting from
the person's calendar as an activity with `origin: 'calendar'` (type = `importFollowupType`, which must be a type
ticked under What goes to calendars; `createdBy` `calendar-sync`, audited `CREATE` with `changedBy` = the employee whose
calendar it is, route `job:calendar-sync:<provider>`): timed, single, not private, not declined, not longer than the sync's long-event limit, starting from 1 day back to 180 days ahead, with at least
one known contact's email. Owner = the organizer when they are a colleague (whose own pull imports it when they import meetings), else the
person whose calendar it is. A meeting a customer organized (`externalOrganizer: true`) carries `organizerEmail` / `organizerName` and is
locked in the CRM: `lockedFields` = `subject`, `startAt`, `endAt`, `allDay`, `location`, `attendees`, `assignedTo`,
`videoMeeting` (P3-1, as of 2026-11-27), and a write that changes any of them is `409 EXTERNAL_EVENT_LOCKED` ("Organized by
<email> in their calendar. Times, title, place, attendees and the video meeting can only be changed there."; a
`videoMeeting` change answers it before the P3-1 checks). Changing its type to Task or Note is `409 EXTERNAL_EVENT_LOCKED`
too (on `followupType`, "… It can't become a Task: that would drop the times, place and attendees the calendar owns.";
another type is fine; as of 2026-11-27). The organizer's `ready` Meet / Teams link is still shown:
`videoMeeting` / `conferenceJoinUrl` / `conference` (state `ready`, `canRetry: false`) come from the event, read only (never
on a Task / Note). A meeting the employee organized brings its own `ready` Meet / Teams link along at import (taken over
as on a pull, P3-1; as of 2026-11-27). The CRM never writes the description of a meeting brought in from the calendar
(origin `calendar`): it is the employee's own agenda / Teams block, so no push sends the description group and no
join-details push follows an adopted link (as of 2026-11-27, review fix). Such a meeting can't repeat (`repeat` → `400`, "Only activities made in the CRM can repeat.").
The related record, remarks, customer response, Completed and custom fields stay editable. Two colleagues on one
meeting share one activity (one `syncKey` = iCalUID), each with their own calendar link (the second is an `attendee`
link). Deleting an imported activity detaches the links and keeps `syncKey`, so it is never imported again; restoring an
activity (Admin › Audit Log; imported or CRM-made) re-attaches its detached invitation copies on live calendars, and
the next pull of each such calendar reads each copy back once, so a change or a cancellation made while it was in the
bin is applied (a gone copy cancels as usual). Re-activating a stopped connection row re-attaches its invitation copies
of live activities ending after yesterday the same way (as of 2026-11-27, review fix). If that read back fails, the
next pull tries again; meanwhile a new copy of the same meeting in this person's calendar (the meeting was made again,
e.g. on Microsoft after a restore) is held, not ignored: the pull keeps its cursor and its replay moves the link to the
new copy once the old one is read back as gone, so the person's reply still reaches the CRM (as of 2026-11-27, review fix). When the last invitation copy the CRM follows is cancelled and the owner holds none of their own (a colleague
who doesn't import organized it), the meeting is set Cancelled, and back to Planned if that copy returns. An imported
meeting with no related record that ended before today and is still Planned is completed by the nightly maintenance
(`completedBy` `calendar-sync`). Turning either switch on starts one full pull of each affected calendar, so meetings
already there come in. `POST /api/activities/:id/response` is also open to the **owner** of an `externalOrganizer`
meeting who holds the invitation in their own synced calendar (a customer invited them; they have no attendee row):
`viewer.myResponse` carries their reply, Decline sets the activity Cancelled and Accept / Maybe bring a Cancelled one
back (audited `RSVP` plus the status `UPDATE`); not once their copy is cancelled (gone from the calendar: no
`viewer.myResponse`, the reply is `403`; as of 2026-11-27); for them and for invited colleagues the reply goes to their calendar
copy through the `rsvp` job (as of 2026-11-26, P2-8).
`ActivityDto` gains `organizerEmail`, `organizerName` (`''` when unknown) and `externalOrganizer`; the activity view
gains `importedFrom: 'google' | 'microsoft' | 'fake' | null` (the provider it came from, outside the audited record).

Every activity
the API returns also carries `lockedFields: string[]` (outside the audited record): for every follow-up activity
`followupType`, `startAt`, `endAt`, `allDay`, `status`, `assignedTo`, `relatedModule`, `relatedId`, `relatedTo`; empty
otherwise. Every activity the API returns also carries `calendar` (as of 2026-11-26, Calendar Phase 2 P2-3b; outside
the audited record; `null` when the activity has no calendar copy): the owner's calendar copy (owner's live
connection), `{ provider: google|microsoft|fake, state: pending|synced|error|cancelled|removed_remote|unsupported|detached,
pending (a push is waiting), invites: send|withhold, heldCount (guests held until the owner sends invitations, D41),
canSendInvites (owner only), invitesWaiting (someone waits for the owner to send invitations: a private copy with
guests, or held guests; `false` while the event is gone, `cancelled` / `removed_remote`; as of 2026-11-26, P2-3c), copyReason: connected|assigned|null (why a private copy has no
guests: copied by the first-sync backfill, or saved / reassigned by someone other than the owner; P2-3c),
lastSyncedAt, htmlLink, errorCode, errorMessage, warning, conflictAt, externalUpdatedAt }`
(ISO times or `null`; `htmlLink` and `errorMessage` only for the owner and users who can edit the activity, else `null`; the follow-up note `warning` "Follow-ups keep a time: …" only within 7 days of `externalUpdatedAt`, as of 2026-11-26, P2-5). Read only: saves never take it; the two
calendar actions below change it. A save of an enrolled owner's activity pushes it to their calendar after commit
([system design §5.4](system-design.md#54-calendar-sync-crm-calendar-sync)); the response doesn't wait for the push.
**Video meetings** (as of 2026-11-26, Calendar Phase 3 P3-1; `activities/activity.conference.ts`,
`calendar-sync/conference.rules.ts`, `calendar-sync/sync.conference.ts`). `ActivityDto` adds `videoMeeting` (`meet` |
`teams` | `zoom` | `''`, column `conferenceProvider`; audited) and `conferenceJoinUrl` (the ready link, else `''`).
Every activity the API returns also carries `conference` (outside the audited record; `null` without a video meeting):
`{ provider, state: requested|ready|failed, joinUrl, errorCode, errorMessage, canRetry, locked }`. Saves take
`videoMeeting` (`''` / `null` = none; left out = keep; Task / Note always none). Rules: a **new** choice needs a Planned
activity (`400 VALIDATION_ERROR` "A video meeting can only be added to a planned activity.") and a type whose Followup
Type option has meta `videoMeeting: true` and goes to calendars (`400`); a new choice needs the (new) owner's live
company calendar to make that kind of link (Google → Meet, Microsoft 365 → Teams; Zoom always refused for now) → else
`409 VIDEO_PROVIDER_NOT_CONNECTED` (on `videoMeeting`); the owner removing or changing a **ready Teams** link →
`409 VIDEO_MEETING_LOCKED` ("Cancel and create a new meeting to remove the Teams link."); re-saving the stored choice
always passes (an admin switching a type off keeps existing meetings). An **owner change** is never refused for the
video meeting (CRM and system writes, e.g. a follow-up re-owned with its lead; the Teams lock doesn't apply to a new
owner): on a Planned activity the new owner's calendar gets a new request when it can make that kind of link, else the
link becomes `failed provider_unavailable` (no Retry: pick another option or None); a logged activity keeps its link.
A new choice, such an owner change and Retry set `conferenceState = requested` with the next request number; the
calendar push creates the link (Google:
`conferenceDataVersion=1` + `conferenceData.createRequest { requestId: '<requestedId>-c<n>', conferenceSolutionKey:
hangoutsMeet }`; Graph: `isOnlineMeeting: true`, `onlineMeetingProvider: 'teamsForBusiness'`, `onlineMeeting.joinUrl`
read). A Meet / Teams link added in Google / Outlook directly is taken over read only when a push answer or a pull of the organizer copy (P2-5) carries it; a pull only ever records a `ready` link (never fails, clears or re-requests one).
Once ready, the event description gets "Join with Google Meet: <url>" / "Join Microsoft Teams meeting: <url>" with one
more quiet push (also for external guests). A wait always ends: `failed` codes `conference_failed` (Google failed it),
`not_created` (the calendar refused or ignored the request: Meet off for the organisation answers 400, and the event is
then sent without the video part; Teams without a licence), `join_url_rejected`, `conference_timeout` (5 reads, the
worker's last attempt, or still `requested` an hour after the last save at the nightly run; a recurring occurrence
keeps waiting until it has a calendar copy and has been inside Calendar Phase 4's 14-day window for a day, or until
the day before it starts), `no_event` (the event is
gone), `event_refused` (the push failed for good), `provider_unavailable` (the owner's calendar can't make it).
`canRetry` is true for a failed link on a live Planned activity the viewer may edit, except `provider_unavailable`.
Video meeting can't be made Required in the Form Builder (`400` on `isRequired: true`), and saves never require it.

A `PUT` / `PATCH` that **changes** one of them is `409 FOLLOW_UP_ACTIVITY_LOCKED` ("This is the lead's next
follow-up. Change it on the lead (LD-0012): Record a follow-up.", `errors[]` one per field; resending an unchanged
value passes); subject, location, attendees, reminder, response, remarks and custom fields stay editable. Deleting
one is refused (`409 FOLLOW_UP_ACTIVITY_LOCKED`), and `bulk-delete` skips it. Switch: Admin › Integrations ›
Calendar sync settings › "Follow-ups create activities" (`followUpActivities`, default on); off = no follow-up
activity is written (existing ones stay), the nightly backfill re-aligns every record once it is back on.

**Recurring activities** (as of 2026-11-26, Calendar Phase 4, `activity.series.ts`, `activity.recurrence.ts`). A
series is one `ActivitySeries` row (rule + the fields every occurrence copies) and **one ordinary activity per
occurrence** (Phase 1 R12: rows, never an RRULE master), created through today + 90 days and extended nightly.
- `repeat` (on `POST /` and `PUT /:id`): `{ frequency: daily|weekly|monthly, interval: 1–99 (default 1), weekdays?:
  ISO 1–7[] (weekly; default the first day's weekday), monthlyMode?: day|weekday (monthly; default day), monthDay?:
  1–31 (default the first day's; months without it are skipped), setPos?: 1–4|-1 (last), setWeekday?: 1–7, ends:
  never|on|after (default never), untilDay?: YYYY-MM-DD (inclusive, at most 5 years after the first day), count?: 1–366 }`
  or `null` (does not repeat). Fields the frequency doesn't use are dropped. The first activity is always occurrence 1.
  `400 VALIDATION_ERROR` on `repeat.*`; Notes can't repeat (`400` on `repeat`), lead / opportunity follow-up activities
  can't (`409 FOLLOW_UP_ACTIVITY_LOCKED`), imported / booked activities can't (`400`).
- Every activity view carries `seriesId` (`''` for a single activity, read only, in the audited DTO) and `series`
  (outside the audited record): `null`, or `{ id, rule (as above, normalised), summary ("Every week on Mon, Wed until
  31 Mar 2027"), index (position, 1 = first), total (count series, else null), exception (changed on its own), ended
  (no more occurrences are added) }`. Calendar items of occurrences carry `seriesId` (repeat icon).
- `?scope=this|following|all` on `PUT /:id` and `DELETE /:id` (default `this`; anything else `400`). Series fields =
  type, subject, owner, related record, organization, contact, location, reminder, remarks, attendees, custom fields,
  the Video meeting choice (P3-1: only the choice; each occurrence asks for its own link when pushed), time of day,
  length and the rule; status (except Cancelled), customer response and completion stay per occurrence.
  `this`: the ordinary update / delete; an occurrence changed on its own (anything but status / customer response)
  becomes an exception that series edits leave alone; a deleted occurrence is never re-created. Changing `repeat` with
  `this` → `400 SERIES_SCOPE_REQUIRED` (sending the same rule back passes). `following`: the series is split: the old
  one ends the day before this occurrence, or before the day it moves to when that is earlier (`untilDay`); a new
  series starts at this occurrence with the new values; later occurrences move to it and are rewritten. A count series
  keeps its remaining count (the total minus the old series' occurrences before the cut) unless `repeat` is sent with
  another count (a `repeat` whose count equals the series' total, as the form sends it back, still counts what is
  left). Moved to another day without `repeat`, a rule tied to the old day follows (weekly on that one weekday, monthly
  on that day or nth weekday). The occurrence keeps its own slot and stays an exception (the new series starts at the
  rule's first day from the cut, so its old day doesn't come back as an extra event) when the rule keeps its days and
  it was moved alone before and this save doesn't move it, or it moves earlier onto a day the rule doesn't have (as of
  2026-11-26, review round 2). Moved rows that aren't rewritten (exceptions, completed, deleted) are renumbered
  against the new series. `all`: the series takes **only what this save changed** on the occurrence (time of day and
  length only when start, end or all-day changed; other fields one by one, custom fields per key), so an exception's
  own time, place or guests stay with it (it stays an exception), and its future occurrences are rewritten; moving the
  occurrence to another day → `400` on `startAt` (change `repeat`, or use `following`); an occurrence moved alone
  keeps its own slot (it stays an exception). Rewrite =
  future (not started) Planned non-exception occurrences are paired with the rule's days and updated; those off the
  rule are deleted and detached, so a day the rule drops comes back when the rule returns to it; free days are created;
  one whose new time has already passed today is left as it is; past, Completed, Cancelled and exception occurrences
  are never touched. The Video meeting rules apply to every rewritten occurrence: a ready Teams link on one of them
  makes a `following` / `all` edit that removes or changes it answer `409 VIDEO_MEETING_LOCKED` (nothing is saved), and a
  new choice the owner's calendar can't make answers `409 VIDEO_PROVIDER_NOT_CONNECTED` (also on a series create);
  the same choice keeps each occurrence's own link (as of 2026-11-26). When the edited occurrence takes a slot another event of the series holds: a deleted or
  rewritable one gives it up, any other answers `400` on `startAt`. `status: Cancelled` with `following` / `all`
  cancels those occurrences (exceptions too) and ends the series and its rule (`untilDay`, so a later `all` edit never
  revives it); `repeat: null` with `following` / `all` ends it after this occurrence (later / future ones not started
  yet are deleted; occurrences already over today stay). `PUT` with `repeat` on a single activity makes it occurrence 1
  of a new series. `DELETE` `following`: the series ends the day before, its non-completed occurrences from here are
  deleted; `all`: the series is deleted with its non-completed occurrences from now (and this one); past ones stay.
  `following` / `all` (edit and delete) also need the right to change the series (its owner, its creator or a global
  role): owning one occurrence reassigned alone isn't enough (`403`). `409 SERIES_ENDED` when the series was deleted
  (only `this` works). `bulk-delete` stays per occurrence (`this`); the list's row Delete asks the scope like the
  drawer. A calendar change to one occurrence (P2-5 pull, push-time merge) makes it an exception, like a `this` edit.
- Calendar sync: each occurrence is pushed as a single event; an occurrence more than 14 days ahead gets no calendar
  copy (and sends no invitation) until it comes within 14 days; the "invitations held" notice comes once a day per
  series, not per occurrence ([system design §5.4](system-design.md#54-calendar-sync-crm-calendar-sync)). Until then
  a requested video link shows `conference.waitingForCalendar: true` (requested, an occurrence, no calendar copy yet;
  screens show a note instead of "Creating…" and don't poll; as of 2026-11-26).
- Audit: `ActivitySeries` CREATE / UPDATE / DELETE (rule summary, scope, occurrence counts, `splitFrom` /
  `splitInto`); occurrences the series creates write a small `Activity CREATE` (`{ subject, seriesId,
  originalStartAt }`), updates their usual diff, deletes their usual `DELETE`.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/meta` | `{ timeZone, now, relatedModules: [{ key, label }], durationMinutes: { <Followup Type>: minutes }, fallbackDurationMinutes, reminders: [{ value, minutes }], statuses, maxDurationDays }` for the form and calendar |
| GET | `/calendar?from&to&users&types&sources&status` | `{ timeZone, from, to, truncated, items: CalendarItem[] }`. `from` / `to`: instants with a zone, `to` exclusive, at most 62 days apart (`400` on `to`). `users`: csv of usernames (default the caller; others only within the caller's access); `types`: Followup Types; `sources` ⊆ `activity`, `leadFollowup`, `opportunityFollowup`, `contractRenewal` (default all); `status`: activity statuses (default Planned + Completed). Activities overlap the window; lead / opportunity follow-ups (open records, `nextFollowupDate` + time) and contract renewal reminders (not Expired) are read-only items. Item: `{ key: '<source>:<id>', source, module, recordId, title, followupType, start, end (null for point items), allDay, startDay, endDay (all-day, inclusive), status, assignedTo, relatedModule, relatedId, relatedTo, location, attendeeCount, myResponse, editable, overdue, activityId, origin }`, sorted by start. **Follow-up activities** (P2-4) come under their record's follow-up source (`source: leadFollowup` / `opportunityFollowup`, `module: activities`, `activityId` = the activity, `origin: 'followup'`, `editable: false`: they move with the record); `sources=activity` returns the other activities only. A record whose open follow-up activity the caller can see has no derived item (no follow-up twice); with the switch off follow-up activities are left out and every derived item shows. Derived items have `activityId` / `origin` null. At most 2000 activities and 1000 items per other source; `truncated: true` when a cap was hit. Each activity item also carries `syncState` (as of 2026-11-26, P2-3c): its owner's calendar copy state (`pending`, `synced`, `error`, …) for activities the caller can edit, else `null` (the calendar's error dot) |
| POST | `/:id/calendar-sync/retry` | **Retry / Add again** (as of 2026-11-26, P2-3c; owner or editors, else `403`): the owner's calendar copy is marked dirty with its attempts reset and pushed now (`error` → `pending`; a refused restore of a `cancelled` copy is tried again). `removed_remote` (deleted in the calendar) → **Add again**: only for a Planned activity not over for more than 24 h (create-eligible), a new copy (new generation and requested id, the gone event's ids dropped). The new event is a new invitation, so when someone other than the owner presses Add again on an activity with guests the copy becomes private (`invites = 'withhold'`, held list cleared) and the owner gets `calendar_invites_held` (D41); the owner's own Add again keeps the invitations. → `ActivityView` (fresh `calendar`). `503 CALENDAR_SYNC_DISABLED` (kill switch off), `409 CALENDAR_NOT_SYNCED` (no copy in the owner's calendar), `409 CALENDAR_SYNC_NOT_RETRYABLE` (a repeating series in the calendar, D19; Add again on an activity no longer upcoming and Planned), `404`. Writes only the link, under the activity's record lock; logged, not audited |
| POST | `/:id/calendar-sync/send-invites` | **Send invitations** (as of 2026-11-26, P2-3c; **owner only**, D41: managers and admins get `403` "Only <owner> can send these invitations: they go out from their own calendar."): `invites = 'send'`, held guests released, pushed now; the push adds every invitable attendee with Google `sendUpdates=all`, and clears the internal description when any of them is outside the company (D15). Nothing waiting → the view unchanged. The copy's event gone (`cancelled`, `removed_remote`) → `409 CALENDAR_SYNC_NOT_RETRYABLE` (nothing would be sent; Add again first), nothing written. Audited `Activity SEND_INVITES` (`{ provider, privateCopy, guests }`, counts only). → `ActivityView`; same `503` / `409` / `404` as retry |
| GET | `/busy?users&from&to&exclude&suggest` | **Busy times** (as of 2026-11-26, Calendar Phase 2 P2-6, `modules/calendar-sync/busy.*`): colleagues' busy blocks for picking a time, **times only** (no subject, location or attendees, whoever asks). `users`: csv (or repeated) usernames, 1–20 after case-insensitive de-duplication; `from` / `to`: instants with a zone, `to` after `from`, at most 31 days apart; `exclude`: an activity id (the one being moved: its own CRM block is dropped, and a calendar block of its owner or an invited colleague with exactly its start and end, its calendar copy, is dropped too; longer blocks around it are other meetings and stay; ignored unless the caller can view it); `suggest`: minutes 5–1440 → also `suggestion`. → `{ timeZone, from, to, generatedAt, people: [{ username, name, provider: 'google' \| 'microsoft' \| 'fake' \| null, status, sources: ('crm' \| <provider>)[], busy: [{ start, end, kind: 'busy' \| 'tentative' \| 'away' }] }], suggestion?: { start, end } \| null }`, `people` in request order, `busy` merged per kind and clipped to the window. Each person's blocks = their **CRM activities** (Planned, not Note / Task, owned or invited and not declined; timed → `busy`, a zero-length one 15 min; all-day → only a Site Visit type, as `away`; follow-up activities only while "Follow-ups create activities" is on) plus their **company calendar** when they have a live `ok` / `pending` connection (Google `freeBusy` as the requester, then per colleague; Microsoft `getSchedule` app-only: `busy` / `tentative` / `oof` → `away`, the rest dropped). `status`: `ok` (calendar read), `not_connected` (no live connection, provider switched off, or the connection gone: CRM only), `error` (the connection is in error, the provider is unhealthy, or it refused this read: CRM only; a refused read marks nothing on the connection), `unavailable` (the provider didn't answer in time, failed as a whole for the batch, or the request's 8 s provider deadline or the 120 provider calls / min / user budget ran out: CRM only), `unknown` (no such active person, or a group user: nothing). A provider failure never fails the request. `suggestion`: the first slot of that length free for everyone, 09:00–19:00 business time, 15-minute grid, within 7 days of `max(from, now)`; `null` when none. `Cache-Control: no-store`; server-side cache 60 s per person (calendar) and 30 s per people set (CRM, dropped by activity writes), both keyed on the window widened to the 15-minute grid (as of 2026-11-26). 60 requests / 60 s per user → `429 RATE_LIMITED` + `Retry-After` ("Too many availability checks. Wait a minute and try again."); `400 VALIDATION_ERROR` on bad params |
| GET | `/link-targets?module&search&limit` | Records of one module (`leads`, `opportunities`, `contacts`, `organizations`, `quotations`, `tickets`, `contracts`) the caller may edit (CRM-489: an activity links only to such a record, `403` "You can't link an activity to a record you can't edit."), for the Related To picker: `[{ module, id, code, label, organizationName, organizationId?, contact, contactId?, assignedTo }]`, newest first; `label` is what a save stores as `relatedTo` (at most 200 characters: an opportunity's product list is cut with `…`); `search` matches the record number (by prefix) or name; `limit` default 20, max 50 |
| GET | `/` | Paginated list (§1.2). Filters: `followupType`, `status`, `excludeStatus` (csv), `assignedTo`, `mine` (owned by the caller), `attending` (invited), `relatedModule` + `relatedId` (a record's Activities tab), `organizationId` / `contactId` (with `rollup=true`: also activities related to that organization, or related to / attended by that contact), `from` + `to` (both or neither; activities overlapping the window plus notes written in it), `overdue` (Planned and already ended), `createdWithinDays`. Search: subject, related record (label or number), organization, contact, location. Sort: `startAt`, `endAt`, `createdAt`, `updatedAt`, `subject`, `followupType`, `status`, `assignedTo`, `relatedTo`, `organizationName` |
| GET | `/:id` | The activity plus `viewer: { canEdit, myResponse }` (the caller's reply when invited, else null) and `lockedFields` (above). Times are UTC instants (`startAt`, `endAt`, `''` on notes); all-day ones also carry `startDay` / `endDay` (inclusive) and `timeZone`; `attendees: [{ kind, username?, contactId?, email?, name, responseStatus, respondedAt? }]` (blank keys left out) |
| POST | `/` | 201. Optional `repeat` makes it the first occurrence of a recurring series (above). Required: `followupType` (an option of `shared_followup_type`; `Task` / `Note` in any case), `subject`, `assignedTo` (an active user). **Timed:** `startAt` (required unless Note) / `endAt` as ISO instants with a zone; an omitted `endAt` defaults to the type's duration (`/meta`). **All-day:** `allDay: true` with `startDay` / `endDay` (`YYYY-MM-DD`, inclusive, business timezone; `endDay` defaults to `startDay`); the instants are ignored and stored as midnight → midnight after the last day. `endAt` can't be before `startAt` (`400` "End cannot be before Start.") or more than 31 days after it. A **Planned** activity can't start in the past (5 minutes' grace; all-day: before today) unless the start is unchanged; Completed / Cancelled ones can (log a past call). `relatedModule` + `relatedId` link one record the caller can access (`403` "You can't link an activity to a record you don't have access to."; `relatedTo` alone is refused: "Pick the record this activity is related to."); `organizationId` / `contactId` (or names, linked like contracts) default to the related record's. `attendees`: up to 50 of `{ kind: 'user', username }` (active users; the owner is dropped), `{ kind: 'contact', contactId, email? }` (live contacts), `{ kind: 'email', email, name? }`; `responseStatus` is honoured for contacts / emails (the owner records their replies). `reminder`: an `activity_reminder` label. **Note:** `remarks` required, no schedule / reminder / location / attendees, saved as Completed. **Task:** no attendees or location. `customerResponse`: an option of the related lead's / opportunity's Customer Response list, else of `activity_customer_response` (offered by the form; the API stores any text up to the option length); it sets no lead Rating, isn't checked against an opportunity's Sales Stage and clears no follow-up. Custom fields as on other modules |
| PUT / PATCH | `/:id?scope=` | Recurring activities: `scope` and `repeat` (above). Partial update merged onto the stored activity (owner, creator or global role). Sending `startDay` / `endDay` / `allDay` switches between timed and all-day; picking another related record re-derives organization / contact unless they're sent too; clearing it (`relatedModule` / `relatedId` null or `''`) keeps them. Attendees are synced by identity (only the changes are written; replies of attendees who stay are kept). Setting Completed fills `completedAt` / `completedBy`; leaving it clears them. A change of times, type, subject, location, owner, status or the attendee set bumps `revision`; `remindAt` is recomputed on every write, and a changed `remindAt` arms the reminder again |
| DELETE | `/:id?scope=` | Recurring activities: `scope` (above). Soft delete (owner, creator or global role); the reminder is cleared. A follow-up activity: `409 FOLLOW_UP_ACTIVITY_LOCKED` ("Next follow-up of LD-0012: change it on the lead" / "Follow-up history of LD-0012: kept with the lead") |
| POST | `/bulk-delete` | `{ ids }` → `{ deleted, ids, notFound, skipped? }` (each id needs edit rights). `skipped: [{ id, reason }]` lists locked activities left alone (follow-up activities), present only when something was skipped |
| GET | `/video-options?owner` | Video meeting choices for `owner` (username; default the caller): `{ owner, calendarProvider: google\|microsoft\|fake\|null, options: [{ value: meet\|teams\|zoom, label, available, reason? }] }` (Meet with a live Google calendar, Teams with Microsoft 365, Zoom never yet; `reason` on the unavailable ones). P3-1, as of 2026-11-26 |
| POST | `/:id/conference/retry` | Asks the calendar again for a video link that **failed** (owner, creator or global role) → the activity view (`conference.state = requested`, a new request number). `409 NOTHING_TO_RETRY` unless the link failed on a live Planned activity (and not `provider_unavailable`, which Retry can't fix); `409 VIDEO_PROVIDER_NOT_CONNECTED` when the owner's calendar can no longer make it. P3-1, as of 2026-11-26 |
| POST | `/:id/response` | `{ responseStatus: 'accepted' \| 'tentative' \| 'declined' }` → the activity view. Invited colleagues only (`403` "Only invited colleagues can reply to this activity."; also for notes); `404` when missing. Audited as `RSVP` (not undoable). P2-8 (as of 2026-11-26): after commit, when both import switches are on for the person and they have an `ok` calendar row, the `rsvp` job sends the same reply to their copy of the invitation (Google attendee PATCH with `If-Match` and `sendUpdates=all`; Graph `accept` / `tentativelyAccept` / `decline` with `sendResponse: true`). The response never waits for it; a calendar refusal is recorded on the link (`rsvp_refused`) and the CRM keeps the reply |

Audit: `Activity` entries (`CREATE`, `UPDATE`, `DELETE`, `RESTORE`, `REVERT`, `RSVP`); `GET /audit-logs/activities/:id`
for anyone who can view the activity. Admin › Audit Log can undo updates and restore deleted activities.

### 2.3 Support, catalogue and partners

| Base | Type | Notes | List filters |
| --- | --- | --- | --- |
| `/tickets` | CRUD | Nature of Call must exist in the master. `teamId` (a helpdesk team, §2.29; `null` for none) with the answer's `team` (its name); `assignedTo` may be empty only while a team holds the ticket (else `400` on `assignedTo`). A team's members also read and edit its unassigned tickets, its lead all of them | `ticketStatus`, `excludeStatus`, `ticketPriority`, `supportType`, `supportMode`, `organizationId`, `contactId`, `assignedTo`, `teamId`, `teamQueue`, `overdue` |
| `/contracts` | CRUD | Required: `contractTitle`, `assignedTo` (Contract Manager: an active user, else the caller), `organizationName`, `contact`; `status` defaults to `Not Started`. Organization by `organizationId`, else by name; contact by `contactId`, else by name within that organization; opportunity by `opportunityId`, else the typed label is kept unlinked (unknown / deleted id → 400 on `organizationName` / `contact` / `opportunity`). Dates `YYYY-MM-DD`, `renewalReminderDate` wall clock `YYYY-MM-DDTHH:mm`; start / end / bill dates and the reminder can't be in the past unless unchanged, and `endDate` can't be before `startDate` (400 on that field; a Field Rule since CRM-607, editable). `contractValue` / `billAmount` ≥ 0 with ≤ 2 decimals, returned as strings (`''` when empty); `tallySerialNo`, when given, exactly 9 digits starting with 7 (an older value is kept on `PATCH` until the field is sent); `contractType` is a string array; `allocatedVisits` a whole number ≥ 0 (string or number in, string out, `''` when empty; CRM-603). Search: a `CTR-` / series number by prefix, else number, title, organization, contact, opportunity, Tally serial no., bill number. Sort: `createdAt`, `updatedAt`, `contractNumber`, `contractTitle`, `status`, `organizationName`, `assignedTo`, `startDate`, `endDate`, `renewalReminderDate`, `contractValue`. `GET /:id/pdf?templateId&disposition=inline\|attachment` → `application/pdf` (CRM-433; Edit access to the contract since CRM-489, 30/min/user, Redis-cached), printed with a CONTRACT template: the one asked for, else the first active by name (CRM-451); company details, branding and bank accounts are the main company's (Admin › Company Details, kind principal), else the template's | `status`, `excludeStatus`, `organizationId`, `contactId`, `opportunityId`, `assignedTo` |
| `/documents` | CRUD (CRM-693) | Activities › Documents: the document each opportunity records in its Documentation section, written here or through `/opportunities` (`addDocument`, `documentNo`, `documentDate`, `documentFile`); a write here needs the Documents right at the opportunity's owner / creator and is an UPDATE of the opportunity in the audit trail. `POST /` `{ opportunityId, documentNo?, documentDate?, documentFile }` (Create, and Edit reaching that opportunity) → `201`; `409 DUPLICATE_RECORD` with `duplicates.matches` (module `documents`) when it already has one. `PUT` / `PATCH /:id` `{ documentNo?, documentDate?, documentFile? }`. `DELETE /:id`: Add Document turns No. `POST /bulk-delete` `{ ids }` (Delete and Bulk action) → `{ deleted, ids, notFound, skipped: [{ id, reason }] }`, each on its own. All are checked as the opportunity form checks them (`400` on the field, `403 PARENT_LOCKED`, `409 APPROVAL_PENDING`; a delete the Field Rules refuse, e.g. at Sales Stage PO, is a `400` on `addDocument`). Row: `{ id, documentNo, documentDate, documentFile: { id, fileName, mimeType, sizeBytes, url } \| null, opportunityId, opportunityCode, opportunity (label), salesStage, organizationName, organizationId?, contact, contactId?, assignedTo and opportunityCreatedBy (the opportunity's, whom Own / Group look at), hasSubOpportunities?, createdBy, updatedBy, createdAt, updatedAt }`. Only documents of live opportunities, scoped by the opportunity's access (`GET /:id` → 404 / 403 as for the opportunity). Search: an `OPP-` number by prefix, else Document No, file name, opportunity code / name, organization, contact. Sort: `createdAt`, `updatedAt`, `documentNo`, `documentDate` | `opportunityId`, `organizationId`, `contactId`, `assignedTo`, `mine`, `createdWithinDays` |
| `/products` | CRUD | Not row-scoped. `GET /manufacturers?search&limit` (limit ≤ 200, default 50) → `[{ name, products }]`: the manufacturers of live products, A to Z, case-insensitive, for the form's Manufacturer suggestions (any new name can still be typed). `manufacturer` is an option of the Manufacturer dropdown (`product_manufacturer`) or a new name: `POST` / `PUT` (and product imports, where a Manufacturer cell naming no option is kept as written) add a new name to that dropdown (`product.manufacturer.ts`; ignoring case, archived options count as present). A product's name must not match a live product's, ignoring case and outer spaces (duplicate rule `products.name`: `409 DUPLICATE_RECORD` on `productName` with the matched product in `duplicates.matches`, on create, restore and a `PUT` that changes the name; CRM-453). A `PUT` that keeps the name isn't checked, so products that already share a name can still be edited. Admins may add rules on `hsnCode` and `manufacturer` (exact text) and similar product names (CRM-456): a Block is `409 DUPLICATE_RECORD` on that field, a Warn `409 DUPLICATE_WARNING`. `productCategory` (was `category`) is one option of the shared Product Category dropdown; Tax Type (`taxType`) was removed (2026-11-27). `GET /` and `GET /:id` rows carry `usage: { total, won, lost, open }` (`product.usage.ts`): opportunities whose line items hold the product (quotations don't count), each counted once, among the opportunities the caller may see (row-level access, as `/opportunities` lists them); `won` = Closed Won, `lost` = Closed Lost, `open` = any other stage; counted live by one grouped query per page (no cache), so stage and line-item changes show at once. Global search rows have no `usage`. The UI links each count to `/opportunities?product=<id>&outcome=Won\|Lost\|Open`, which applies the Opportunities list's Product and Outcome filters. `showTallySerial` (`Yes` / `No`, default `No`, CRM-537): `Yes` makes an opportunity line item with the product show a Tally Serial No. `tallySerialRequired` (`Yes` / `No`, default `No`, CRM-391 / CRM-445): with `showTallySerial` `Yes`, `Yes` makes that serial required at every save (ignored while `showTallySerial` is `No`; the products form's field rule shows it, and `multipleTallySerials`, only then). `multipleTallySerials` (`Yes` / `No`, default `No`, CRM-443): `Yes` lets that line hold several. `maxDiscount` (`Follow the policy` / `Own limit` / `Exempted`, default `Follow the policy`, CRM-669, CRM-698) and `maxDiscountPercent` (0 to 100, 2 decimals; shown, required (`400` on `maxDiscountPercent`) and stored only while `maxDiscount` is `Own limit`, by the products form's Field Rules): the product's permissible discount under the discount policy (§2.28). Mass update may set `maxDiscount` but not `maxDiscountPercent`. `contractTitle` (≤ 100 chars, CRM-466): required (`400` on `contractTitle`) while `contractCreate` is `Yes`, stored as null with `No` (Field Rules since CRM-607, editable; `msp` above `mrp` is `400` on `msp` by a rule too); the contract form's Contract Title list. Rows carry `status` (`Active` / `Inactive`), `inactivityReason`, `inactiveSince` (ISO instant, `''` while Active) and `inactivatedBy` (username). `POST` / `PUT` take `status` and `inactivityReason`: changing `status` is Admin only (`403`); `Inactive` needs `inactivityReason` (≤ 500 chars, `400` on `inactivityReason`); `inactiveSince` / `inactivatedBy` are set by the server and cleared with the reason on reactivation. `/opportunities` and `/quotations` writes refuse (`400` on `lineItems.<n>.productName`) an Inactive product on a line unless the record (or, for a quotation, its opportunity) already had it; `GET /lookups/products` lists Active products only. Product imports never set `status` (imported products start Active) | `productCategory`, `type`, `status` (CSV), `usage` (`used` / `unused`, same rule) |
| `/development-projects` | CRUD | Support › Development Projects (CRM-306, `modules/development-projects`). Required: `organizationName`, `contact` (Contact Person), `assignedTo` (Developer: an active user). Organization by `organizationId`, else by name; contact by `contactId`, else by name within it (as contracts). `status` is not sent: new projects are `Project Created` and later steps' actions move it; a Project Closed / Cancelled project can't be edited (`409`). `advanceReceived` `Yes` / `No` (default No); `Yes` needs `advanceAmount`, which can't exceed `projectAmount` (`400` on `advanceAmount`); `No` clears it (Field Rules since CRM-607, editable in Form Builder). Amounts ≥ 0 with ≤ 2 decimals, returned as strings; responses add `balanceDue`. `expectedCloseDate` `YYYY-MM-DD`, not in the past unless unchanged. `tallySerialNo` as on contracts. `requirements: [{ id?, text }]` (≤ 200) replaces the checklist in that order (lines without `id` are added, missing ones removed; an unknown id → `400` on `requirements.<n>`); responses carry `{ id, text, status }`. `sampleDataFiles`, `lastRunningTdlFiles`, `excelTemplateFiles`: up to 20 `/files` ids each (module `development-projects`), returned as `{ id, fileName, mimeType, sizeBytes, url }[]`. `GET /developers` (View) → `{ developers: [{ username, fullName }], everyone }`: active users whose role has the module's **Send versions** right (`develop`; Super Admin's automatic access not counted), or every active user (`everyone: true`) while no one has it. **Version loop** (CRM-309), each `POST` answering the updated project (`409` on a closed / cancelled project, or On Hold except Resume, cancel and messages): `POST /:id/start-development` (Send versions; from Project Created / Requirement Verification → Development Started); `POST /:id/versions` (Send versions) `{ comment, isFinal?, requirementIds?, tcpFiles (≥ 1), screenshotFiles?, documentFiles? }`: a version still Waiting becomes Replaced and its Delivered lines go back to Open, ticked lines become Delivered in the new version (a Done line → `400`), status Testing In Progress / Final Testing; `POST /:id/versions/:versionId/test` (**Test & close**) `{ result: Passed \| Issues found, notes? (required for Issues found), files? }` on the Waiting version only: Passed → its lines Done and Development Started (Ready for Deployment after the final version), Issues found → its lines Open and Rework In Progress; `POST /:id/deploy` (Test & close) `{ deployedOn? (today by default, not future), notes? }` from Ready for Deployment → Deployed; `POST /:id/hold` / `/cancel` (Test & close) `{ reason }` → On Hold / Cancelled; `POST /:id/resume` (Test & close) → the status before the hold. `GET /:id/versions` (newest first, files per field plus `testFiles`, `deliveredRequirementIds`), `GET /:id/comments` (oldest first), `GET /:id/timeline` (View, CRM-311) → the Timeline tab newest first: `{ id, kind (created \| edited \| requirements \| developer \| status \| started \| hold \| resumed \| cancelled \| deployed \| closed \| reopened \| deleted \| restored \| undone \| version_sent \| tested \| message), at, by, text, from, to, day, fields, added, removed, versionNumber, isFinal, result, isQuestion, files, fileNames }[]` built from the project's last 500 audit entries, its versions and messages, `POST /:id/comments` (View) `{ body, isQuestion?, replyToId? }` → `201` the message; a reply by someone else answers the question; a question from a Send versions user while Project Created → Requirement Verification. **Closing** (CRM-311, the project's creator or an admin, else `403`): `POST /:id/close` `{ closureDate (not future), finalCustomizationList, finalRemarks, userManualFiles, finalTcpFiles, finalSampleDataFiles (≥ 1 file each) }` from Deployed only (`409` otherwise) → Project Closed (read only); a closing file may be one already on the project (the passed version's TCP); `POST /:id/reopen` `{ reason }` from Project Closed (a Cancelled project → `409`) → Rework In Progress. Responses add `statusReason`, `deployedOn`, `deploymentNotes`, `requirements[].deliveredInVersion`, `closureDate`, `finalCustomizationList`, `finalRemarks`, `userManualFiles`, `finalTcpFiles`, `finalSampleDataFiles` and `reopenReason`. Sort: `createdAt`, `updatedAt`, `projectNumber`, `status`, `organizationName`, `assignedTo`, `expectedCloseDate`, `projectAmount` (and `createdBy`, custom number fields). No import | `status`, `excludeStatus`, `organizationId`, `contactId`, `assignedTo`, `mine` |
| `/referrals` | CRUD | Referred By master. Required: `name`, `mobile` (another live referral with it: `409 DUPLICATE_WARNING` on `mobile`, saved after the user confirms, DAT-01; was a hard `409`), `assignedTo`; optional `companyName` (free text, stored uppercase, ≤ 200; replaced `organizationName` / `organizationId` in migration `20261127110000_referral_company_name`); `status` `Active` / `Inactive` (default `Active`); `emailAddress` like contacts. No record number. Lists follow the role's Referrals View (the roles seeded from the old names keep View **All**, as before: every user picks Referred By, and the pickers read `/lookups`, not this list); changes need the assignee, the creator or a role at Edit / Delete **All**. A rename is written through to the leads', opportunities' and organizations' `referredBy` | `status`, `assignedTo`, `mine`, `createdWithinDays`; `search` matches name, company name, numbers, designation and emails |

### 2.4 Search, lookups and audit

| Method | Path | Cache | Description |
| --- | --- | --- | --- |
| GET | `/search?q&limit&category&page&totals&ids&minDigits` | 30 s, shared (unviewable modules emptied per request) | `modules`: the modules searched (switched on in Admin › Global Search and viewable by the caller), in the admin's order; `results: { leads, opportunities, quotations, organizations, contacts, tickets, contracts, products }`, each `[{ id, category, title, subtitle, meta?, match?, href }]`: up to `limit` (≤ 50) per module, or without `limit` each module's own suggestions (Admin › Global Search, default 3), most recently updated first (one module and a page of it with `category` / `page`). The navbar sends no `limit`: one TOP n query per module searched, run in parallel. The fields matched, and the result title / subtitle, follow the setting `customization.globalSearch` (system design §8.60). `ids=true` (the results page) adds `ids` per module, at most 1,000, and skips the display rows; `totals=true` adds `totals` (matches **counted up to 1,000**, no exact COUNT) and `more` (`true` when a module has more than 1,000 matches; the page shows "1,000+"). Both come from one `TOP 1001` id query per module (CRM-161). `minDigits` (1–3, default 3): digits needed before phone / account / HSN / running numbers match by any part. Products' `meta` is their Status when not Active |
| GET | `/search/settings` | – | `{ modules: [{ module, fields: [label] }] }`: the modules the search box searches for the caller (switched on and viewable), in the admin's order, with the labels of the fields searched in each (record numbers only while Document Series shows them). The results page's empty state lists them |
| GET | `/admin/global-search/catalog` | – | Customization admin area. `{ modules: [{ module, singular, fields: [{ key, label, kind, from, on, display }], customFields: [{ key: 'custom:<id>', label, fieldType, isActive }], builtInLabels: { title, subtitle }, numbersShown }], limits: { suggestions: { min, max }, maxCustomFields, maxSubtitleFields } }`: what Admin › Global Search picks from (Form Builder labels; `from` names the submodule of a field that isn't on the module's own form, else null; `maxCustomFields` = custom fields on at once). Built-in fields whose form field the Form Builder deleted are left out, and a field over several form fields lists only the ones left (CRM-597). The setting itself is saved through `/admin/settings/customization.globalSearch` |
| POST | `/search/records` | – | `{ module, ids (≤ 1,000) }` → that module's list rows for the ids, in `ids` order (the results page's tables); needs the module's View. Only records the caller may open come back (the module's row-level access: Own, Group, helpdesk teams; code review S1): other ids are left out like unknown ones. Opportunities carry `quoteCreated` / `quoteSent` and contacts `location` / `organizationCustomerType`, as on `POST /<module>/query` (CRM-153) |
| GET | `/related/:entityType/:id?modules&rows` | never | A record drawer's Related tab (CRM-153, `modules/related`): `{ entityType, id, modules: { <module>: { allowed, count, rows } } }` for each related module the tab lists (`organization`: tickets, contacts, contracts, leads, opportunities, member_organizations (the organizations whose Member Of, `parentOrganizationId`, is this one, as `POST /organizations/query` rows; CRM-303), customers (the organizations whose own `partnerCompany` names this one, or, without one of their own, that live converted leads naming it were converted into, `convertedOrganizationId`; never itself, as `POST /organizations/query` rows; CRM-659, CRM-663), products, quotations · `referral`: customers (the organizations whose own `referredById` is the referral, or, without one of their own, that live converted leads with that `referredById` were converted into; CRM-659, CRM-663) · `contact`: tickets, contracts, organizations, opportunities, quotations, leads · `opportunity`: quotations, sub_opportunities (its sub-opportunities, any status, as list rows of `/sub-opportunities`; CRM-621), contracts, contacts, organizations, products, leads (a contact's / opportunity's leads: the converted leads whose `convertedContactId` / `convertedOpportunityId` is the record; an organization's leads: those whose `convertedOrganizationId` is it, never unconverted leads sharing its name; CRM-493, CRM-591) · `sub-opportunity`: quotations, contracts, leads (its parent opportunity's: `opportunityId` / `convertedOpportunityId` = the parent), contacts, organizations (the contact and organization of the details it shows), products (its own lines; CRM-660) · `quotation`: products, opportunities, organizations, contacts · `ticket`: organizations, contacts · `contract`: organizations, contacts, opportunities · `product`: quotations, opportunities, organizations · `lead`: organizations, contacts, opportunities, matched only by its `convertedOrganizationId` / `convertedContactId` / `convertedOpportunityId`, so 0 until converted, CRM-386). `modules` csv narrows them; `rows` (0–100, default 20; 0 = counts only) = the first rows, newest first, as `POST /<module>/query` rows. A quotation's and a contract's `opportunities` are only the opportunity it belongs to (`opportunityId`; a quotation without the link by its opportunity number), never the organization's others (CRM-590). A record's tabs list only what is linked to that record (CRM-591): an organization lists everything that carries it, any other record only its own organization, contact and opportunity (`organizationId` / `contactId` / `opportunityId`), never the rest of its organization's records. Matching is by that link (or a line item's productId); only a record saved without the link falls back to names (trimmed, case-insensitive; a contact by name within its organization). Each module counts only the records the caller may open there (the open scope `openLevel`, not the list's View: View None with any other right on the module opens all, CRM-493); a module with no right at all is `{ allowed: false, count: 0, rows: [] }`. `products` rows are the catalogue products (`serialNumber`, `status`; `id` = `productId` = the product's id, a typed product without one `typed:<name>` with `productId` `''`) the record's own lines carry or (organization, CRM-394) the lines of its Closed Won opportunities the caller may see, one row per product, without the lines' own values (quantity, amounts, Tally Serial No; CRM-446). The record itself must be one the caller may open (open scope, as `GET /:id`), else `404` |
| GET | `/related/organization/:id/product-opportunities?productId&productName&page&limit` | never | What a press on a product of an organization's Products tab lists (CRM-764): the organization's opportunities, at any stage, with a line of that product (by id or by name; at least one of the two, else `400`), newest first, in the shape of `POST /dashboards/records` (`RecordsDto`: `{ asOf, count, amount, money, page, limit, rows }`, 25 a page). Only those the caller may open; `403` for a role that opens no opportunities, `404` for an organization they can't open |
| GET | `/related/:entityType/:id/:module?page&limit&search&sortBy&sortOrder` | never | One page of one related module (`{ data, total, page, limit }`): the module's list search box and sort keys (`products`: contains on any value, in memory). `404` for a module the entity doesn't list |
| GET | `/lookups/users?includeInactive` | 5 min (shared; the flags per caller) | User pickers: `[{ id, name, username, department, role, email, status, isGroupUser, onLeave, photoUrl, outOfOffice, assignable, listed, roleTier }]` (`roleTier`: `admin` / `manager` / `team`, the role tag Admin › Security Groups shows in its Members picker and on its group cards' member pills, CRM-500 / CRM-529 / CRM-577, `roles/roleTier.ts`, worked out per request from the roles snapshot; `assignable` / `listed`: whether the caller's assignment rules let them pick this user as Assigned To, and whether their pickers list them; SEC-07, Admin › Assignment rules) (`photoUrl` = `/api/user-photos/<id>` or null; only the photo id is read; `outOfOffice` = `{ from, to, message }` (`YYYY-MM-DD`, inclusive) or null when unset or ended when the list was read: the client decides "active" against the business day). Dropped by profile name / photo / out-of-office changes and user writes (the `lookups:users` cache area) |
| GET | `/lookups/organizations?search&limit&customerType&match&similar` | 5 min (no search / filter, View = All only) | Compact organizations `[{ id, accountCode, organizationName, mailingName, tradeName, billingCity, billingState, customerType, accountStatus, gstNumber, assignedTo }]`, A to Z, **only those the caller may view** (Organizations › View scope; none without View; CRM-153). `customerType` csv / repeated (case-insensitive, e.g. `Partner`); `match=name` searches the legal name only (default `any`: name, number, trade name, GST Number, city); `similar=true` (implies `match=name`) appends, after the names containing the search, organizations whose legal name is the same or similar (`compareOrganizationNames`, closest first), up to `limit` (≤ 200, default 50) |
| GET | `/lookups/contacts?search&limit&organizationId&organizationName&pickable&match` | 5 min (no search / filter, View = All only) | Compact contacts `[{ id, contactCode, name, organizationName, organizationId?, mobile, email, designation, assignedTo, leftJob }]`, A to Z, **only those the caller may view** (Contacts › View scope; CRM-153). `organizationName` exact (trimmed, case-insensitive); with both `organizationId` and `organizationName`, the contacts linked by id **or** tied to it by name only (`organizationId IS NULL AND organizationName = name`), as the contract form's contact suggestions need; `pickable=true` leaves out contacts who left their job (`leftJob = 'Yes'`); `match=name` searches the name only (default: name, number, mobile, organization, email). Also the activity Attendees picker, which is therefore scoped too |
| GET | `/lookups/opportunities?search&limit&organizationId&organizationName&salesStage&contactName&match` | never | Compact opportunities the caller may view (Opportunities › View scope; CRM-153), newest first: `[{ id, opportunityCode, label, productCategory[], organizationName, organizationId, contact, contactId, tallySerialNo, salesStage, assignedTo }]`; `label` = the picker text (`opportunityLabel`); `tallySerialNo` = the first line item's serial, else the legacy opportunity value (what a contract or development project takes from it). `organizationName` contains; `salesStage` (comma separated) keeps those Sales Stages only (the contract form's `Closed Won`, CRM-461); `contactName` keeps the opportunities of that contact person (exact name, case-insensitive; the contract form's contact, CRM-563); `match=name` searches the label (product categories / organization); default also number and contact |
| GET | `/lookups/tally-serials?organizationId` | never | Every Tally serial linked to the organization, each once (CRM-392/393/448/569), in this order: stored from its Closed Won opportunities (oldest first), on the line items of its live opportunities (a line's comma-separated serials split), an opportunity's legacy serial, its live contracts', its live development projects'; at most 1,000: `[{ serialNo, productId, productName, opportunityId, opportunityCode, source }]` (`source`: the opportunity, contract or project number it was found on). Offered by the Tally Serial No of opportunity line items, contracts and development projects. Opportunities, Contracts or Development Projects › View (`403` with none) |
| GET | `/lookups/products?search&limit&productCategory&productCategories&match&ids&name&anyStatus&contractCreate` | 5 min (no search / filter) | Compact products `[{ id, productCode, productName, productCategory, type, hsnCode, mrp, taxRate, description, status, showTallySerial, tallySerialRequired, multipleTallySerials, contractTitle, maxDiscount, maxDiscountPercent }]`, A to Z. `productCategories` (csv, ≤ 50): products of any of these categories (an opportunity's line items, CRM-173). Active products only, except `ids` (csv, ≤ 100, all returned) and `name` (exact, trimmed, case-insensitive), which return any status (a record's existing lines), and `anyStatus=true`, which searches every live product whatever its status (the Opportunities list's Product filter options). `match=name` searches the product name only. `contractCreate=true`: only Active products with Contract Create = Yes, each with its `contractTitle` (the contract form's Contract Title list is those titles, CRM-458 / CRM-466; never cached). Every row carries `contractTitle` (empty unless Contract Create = Yes). The catalogue is not row-scoped: any signed-in user |
| GET | `/lookups/record-targets?module&search&limit` | never | Records a custom Record Link field can point to (CRM-397): `[{ id, code, label, detail }]`, live records of `module` (any of `RECORD_LINK_TARGET_MODULES`: leads, opportunities, quotations, organizations, contacts, products, tickets, contracts, development-projects, activities, referrals, documents, sub-opportunities) **the caller may view** (the module's View scope; products: any signed-in user; documents: their opportunity's scope under Documents › View; sub-opportunities: their parent's scope under Opportunities › View), most recently changed first. A code-shaped `search` matches the record number by prefix, other text the number or name (contains); `limit` 1–50 (default 20). `code` is '' for activities and referrals; `detail` is the organization (a document: its opportunity) |
| GET | `/lookups/nature-of-calls` | 1 h | |
| GET | `/lookups/address-master?country=IN` | 24 h | `{ countries, subdivisions }` |
| GET | `/lookups/cities?country&state&search&limit` | 24 h (no search) | City picker |
| GET | `/lookups/form-configs?includeInactive` | 1 h | Same payload as `GET /form-configs` |
| GET | `/lookups/tax-id-holders?owner&gstNumber&panNumber&excludeId` | never | "Is this GST Number / PAN already used?" → `[{ field, value, holder, message, action: 'block'\|'warn', visible }]` (**deprecated**, DAT-01: answered by the duplicate rules `<module>.gstNumber` / `.pan`; a holder the caller can't open reads "a record you can't open"; the app uses `POST /duplicates/check`) |
| GET | `/lookups/email-check?email` | never (DB is the record) | Form's on-blur check → `{ email, status, reason, message, suggestion }`. An address already saved on any record returns its stored result (no provider call); otherwise free checks, then the provider. Rate limited per user |
| GET | `/audit-logs/:entityType/:entityId?limit=100` | – | `{ entries, revisions }` newest first (entry `id` is a string). `entityType` ∈ organizations, contacts, leads, opportunities, quotations, products, tickets, contracts, activities, referrals, users, pdf-templates, form-configs (`entityId` = module key, `shared` or `all`; includes drawer layout and drawer piece changes), scorecards (`entityId` = module key). **Access:** admins read every trail. Others: organizations / contacts / leads / opportunities / quotations / tickets / contracts need access to the record (403; 404 if it doesn't exist); activities need view access (owner, creator, invited colleague or global role; 403 / 404 likewise); `users` only their own trail; `pdf-templates`, `form-configs` and `scorecards` admin-only (403); products and referrals any signed-in user |

### 2.5 Personal state

| Method | Path | Description |
| --- | --- | --- |
| GET | `/table-filters?module=leads` | `{ recent (max 10), saved }` for the caller. `module`: a CRM module key, `documents` (Activities › Documents) or `audit-log` (Admin › Audit Log) |
| POST | `/table-filters/recent` | `{ module, criteria }` — record an applied filter |
| POST | `/table-filters/saved` | `{ module, name, criteria }` — same name overwrites |
| DELETE | `/table-filters/:id` | Hard delete one of the caller's filters |

**My Profile** (`/me`, `backend-crm/src/modules/profile`, route header comment = source of truth; Profile Phase 1;
preferences Profile Phase 3, `backend-crm/src/modules/preferences`).
The signed-in user's own profile, photo, sessions and notification preferences: every route acts on the caller (there
is no user id in any request). Role, department, work email and username are admin-managed and read-only here. Profile and photo changes
are audited as a User `UPDATE` (category DATA, module `users`, not undoable); signing out sessions as
`SESSION_REVOKE` (SECURITY, NOTICE). Profile and photo writes drop the user lookup caches (the `lookups:users` cache area).

`ProfileDto`: `{ id, username, firstName, lastName, fullName, email, role, department, jobTitle, reportsTo: { id, name }
| null, mobile, officePhone, photoUrl, lastLoginAt, passwordChangedAt, createdAt }` (`jobTitle` and
`reportsTo` are set in Admin › Users and read-only here; `reportsTo.name` is the manager's `fullName`, or username when
blank; `mobile` = the `phone` column; empty values and dates are `null`, dates
ISO). `SessionDto`: `{ id (the session's JWT id), current, ip, userAgent, device ("Chrome on Windows",
`describeUserAgent`), createdAt, expiresAt }` (ISO or `null`).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/me/profile` | `ProfileDto`. `401` when the account no longer exists |
| PATCH | `/me/profile` | `{ firstName?, lastName?, mobile?, officePhone? }` → `ProfileDto`. Keys left out stay as they are; any other key → `400 VALIDATION_ERROR` (unrecognized key). `firstName` is required when sent (≤ 100, name-cased with `formatPersonName`); `lastName` `''` / `null` clears it; `mobile` / `officePhone` are E.164 (national Indian numbers normalized; `officePhone` `''` / `null` clears it, while `mobile` is required when sent: `''` / `null` → `400` "Mobile is required." (CRM-482); "Mobile must be a valid phone number with country code (e.g. +919811234567)."). When a name actually changes, `fullName` is recomputed as `trim(firstName + ' ' + lastName)`; names equal to the ones `ProfileDto` shows (split from `fullName` when the stored parts are missing or out of date) count as unchanged, so a phone-only edit never rewrites `fullName`. `400 VALIDATION_ERROR` "First and last name together cannot exceed 99 characters." / "First Name is required." (a row with no name at all given a last name only). No change → no audit entry |
| PUT | `/me/photo` | `{ mimeType: 'image/png' \| 'image/jpeg' \| 'image/webp', data (base64 or data: URI), fileName? }` → `{ photoUrl }`. ≤ 512 KB decoded; the bytes must be PNG, JPEG or WebP (the detected type is stored). Replaces the old photo with a new row (new id → new URL). `400 INVALID_IMAGE` "Upload a PNG, JPEG or WebP image."; `400 IMAGE_TOO_LARGE` "The photo must be 512 KB or smaller." |
| DELETE | `/me/photo` | `{ photoUrl: null }`; nothing happens (and nothing is audited) when there is no photo |
| PUT | `/me/signature` | `{ fileName, mimeType: 'image/png' \| 'image/jpeg' \| 'image/webp', data (base64 or data: URI) }` → `{ signatureUrl }` (`/api/pdf-assets/<key>`). The signature PDFs sign with (CRM-428): stored as a PDF image (≤ 1 MB decoded, 2 MB body limit) with a new key; the old image is deleted unless a template uses it. Same errors as `POST /pdf-assets`. `GET /me/profile` returns `signatureUrl` |
| DELETE | `/me/signature` | `{ signatureUrl: null }`; nothing happens when there is none |
| GET | `/me/mailbox` | `UserMailboxDto { email \| null, lastTestAt, lastTestOk, lastTestMessage, needsPassword, available }`: the caller's own Gmail for sending (CRM-615, system design §8.64). `email: null` = not set up (or skipped in setup); `needsPassword` = the saved app password can't be opened with the server's key any more; `available` = the server can keep app passwords (`INTEGRATIONS_ENCRYPTION_KEY` set) |
| PUT | `/me/mailbox` | `{ email, appPassword? }` → `{ mailbox, message }`. `email` lower-cased (≤ 120); `appPassword` 16 letters, spaces dropped (`400 VALIDATION_ERROR` "A Google app password is 16 letters (spaces are fine)."); it may be left out only to check the saved one again for the same address (`400` "Enter the app password." otherwise). Signs in to smtp.gmail.com (587, STARTTLS) first and saves only when Gmail accepts: `400 GMAIL_SIGN_IN_FAILED` (field `appPassword` when Gmail refused the sign-in, `email` when it couldn't be reached; nothing saved). `503 MAILBOX_UNAVAILABLE` without `INTEGRATIONS_ENCRYPTION_KEY`. Audited as `gmailSending: { from, to }` (addresses only) |
| POST | `/me/mailbox/test` | Signs in again with the saved address and password → `{ ok, message, mailbox }` (the result is kept as `lastTest*`); `404` when none is saved |
| DELETE | `/me/mailbox` | → `UserMailboxDto` with `email: null`; emails go out from the company sender again. Nothing happens when there is none |
| | | `PUT` and `POST /me/mailbox…`: 10 requests / 10 min per user (each signs in to Gmail) |
| GET | `/me/sessions` | `{ tracked, sessions: SessionDto[] }` (each with `lastSeenAt`, the last request's time, refreshed at most once a minute; `null` before SEC-02; and `impersonatedBy`, the admin's username on a session an admin opened with Sign in as, SEC-11c, else `null`: the user may sign it out like any other), the current session first, then newest sign-in. From the Redis rows `session:{userId}:*`; `{ tracked: false, sessions: [] }` while Redis is down; `tracked: false` with a list when the caller's own session was opened while Redis was down |
| DELETE | `/me/sessions/:id` | Signs out one other session → `{ id }`. `id` must be a UUID (`400 VALIDATION_ERROR`). `400 CURRENT_SESSION` "Use Sign out to end this session."; `404 NOT_FOUND` "This session has already ended."; `503 SESSIONS_UNAVAILABLE` while Redis is down. 30 / 10 min per user (with the route below) |
| DELETE | `/me/sessions` | Signs out every other session → `{ signedOutSessions }`. `503 SESSIONS_UNAVAILABLE` (and no audit entry) while Redis is down or when it fails partway |
| | | **While an admin is signed in as the user** (SEC-11c): `PATCH /me/profile`, `PUT` / `DELETE /me/photo`, `PUT` / `DELETE /me/signature`, `PUT` / `POST test` / `DELETE /me/mailbox`, `PATCH /me/preferences` and both `DELETE /me/sessions` routes answer `403 IMPERSONATION_FORBIDDEN` "Not available while you’re signed in as someone else." (the reads work) |
| GET | `/me/preferences` | `PreferencesDto` (below). `401` "Your account was not found. Please sign in again." when the account no longer exists |
| PATCH | `/me/preferences` | `PreferencesPatch` (below) → `{ success, data: PreferencesDto, message: 'Preferences saved' }`. Rules and errors below |
| GET | `/user-photos/:id?size` | Any signed-in user. `size` (optional, `64` or `128`): a copy scaled down to that square as WebP (sharp, kept in an in-memory cache of 500 copies; a photo already that small, or one sharp can't read, is sent as stored). The app asks for the smallest size that is sharp at 2× the avatar (`photoSrc(url, displaySize)`), so a 32 px avatar loads 64 px, not the stored 256 px. `400` for any other `size`. The image bytes with `Content-Type` (detected), `Content-Length`, `Cache-Control: private, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: cross-origin` and an inline `Content-Disposition`. `id` must be a UUID; `404` "Photo not found" |

**My Profile › Notifications** (as of 2026-11-26, Profile Phase 3). One `UserPreference` row per user, written on the
first save that changes something; no row = every default (the behaviour before Phase 3).

```ts
type NotificationChannel = 'bell' | 'email' | 'push';
interface NotificationChoiceDto {                              // COM-02: one per type the admin lets people change
  kind: NotificationKind; group: string; label: string; description: string;
  channels: { email: boolean; push: boolean };                 // which extra channels the admin turned on for the type
  values: Record<NotificationChannel, boolean>;                // the user's own switches (true when never changed)
}
interface PreferencesDto {
  notifications: NotificationChoiceDto[];                      // in catalog order; [] = the admin decides everything
  morningSummaryEmail: boolean;
  defaultReminder: ActivityReminder | 'none' | null;          // null = company default (pre-fills new activities only)
  outOfOffice: { from: string; to: string; message: string | null; active: boolean } | null; // null when none or ended
  onLeave: boolean;                                            // the admin switch, read-only here
  emailSignature: string;                                      // COM-01: '' when none
  email: string;                                               // '' when the account has none
  mail: { summaryEnabled: boolean; mailEnabled: boolean };     // MORNING_SUMMARY_ENABLED; SMTP configured
  updatedAt: string | null;                                    // null = never saved
}
interface PreferencesPatch {                                   // every key optional; {} changes nothing
  notifications?: Partial<Record<NotificationKind, { bell?: boolean; email?: boolean; push?: boolean }>>;
  morningSummaryEmail?: boolean;
  defaultReminder?: ActivityReminder | 'none' | null;
  outOfOffice?: { from: string; to: string; message?: string | null } | null; // null clears all three columns
  emailSignature?: string | null;                              // long text, no limit; '' / null clears it
}
```

- Unknown keys (top-level or nested) → `400 VALIDATION_ERROR`. Switches: `"<Label>" must be on or off.` (Bell, Email,
  Browser push, Morning summary email); an unknown notification type → "Unknown notification type.". A type the admin
  doesn't let people change (Admin › Notifications, "People may turn it off" off) → `400 VALIDATION_ERROR` "Your admin
  doesn't let you change "<Type>".". Only switches turned off are stored (`UserPreference.notificationsJson`). `defaultReminder`:
  one of the 8 reminder labels, `'none'` or `null`, else "Pick a reminder from the list.".
- `outOfOffice`: `from` / `to` are `YYYY-MM-DD` ("Start Date must be a valid date (YYYY-MM-DD).", "End Date is
  required."), inclusive business-timezone days; `message` trimmed, ≤ 200 ("Message cannot exceed 200 characters."),
  `''` / `null` clears it, left out keeps the stored one. Then, in order, at most one error per field, path
  `['outOfOffice', 'from' | 'to']`: "End Date cannot be before the Start Date."; "Out of office can be at most 365
  days."; and only when the range differs from the stored one: "End Date cannot be in the past." (a start in the past
  is fine while the end is today or later), "Start Date must be within the next 365 days." (`preferences.rules.ts`,
  contract-tested with `frontend-crm/src/utils/notificationPreferences.ts`).
- Which types a user may change, and which channels each type has, is the admin's `notifications.center` setting
  (§2.23). The bell off turns the whole type off for the user; email and browser push only follow the bell. Bell
  notifications keep arriving while out of office; turning a type off stops new rows only (ones already in the bell stay).
- Saves take the per-user lock `user:id:<id>` and are audited as User `UPDATE` with the changed columns (dates as
  `YYYY-MM-DD`, switches as `notification.<kind>.<channel>`); no change → nothing written, no audit entry. An out-of-office change drops the `lookups:users` cache area.

**Notifications** (`/notifications`, `backend-crm/src/modules/notifications`, route header comment = source of truth;
Calendar Phase 1 PR3). The navbar bell's rows: personal (every query is limited to the caller's username), not
audited, deleted by the nightly retention job. Written by the reminders worker and after activity saves
([system design §5.1](system-design.md#51-reminders-and-notifications-crm-reminders)); there is no endpoint to create
one.

`NotificationDto` (empty values are `''`, never `null`):
`{ id, kind: 'activity_reminder' | 'activity_assigned' | 'activity_invited' | 'contract_renewal' | 'calendar_sync_issue' |
'calendar_sync_error' | 'calendar_invites_held' | 'integration_secret_expiring' | 'booking_created' | 'records_transferred' |
'security_alert' | 'system_health' | 'workers_down' | 'dev_project_update' | 'dev_project_reminder', title, body, entityModule:
'activities' | 'contracts' | 'development-projects' | 'admin-integrations' | 'audit-log' | 'system-health' | 'jobs' | '', entityId, dueAt (ISO or ''), actor
(username, 'system' or ''), readAt (ISO, '' while unread), createdAt (ISO), href }`. `href` is the app route to open:
activities `/calendar?activity=<id>` (the calendar opens the activity drawer), contracts `/contracts/<id>`,
development projects `/development-projects/<id>` (`dev_project_update`, `dev_project_reminder`, CRM-310),
`admin-integrations` `/admin/integrations` (entityId = the provider), or `/admin/integrations?tab=people&issue=calendar_problem`
for the people digest (entityId `people:calendar_problem`), `audit-log` `/admin/audit-log?tab=alerts&alert=<id>` (a security
alert, entityId = its id), `system-health` `/admin/system-health?tab=storage|backups` (entityId = the tab); computed when read, so older rows follow; otherwise `''`
(also for rows of the retired `calendar-connections` module).
`calendar_sync_issue` (as of 2026-11-26, P2-2b; actor `system`; replaces P2-2's `calendar_reconnect`, whose rows the
migration deletes): calendar problems go to **admins** (active users with an admin role), never to the employee, who
can't fix them. App-level ("Calendar sync stopped: <provider>", body = the fixed admin sentence for the code): one per
provider, code and business day, dedupe `calendar_sync_issue:<provider>:<code>:<business date>:<admin>`. People digest
(nightly, when at least one person's calendar went to `error` that day): dedupe
`calendar_sync_issue:users:<business date>:<admin>`. Always delivers (no preference switch).
As of 2026-11-26 (P2-3b; actor `system`; always deliver): `calendar_sync_error` to the activity's owner when the
calendar refused its push (entity `activities`, dedupe `calendar_sync_error:<activityId>:<business date>:<owner>`);
`calendar_invites_held` to the owner when a colleague added guests whose invitations wait for the owner (entity
`activities`, dedupe `calendar_invites_held:<activityId>:<business date>:<owner>`); `integration_secret_expiring` to
admins while a provider's client secret ends within 30 days (entity `admin-integrations`, entityId = the provider,
from the 00:25 calendar nightly, dedupe `integration_secret_expiring:<provider>:<expiresOn>:<ISO week>:<admin>`, so
at most once a week).
`booking_created` (Calendar Phase 4, booking links; always delivers): to the booking link's owner when a visitor books a
time (entity `activities`, entityId the booked activity, dedupe `booking_created:<bookingId>`).
`records_transferred` (SEC-11; actor = the admin who started the leaver transfer; always delivers): one per new owner
who received at least one record when a leaver record transfer ends (also when an interrupted one is cancelled), title
"<n> records from <leaver> were moved to you", body the per-module breakdown ("40 leads, 12 contacts"); entityModule
'', entityId '', so href ''; dedupe `records_transferred:<runId>:<username lower-cased>`.
`security_alert` (SEC-12, 2026-12-04; actor = the person whose action raised it, else `system`; always delivers, never
muted by a mass update's quiet mode): one per active, non-group user whose role holds the Monitoring admin area when a
security alert rule fires (system-design §3.6), title "Security alert: <alert title>", body the rule; entityModule
`audit-log`, entityId the alert id; dedupe `security_alert:<alertId>:<username lower-cased>`.
`new_sign_in` (CRM-712; actor `system`; always delivers): to the owner of an account that was signed in to from a browser it
wasn't used with before, title "New sign-in: Chrome on Windows", body when and from where; entityModule `profile`, no
entityId (href `/profile?tab=security`); dedupe `new_sign_in:<device id>`.
`system_health` (DAT-07 / DAT-08, 2026-12-04; actor `system`; always delivers): one per active, non-group user whose role
holds the Monitoring admin area when the hourly check raises a storage or backup warning (system-design §3.6a), title
the warning's ("Database is 72% full (36 GB of 50 GB)", "No full backup for 31 hours", "No full backup on record"),
body what it means; entityModule `system-health`, entityId `storage` | `backups` (the tab it opens); dedupe
`system_health:<warningId>:<username lower-cased>`.
Titles: `Reminder: <subject>`, `Assigned to you: <subject>`, `Invitation: <subject>`, `Contract renewal due: <title>`;
bodies say when and what it is related to (e.g. "Starts at 10:30 AM (in 15 min) · Related to LD-0012 Ramesh").

| Method | Path | Description |
| --- | --- | --- |
| GET | `/notifications?unreadOnly&limit&before` | `{ success, data: NotificationDto[], nextCursor, unreadCount }`, newest first (keyset on `createdAt`, `id`). `unreadCount` is counted in SQL (not served from the cache) and re-cached, so opening the bell corrects a wrong badge. `unreadOnly`: `true` / `false` / `1` / `0`; `limit`: whole number 1–50 (default 20); `before`: the previous page's `nextCursor` (`<createdAt ISO>\|<id>`; `null` on the last page). `400 VALIDATION_ERROR` "limit must be a whole number from 1 to 50." / "before must be a cursor returned as nextCursor (<createdAt ISO>\|<id>)." / "Must be true or false." |
| GET | `/notifications/unread-count` | `{ count }`. Served from Redis (`cache:notifications:unread:{username}`, 24 h); every write to the user's notifications, marking read, the nightly job and a Redis reconnect clear it, and a count read during a write is never cached ([system design §4.2](system-design.md#42-cache-invalidation)); reads SQL while Redis is down. The bell polls it every minute |
| POST | `/notifications/:id/read` | `{ id, readAt }`. Idempotent (an already-read row keeps its first read time); always clears the caller's cached unread count. `404 NOT_FOUND` "Notification not found" when it doesn't exist or isn't the caller's; `400 VALIDATION_ERROR` for an empty id or one over 50 characters |
| POST | `/notifications/read-all` | `{ updated }` (rows marked read); always clears the caller's cached unread count, even when `updated` is 0 |
| GET | `/notifications/morning-summary/preview` | The caller's morning summary email for today, sent nowhere (works while mail is off): `{ subject, html, text, counts: { todayActivities, overdueActivities, followupsToday, overdueFollowups, contracts }, empty, mailEnabled, email, notSentReason }`. `counts` are full totals, also where the email lists only the first rows. `empty`: nothing is due (by default no email goes out then); `mailEnabled`: outgoing email is on; `email`: the caller's address (`''` = they get no email); `notSentReason`: `'on_leave'` \| `'out_of_office'` \| `'opted_out'` \| `null`, why the caller gets no summary today (in that precedence; null = they get one). `404` "User not found" |
| POST | `/notifications/morning-summary/test` 🔐 | Sends the caller's summary to their own address now (EmailLog `kind = 'morning_summary_test'`, no dedupe; ignores the caller's own opt-out, out of office and on leave) → `{ success, data: { status: 'sent' \| 'failed' \| 'skipped' \| 'duplicate', error?, email, message }, message }`; `message` is "Test email sent to <email>." or "The test email could not be sent: <SMTP error>" (a failed send is still a 200). `403 FORBIDDEN` for non-admin roles; `400 BAD_REQUEST` "Email is turned off on the server (MAIL_ENABLED is false or SMTP_HOST is empty), so nothing can be sent yet." or "Your user account has no email address, so a test email has nowhere to go. Ask an admin to add one." |

### 2.5a Scorecards (list-screen summary cards)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/scorecards` | `{ [module]: { module, fieldKey, currencyFieldKey, options: [{ value, color, hidden? }], listViewColor, drawerViewColor, enabled, allLabel, version, updatedBy, updatedAt } }` for configured modules (any signed-in user). `enabled: false` = the list shows no cards (the list column / drawer colors still follow their own switches); `allLabel` null = the screen's own "All" wording |
| PUT | `/scorecards/:module` | Admin only. `{ fieldKey, currencyFieldKey?, options, listViewColor, drawerViewColor, enabled? (default true), allLabel? (≤ 60 chars, empty = default), version }` where `version` is the saved version the admin edited (null when nothing was saved). Returns the saved scorecard with `version` + 1 (1 on create). **409** when another admin saved (or reset) the scorecard since that version. **400** when `fieldKey` isn't an active `select` field of the module, `currencyFieldKey` isn't an active `amount` / `number` field or one of the module's built-in totals, an option isn't in the field's dropdown, or a color isn't `#RRGGBB`. Built-in totals are `builtin.*` keys the list works out from its line items (`BUILT_IN_SCORECARD_AMOUNTS` in `scorecard.validator.ts`; Opportunities: `builtin.totalAmount`, `builtin.subtotal`, `builtin.totalDiscount`, `builtin.totalTax`, `builtin.grandTotal`, `builtin.subtotalPlusTax`, `builtin.commissionAmount`, `builtin.lumpSumDiscount`, `builtin.roundOffAmount`; Quotations: the same without `builtin.grandTotal` and `builtin.commissionAmount`, plus `builtin.actualBeforeTax`). No `currencyFieldKey` = the screen's default total (Opportunities: Actual (Before Tax); Quotations: Grand Total) |
| DELETE | `/scorecards/:module` | Admin only. Back to the screen's built-in cards (Leads, Opportunities, Quotations, Contracts) or no cards (the other lists) |

Saves and resets are audited as entity type `Scorecard` with `entityId` = module key (read with `GET /audit-logs/scorecards/:module`). Set up under Admin › List Scorecards (`/admin/scorecards?module=…`).

### 2.5b Record drawer layouts (Form Customization › Drawer Layout)

`/drawer-layouts` (`GET /` any signed-in user; changes admin only) and `/drawer-pieces` (admin only). The layout
document schema is `backend-crm/src/modules/drawer-layouts/document/schema.ts` (copied to the frontend by
`npm run sync:drawer-layout`). Modules: `leads`, `contacts`, `organizations`, `opportunities`, `quotations`, `products`,
`tickets`, `contracts`, `referrals`, `sub-opportunities`. The `lineItems` and `totals` blocks are allowed only on
`opportunities`, `sub-opportunities` and `quotations`, the `subOpportunities` block only on `opportunities` (CRM-633)
(**400** elsewhere, also for pieces). The Opportunities layout may also show `subOpportunityNos`, `billingStatus`,
`closedWonAmount`, `inProcessAmount` and `leftToBill` (system values the drawer reads from `GET /opportunities/:id/billing`).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/drawer-layouts` | `{ [module]: { module, layout, version, updatedBy, updatedAt } }` for modules with a saved layout (missing = built-in layout) |
| PUT | `/drawer-layouts/:module` | Admin only. `{ layout, version }` (`version` = the one edited, `null` when there was none). Goes live straight away; audited (`DrawerLayout`, readable per-part diff). **400** for an invalid document or a field / address the module's form doesn't have (inactive fields count as missing; `sub-opportunities`, CRM-622, takes the Opportunity form's fields less Commission and Documentation, plus `subOpportunityCode`, `opportunityCode`, `status`, `grandTotal`, `description`; line items / totals blocks only on opportunities, sub-opportunities and quotations; the Sub-opportunities block only on opportunities, CRM-633); **409** when another admin saved or reset it since `version` |
| DELETE | `/drawer-layouts/:module` | Admin only. Back to the built-in layout (audited) |
| GET | `/drawer-pieces?module=leads` | Admin only. The builder's saved pieces, newest first: `[{ id, module, name, section, createdBy, createdAt }]` |
| POST | `/drawer-pieces` | Admin only. `{ module, name, section }` → 201 with the piece. **400** for an invalid section or when the module already has 100 pieces |
| DELETE | `/drawer-pieces/:id` | Admin only. Permanent; layouts that used it keep their copy. **404** when unknown |

### 2.6 Bulk import

| Method | Path | Description |
| --- | --- | --- |
| POST | `/import/:entity` | `entity` ∈ organizations, contacts, products, leads, opportunities, tickets, quotations, contracts, referrals, activities (the last four added 2026-11-28), sub-opportunities, documents (CRM-693). Permission: the module's Import and Create. Body `{ rows: [{ rowNumber, values }], fileName?, duplicates?: { onWarn: 'skip' \| 'create' }, headers?: string[], mapping?: { [fieldKey]: header }, mappingId?: string }`, 1–5,000 rows, cells ≤ 5,000 chars; `headers` ≤ 500 (each ≤ 255 chars), `mapping` ≤ 300 keys (DAT-04, as of 2026-12-05: optional; the server keeps the mapping as a snapshot on the import's `ImportRun` and only the sha256 `headersKey` of the headers, for Import history and the mapping recall of PR E; `mappingId` names the saved mapping applied (PR E): when the importer may use it for that module its `lastUsedAt` is bumped and the run keeps its id and name, the IMPORT audit entry its `mappingName`; another id is ignored). Every import gets an `ImportRun` (database-design §4.40) before it is queued or run, listed in Import history (§2.11). **202** `{ status: 'queued', importId, total }` or, without Redis and ≤ 500 rows, **200** `{ status: 'completed', importId, result }` (`result` also carries `updated` and `unchanged`, update mode only). Without Redis and over 500 rows: **503** `IMPORT_QUEUE_UNAVAILABLE` (the run is kept as `failed` with that message; when the enqueue only timed out, a job that landed late is removed, and one a worker took anyway reopens its run, so the history shows what it imported). **Duplicate rules (DAT-01, as of 2026-12-04):** every row runs the duplicate rules in force (§2.9), the same with or without the bulk save; `duplicates.onWarn` (default `skip`) decides a row that only Warn rules refuse: `skip` leaves it out and lists it in `result.skipped: [{ rowNumber, matches }]` (`matches` as in a 409 `DUPLICATE_WARNING`: records the importer can't open are not named), `create` creates it anyway with the matches on its CREATE audit entry (`_duplicatesAcknowledged`, source IMPORT) and counts it in `result.warnedCreated`. A Block rule fails the row; its `errors` end with "Duplicate of CON-12 (Mobile)" for each refusing match (the name in quotes when the module's numbers aren't shown, "a record you can't open" for a hidden one). `400` when `duplicates.onWarn` is another value. **Update existing records (DAT-04 PR B, as of 2026-12-05):** with `match: { by, addUnmatched? }` each row edits the one existing record of the module its key finds instead of adding one. `by`: `number` (an import-only `recordNumber` cell: leads, contacts, organizations, products, opportunities, tickets, contracts), `email` (leads, contacts, organizations, referrals), or `mobile` (leads, contacts, referrals); another key, or any key on quotations / activities, is **400** `IMPORT_MATCH_UNSUPPORTED` ("Leads can be matched by Lead Number, Email or Mobile."), and `duplicates.onWarn: 'create'` with `match` is **400** `IMPORT_MATCH_MODE`. Permission: Import and Edit (and Create when `addUnmatched`). A row matching exactly one live record the importer may view and edit is sent through the module's update (only its filled cells; blank keeps the value; the match field is not written; custom fields merged; a lead keeps its status unless Status is given; Customer Response / Follow-up decision and Status Converted are refused); the duplicate rules check only the match fields it changes and a Warn hit skips it. No match: skipped (`result.skipped[]` with `kind: 'unmatched'` and `reasons`), or added as an ordinary new row when `addUnmatched` (blank key included). A record number, email or mobile that matches nothing, a deleted or merged record ("LD-3 was merged into LD-4: use LD-4."), a converted lead, several matches ("Several leads have this Email. Use the Lead Number instead."), a record the importer can't open or edit, and a key or record an earlier row used fail the row. `result.updated` / `unchanged` (and the job's `updatedCount` / `unchangedCount`) count rows that changed their record or saved without a change; the IMPORT audit entry carries `mode`, `matchBy`, `addUnmatched`, `updated`, `unchanged`, and each update is the module's own UPDATE entry (source IMPORT, request id = import id), which "Undo this import" puts back (§2.11). Preview: `POST /import/:entity/preview` (next row). `values` are keyed by the module's **form field keys** (as of 2026-11-27): every active field shown on the creation form (Form Builder configuration) can be imported except file uploads; custom fields as `customFields.<key>`. Older keys `email` (→ `emailAddress`) and `billingStreet` (→ `billingAddress`) are still read. Cells are read by field type (`imports/importValues.ts`): dropdowns match an active option by value or label in any case and spacing, a bare or fractional number matching a percentage option (`18` or Excel's `0.18` → `18%`), and an unknown value fails with the allowed options (`"Software" is not an option of Type. Allowed: Product, Service, …`) (Task / Note refused as Followup Type), multi-selects split on `,` / `;`, checkboxes Yes / No, dates day first (`15/08/2026`, `15-Aug-2026`, `2026-08-15`), date-times with an optional time, phones normalized to E.164, `emailAddress` takes several addresses (first primary). Each row is then checked like the creation form: required fields (custom included), formats, options and the form's Field Rules (CRM-410: Lead Source CA / Reference / Partner, GST for a GST registration type, Nature of Partner for a Partner organization, Commission and Add Document on opportunities, and any rule an admin added), plus Customer Response vs Sales Stage; past dates are allowed. Blank cells get the import defaults (leads: Lead Source Other, Status New, Followup Type Call, follow-up today, Registration Type Registered when a GST Number is given (CRM-573); opportunities: Product Category TallyPrime, Type New Business, Sales Stage Qualification, Lead Source Other, Commission the dropdown's default option (none set: the cell is required, CRM-495), follow-up today, Lead Given By the importer; tickets: Priority Normal, Status New, Source Call, Support Type Free, Support Mode Phone Consultation, Due Date in 24 h (a date without time is due 18:00), Nature Of Call the first active one; organizations: Account Status Active, Registration Type from the GST Number; Assigned to the importer everywhere except quotations). **Quotations** (2026-11-28, `imports/builders/quotations.ts`): one row = one quotation, made as Opportunity › Create Quotation makes it. `opportunity` (required) names a live opportunity by its number (`400` "Opportunity 'X' was not found."); `organizationName` and `contact`, when given, must name a live organization / a live contact (at that organization) the same way, else they come from the opportunity. Blank cells take what the form pre-fills: Assigned to, Contact Number / Email and Remarks from the opportunity (Assigned to falls back to the importer); Mailing Name and the billing address from the organization (GST Number always from the organization, CRM-207) (Country IN when it has none); shipping copies billing unless a shipping cell is filled; Company, Quote Stage, Validation Period, Terms & Condition and Payment Terms = the admin's default option (Company and Quote Stage: else the first active option), the terms descriptions from the chosen option; Quotation Date today; Valid Until = Quotation Date + the Validation Period's days (30 when not `<n> Days`); Prepared For Customer. Import-only line item cells `lineProduct`, `lineQuantity` (default 1), `lineRate`, `lineDiscount` (`10%` = percentage), `lineDiscountType` (Percentage / Amount; default Percentage), `lineTaxRate`, `lineDescription`, `lineNote` make the one line: a product code or exact Product Catalog name links the product and takes its MRP, Tax Rate and description (Active products first; an Inactive one is refused unless the opportunity has it), any other name is a typed product that needs `lineRate` and `lineTaxRate`; with no line cells the opportunity's line items (and its Lump Sum Discount) are copied, and a row with line cells but no `lineProduct` fails. Totals, GST split, numbering, the opportunity's move to Proposal/Price Quote and the CREATE audit entry come from `createQuotationRecord`; a Quotation Date in the past is allowed; quotation and opportunity caches are cleared after the import). **Contracts** (2026-11-28, `imports/builders/contracts.ts`): one row = one contract, made as Contracts › New makes it. `organizationName` must name a live organization (exact name, `400` "Organization 'X' was not found."), `contact` a live contact of it ("Contact 'X' was not found at organization 'Y'." / "Several contacts are named 'X': …"), and `opportunity` (optional) a live opportunity by its number; an opportunity brings its organization, contact and (when blank) Tally Serial No, and one of another organization than the row's fails the row (when the opportunity's organization is no longer on file, its organization and contact names are kept unlinked). Blank cells take what the form pre-fills: Contract Title, Status (else Not Started), Contract Period and Contract Type = the admin's default option(s); Contract Manager the importer; Start Date today; End Date = Start Date + the Contract Period (12 months when it names no length); Renewal Reminder Date = 15 days before the End Date at 11:00, left blank when already past (a cell with a date only is at 11:00). Past Start / End / Bill Dates are allowed; a Renewal Reminder Date in the past is refused, as on the form. Contracts have no line items or billing address. Numbering (CTR), the Contract Manager check, links and the CREATE audit entry come from `createContractRecord`; no notifications; contract caches are cleared after the import. **Referrals** (2026-11-28, `imports/builders/referrals.ts`): one row = one referral, made as Referrals › New makes it; a referral links to no other record (`companyName` is free text). Blank cells take what the form pre-fills: Status Active, Assigned to the importer. A Mobile (or email) already used by a live referral (an earlier row of the file included) is a Warn match: the row is skipped or created anyway as `duplicates.onWarn` says ("A referral with mobile … already exists (…)."); the mobile lock, Assigned to check, emails and the CREATE audit entry come from `createReferralRecord`; no notifications; referral caches (list and Referred By picker) are cleared after the import. As for the other imports with email rows, the save's deliverability check and background email verification are not run for imported rows. **Activities** (2026-11-28, `imports/builders/activities.ts`): one row = one activity, made as Activities › New makes it (`parseCrmCreate` with past custom dates allowed, the video meeting rule, `insertActivityRow` with the CRM writer). Every form field but Video meeting and Attendees can be imported; recurring series are not. Import-only cells: `relatedModule` (Related To Type: Lead, Opportunity, Contact, Organization, Quotation, Ticket, Contract, or the plural / module key) and `durationMinutes` (Duration (minutes), 0 to 31 days: a timed activity's length when End is blank, not on Tasks; else the Followup Type's default length). `relatedTo` names a live record of that type by its number (the type may then be blank: `OPP-0042` → Opportunity) or its exact name (lead / contact name, opportunity or quotation organization, organization name, ticket subject, contract title) among the records the importer may view (`400` "Opportunity 'X' was not found." / "Several opportunities are named 'X': give its Opportunity number instead."; `403` for a number the importer may not view); it brings its organization and contact. `organizationName` must name a live organization, `contact` a live contact of the row's (or the related record's) organization (without any organization a contact is kept as typed, unlinked). Start / End are business-timezone wall clocks; All Day Yes, or a Start without a time while All Day is blank, makes an all-day activity (End's day = its last day); a timed End needs a time. Blank cells: Followup Type = the dropdown's default option (else Call, else the first active one); Status Planned, or Completed when the Start has already passed (a Planned start in the past is refused, as on the form); Assigned to the importer; Reminder none. Owner check, related record access, links, reminder, the CREATE audit entry and the calendar write hook come from the create path; after the rows the activity caches are cleared and `runActivityPostCommit` arms the reminders and wakes the calendar push with notifications off (nobody is told about each imported activity). **Sub-opportunities** (CRM-693, `imports/builders/subOpportunities.ts`): one row = one In Process sub-opportunity, made as `POST /opportunities/:id/sub-opportunities` makes it; `opportunity` (required) names it by number, `lineProduct` with `lineQuantity`, or `lineAmount` for a service (blank = what is left of that line; no `lineProduct` = everything left), `invoiceNo`, `invoiceDate`. **Documents** (CRM-693, `imports/builders/documents.ts`): one row = the document of one opportunity (`opportunity`, required, by number) that has none, with `documentNo` and `documentDate`; the file is added later by an edit. Neither takes `match` (`IMPORT_MATCH_UNSUPPORTED`) nor "Undo this import" (`409 IMPORT_UNDO_NOT_SUPPORTED`). A failed row lists every problem in `result.failed[].errors` |
| POST | `/import/:entity/preview` | **DAT-04 PR C, as of 2026-12-05.** What an update import would do, nothing written. Same body and permissions as `POST /import/:entity`, `match` required (**400** without it; `IMPORT_MATCH_UNSUPPORTED` / `IMPORT_MATCH_MODE` as there). Rate limit: 30 per user per 10 minutes (**429**). **200** `{ counts: { create, update, unchanged, skip, fail }, rows: [{ rowNumber, action: 'create' \| 'update' \| 'unchanged' \| 'skip' \| 'fail', match?: { id, code, name }, reasons?: string[], changes?: [{ key, label, from, to }] }], changesListed }`. Rows are matched exactly as the import matches them (same reasons, same file-wide rules); `addUnmatched` turns `skip` into `create`. The first 200 update rows read their record through the module's service as the importer sees it and list the fields they change (custom fields as `customFields.<key>`, labels from the Form Builder); one that changes nothing is `unchanged`, a record gone since the match `fail`s. Later update rows are counted as `update` without changes. Duplicate rules are not run (the import checks them) and the changes are indicative |
| GET | `/import/mappings?entity=` | **Saved column mappings (DAT-04 PR E, as of 2026-12-05).** Permission: the module's Import. `{ items: [{ id, entity, name, shared, owner, headersKey, headers, mapping, options, updatedAt, lastUsedAt, canEdit }], recent: [{ headersKey, mapping, fileName, usedAt }] }`: the caller's own and the shared mappings of the module, most recently used first (`canEdit`: own personal ones; shared ones for Data admins), and `recent`, the mapping of the caller's latest import per set of headers (at most 5), which the wizard applies to a file with the same `headersKey` when no saved mapping was made from it. Database-design §4.41 |
| POST | `/import/mappings` | Body `{ entity, name (≤ 120), shared? (default false), headers (1–500, each ≤ 255), mapping ({ fieldKey: header }, 1–300), options?: { mode?, matchBy?, addUnmatched?, onWarn? } }` → **201** the mapping. `shared` needs the Data admin area (**403**). **409** `IMPORT_MAPPING_NAME_TAKEN` (the owner's own name for the module, or a shared one's), **409** `IMPORT_MAPPING_LIMIT` (20 personal per user per module, 50 shared per module). A shared mapping writes a CONFIG `CREATE` audit entry (`ImportMapping`) |
| PATCH | `/import/mappings/:id` | Body `{ name?, shared?, headers?, mapping?, options? (null clears), updatedAt }`: rename, share / unshare (Data admin area), or replace with the current columns. The owner of a personal mapping, a Data admin for a shared one; anyone else **404**. **409** `STALE_WRITE` when `updatedAt` is not the stored one; name and limit errors as POST. Changes to a shared mapping (or making one shared) are audited (`UPDATE`) |
| DELETE | `/import/mappings/:id` | Same rule as PATCH → **204**. A shared mapping is audited (`DELETE`). Imports that used it keep its name |
| GET | `/import/runs` | The signed-in user's own imports (CRM-475, as of 2026-12-14; `importRuns.routes.ts`), any user, no Data admin area: `?entity=&cursor=&limit=` (≤ 50, default 20) → `{ items: ImportRunDto[], nextCursor }` newest first, only runs they started (`requestedById`), never user imports. Same DTO as Import history (§2.11). `Cache-Control: no-store`. The import window's **Your imports** |
| GET | `/import/runs/:id` | One of the user's own imports → `ImportRunDetailsDto` (§2.11); anyone else's, or a user import: `404 IMPORT_NOT_FOUND` |
| GET / POST | `/import/runs/:id/undo`, `POST /import/runs/:id/undo/cancel` | "Undo this import" for the importer (CRM-475): the same plan, body `{ deleteChanged? }`, refusals (409 codes of §2.11), 403 for a missing module Delete / Edit right, and per-record checks as `/api/admin/imports/:id/undo`, but only on the user's own import (else `404 IMPORT_NOT_FOUND`); the runner accepts the importer without the Data area |
| GET | `/import/jobs/:importId` | `{ state, progress (0–100), total, processed, created, failedCount, skippedCount, updatedCount, unchangedCount, cancelRequested, result?: { total, processed, created, failed: [{ rowNumber, errors }], skipped: [{ rowNumber, matches }], warnedCreated, updated, unchanged, cancelled }, failedReason? }` (`skippedCount`, `skipped` and `warnedCreated`: as of 2026-12-04, DAT-01; `updatedCount` / `unchangedCount` / `updated` / `unchanged`: as of 2026-12-05, DAT-04, 0 until update mode; a result from before has none). Live counts update after every row (at most every 250 ms). `state` is `cancelled` for a queued import removed by Cancel. From the BullMQ job for its owner; **when the job is gone** (an inline import, a job older than a day, Redis down) or for a Data admin looking at someone else's import, from the import's `ImportRun` (DAT-04, as of 2026-12-05): the importer or a Data admin (a user import is never answered here), `state` `waiting` / `active` / `completed` (with `result`, its `failed` / `skipped` lists cut to the run's first 500 listed rows and `result.listTruncated: true` when they list fewer rows than the import had, while the top-level `failedCount` / `skippedCount` stay the exact totals; their duplicate matches and reasons name no record, as in Import history's `details`; `result.cancelled` when stopped part-way) / `cancelled` (removed before it started) / `failed` (also an `interrupted` run; `failedReason` says why), live counts at most every 2 s. `404` when neither answers; `503 IMPORT_QUEUE_UNAVAILABLE` when Redis is down and there is no run |
| POST | `/import/jobs/:importId/cancel` | Owner only. Queued: removes the job (`state: 'cancelled'`; its `ImportRun` becomes `cancelled`). Running: sets `import:cancel:<id>` in Redis (6 h TTL) and the worker stops before its next row; rows already imported stay and the job completes with `result.cancelled: true`. Finished, or the job gone: returns the status unchanged (from the run). `503 IMPORT_QUEUE_UNAVAILABLE` without Redis |

### 2.7 Administration 🔐

**Company settings** — `/admin/settings` (roles with the admin panel, `requireAdmin`; admin plan F-01, CRM-211;
system-design §3.8). Every company setting declared in the settings registry (`defineSetting`). A `SettingDto` is
`{ key, area, label, value, isDefault, version: number | null, updatedBy, updatedAt }`; `isDefault` = nothing saved (or
the saved value no longer passes the setting's schema), `version` = null while nothing is saved.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/admin/settings?area=` | `SettingDto[]` of every registered setting, sorted by key; `area` (users, company, customization, automation, sales, service, channels, data, monitoring) narrows it; an unknown area is a 400 |
| GET | `/admin/settings/:key` | `SettingDto`; `404` for a key nobody registered |
| PUT | `/admin/settings/:key` | `{ value, clientVersion: number \| null }` → `SettingDto`. `value` is validated by the setting's own schema (400 with paths `value.<field>`); `clientVersion` is the version the screen showed (null when it showed the default): `409 SETTING_VERSION_CONFLICT` when someone saved or reset since. Saving the stored value writes nothing. Audited `Setting` CREATE / UPDATE (Configuration, the changed fields, `_meta.label`) |
| DELETE | `/admin/settings/:key` | `{ clientVersion }` → `SettingDto` back at the default (same `409`). Audited `Setting` DELETE; nothing saved = nothing to do |

The development project reminders are built-in workflow rules since CRM-644 (`devProject.testingReminder`,
`devProject.overdueReminder`; `/admin/workflows` rules of `development-projects`), no longer the setting
`developmentProjects.reminders` (removed with its page `/admin/development-projects`). Testing: the creator hears once
of a version still Waiting for its test after the rule's working days (built-in 2); overdue: the creator and the
developer hear every working day while a project not Deployed, Closed, Cancelled or On Hold is past its Expected
Close Date. Both ring the bell (`dev_project_reminder`) and email (template `dev_project_reminder`).

The job schedules are the setting `system.jobSchedules` (area monitoring, SYS-01, CRM-334; Admin › Jobs Monitor ›
Schedules): `{ morningSummary: { enabled, time 'HH:MM', days: (0 = Sun … 6 = Sat)[] ≥ 1 }, reminderSweep: { start,
end ('24:00' allowed), everyMinutes: 5 | 10 | 15 | 20 | 30 | 60 }, nightly: { time ≤ '05:00' }, calendarSync: { start,
end, pollMinutes: a value dividing 60 } }`, windows end after they start (400 otherwise). Defaults: morning summary from
`MORNING_SUMMARY_ENABLED` / `_CRON` (09:00 Mon–Sat), reminders 07:00–22:00 every 15, nights 00:05, calendar from
`CALENDAR_SYNC_HOURS` / `CALENDAR_POLL_MINUTES`. A save re-schedules the jobs at once (system-design §3.6d).

The security alert rules are the setting `security.alertRules` (area monitoring, SEC-12; Admin ›
Audit Log › Alerts › Alert rules): `{ failedSignIns: { enabled, threshold (2 – LOGIN_RATE_LIMIT_MAX, default 10, checked
on save; a stored threshold above a since-lowered maximum reads clamped to it instead of resetting the setting),
windowMinutes (1–1440) }, deletes: { enabled, threshold (5–10,000), windowMinutes (1–1440) }, largeExport: { enabled,
rows (100–1,000,000) }, recordsOpened: { enabled, records (20–100,000), timesUsual (2–50) }, newDevice: { enabled },
adminGranted: { enabled }, virusFound: { enabled }, cooldownMinutes (5–1440), emailAdmins }`; built-in 5 failed sign-ins /
10 min, 50 deletes / 10 min, 1,000 rows, 100 records opened in a day and 3 times the usual, new devices, viruses and admin grants on, 60 min cooldown, email on. One alert per rule and subject per
cooldown, or per the rule's window when that is longer (the same events never alert twice).

The storage and backup warnings are the setting `system.healthWarnings` (area monitoring, DAT-07 / DAT-08; Admin ›
System Health › Warning settings): `{ storage: { enabled, limitGb (whole GB 1–100,000, or null = automatic: the
SQL Server Express cap of the edition; CRM-259) }, backups: { enabled, maxAgeHours (whole hours 6–168) }, emailAdmins }`;
built-in both on, size limit automatic, 26 hours, email on. A `limitGb` is used on any edition. A value stored without
`limitGb` (before CRM-259) reads as automatic; a save may leave it out too (null). Messages: "Size limit must be a
number of GB." / "… a whole number of GB." / "… at least 1 GB." / "Size limit can be at most 1,00,000 GB.". Read by the
hourly check and by `GET /admin/system-health/storage` and `/backups`.

**Merge fields** — `/admin/merge-fields` (roles with the admin panel, `requireAdmin`; admin plan F-04, CRM-214;
system-design §3.10). `:module` is a CRM module key (`leads`, `tickets`, …) or `general` for texts that
aren't about a record; anything else is a `404`.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/admin/merge-fields/:module` | `MergeCatalog` `{ module, groups: [{ key, label, fields: [{ key, label, kind, options? }] }] }`: the record's Form Builder fields (custom included; `sub-opportunities`: its fixed fields, CRM-640), related records, `owner`, `sender`, `company`, `system`. `kind` is text, longText, number, money, percent, date, datetime, boolean, options or user |
| POST | `/admin/merge-fields/:module/preview` | `{ text, recordId? }` → `{ text, unknown: string[], empty: string[] }`. With `recordId` the text is filled from that record as the signed-in admin (its `404` / `403` like opening it; `400` with module `general`); without, from sample values. `text` has no length limit |

**Email** — `/admin/email` (admins only; Admin › Email, CRM-121; system-design §5.2a). Nothing returns a credential:
the Google key shows as its service account email and client ID, SMTP as its host, port and username, and the SMTP
password only as `passwordSaved` (CRM-149).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/outbound` | `OutboundEmailDto`: `{ provider, enabled, senderEmail, senderName, replyTo, dailyLimit, maxDailyLimit, updatedBy, updatedAt, status: { ready, reason, lastTestAt, lastTestOk, lastTestMessage, sentToday, queued, failed }, gmail: { keyConfigured, serviceAccountEmail, clientId, scope }, smtp: { source: page\|server\|null, host, port, secure, username, passwordSaved, canStorePassword, server: { configured, host, port, secure, username }, from, presets: { gmail, outlook: { label, host, port, secure } } } }` |
| PUT | `/outbound` | Any of `{ provider: gmail\|smtp, enabled, senderEmail, senderName, replyTo, dailyLimit (1–2000), smtpHost (host name ≤ 255; empty / null = the server's SMTP settings, also clears smtpUser and the password), smtpPort (1–65535), smtpSecure (bool: true = SSL/TLS, false = STARTTLS), smtpUser (≤ 255), smtpPassword (≤ 500; empty / left out = keep, null = remove) }` → `OutboundEmailDto`; 400 per field, 400 when a password is sent while `INTEGRATIONS_ENCRYPTION_KEY` is not set; unknown keys refused; audited `EmailSettings` UPDATE (the password only as `smtpPasswordSaved`). SEC-10: only a full admin may change how or as whom mail is sent (`provider`, `senderEmail`, `replyTo`, `smtpHost`, `smtpPort`, `smtpSecure`, `smtpUser`, a password set or removed); anyone else gets `403 ADMIN_AREA_NOT_HELD` with an error on each such field, nothing written (sending on / off, sender name and the daily limit stay open to the Channels area; an empty `smtpHost` sent again over a login saved without a host keeps that login) |
| POST | `/outbound/check` | Gmail: mints a token as the sender with `gmail.send` (sends nothing); SMTP: connects and logs in with the saved settings (the page's server, else the `SMTP_*` settings; the message adds a Microsoft 365 / Gmail hint on a sign-in failure) → `{ ok, message, outbound }` (saved as the last check). Rate limited 10 / min per admin |
| POST | `/outbound/test` | `{ to }` → `{ ok, message, outbound }`: a short test email through the mail service (`EmailLog.kind` `outbound_test`); 400 while mail is off |
| GET | `/templates` | `TemplateDto[]`: `{ key, name, description, status: active\|reserved, hasLink, mergeFields[{ key, label, sample }], content, defaults, customised, updatedBy, updatedAt }`. Keys: `user_invite`, `password_reset`, `password_reset_self`, `account_locked`, `morning_summary`, `security_alert` (SEC-12: to Monitoring admins when a security alert fires; merge fields `title`, `ruleLabel`, `details`, `time`, `alertUrl`; no button), `new_sign_in` (CRM-712: to a person whose account was signed in to from a new browser; merge fields `device`, `time`, `ip`, `securityUrl`; no button), `system_health` (DAT-07 / DAT-08: to Monitoring admins when a storage or backup warning is raised and `emailAdmins` is on; merge fields `title`, `meaning`, `action`, `time`, `pageUrl`; no button) |
| GET | `/templates/:key` | One `TemplateDto`; 404 unknown key |
| PUT | `/templates/:key` | `{ subject (≤ 200), heading (≤ 200), body, buttonLabel? (≤ 80), afterButton?, footer? }` (long parts unlimited) → `TemplateDto`; 400 for a merge field the template doesn't offer, or no button label on a link template; a link template (`hasLink`: invite, reset) by an admin who isn't a full admin: `403 ADMIN_AREA_NOT_HELD` (SEC-10); audited `EmailTemplate` UPDATE |
| POST | `/templates/:key/reset` | Back to the built-in wording → `TemplateDto`; `403 ADMIN_AREA_NOT_HELD` on a link template as above; audited `EmailTemplate` DELETE |
| POST | `/templates/:key/preview` | Unsaved wording (or `{}` for the saved one) → `{ subject, html, text }` with sample values |
| POST | `/templates/:key/test` | Sends it with sample values to the admin's own address → `{ ok, message }` |
| GET | `/queue` | `?status&kind&q&page&limit (≤ 100)` → `{ data: EmailLogDto[], total, page, limit, summary: { counts, sentToday, dailyLimit, kinds } }`; `EmailLogDto.retry` = `send` \| `resend_link` \| null |
| POST | `/queue/:id/retry` | `send`: sends the kept message now (past the attempt cap); `resend_link`: emails the user a fresh set-password link → `{ ok, message, email }`; 409 when there is nothing to retry or it is being sent; `resend_link` for a user the admin may not manage: `403 SUPER_ADMIN_ONLY` / `403 ADMIN_AREA_NOT_HELD` (SEC-10, as in Admin › Users) |

**Form & dropdown customisation** — `/form-configs` (`GET /` is open to every signed-in user)

Writes need the Customization admin area, with one exception checked by the service (`formConfig.access.ts`): an
Automation admin may `PATCH` an option's rule meta keys only (Rating & Response Rules pages). Anything else is `403`.
The Terms & Condition and Payment Terms texts are the options of `quote_terms_template` / `quote_payment_terms`
(`meta.description`), edited in the Form Builder's Dropdown Manager.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/` | `{ categories, fieldsByModule, moduleTabs, moduleSettings, sharedFields, virtualFieldsByModule }` (`virtualFieldsByModule` (CRM-476): the fixed fields of modules without a form, `sub-opportunities`, shaped like form fields) (`?includeInactive`); `moduleSettings.leads.ratingNewLead` = new-lead Rating limits (missing = default) |
| POST | `/categories` | `{ label, module, description?, options? }`; key derived from label |
| PATCH | `/categories/:categoryKey` | `{ label?, description?, module? }` |
| DELETE | `/categories/:categoryKey` | Hard delete (admin-created only; removes options + linked custom fields) |
| POST | `/categories/:categoryKey/options` | `{ value, meta? }`; an existing value is a 409 |
| PUT | `/categories/:categoryKey/options/reorder` | `{ optionIds }` |
| PATCH | `/options/:optionId` | `{ label?, meta?, isDefault? }`; a rename rewrites stored values in records and filters. `meta.ratingRule`, `meta.opportunityStages` (array of Sales Stage values) and `meta.noFollowUp` (boolean) on Customer Response options, and `meta.closesLead` on Status options, are validated; `meta.description` (text, no length limit) is the template a quotation Terms & Condition / Payment Terms option fills its description with, edited per option in Admin › Dropdowns (CRM-99, as of 2026-12-01); it may be formatted text, sanitized on save (CRM-383, system design §8.11); renaming a Sales Stage renames it in every `opportunityStages` — [lead-rating-rules.md](lead-rating-rules.md). `isDefault: true` on `Task` / `Note` of `shared_followup_type` is refused (`400` on `isDefault`: "Task and Note are offered on Activities only, so they can't be the default Followup Type.") |
| DELETE | `/options/:optionId` | Permanent; blocked for system options |
| POST | `/fields` | Add a custom field (key = label in snake_case). On contacts / organizations / opportunities it also shows on Convert Lead (`isVisibleInConvert: true`). `fieldType: recordlink` (Jira CRM-395) needs `validationRules.linkModule` (`organizations`, `contacts`, `opportunities` or `referrals`; `400` otherwise), which later updates can't change; it starts with `opensRecordInNewTab: true` and its values are `{ id, label }`. `validationRules.checks` (CRM-449): the field's checks, `[{ id, type, value?, values?, message?, enabled }]`; a check the field type doesn't offer, a missing / invalid value, limits that can't all hold or an unusable regex → `400` on `validationRules.checks[.<index>]` (system design §8.49) |
| PATCH | `/fields/:fieldId` | Update; core-locked fields can't be hidden or made optional. `isVisibleInConvert` (contacts / organizations / opportunities): refused for fields Convert Lead can't draw (pickers, the ones the conversion fills) and, off, for core fields it has inputs for. `convertIsRequired` (boolean) / `convertFieldSize` (`xs`…`full` or `auto`): Convert Lead's own settings, leaving the form's `isRequired` / `fieldSize` as they are; `null` → back to the form's. `convertSectionKey`: the field's Convert Lead section (a form section key or a `convertSections` key; `null` → its form section). Contacts / organizations / opportunities only; `convertIsRequired: false` refused for core-locked fields. `opensRecordInNewTab` (boolean, Jira CRM-380): a click on the value opens the linked record's page in a new tab; `true` is refused (`400` on `opensRecordInNewTab`) for a field that links to no record. `validationRules` (object or `null`): the field's checks as on `POST` (`checks`, same `400`s), built-in fields included; a Record link keeps its `linkModule`. Field DTOs carry `opensRecordInNewTab` and `recordLink` (`{ idKey, module?, moduleKey?, inValue? }` from `form-configs/recordLinkFields.ts`, or `null`; `inValue` for a Record Link custom field, whose own value holds the id): only fields with a `recordLink` offer the switch |
| DELETE | `/fields/:fieldId` | Permanent; custom fields only. A shared field's copy (`sharedFieldId`): takes it off that form only; the shared field stays |
| POST | `/shared-fields` | Shared field (Jira CRM-471): `{ label, fieldType, placeholder?, hint?, defaultValue?, dropdownCategoryKey? \| newOptions?, validationRules? }` (same rules as `POST /fields`; `newOptions` creates a `shared` dropdown). Key = label in snake_case; `409` on `label` when another shared field or any form's custom field has it (that one is made shared instead). Placed on forms with `POST /fields { …placement, isRequired, sharedFieldId }`, which takes label, type, dropdown, texts, default and checks from the shared field (`409` when the form already has it or another field with its key). `PATCH /fields/:fieldId` of a copy changes those settings on every copy and the shared field (a rename moves stored values on every form; refused when any of its forms has the new key) |
| POST | `/fields/:fieldId/make-shared` | `{ fieldIds? }`. The field and the same-key fields of other forms (all fitting ones, or those in `fieldIds`) become one shared field with this field's settings; same-key fields of another type (or a Record link to another module) stay separate. A built-in field (CRM-535) links only built-in copies and shares label, placeholder, hint and default value only; its shared field keeps the source's `dropdownCategoryId` for forms it is added to with `POST /fields { sharedFieldId }` (CRM-539: as a custom field under the built-in key, only for types in `CUSTOM_FIELD_TYPES`, else `400`). When a shared field already has the key (a form whose copy was unshared, CRM-549) the field (and the `fieldIds` picked) **join** it and take its settings instead; `400` when it is another kind of input or a different link. `→ { sharedField, linked, leftOut: [{ module, label }] }` |
| POST | `/shared-fields/:sharedFieldId/detach` | `{ fieldIds }` (1–50, CRM-549). Unshares the shared field from those copies only: their forms keep the field as their own (settings as they are now), the other forms stay shared. When fewer than two forms would be left, the shared field ends and every form keeps its copy. `400` when an id is not one of its copies. Audited per row. `→ { id, ended }` |
| POST | `/shared-fields/:sharedFieldId/unshare` | `{ keepFieldId, others: 'keep' \| 'remove' }` (CRM-536). Ends the shared field: `keepFieldId` (one of its copies) stays as its form's own field; the other copies stay as separate fields (`keep`) or are taken off their forms (`remove`, a built-in one hidden as when deleted; `400` when a copy is locked). Records keep their values |
| DELETE | `/shared-fields/:sharedFieldId` | Deletes it and takes it off every form; records keep their values; its dropdown goes when nothing else uses it. `400` for linked built-in fields (Unshare them instead) |
| PUT | `/modules/:module/fields/reorder` | `{ fieldIds }` |
| PUT | `/modules/:module/fields/convert-order` | `{ fieldIds }`: Convert Lead's own order (contacts / organizations / opportunities); the form keeps its order. Listed fields fill, in that order, the places they hold on the form; the rest keep theirs. `[]` → Convert Lead follows the form order again |
| PATCH | `/modules/:module/sections/:sectionKey` | `{ sectionLabel }` |
| PUT | `/modules/:module/settings/:settingKey` | `{ value }` — a module setting: `leads/ratingNewLead` `{ hot, warm }`, `contracts/renewalReminder` `{ daysBefore }` (1–365, default 15: days before the End Date the Renewal Reminder falls, CRM-463; Automation area), and `contacts` / `organizations` / `opportunities` `/convertSections` `[{ key, label, custom?, deleted? }]` (Convert Lead's own sections; keys unique, lowercase snake_case), and each form with a detail page `/submodules` `[{ id, shown }]` (its detail view sidebar's submodules in order; ids `activities`, `notes`, `history` (Email History), `changes`, `organizations`, `member-organizations`, `customers`, `contacts`, `leads`, `opportunities`, `quotations`, `products`, `contracts`, `tickets`, `documents`, each once; never the form's own module, `history` only on leads, contacts, opportunities, quotations, tickets and referrals (CRM-666), `sub-opportunities` only on opportunities, `customers` only on organizations and referrals, and on referrals only `customers`, `history` and `changes`, else 400 `VALIDATION_ERROR`, CRM-299 / CRM-303; Customization area), `opportunities/subOpportunitySubmodules` `[{ id, shown }]` (the sub-opportunity record page's sidebar, CRM-660: only `activities`, `quotations`, `contracts`, `contacts`, `organizations`, `leads`, `products`, `history` (CRM-667), each once, else 400 `VALIDATION_ERROR`; Customization area), and every form `/fieldRules` `FieldRule[]` (`{ id, name, enabled, when: ConditionGroup, actions: [{ type: show \| hide \| require \| set_value \| limit_options \| check, fields, value?, lock?, clear?, options?, op?, compareField?, compareValue?, message? }] }` (`clear` only on show / hide: empty the values while hidden; `lock` only on set_value: the value is held and any other is refused with `message`), at most 100 rules × 20 actions; 400 `VALIDATION_ERROR` with `errors[].message` "<rule name>: …" and paths `value.<index>…` for rules that don't fit the form's fields; Customization area; system-design §8.42). Every record save of a form with field rules may be refused with 400 `VALIDATION_ERROR` on the field a rule requires, checks or locks, and stores the fields a clearing rule hides empty (unknown setting → 404). Audited in the Form Builder trail |

**Lead Rating** ([lead-rating-rules.md](lead-rating-rules.md)) — `rating`, `ratingReason`, `unansweredCalls` are
read-only on the lead DTO (a `rating` sent by a client is ignored).

- `POST /leads`: `nextFollowupDate` + `nextFollowupTime` required and later than now (IST) → `400` on
  `nextFollowupDate` / `nextFollowupTime`. Rated by the new-lead rule.
- Status (CRM-188): `POST /leads` without a `status` saves `New`. A `PATCH /leads/:id` of a lead still in `New` that
  sends no `status` moves it to `In Process` (a system option of `lead_status`); a sent `status` is kept as sent. The
  lead form's edit mode preselects `In Process` for a lead in `New`.
- `PATCH /leads/:id`: with a non-blank `customerResponse` the edit records a follow-up and needs
  `followUpDecision: 'keep' | 'new'` (`400` on `followUpDecision`; not needed when the new status closes the lead).
  `keep`: the saved follow-up must still be later than now and unchanged; `new`: date + time later than now.
  Writes a `FOLLOW_UP` audit row (field diff + `followUp` summary). Without a response the edit changes details only:
  `customerResponse` / `remarks` are ignored, and changing the follow-up, closing or reopening the lead is a `400` on
  `customerResponse`. A closing status ("Closes the lead") keeps the Rating and clears the follow-up.
- `POST /leads/:id/convert` keeps the lead's Rating as it is that day and clears the lead's own follow-up.

**Follow-up activities** (as of 2026-11-26, Calendar Phase 2 P2-4; see §2.2a). Side effects of lead / opportunity
writes, in the same transaction (under the record's lock), while "Follow-ups create activities" is on. Lead Rating,
ageing and scorecards keep reading the record's own fields; the activity never changes them.

- Create (form, import, Convert Lead's opportunity): a next follow-up creates the record's follow-up activity.
- Update: a new slot, type, owner, organization / contact or name moves / rewrites the open follow-up activity (the
  subject only when its derived text changed, so a hand-edited subject stays). A recorded `customerResponse` with
  `followUpDecision: 'new'` (leads) / a new slot (opportunities) completes the open activity with the response and
  remarks (its times kept: an early completion stays on its slot) and creates the next one; `'keep'` (same slot) logs a
  separate Completed activity (`origin: 'crm'`) with the response; a closing lead status or a "no follow-up" response
  completes it (response recorded) or, without a response, cancels it. Closed Won / Lost always cancels it (a closed
  stage keeps no response, see §2.2).
- Delete / bulk delete cancels the open follow-up activity; restore re-creates it.
- An opportunity still pointing at a deleted organization / contact keeps it on its follow-up activities too (the
  save is not refused with "has been deleted"; system writes copy the record's links as they are).
- `PATCH /organizations/:id` renaming an organization also rewrites the subject of the open follow-up activities of
  its opportunities (their subject is derived from the organization's name), when the
  subject is still the derived one; audited `Activity UPDATE` by the renaming user, no notifications.
- A follow-up activity whose slot has already passed when it is written (the backfill, a restore, a follow-up saved
  in the past) is stored with its reminder marked sent: it shows as overdue and no late reminder fires. A reminder
  that is due while the slot is still ahead fires as usual.
- `POST /leads/:id/convert` moves the lead's open follow-up activity to the new opportunity (related record, code,
  subject; audited `Activity UPDATE`), so the calendar event isn't replaced.
- Writes are audited `Activity CREATE / UPDATE` by the saving user; owners are notified on interactive saves (not on
  imports or the backfill). Two saves racing on one record are serialized by the record lock; a unique-index refusal
  (`UX_Activity_openFollowUp`) rolls the save back and it is retried once.

**Document series** — `/document-series`

| Method | Path | Description |
| --- | --- | --- |
| GET | `/shown-modules` | Any user: `{ modules }` whose numbers the UI shows (`subOpportunity` also while `opportunity` has a series, since its numbers then carry the parent's) |
| GET | `/` 🔐 | `{ settings: { companyCode, fyStartMonth, fyFormat, updatedBy, updatedAt }, companies: [{ companyName, numberCode, principal, isActive }], today: { year, month, day }, currentFinancialYear, timeZone, series: [{ module, label, pattern, resetPeriod, startingNumber, allCaps, perCompany, lastNumber, nextCode, scheduled: { pattern, resetPeriod, startingNumber, allCaps, perCompany, appliesFrom } \| null, updatedBy, updatedAt }], defaultNumbering: [{ module, label, nextCode, suggestedPattern }], counters: { [counterKey]: lastIssued } }`: `settings.companyCode` is the principal company's Number code (CRM-602, set in Company Details). Each series shows the format in force today; `scheduled` is a change waiting for its `appliesFrom` day (`YYYY-MM-DD`). `counters` holds today's counter of every module for the original numbering and each reset period (quotations also per company Number code), so the page previews any reset it tries |
| PUT | `/` 🔐 | `{ fyFormat, series: [{ module, pattern, resetPeriod, startingNumber, allCaps, perCompany, nextNumber?, scheduled? }] }` (CRM-601, CRM-602). A module left out goes back to its original numbering. `400` on `series.<n>.pattern` for every problem `seriesIssues` finds (unknown block or format, not exactly one `{seq}`, characters other than letters, digits and `/ - _ .`, the reset period not shown in the number, `{company}` while the principal company has no Number code, `{parent}` outside sub-opportunities, `perCompany` outside quotations or without `{company}`, longest number over 50 characters). `nextNumber` moves the current period's count forward (never back; audited as `<module>.nextNumber`; `400` with `perCompany`). Switching `perCompany` on or off carries each counter on from the ones it leaves for the current period, so no number repeats. `scheduled` (`{ pattern, resetPeriod, startingNumber, allCaps, perCompany, appliesFrom: 'YYYY-MM-DD' }`, checked the same way; `400` unless `appliesFrom` is after today or when the series isn't saved yet) keeps or replaces the series' waiting change; a series sent without it drops its change. The response's `settings.fyStartMonth` and `companyCode` are Company Details' |

**Document file names** (CRM-572; Admin › Document Series › File names): company setting `documents.fileNames`, read and
saved through `/api/admin/settings/documents.fileNames` (Company area; versioned, `409 SETTING_VERSION_CONFLICT`, audited
as Configuration). Value `{ QUOTATION, OPPORTUNITY, LEAD, ORGANIZATION, CONTACT, TICKET, CONTRACT,
DEVELOPMENT_PROJECT: { pattern, style } }` (sub-opportunities print no files since CRM-618; a saved `SUB_OPPORTUNITY` entry is dropped): `pattern` 1–200 characters of fixed text and `{field}`s of that document
(`number`, `baseNumber`, `revision`, `opportunityNumber`, `customer`, `organization`, `contact`, `title`, `company`,
`owner`, `document`, `template`, `date`, `fy`; which ones each document has: `document-series/file-names/fileNames.ts`),
at least one field, none of `< > : " / \ | ? *`; `style` `slug` | `asTyped`. `400` at `value.<DOCUMENT>.pattern`
otherwise. Default `{number}_{customer}` (`{number}_{organization}` / `{number}_{contact}` for organizations /
contacts) with `slug`, the names files had before. Every record PDF's `Content-Disposition` file name (download,
print, customer email and workflow attachments) and the email draft's `pdf.fileName` are built with it.

**Company formats** — `/company-formats` (Admin › Company formats, Profile Phase 5;
`backend-crm/src/modules/company-formats/companyFormats.routes.ts`, route header comment = source of truth). How dates,
times and numbers are **shown** across the CRM, its quotation PDFs, the morning email, new bell notification texts and
the admin audit log (times, and once saved the dates and amounts in its Before / After values). Display only: stored values and every API field (ISO dates, plain numbers) never change format, nor do
exports.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/` | Any signed-in user: `CompanyFormatsDto` (below). No saved setting → the defaults with `customized: false` |
| PUT | `/` 🔐 | `{ dateFormat, timeFormat, numberGrouping }` (all three required, unknown keys refused) → `{ success, data: CompanyFormatsDto, message: 'Company formats saved' }`. Saving the stored values writes and audits nothing. Otherwise upserts the single row and audits `CompanyFormats UPDATE` (the first save records `customized: false → true`) |
| DELETE | `/` 🔐 | Reset to the CRM defaults: deletes the row (screens go back to their pre-Phase-5 styles) → `{ success, data: CompanyFormatsDto, message: 'Company formats reset to the CRM defaults' }`; audited `CompanyFormats UPDATE` (`customized: true → false`). Nothing saved → no write, no audit |

```ts
interface CompanyFormatsDto {
  dateFormat: 'DD-MMM-YYYY' | 'DD MMM YYYY' | 'DD/MM/YYYY' | 'DD-MM-YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD';
  timeFormat: '12h' | '24h';
  numberGrouping: 'indian' | 'international';
  customized: boolean;          // false = never saved / reset: every screen keeps its pre-Phase-5 style
  currency: { code: 'INR'; symbol: '₹'; name: 'Indian Rupee'; decimals: 2 }; // informational, not a setting
  timeZone: string;             // BUSINESS_TIMEZONE
  updatedAt: string | null;     // ISO; null while not customized
  updatedBy: string | null;     // username; null while not customized
}
```

Errors: 400 `VALIDATION_ERROR` (`errors[].path` `['dateFormat']` "Pick a date format from the list.", `['timeFormat']`
"Pick 12-hour or 24-hour time.", `['numberGrouping']` "Pick Indian or International number grouping.", or an unknown
key); 401; 403 `FORBIDDEN` (PUT / DELETE by a non-admin role). The value lists and
formatters are `backend-crm/src/modules/company-formats/core/displayFormats.ts`, copied to
`frontend-crm/src/lib/display-formats` by `npm run sync:display-formats` (checked by `contractSync.test.ts`).

**Company details** — `/company-settings` (Admin › Company Details, Jira CRM-111;
`backend-crm/src/modules/company-settings/companySettings.routes.ts`, route header comment = source of truth).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/` | Any signed-in user: `{ companyState, fyStartMonth, timeZone, logo: { url, fileName, updatedAt } \| null, updatedBy, updatedAt }`; `companyState` is `''` while not set (it follows the principal company's State, below); `fyStartMonth` 1-12 (4 = April); `timeZone` = `BUSINESS_TIMEZONE` (a server setting, read only); `logo.url` = `/api/public/company/logo?v=<version>`, `null` = the built-in logo |
| PUT | `/` 🔐 | `{ fyStartMonth }` (1-12, ORG-01) → `{ success, data, message: 'Company details saved' }`. `400` on `fyStartMonth` "Pick the month the financial year starts." Audited `CompanySettings UPDATE` when it changed. Document Series numbering follows it at once; numbers already issued never change |
| PUT | `/logo` 🔐 | `{ fileName, mimeType: 'image/png' \| 'image/jpeg' \| 'image/webp', data }` (base64 or a data URI, at most 1 MB; its own 2 MB JSON limit) → `'Logo saved'`. The type is checked against the bytes (`400` "Only PNG, JPEG or WebP images are allowed.", "The logo can be at most 1 MB.", or on `mimeType` when the bytes are another type). Audited (`logo` from / to the file name) |
| DELETE | `/logo` 🔐 | Back to the built-in logo → `'Logo removed'`. Audited; no logo → no write |
| GET | `/companies` | Any signed-in user (Jira CRM-195): `Company[]`, principal first, then branches in the order added, inactive included (`quotationPdfTemplateIds`: the Quotation templates linked to it in Admin › PDF Templates, CRM-359; empty = any active template). Each: `{ id, kind: 'principal' \| 'branch', companyName, gstNumber, pan, phone, email, website, address, city, state, postalCode, numberCode, quotationPdfTemplateIds, isActive, sortOrder, bankAccounts, updatedBy, updatedAt }`, blanks as `''`; the principal's `state` is the Company State. `bankAccounts` (CRM-350): `{ id, accountName, bankName, accountNo, ifscCode, typeOfAccount, bankAddress, upiId, swiftCode, isDefault, isActive }[]` in the admin's order, inactive included |
| POST | `/companies` 🔐 | `{ companyName, gstNumber?, pan?, phone?, email?, website?, address?, city?, state?, postalCode?, numberCode?, bankAccounts? }` → `201 'Company added'`. `bankAccounts` (CRM-350, at most 20) is the whole list in order and replaces the stored one (an `id` keeps a stored account, none adds one; omitted = unchanged): each `{ id?, accountName, bankName, accountNo, ifscCode, typeOfAccount?, bankAddress, upiId?, swiftCode?, isDefault?, isActive? }`; the server keeps one active account the default. `400` on `bankAccounts.<i>.<field>` (required name / bank / account no / IFSC Code / Bank Address (CRM-351), account no 6-18 letters or digits, IFSC format, UPI ID, SWIFT, the same account twice). A branch, or the principal while there is none. Adds the company as an Issuing Company option (`quote_company`, system option; the principal's is the default). `400` field errors (GST Number / PAN / phone / email / website / 6-digit PIN; `state` "Pick an Indian state or union territory."; the principal's `state` is required); `409` on `companyName` when taken. `numberCode` (CRM-602): up to 10 letters and digits, uppercased, what `{company}` writes in document numbers; `400` on other characters, `409` on `numberCode` when another company has it. Audited `Company CREATE` |
| PUT | `/companies/:id` 🔐 | Same body → `'Company saved'`. A rename renames the Issuing Company option and every quotation / filter storing the old name (as a Dropdown Manager rename). The principal's `state` is saved as the Company State (above). `404`, `400`, `409` as above. Audited `Company UPDATE` |
| POST | `/companies/images` 🔐 | A company's logo or seal (CRM-417): `{ fileName, mimeType: 'image/png' \| 'image/jpeg' \| 'image/webp', data }` (base64, at most 1 MB; its own 2 MB JSON limit) → `201 'Image uploaded'` with `{ key, … }` of the stored `PdfAsset` (same checks as `POST /api/pdf-assets`, open to the Company admin area). The key goes in `logoAssetKey` / `sealAssetKey` of the company body; `brandColor` is `#RRGGBB`. All three are optional on POST / PUT `/companies` (`400` on a key that isn't an uploaded image or a colour that isn't hex) and are returned on every `Company` ('' when not set) |
| PATCH | `/companies/:id/status` 🔐 | `{ isActive }`: a branch leaves / rejoins the Issuing Company options (quotations keep the name). `400` for the principal. Audited |
| POST | `/companies/:id/make-principal` 🔐 | The company becomes the principal (and the option default); the old principal becomes a branch; its State becomes the Company State. `400` when it has no State. Audited on both companies |

The Dropdown Manager can't add, rename or delete Issuing Company options (`quote_company` is a fixed-option dropdown and
its options are system options); quotation PDFs print the issuing company's details over the template's (§ PDF context).

**Holidays** — `/holidays` (Admin › Holidays; `backend-crm/src/modules/holidays`, route header comment = source of truth)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/calendar?from&to` | Any signed-in user: Active holidays on the days `from`–`to` (`YYYY-MM-DD`, both included, at most 400 days apart) → `[{ id, occasion, holidayDate, repeatsYearly }]`, by date. Yearly holidays appear on their day in every year of the range (29 Feb on 28 Feb in other years) with `id` = `<id>@<year>`; a one-off copy of a yearly holiday on the same day is left out. Read by the Calendar page and the activity Start / End fields |
| GET | `/?page&limit&search&year&status&sortBy&sortOrder` 🔐 | `{ success, data: Holiday[], total, page, limit, years }`. `limit` ≤ 200 (default 50); `search` matches the occasion; `sortBy` ∈ holidayDate (default, newest first), occasion, status, updatedAt; `year` also matches every yearly holiday; sorted by `holidayDate` the yearly ones come first; `years` = every year from the earliest to the latest one-off holiday plus the current one, newest first. Holiday: `{ id, occasion, holidayDate (YYYY-MM-DD, or MM-DD when repeatsYearly), repeatsYearly, status, createdBy, updatedBy, createdAt, updatedAt }` |
| GET | `/:id` 🔐 | One holiday |
| POST | `/` 🔐 | `{ occasion (≤ 100), holidayDate (YYYY-MM-DD, years 2000–2100; `MM-DD` when `repeatsYearly`, where a full date is accepted and its year dropped), repeatsYearly? (boolean or Yes / No, default false), status? }` → 201. `status` ∈ Active (default), Inactive (any letter case). 409 `DUPLICATE_HOLIDAY` (on `occasion`) when that occasion is already a holiday on that date (or that yearly day), ignoring letter case, or a one-off date is already covered by a yearly holiday of that occasion. Audited `CREATE` |
| PUT / PATCH | `/:id` 🔐 | Partial; merged onto the stored holiday and validated whole; 409 `DUPLICATE_HOLIDAY`. Audited `UPDATE` (`STATUS_CHANGE` when only the status changed) |
| DELETE | `/:id` 🔐 | Permanent; audited `DELETE` with the holiday's values |
| POST | `/bulk` 🔐 | `{ action: activate \| deactivate \| delete, ids (≤ 500) }` → `{ affected }` (holidays already in that status are left alone) |
| POST | `/import` 🔐 | `{ rows: [{ rowNumber, values: { occasion, holidayDate, repeatsYearly, status } }] (≤ 1,000), fileName?, dryRun? }` → `{ dryRun, total, created, duplicates, failed, rows: [{ rowNumber, outcome: new \| duplicate \| error, occasion, holidayDate, repeatsYearly, status, messages }] }`. Dates are read day first: `15/08/2026`, `15-08-26`, `15 Aug 2026`, `Aug 15, 2026` or `2026-08-15`; a date without a year (`26/01`, `26 Jan`, `Jan 26`) makes a yearly holiday, as does Repeats Every Year = Yes (a row saying No needs a year). A row repeating a saved holiday or an earlier row is a duplicate and is skipped. `dryRun: true` only checks (the wizard's preview); otherwise the new rows are added in one transaction, each audited `CREATE` (source IMPORT) plus an `IMPORT` summary (`entity: holidays`). 409 `DUPLICATE_HOLIDAY` if someone added one of them meanwhile |

**Integrations** — `/admin/integrations` 🔐 (Admin › Integrations, Calendar Phase 2 P2-1, admin-managed
calendar connections since P2-2b, as of 2026-11-26; `backend-crm/src/modules/integrations/integration.routes.ts`, route
header comment = source of truth). Admin roles only. Secrets (the Google service account key, the Microsoft / Zoom client
secret) are **write-only**: stored only sealed by `secretBox`, never in a response, a log or an audit entry. Responses
carry summaries only (`secret: { set, readable, last4, updatedAt, updatedBy, expiresOn, expiresSoon }`; Google
`serviceAccount: { set, readable, clientEmail, clientId, projectId, privateKeyId, updatedAt, updatedBy }`).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/` | `{ ready: { ok, reason: key_missing\|null }, keyStatus: ok\|missing\|unreadable, activeKeyId, publicApiUrl, publicApiUrlConfigured, webhooksActive (P2-7: calendar webhooks are live), webhooksOffReason: no_public_url\|needs_https\|disabled\|sync_disabled\|key_missing\|null (P2-7: why not; `key_missing` = no `INTEGRATIONS_ENCRYPTION_KEY`, which signs the channel tokens), pollMinutesWithWebhooks (P2-7: the safety-net poll for people with a working webhook as the scheduler uses it, the larger of `CALENDAR_POLL_MINUTES_WITH_WEBHOOKS` and `CALENDAR_POLL_MINUTES`), fakeProvider (the dev-only test calendar is on), worker: { lastSeenAt }\|null (the calendar sync worker's Redis heartbeat, written every minute; null when none in the last 2 minutes or Redis is down; as of 2026-11-26, P2-3b), workerStatus: running\|not_seen\|no_redis (P2-3c: `not_seen` = Redis is up but no heartbeat, the worker isn't running; `no_redis` = nothing to read), syncEnabled (`CALENDAR_SYNC_ENABLED`, P2-3c), providers: ProviderAdminDto[], settings: CalendarSyncSettings, syncTypes: [{ value, label, calendarSync, videoMeeting, locked, lockReason? }] }`; `Cache-Control: no-store`. `PUBLIC_API_URL` no longer gates readiness (no redirects; webhooks need it as https, P2-7). `ProviderAdminDto`: `{ provider: google\|microsoft\|zoom, label, kind: calendar\|video, available, enabled, configured, clientId, secret, webhookSecret (zoom) \| null, serviceAccount (google) \| null, scopes (google: the two delegated scopes) \| null, scopesAdminConsole (google: the exact comma-delimited text for Admin console › Domain-wide delegation) \| null, settings, domains, webhookUrls, webhook (P2-7, google / microsoft; null for zoom): { status: live\|starting\|errors\|off\|unavailable, reason (webhooksOffReason while `unavailable`), active, failed, waiting } (people with a synced calendar whose channel delivers / was refused / isn't there yet; counted only while webhooks are live), lastTest: { at, ok, message }\|null, appTested, clientVersion, health: { status: unknown\|ok\|error, code, message, at }, counts: { ok, pending, error, excluded }, updatedAt, updatedBy }` (`counts`: live rows by status; `excluded` = active, non-group people excluded in `CalendarSyncUser`, on the provider their override or email domain points to, whether or not they ever had a row) |
| PUT | `/providers/:provider` | `{ enabled?, serviceAccountKey? (google: the key file's JSON text, ≤ 10 KB, write-only; `type` service_account, `client_email`, numeric `client_id`, RSA `private_key`; the key's `token_uri` is ignored), clientId? (microsoft, zoom), clientSecret? (microsoft, zoom; ≥ 8 chars; omitted = keep), webhookSecret? (zoom), clientSecretExpiresOn? (YYYY-MM-DD \| null; microsoft, zoom), settings? (google `{ domains }`, microsoft `{ tenantId (GUID or tenant domain), domains }`) }` → `ProviderAdminDto`. Domains: company domains only (400 on `settings.domains`), at most one provider per domain (409 `DOMAIN_IN_USE`). Any credentials change (key, client id, secret, tenant) bumps `clientVersion` (old in-memory tokens are never reused) and clears `lastTest`, `appTested` and health. Switching on needs complete credentials (409 `INTEGRATION_NOT_CONFIGURED`) and a passing app-level test since the last credentials change (409 `INTEGRATION_NOT_TESTED`); Zoom can't be switched on before Phase 3 (409 `INTEGRATION_NOT_AVAILABLE`); a secret without the encryption key: 503 `INTEGRATIONS_NOT_READY`. After the save everyone is reconciled (enrolled / stopped to match). Audited `IntegrationProvider` CREATE / UPDATE with `secretChanged` / `serviceAccountKeyChanged: true` and the key's non-secret summary, never the secret or key |
| DELETE | `/providers/:provider/secret` | → `ProviderAdminDto`: secrets / key removed, provider switched off, its live rows stopped (`provider_removed`; audited `secretCleared`) |
| POST | `/providers/:provider/test` | `{ asUsername? }` → `{ ok, code, message, steps: [{ step: app\|user, ok, code, message }], testedAt }` with the **saved** credentials. Step `app`: Google signs a JWT for the service account itself (no `sub`) and exchanges it (proves the key); Microsoft requests a client-credentials token and reports the `roles` it carries (none is expected with RBAC for Applications; a list without `Calendars.ReadWrite` is flagged). Step `user` (when `asUsername` names a person with a company email): mints as that person (Google `sub`) and reads one event from their primary calendar (Google `calendars/primary/events`, Graph `/users/{mailbox}/events?$top=1&$select=id`), proving delegation / the app's scope. `asUsername` must be someone this provider would sync: active, not a group login, not excluded, a company email, and not on the other provider by override or domain (a domain no provider claims yet is allowed); otherwise 409 `CALENDAR_TEST_NOT_ALLOWED` (on `asUsername`) and nothing is called; unknown user 404. Every test with `asUsername` is audited `IntegrationProvider TEST_AS_USER` (SECURITY, NOTICE; `changedBy` = the admin, `{ asUsername, ok, code, userStep }`, never a token; as of 2026-11-26, P2-2b review fixes). `code` is a fixed `TokenErrorCode` (`delegation_missing`, `delegation_wrong_id`, `scopes_not_authorised`, `admin_policy`, `key_invalid`, `clock_skew`, `invalid_client`, `secret_expired`, `app_not_in_tenant`, `tenant_not_found`, `no_application_permission`, `user_not_found`, `user_unavailable`, `calendar_unavailable`, `mailbox_out_of_scope`, `no_mailbox`, `rate_limited`, `provider_unavailable`, `network`, `provider_error`, `not_configured`) or a success / setup code: `key_ok` (Google app step), `credentials_ok` (Microsoft app step), `delegation_ok` / `mailbox_ok` (user step), `no_email` (the person has no company email), `not_available` (zoom), `credentials_changed` (credentials saved or removed while the probe ran: not stored, test again). Stored as `lastTest` (and `appTested` when step `app` passed) only while the credentials are unchanged. A provider health `error` goes back to `ok` only when the test proves that problem fixed: a passing `user` step clears any code; a passing `app` step alone clears only the key / client codes (Google `key_invalid`, `clock_skew`; Microsoft `invalid_client`, `secret_expired`, `tenant_not_found`, `app_not_in_tenant`; `not_configured`), never delegation, scope, policy or `no_application_permission`. 6 / min per admin (§3) |
| PUT | `/settings` | Partial `{ companyDomains (1–10), followUpReminder (activity reminder label \| null), backfillDays: 30\|60\|90, eventVisibility: private\|default, followUpActivities, allowMeetingImport, importFollowupType }` → the whole settings. Stored as the module setting `activities/calendarSync` through Form Customization (validated, audited `ModuleSetting UPDATE`, form-config cache dropped). Removing a company domain still on a provider's list: 409 `DOMAIN_IN_USE`. `importFollowupType` must be an active Followup Type option other than Task / Note that is ticked under What goes to calendars (`meta.calendarSync`), checked when it changes and on every save while `allowMeetingImport` is on (so import can't be turned on with a type that stopped going to calendars); else 400 `VALIDATION_ERROR` on `importFollowupType` (P2-8, as of 2026-11-27). Everyone is reconciled after a save that changed the company domains |
| PUT | `/sync-types` | `{ "<Followup Type>": boolean }` → `syncTypes`. Option meta `calendarSync` on `shared_followup_type` (missing = on); Task / Note refused (400). Audited as option updates |
| PUT | `/video-types` | `{ "<Followup Type>": boolean }` → `syncTypes`. Option meta `videoMeeting` (offers the Video meeting field on the activity form; missing = off; seeded on Meeting and Demo / Presentation); Task / Note refused (400). Audited as option updates. Calendar Phase 3 P3-1, as of 2026-11-26 |
| GET | `/people` | `?search&issue=any\|missing\|duplicate\|not_company\|calendar_problem` → active, non-group users `[{ username, fullName, department, role, email, emailIssue: missing\|duplicate\|not_company\|null, calendar: { target: { provider, email, source: domain\|override } \| null, reason: no_email\|not_company\|no_provider\|excluded\|inactive\|group \| null, connection: { id, provider, accountEmail, status: pending\|ok\|error, statusReason (the user-level code while `error`), source, enrolledAt, lastSuccessAt, lastCheckedAt, nextCheckAt, lastErrorMessage (admin sentence + short provider text, only while `error`), webhook (P2-7: `{ status: active\|failed\|waiting, expiresAt }` for an `ok` row while webhooks are live, else null) } \| null, choice: { provider, excluded, note, importMeetings } \| null } }]`. Never a token (there are none) |
| PUT | `/people/:username/email` | `{ email (required; `''` or `null` clears), allowOtherDomain? }` → the person row; a body without `email` is 400 `VALIDATION_ERROR`. `modules/users/userEmail.service.ts` (also used by Admin › Users): trimmed and lower-cased; unique among active non-group users (409 `DUPLICATE_RECORD` on `email`, naming the holder); a company domain unless `allowOtherDomain` (400 on `email`); audited `User UPDATE`; drops the `lookups:users` cache area. SEC-10: `403 SUPER_ADMIN_ONLY` (a Super Admin's address, by anyone else) / `403 ADMIN_AREA_NOT_HELD` (a person whose role holds admin areas the admin doesn't hold), on `email`, nothing written. Since P2-2b the change is always allowed: after commit the person is reconciled (the old mailbox's row stops with `email_changed`, a new one is enrolled; P2-2's `EMAIL_CONNECTED` is gone) |
| PUT | `/people/:username/calendar` | `{ provider? (google\|microsoft\|fake\|null = by email domain; fake only while `CALENDAR_FAKE_PROVIDER` is on), excluded?, note? (≤ 200, `''` / `null` clears), importMeetings? (boolean; P2-8, as of 2026-11-26: "Import customer meetings", admin-only, no self-service) }` (strict) → the person row. Turning `importMeetings` on while the company switch `allowMeetingImport` is off: 409 `MEETING_IMPORT_OFF` (on `importMeetings`); turning it off is always allowed. Stored in `CalendarSyncUser` (a row only while something differs from the default; audited `CalendarSyncUser` CREATE / UPDATE / DELETE); the person is reconciled at once (excluded → live row stopped `excluded`; events already in the calendar stay). Unknown user → 404 |
| POST | `/people/:username/calendar/check` | → the person row + `{ check: ok\|user_error\|provider_unhealthy\|transient\|skipped }` ("Check now": mints a token as the person and reads their calendar; updates the row's status). 409 `CALENDAR_NOT_SYNCED` without a live row; the test rate limit (6 / min per admin) |
| POST | `/people/:username/calendar/sync` | → the person row + `{ sync: { status: queued\|done\|recent\|busy\|not_ready\|failed\|off, changed?, lastSyncedAt } }` ("Sync now", P2-5, as of 2026-11-26: the person's calendar changes come back now; same rules as `POST /api/calendar-connections/sync`, reason `admin`, ≥ 30 s apart). 409 `CALENDAR_NOT_SYNCED` without a live row; the test rate limit (6 / min per admin) |

Removed in P2-2b: `GET /connections` and `POST /connections/:id/disconnect` (the People table covers both; to stop
someone's sync, exclude them).

**Users** — `/admin/users` 🔐 (Admin › Users, Profile Phase 2; `backend-crm/src/modules/user-admin/userAdmin.routes.ts`,
route header comment = source of truth). Roles holding the `users` admin area only (`requireAdminArea('users')`, SEC-10). Bodies are strict (an unknown
key is `400 VALIDATION_ERROR`). Every write is audited as the acting admin (entity `User`, id = the user's id): `CREATE`
(a snapshot without any password or hash), `UPDATE` (diff), `STATUS_CHANGE` (`isActive`), `INVITE_SENT` (SECURITY,
NOTICE: `{ purpose, email: sent|failed|skipped, expiresAt }`, never the token); writes drop the `lookups:users` cache area
(`invalidateUserCaches`) and take the per-user lock `user:id:<id>` (shared with My Profile; the People screen's email
write, `PUT /admin/integrations/people/:username/email`, doesn't take it, so `PATCH` writes only the columns that
change and never writes back a column it left alone). `role` must be one of the roles of Admin › Roles (matched by
`normalizeRole`, any case / dash / spacing, and stored with the role's spelling; any other name is `400 VALIDATION_ERROR`
on `role`). What a role allows is set in Admin › Roles (below). A typed department that matches an existing one (any
case) is stored with the existing spelling.
There are no temporary passwords: a new user sets their own from the emailed link (§2.1 Set-password links), and an
admin never sees or types anyone's password.

`AdminUserDto`: `{ id, username, fullName, firstName, lastName, email, role, roleAccess: admin\|all-records\|own-records\|custom
(admin panel first, then every action on every record, then own records as the default role gives them, else custom), department, jobTitle, reportsTo: { id, name, isActive } \| null,
directReportsCount (active), mobile, officePhone, photoUrl, isActive, isGroupUser, onLeave, outOfOffice: { from, to,
message } \| null, invitePending, invite: { purpose: invite\|reset, sentAt, expiresAt, expired } \| null, lastLoginAt, passwordChangedAt, lockedUntil, failedLoginCount, createdAt, createdBy, deactivatedAt, emailIssue:
missing\|duplicate\|not_company\|null, securityGroups: [{ id, name, isActive }] }` (`securityGroups`: the Admin › Security Groups the user is in, by name, archived ones included with `isActive: false`) (`lockedUntil`: set only while the account is locked after too many wrong passwords, shown as **Locked**) (`invitePending`: added and not yet signed in through their link, shown as **Invited**; `invite`: the newest link not
used or revoked (an expired one stays, `expired: true`, so the list can say "Invite expired"); `emailIssue` as on the People table, only for active non-group users; `null` for
the others; `outOfOffice` is set by the user in My Profile, read-only here, `null` when unset or ended).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/` | `?search&status=active\|inactive\|all (default active)&role&department&page&pageSize (≤ 100, default 25)` → `{ success, data: AdminUserDto[], meta: { total, page, pageSize } }`, by `fullName`, `username`. `search` looks in name, username, email, job title, department and role; `role` / `department` are exact (case-insensitive). Bad values fall back to the defaults |
| GET | `/meta` | `{ roles: [{ id, name, access, adminPanel, adminAreas, fullAdmin, allRecords, userCount, inactiveUserCount }], departments: [{ name, userCount }], managers: [{ id, name, username, photoUrl }], companyDomains }`. Roles = every role of Admin › Roles, Super Admin first, then by name (users counted by `normalizeRole`); departments = every stored one; `userCount` counts active users, `inactiveUserCount` (roles only) inactive ones (the list's Role filter offers the roles held in the chosen status). `managers` = active non-group users. `adminPanel` / `allRecords` are separate: a role can open the admin panel and still see only its own records |
| GET | `/:id` | `AdminUserDto`; `404` "User not found." |
| POST | `/` | `{ username, firstName, lastName?, email, allowOtherDomain?, role, department?, jobTitle?, reportsToId?, mobile, officePhone?, isGroupUser?, groupIds? }` → `201 { user: AdminUserDto, invite: { status: sent\|failed\|mail_disabled, purpose, sentTo, expiresAt?, error? } }`. `username` trimmed and lower-cased, 3–50, `^[a-z0-9][a-z0-9._-]*$`, not a reserved name (`system`, the actor background jobs and seeds write) (`modules/user-admin/username.ts`, contract-tested with `frontend-crm/src/utils/username.ts`), unique case-insensitively (`409 DUPLICATE_RECORD` on `username`), never changes afterwards. Names / phones as My Profile (`formatPersonName`, E.164, "First and last name together cannot exceed 99 characters."); `mobile` is **required** ("Mobile is required.", CRM-482). `role` ≤ 50 (required), `department` ≤ 50, `jobTitle` ≤ 100 (inner spaces collapsed). Email: **required** ("Work email is required: the invite to set a password is sent there."), the company email rule (`users/userEmail.service.ts`): company domain unless `allowOtherDomain` (400 on `email`), unique among active non-group users (409 on `email`). The user is stored active with `invitePending: true` and an unusable password hash, `createdBy` = the admin; after commit the invite email is sent (§2.1 Set-password links). The user is created even when the email can't be sent: `invite.status` is then `failed` (with the mail server's reason) or `mail_disabled`, and the UI says so and offers to try again |
| POST | `/import` | **Bulk add** from a sheet (SEC-11b; Admin › Users › Bulk add, `modules/user-admin/userAdmin.import.ts`). The browser parses the .xlsx / .csv and maps its columns; strict body `{ rows: [{ rowNumber (≥ 1), values: { firstName?, lastName?, email?, username?, role?, department?, jobTitle?, reportsTo?, mobile?, officePhone?, isGroupUser? } }] (1–200; cells text, number or null, trimmed, ≤ 200 chars), defaultRole? (rows without a role), allowOtherDomain? (default false; every row, as the Add user checkbox), fileName? (≤ 255), importId? (uuid the client makes: the audit request id of every request of one import, and the key that makes an adding request safe to send again), dryRun (default false) }`. Every row follows `POST /` (same rules and messages), checked against data read once per request: first name required, name-cased, names together ≤ 99; email required, the company email rule, unique among active non-group users **and** earlier rows of the sheet that will be added (group-user rows are exempt); a blank `username` is made from the name as Add user suggests it (`suggestUsername` + `firstFreeUsername`, contract-tested with the frontend; never a username in use with any status, an earlier row's or a reserved one), a typed one must be valid and free; role = the row's, else `defaultRole`, an Admin › Roles role (canonical spelling), and the SEC-10 manage rule (`SUPER_ADMIN_ONLY` / `ADMIN_AREA_NOT_HELD` messages, as a row error on `role`); department ≤ 50 (an existing spelling in any case, also an earlier row's), job title ≤ 100; `reportsTo` = a username, email or full name (any case) of an active non-group user or of an earlier non-group row ("Two people are called X: use their username or email.", the row itself counting when someone else has its name; an address shared by an earlier group row and an earlier person names the person; a later row: "X is further down the sheet: put managers above the people who report to them."; a group row, the row itself (its username, or a name / address nobody else has), or nobody: refused); phones as `POST /` (mobile required; an Excel number cell is read as text first: 10 digits → +91…); `isGroupUser` Yes / No / True / False / 1 / 0 (blank = No). `dryRun: true` → `{ dryRun: true, total, ready, errors, rows: UserImportRowResult[] }`, nothing written. Otherwise ≤ 10 rows per request (the dialog sends the ready rows 5 at a time, one request after another) → `{ dryRun: false, total, created, failed, rows }`: the rows are checked again, then each ready row is added in sheet order through the same create as `POST /` (own transaction, locks, `User` `CREATE` audit), a row added earlier in the request counting as an existing manager; a row that fails (`409`, `400 INVALID_MANAGER`, `503 SERVER_BUSY`, …) is `failed` with the reason and the others go on. **Sending a batch again is safe** (as of 2026-12-02): every added row is kept with `importId` + `rowNumber` (`UserImportRows`, written with the user, under a lock per row), and a request with the same `importId` answers a row found there as `created` with that user (and its kept invite outcome, else `invite: { status: failed, error: "…whether its invite went out isn't known…" }`) without checking, adding or inviting it again, so a batch whose answer was lost (client timeout) can be re-sent. Only rows whose user the same admin created are reported (`importId` is client-supplied and lower-cased by the API): a row another admin's import added under that id is `failed` with `IMPORT_ID_IN_USE` ("…already used by another admin's import…"), its user never shown. After the rows: user caches dropped once, calendar enrolment per new user, then the invite emails one by one (`invite` per row; the user stays added when it fails) until the request has run 15 s (`USER_IMPORT_INVITE_BUDGET_MS`; later rows get `invite: { status: failed }` "too slow… Resend invite"); none of these after-save steps fails the request (an invite that throws is that row's `failed`). The dialog waits up to 2 minutes for an adding request. The request is audited under source `IMPORT` with `importId` as the request id, plus one `Import` `IMPORT` entry `{ entity: 'users', fileName, total, created (added by this request), failed, alreadyAdded? }`. `UserImportRowResult` = `{ rowNumber, outcome: ready\|error (dry run) \| created\|failed, username, fullName, email, role, department, reportsTo: { id \| null (an earlier row not added yet), name } \| null, isGroupUser, errors: [{ field (a column, or row), message }], userId?, invite?: { status: sent\|failed\|mail_disabled, error } }`. `400 VALIDATION_ERROR` (`rows`: none, over 200, over 10 when adding, or a `rowNumber` twice; an unknown key); 60 adding requests / 10 min per admin, dry runs not counted (§3) |
| PATCH | `/:id` | `{ firstName?, lastName?, email?, allowOtherDomain?, role?, department?, jobTitle?, reportsToId?, mobile?, officePhone?, isGroupUser?, onLeave?, groupIds? }` → `AdminUserDto` (keys left out stay; `''` / `null` clears an optional one, and is refused for `mobile`: "Mobile is required.", CRM-482; no change → no audit entry). `reportsToId`: an existing, active, non-group user, not the user, not anyone below them (chain walked up to 50 levels) → else `400 INVALID_MANAGER` on `reportsToId`; an unchanged manager is kept even if inactive. Taking admin access away: `400 SELF_LOCKOUT` (any area of your own) / `400 LAST_ADMIN` (no active full admin would be left), on `role`. A non-full admin can't add, edit, deactivate, activate, unlock or send a set-password link to a user whose role (current or new) holds an admin area they don't (`403 ADMIN_AREA_NOT_HELD`, SEC-10). Super Admin users and the Super Admin role are managed only by a Super Admin (`403 SUPER_ADMIN_ONLY`, also on create, deactivate, activate and send-invite). A changed email revokes the user's outstanding set-password links. A changed email (or a group login becoming a normal user) goes through the email rule; the user's calendar sync follows the new address after commit (Calendar P2-2b, as of 2026-11-26: no more `EMAIL_CONNECTED`); activation and deactivation reconcile the user's calendar sync too. A **role change signs the user out** of every tracked session (their token carries the role) and the answer adds `signedOutSessions` (`null` when Redis is down); the acting admin's own sessions are left alone (their new role applies at next sign-in). **`groupIds`** (POST and PATCH, CRM-499; replaced `PUT /:id/security-groups`): the user's whole list of Admin › Security Groups (`number[]` ≤ 500, duplicates dropped, `[]` = none; left out on PATCH = unchanged), saved in the same transaction as the fields, so the drawer's one Save changes / Add user stores both or neither (`applyUserGroups` in `securityGroup.service.ts`, under the `security-groups` lock). Adds and removes only the difference; no change → no write. Audited per touched group (`SecurityGroup` `UPDATE` `{ membersAdded \| membersRemoved: [username] }`) plus one `User` `UPDATE` `{ securityGroups: { from: [names], to: [names] } }`. `400 VALIDATION_ERROR` on `groupIds`: an unknown group, a new archived group (staying in one is fine), any new group for an inactive user (removing is fine); `403 SUPER_ADMIN_ONLY` / `ADMIN_AREA_NOT_HELD` on `groupIds` |
| POST | `/:id/deactivate` | Optional body `{ transfer?: { scope, owners } }` (strict; the `POST /:id/transfer` body; no body or `{}` = deactivate only) → `AdminUserDto & { signedOutSessions, transfer: MassActionDto \| null, transferError: { code, message } \| null }`: `isActive = false`, `deactivatedAt` = now, every tracked session revoked (`null` when Redis is down). Records, username and direct reports stay (their `reportsTo.isActive` turns false) unless a `transfer` moves the records. `400 SELF_LOCKOUT` (your own account) / `400 LAST_ADMIN`. Already inactive: no change, no audit entry, but the sessions are revoked again (the UI's **Sign out all sessions** for an inactive user, to retry a revocation that failed while Redis was down); a `transfer` still starts. With `transfer`, everything `POST /:id/transfer` checks (except "must be inactive") is checked **before** the deactivation: a bad owner answers its 400 / 403 and nobody is deactivated. A run that can't start after the deactivation (`409 MASS_ACTION_RUNNING`: another mass run started meanwhile; `400 MASS_ACTION_NOTHING`; `400 MASS_ACTION_TOO_MANY`) doesn't undo it: the answer is still 200 with `transfer: null` and `transferError` = that error's code and message (both null when no transfer was asked) |
| DELETE | `/:id` | (CRM-465) Deletes a **deactivated** user who owns no records, for good → `{ id, username }`. Their sessions, invites, password history, photo, preferences, push subscriptions and group memberships go (cascade), and their bell notifications, saved table filters, email-logging mailbox row and calendar-sync row. Records, history and the audit log keep the username as text. Audited as User `DELETE` (snapshot: username, name, email, role, department). `400 SELF_LOCKOUT` · `400 USER_ACTIVE` (deactivate first) · `409 USER_HAS_RECORDS` (message names the count per module; move them with `POST /:id/transfer`) · `409 USER_HAS_REPORTS` · `409 USER_HAS_CALENDAR` (a calendar is still connected) · `409 MASS_ACTION_RUNNING` (their transfer still runs) · 403 as every Users write · 404 |
| GET | `/:id/details` | Admin › Users › Details (CRM-497), read-only, any admin with the Users area (no manage rule) → `{ user: AdminUserDto, createdBy: { username, name, id \| null } \| null, deactivated: { at, by: { username, name, id \| null } \| null } \| null (null while active; `by` from the newest User `STATUS_CHANGE` entry), lastActivity: { at, label } \| null (their newest audit entry), signIns: { days: 30, succeeded, failed } (LOGIN / LOGIN_FAILED entries), activeSessions: number \| null (null: Redis unavailable), directReports: [{ id, name, isActive }], records: { total, open, modules: [{ module, label, all, open, series? }] } (the `/:id/records` counts), latestTransfer: MassActionDto \| null, changesToUser: AuditListItem[] (15 newest User entries for this id), activity: AuditListItem[] (15 newest entries by their username) }`. `404` |
| GET | `/:id/records` | Leaver record transfer (SEC-11, CRM-222) → `{ userId, username, fullName, isActive, modules: [{ module, label, plural, all, open, series?, canTransfer, reason }], latestTransfer: MassActionDto \| null }`. One row for each of the 9 modules a transfer moves, in its order: leads, opportunities, quotations, contracts, tickets, organizations, contacts, referrals, activities (not products: no owner; not documents: they follow their opportunity). `all` = live records whose Assigned To is the user's username or full name (exact, trimmed, case-insensitive; organizations without an owner count for their creator); `open` = those not closed (below); `series` (activities only) = repeating activity series the user owns that still create occurrences. Counted in SQL for everyone the same, whatever the admin may see in the lists. `canTransfer` false when there is nothing to move (`reason` null) or the admin lacks Edit on the module (`reason` "Needs edit rights on Leads"). `latestTransfer` = the newest run with `subjectUserId` = this user, with details. `404` |
| POST | `/:id/transfer` | `{ scope: 'open' \| 'all', owners: { <module>: username } }` (strict; ≥ 1 owner; keys the 9 modules above; a module left out keeps the user as owner) → **202** `MassActionDto` (`module: 'leaver'`, `action: 'transfer'`, `subjectUserId`): moves an **inactive** user's records to one new owner per module in one background Mass Update run (§2.7 engine, [system design §5.7](system-design.md)). **Open** = leads whose status (blank = New) doesn't close a lead (`closesLead` options and Converted), opportunities not Closed Won / Lost, quotations not Confirmed / Closed Lost / Revised, contracts not Expired and not past their End Date, tickets not Resolved / Closed, organizations Active, referrals Active (blank = Active), activities Planned; contacts: all. Activities never include follow-up activities (an open one moves with its lead / opportunity) or meetings organised outside the CRM; a repeating series the user owns moves as one item (its owner, template and future occurrences not changed on their own before the run picked its records; occurrences a series item couldn't move go one by one and count as `moved`). `400 VALIDATION_ERROR` ("You can't transfer your own records here." / "Deactivate the user first." on `owners`; the leaver as new owner on `owners.<module>`); `400 BAD_REQUEST` / `ASSIGNEE_NOT_ALLOWED` on `owners.<module>` (not an active user / outside the admin's assignment rules, SEC-07); `403 FORBIDDEN` on `owners.<module>` (no Edit on that module); `403 SUPER_ADMIN_ONLY` / `ADMIN_AREA_NOT_HELD` (manage rule); `400 MASS_ACTION_NOTHING` (nothing to move); `400 MASS_ACTION_TOO_MANY` (over 50,000 records: move open records first); `409 MASS_ACTION_RUNNING` (one mass run at a time app-wide); `404`. Starting it writes a `User` `MASS_ACTION` entry (`outcome: 'queued'`, `{ summary, total, runId, scope, owners }`) on the user's trail |
| GET | `/:id/transfer` | The user's latest transfer, `MassActionDto` with `details` (each with its `module`); poll while `queued` / `running`. `404` when none |
| POST | `/:id/transfer/cancel` | Cancels the user's latest transfer as `POST /admin/mass-actions/:id/cancel` does → `MassActionDto`; `409 MASS_ACTION_FINISHED` when it ended; `403 SUPER_ADMIN_ONLY` / `ADMIN_AREA_NOT_HELD`; `404` |
| POST | `/:id/activate` | → `AdminUserDto & { signedOutSessions: null }`: `isActive = true`, `deactivatedAt = null`. `409 DUPLICATE_RECORD` on `email` when another active non-group user took the address meanwhile. Already active: no change |
| POST | `/:id/unlock` | **Unlock account** (row menu, shown while Locked) → `AdminUserDto & { unlocked }`: clears `lockedUntil`, `failedLoginCount` and `lastFailedLoginAt` so the user can sign in at once; audited `ACCOUNT_UNLOCKED` (`{ wasLocked, lockedUntil, failedAttempts }`). Nothing to clear: no change, `unlocked: false`. `403 SUPER_ADMIN_ONLY`; `404` |
| POST | `/:id/send-invite` | → `{ user: AdminUserDto, purpose: invite\|reset, sentTo, expiresAt }`: emails a new one-time set-password link (72 h) and revokes the older ones. `purpose` is `invite` while the user is Invited (**Resend invite**, also after a link expired), else `reset` (**Send password reset link**: the current password keeps working until the link is used; using it signs the user out everywhere). `400 BAD_REQUEST` for your own account ("Change your own password from My Profile › Security."); `400 USER_INACTIVE` (activate first); `400 NO_EMAIL` on `email`; `502 INVITE_EMAIL_FAILED` / `503 MAIL_DISABLED` "The email to <address> could not be sent: <reason>" (no new link is kept, the older one still works); 20 / 10 min per admin (§3) |
| POST | `/:id/impersonate` | **Sign in as** (SEC-11c, Jira CRM-222; no body) → `{ success, data: AuthMeDto, message }`: the user as `/auth/me` answers, with `impersonator: { id, username, name }` (the admin), and sets the session cookie to a new session **as the user**. The session (`session:{userId}:{jti}` with `impersonatorId`, `impersonatorUsername`, `impersonatorJti` in its row) lasts at most an hour and never past the admin's own session; its idle timeout is the admin's own (else the user's role's). It is left out of the user's session limit (it never blocks or signs out their own sign-ins), and the user's `lastLoginAt` and wrong-password count are untouched. The token carries `imp: { id, username, jti }`; every request checks the admin's own session is still signed in (and keeps it from idling out), that their role still holds the Users area, and that the manage rule still holds for both roles as they are now (a role edited in Admin › Roles so the user's role holds admin areas the admin lacks, or the user made Super Admin by someone else, ends it), else the session is signed out and the request gets `401` (while Redis is down the token is trusted, as for any session). Everything done is saved as the user and audited with the admin in `impersonatorId` / `impersonatedBy`. Audited `IMPERSONATE_START` (SECURITY, WARNING) on `User:<id>`, `changedBy` = the admin, `{ asUsername, asUserId, sessionId, expiresAt }`. `400 VALIDATION_ERROR`: own account, a deactivated user, a user who hasn't set up their account yet (`invitePending`), or the admin's own session ends within a minute; `403 IMPERSONATION_FORBIDDEN` when already signed in as someone; `403 SUPER_ADMIN_ONLY` / `ADMIN_AREA_NOT_HELD` (the manage rule); `404`; `503 SERVICE_UNAVAILABLE` "Sign in as needs the session store…" while Redis is down or the admin's own session is untracked; 10 / 10 min per admin (§3). `Cache-Control: no-store`. Ended with `POST /auth/impersonation/return` (or `POST /auth/logout`). While signed in as someone, `POST /auth/change-password`, the `/me` writes, booking link writes (`POST /booking-links`, `PUT /booking-links/:id`, `POST /booking-links/:id/new-address`), `GET /email-logs` (private mail) and this route answer `403 IMPERSONATION_FORBIDDEN`; admin pages are refused as for the user |

**Sessions** — `/admin/sessions` 🔐 (Admin › Sessions › Who's signed in, admin plan SEC-02, CRM-218;
`backend-crm/src/modules/sessions-admin/sessionsAdmin.routes.ts`). Admins only (`requireAdmin`). Session rules
themselves are the company setting `security.sessionPolicy` (`/admin/settings/security.sessionPolicy`: `{ everyone,
roles: { "<role id>": rules } }`, each `{ maxSessions 0–20, atLimit: signOutOldest|refuse, idleMinutes 0–1440,
longestSessionHours 1–168 }`).

| Method | Route | Notes |
| --- | --- | --- |
| GET | `/admin/sessions` | `{ available, more, sessions: AdminSessionDto[] }` (`Cache-Control: no-store`): every tracked session (`{ id, userId, username, name, role, photoUrl, current, ip, userAgent, device, createdAt, lastSeenAt, expiresAt, endsAt, idleMinutes, impersonatedBy }`; `impersonatedBy` = the admin's username on a "Sign in as" session, SEC-11c, else `null`), most recently active first; at most 2,000 (`more: true` beyond); `available: false` and no rows while Redis is down |
| DELETE | `/admin/sessions/:userId/:sessionId` | Signs out one session → `{ signedOut: true }`. `400 CURRENT_SESSION` for the admin's own current session; `404` when the session is gone (a person whose user row is gone can still be signed out); `403 SUPER_ADMIN_ONLY` when someone other than a Super Admin signs out a Super Admin; `403 ADMIN_AREA_NOT_HELD` (SEC-10) when the person's role holds admin areas the admin doesn't hold; `503 SESSIONS_UNAVAILABLE` while Redis is down. Audited `SESSION_REVOKE` on the user (`scope: admin_one`) |
| POST | `/admin/sessions/:userId/sign-out-all` | Signs out every session of the user (the admin's own: every other one) → `{ signedOutSessions }`. `404` unknown user with no sessions; `403 SUPER_ADMIN_ONLY` / `403 ADMIN_AREA_NOT_HELD` as above; `503 SESSIONS_UNAVAILABLE` when Redis is down or fails partway. Audited `SESSION_REVOKE` (`scope: admin_all`) |

**Calendar connections** — `/calendar-connections` (any signed-in user, own status only, read-only; Calendar Phase 2
P2-2b, admin-managed, as of 2026-11-26; `backend-crm/src/modules/calendar-sync/connection.routes.ts`, route header
comment = source of truth). Admins connect the company once on Admin › Integrations; every active, non-group user
with a company email on a provider's domains is enrolled automatically. There is nothing to connect or disconnect.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/` | `{ ready (a calendar provider is on and usable), calendar: null \| { provider: google\|microsoft\|fake, providerLabel, accountEmail, status: pending\|ok\|error\|paused (the provider has an app-level problem), since, lastSyncedAt, backfill: { state: waiting\|done\|off, at, copied, sending } (the first-sync copy of upcoming CRM activities, as of 2026-11-26, P2-3c: `waiting` until it finished; `copied` activities (every run's copies) at `at` (the run stamp, when it started); `off` = not done and `CALENDAR_SYNC_ENABLED=false`, nothing is being copied; `sending` = this calendar's changes still waiting to be sent) }, reason: null \| no_email\|not_company\|no_provider\|excluded\|inactive\|group, syncHours: { start: 'HH:MM', end: 'HH:MM', everyMinutes } }` (`syncHours`: when calendar changes come back by themselves, P2-5); `Cache-Control: no-store`. Same for every role, the caller only. Never an error code or provider text (admins see those on People) |
| POST | `/sync` | `{ reason?: manual\|page }` (strict; default `manual`) → `{ status: queued\|done\|recent\|busy\|not_synced\|not_ready\|failed\|off, changed?, lastSyncedAt }` (P2-5, as of 2026-11-26): pulls the caller's own calendar changes now. Only a row in `ok` pulls; `recent` within 30 s (`manual`) / 3 min (`page`, the silent pull when the calendar page opens) of the last pull or request; `queued` = a `pull` job (Redis up; only a still-pending pull of the same 10 s absorbs the request, one that already started or finished never does, as of 2026-11-27), `done` = pulled in the API process while Redis is down (`changed` = activities changed). Never an error code or provider text. 429 `RATE_LIMITED` over 6 / min per user (in-process counter while Redis can't count) |

Removed in P2-2b: `POST /:provider/start`, `GET /oauth/:provider/callback` (and the `crm_oauth` cookie), `POST /:id/disconnect`
(`connection.routes.test.ts` keeps them gone).

**Email validation** — `/email-validation` 🔐 (Settings › Email Validation)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/summary` | `{ counts: { total, unchecked, valid, risky, invalid }, enabled, providerConfigured, providerAvailable, maxRunSize, listApiMin, activeRun }` (distinct addresses of live records) |
| GET | `/addresses?status&search&sort&page&pageSize` | `status` ∈ all, unchecked, valid, risky, invalid, attention (risky + invalid); `sort` ∈ oldest (never / longest unchecked first), newest, email; `pageSize` ≤ 100 → `{ items: [{ email, status, reason, lastCheckedAt, records: { leads, contacts, organizations } }], total, page, pageSize }` |
| GET | `/runs` | Last 10 bulk checks |
| GET | `/runs/:id` | One bulk check (progress) |
| POST | `/runs` | `{ emails }` (≤ 10,000) or `{ filter: { status, search, sort }, limit }` (≤ 50,000) → 202 queued run (`mode` = `list` when it has at least `EMAIL_VERIFICATION_LIST_API_MIN` addresses and a provider key is set, else `single`; list runs report `phase`, `providerProgress`, `providerTotal`). 409 while another check is active; 400 when none of the addresses are saved on a record |
| POST | `/runs/:id/cancel` | Stops before the next address; results so far stay |
| POST | `/actions` | `{ action: accept | remove, emails }` → `{ affectedRecords }`. `accept` = status `valid` (reason `admin_accepted`); `remove` deletes the address from every record (next address becomes primary). Each action writes an UPDATE to each affected record's audit log (`accept`: one per record whose result changed) |

**Bulk update from a list** — `/mass-actions` 🔐 signed in; the module's Edit right (a list's Bulk action › Bulk update,
Jira CRM-467; [system design §8.50](system-design.md))

The Mass Update engine started from a list's selection by anyone with Edit on the module: same runner, queue, resume,
audit and per-record results; `source: 'list'`. Form Builder › Bulk Actions (`ModuleSetting <form>/bulkActions`,
`PUT /form-configs/modules/:module/settings/bulkActions`, Customization area, CRM-468) can switch it off per form and
take fields out of its dialog.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/bulk-update/fields?module=` | `{ module, enabled, fields: BulkFieldDto[] }` in the form's order (tab, then position). `BulkFieldDto = MassFieldDto + { sectionKey, sectionLabel, hidden }`; the owner field (`assignedTo`, form label) has `fieldType: 'user'`; the others are the mass-settable fields (`/admin/mass-actions/fields`). `hidden`: taken out by the admin; `enabled: false`: Bulk update switched off. 403 without Edit and Bulk action on the module (or the Customization area) |
| POST | `/bulk-update` | `{ module, ids: string[] (1..10,000, deduplicated), values: { [fieldKey]: value \| null } }` → **202** `MassActionDto` (queued, `source: 'list'`). Values as in Mass Update's `value`; the owner's value is a username (SEC-07: 400 `ASSIGNEE_NOT_ALLOWED`). 403 no Edit / no Bulk action (CRM-490) / switched off; 400 `VALIDATION_ERROR` on `values.<key>` (a field the dialog doesn't offer, a bad value, a required field cleared) or on `values` (nothing changed); 409 `MASS_ACTION_RUNNING` while the user's previous bulk update is queued or running. Each record: only the fields it doesn't already hold, in one save through its module's service as the user (row access, Field Rules, validations, duplicate rules, approval locks); a record with nothing to change is skipped "Already set" |
| GET | `/:id` | The user's own run with `details` (a Data admin: any run); 404 otherwise |
| POST | `/:id/cancel` | As `/admin/mass-actions/:id/cancel`, for the user's own run |
| POST | `/:id/undo` | Undo the user's own finished run (CRM-469) → **202** `MassActionDto` (`action: 'undo'`, `undoOfId`). 400 `MASS_ACTION_NOT_UNDOABLE` (not an update / transfer / delete run, not finished, or nothing changed); 409 `MASS_ACTION_UNDONE` (already undone or being undone), `MASS_ACTION_RUNNING` (another run of the user's is active); 400 `MASS_ACTION_NOTHING` (no record left to put back). Each record: its UPDATE audit entry reverted as the user (fields changed again since are left alone and reported), or a deleted record restored |

**Mass update** — `/admin/mass-actions` 🔐 Data area (Admin › Data › Mass Update, DAT-03, CRM-221; [system design §5.7](system-design.md))

Change the owner of, set a field on, or soft-delete every record of a module that a Filter dialog selection keeps.
`module` ∈ leads, contacts, organizations, opportunities, quotations, contracts, tickets, referrals, activities,
products (not documents). `criteria` is the list engine's `{ conditions }` (no search, no pills).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/fields?module=` | `{ module, ownerLabel: string \| null, fields: MassFieldDto[] }`. `ownerLabel` is the form label of Assigned To ("Contract Manager" on contracts); null = no owner (products: "Change owner" not offered). `MassFieldDto = { key, label, fieldType, isCustom, isRequired, dropdownCategoryKey: string \| null }`: active, on-form fields of a settable type minus the denylist (`massAction.fields.ts`: no field with side effects, that the service sets itself or that would fail for every record, e.g. contact Is Primary Contact, quotation Opportunity / Product Category, product Status, opportunity Document Date), sorted by label |
| POST | `/preview` | `{ module, criteria }` → `{ total, max: 10000, sample: { id, label, code: string \| null, owner: string \| null }[] }`: the live records the admin can view that the criteria keep, the first 10 by id (`label` the record's name, `code` its record number, `owner` the Assigned To's full name). 400 `VALIDATION_ERROR` on `criteria.conditions.<key>` for an unknown field or an incomplete condition |
| POST | `/` | `{ module, criteria, action: 'transfer' \| 'update' \| 'delete', assignTo?, fieldKey?, value?, confirmCount? }` → **202** `MassActionDto` (queued). Needs the module's Edit permission (transfer, update) or Delete (delete), else 403. transfer: `assignTo` an active user the admin may assign to (400 `VALIDATION_ERROR` / `ASSIGNEE_NOT_ALLOWED` on `assignTo`; products 400). update: `fieldKey` one of `/fields` (400 on `fieldKey`), `value` per type: select → option value; multiselect → option values `string[]`; checkbox → boolean; date → `YYYY-MM-DD` (custom dates not in the past); number / amount / percentage → number; text kinds → string; `null` clears (400 on `value` for a required field). delete: at least one condition (400 on `criteria`) and `confirmCount` = the matches now (400 `MASS_ACTION_CONFIRM`). The matching ids are frozen on the run and their number is its `total` (what `confirmCount` must equal): 0 → 400 `MASS_ACTION_NOTHING`, over 10,000 → 400 `MASS_ACTION_TOO_MANY`. Another run queued or running → 409 `MASS_ACTION_RUNNING` |
| GET | `/?limit` | `{ data: MassActionDto[] }` (the response's `data` holds this object), newest first; `limit` ≤ 50, default 20; `details` is `[]` here. Every admin with the Data area sees every run |
| GET | `/:id` | `MassActionDto` with `details` (poll every 1.5 s while `queued` / `running`); 404 unknown id |
| POST | `/:id/undo` | Undo a finished run (CRM-469), as `/mass-actions/:id/undo` but for any run → **202** `MassActionDto` (`action: 'undo'`, `undoOfId`, the original's `source`) |
| POST | `/:id/cancel` | → `MassActionDto`. Queued → `cancelled` at once (its `MASS_ACTION` summary entry, outcome `cancelled`); running → `cancelRequested: true`, it stops after its current chunk (records already changed stay changed; the runner writes the end); running but nobody processes it (no heartbeat for 2 minutes) → `cancelled` at once with its summary entry, and the module's caches dropped when it changed any record; ended → 409 `MASS_ACTION_FINISHED` |

`MassActionDto = { id, module, action, summary, criteria, status: queued|running|completed|cancelled|failed, total,
processed, succeeded, skipped, failed, details: { id, label, reason, kind: 'failed' | 'skipped', module?, matches? }[], message: string | null,
cancelRequested, source: 'admin' | 'list', requestedBy, requestedByName, subjectUserId: number | null, undoOfId: string | null,
undoneBy: { id, status } | null, canUndo: boolean, createdAt, startedAt, finishedAt }`
(`action` may also be `undo`; `undoOfId`: the run an undo run puts back; `undoneBy`: the newest undo of this run; `canUndo`: it can be undone now, CRM-469)
(`matches`: a record a duplicate rule refused, its `DuplicateMatchDto[]`, sent only to the person who started the run) (dates ISO strings, `startedAt` /
`finishedAt` null until then). `summary` is the run in words ("Change Assigned To to Asha Rao on 128 leads", "Set Lead
Type to Hot on 40 leads", "Clear Designation on 3 leads", "Delete 12 tickets"); `message` says why it failed or who
cancelled it. `details` keeps the first 500 failures and skips; the counts cover all records. Each record is written
through its module's service as the admin who started the run (so a record they may not change fails with the
service's message; a required custom field is only checked when the run sets it); records already at the target,
deleted meanwhile, or locked follow-up / external activities are skipped. A run fails at once ("Roles could not be
loaded") when Admin › Roles can't be read. An interrupted run is picked up again within about 90 s by any API or
worker process. Per-record entries in the audit log carry the run id as request id; one `MASS_ACTION` entry (entity
`MassAction`) sums the run up.

The history also lists **leaver record transfers** started from Admin › Users (`POST /admin/users/:id/transfer`, SEC-11):
`module: 'leaver'`, `action: 'transfer'`, `criteria` `{ conditions: {} }`, `subjectUserId` = the user whose records it
moves, `summary` like "Move Asha Rao's open records (3 modules)", and each detail carries its `module` (a repeating
activity series: `activities`, `id` = the series id). They can be cancelled here too.

**Cities** — `/cities` 🔐

| Method | Path | Description |
| --- | --- | --- |
| GET | `/?country&state&search&page&limit` | Paginated admin list |
| GET | `/:id/usage` | Live records using the city |
| POST | `/` | `{ countryIso2, subdivisionCode?, cityName }` |
| PATCH | `/:id` | `{ cityName }` — written through to every record using it |
| DELETE | `/:id` | `{ action?: 'move' \| 'clear', targetCityId? }`; `409 CITY_IN_USE` when records use it and no action given |

**PDF templates** — `/pdf-templates`, `/pdf-assets`, `/pdf-saved-items`

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/pdf-templates?module=QUOTATION&includeInactive` | ✔ | List without documents. `module` is `QUOTATION`, `CONTRACT` (CRM-433), `OPPORTUNITY`, `LEAD`, `ORGANIZATION`, `CONTACT`, `TICKET` or `DEVELOPMENT_PROJECT` (CRM-442) on every route that takes one |
| GET | `/pdf-templates/print-buttons` | ✔ | Each module's Print / PDF button text and tooltip (CRM-451) → `{ [module]: { label, tooltip } }` for every module, the built-in text (`Print / PDF`, "Preview, download or print this <module> as a PDF") where the admin set none. Edited as company setting `pdf.printButtons` (`/api/admin/settings`, Customization area; `label` 1–40 characters, `tooltip` ≤ 150, may be empty). The button shows only while the module has an active template the record may print with |
| GET | `/pdf-templates/fields?module=QUOTATION` | ✔ | Printable field registry + line-item columns (`{ key, label, group: 'Line item' \| 'Product' \| 'GST', defaultVisible, align, widthPct?, inNewTables? }`; product custom fields as `productCustom.<fieldKey>`, CRM-368) and `lists` a Table block row can repeat over (`{ key, label, fields: [{ key, label, type: 'text' \| 'multiline' \| 'number' \| 'currency' }] }`: `lineItems`, `gstRates`, `totals.taxRows` (CRM-374), `company.bankAccounts`, `customList`, each with `rowNo`; CRM-371). Also `recordBlocks` (the line items / totals / amount in words / terms blocks the module's records have: all four for QUOTATION; line items, totals and amount in words for OPPORTUNITY; none for the other modules; a document using another is refused on save, CRM-433, CRM-442), `recordFields?` (the number / date / end-date fields new Field, Details list and code blocks start with; left out for QUOTATION) and `ownerLabel` (`Sales person` / `Contract manager` / `Assigned to` / `Developer`) |
| GET | `/pdf-templates/context?module&recordId?&sample?` | 🔐 | Record (or sample) context for the builder canvas. `sample` ∈ `standard` (default), `long`, `foreign`, `noBank`, `sparse` picks the sample record when no `recordId` is given (CRM-421) |
| POST | `/pdf-templates/preview` | 🔐 | `{ module, document, recordId?, sample? }` → PDF of an unsaved document (20/min/user); `sample` as on `/context`. Every PDF (this and the record PDFs) carries the document properties of the template's `theme.pdfInfo` (`title`, `author`, `subject`, each ≤ 300 characters with `{path}` fields; an unknown field is a `400` on save) or the module default (a record PDF's title defaults to its file name, CRM-578), and bookmarks for Title blocks with `bookmark: true` (CRM-434) |
| GET | `/pdf-templates/:id` | 🔐 | Full template: `document` (published, what prints), `draft` (unpublished changes or null), `publishedVersionNo`, `hasDraft`, `draftSavedBy`, `draftSavedAt` (the last four on list items too) |
| POST | `/pdf-templates` | 🔐 | Create; publishes version 1. A document (here, on PUT, publish, preview and a saved item's content) whose show / hide rules (`showWhen`, CRM-420) test an unknown field, use a test the field doesn't take or miss a value is refused with `400` and the path of each condition |
| PUT | `/pdf-templates/:id` | 🔐 | `{ version, … }`; `409 VERSION_CONFLICT` when stale; system templates: `isActive` only. `document` is saved as the **draft** (CRM-366; a document equal to the published one clears the draft); `name`, `description`, `isActive`, `isDefault` apply at once |
| POST | `/pdf-templates/:id/publish` | 🔐 | `{ version, document?, note? }` (CRM-366): `document` (the builder's, unsaved changes included) or else the saved draft becomes the published document as the next `PdfTemplateVersion`, the draft is cleared → template. `400 NOTHING_TO_PUBLISH` when there is no draft or it matches the published version; `403` system; `409 VERSION_CONFLICT`. Audited `PUBLISH` (`publishedVersionNo` from → to, document digests, note) |
| POST | `/pdf-templates/:id/discard-draft` | 🔐 | `{ version }` (CRM-366): drops the draft → template (no-op without one). Audited `DISCARD_DRAFT` |
| GET | `/pdf-templates/:id/versions` | 🔐 | Published versions newest first, without documents (CRM-367): `{ versionNo, schemaVersion, note, createdBy, createdAt, isPublished }[]` |
| GET | `/pdf-templates/:id/versions/:versionNo` | 🔐 | One version with its `document` (upgraded to the current model when read); `404` unknown, `422 PDF_TEMPLATE_INVALID` unreadable |
| POST | `/pdf-templates/:id/versions/:versionNo/restore` | 🔐 | `{ version, publish = false }` (CRM-367): into the draft (restoring the printing version clears the draft; audited `UPDATE` with reason "Restored version N as the draft"), or with `publish` as the next version with note "Restored version N" (as Publish: `400 NOTHING_TO_PUBLISH` when it already prints). `403` system, `409 VERSION_CONFLICT` |
| POST | `/pdf-templates/:id/duplicate` | 🔐 | `{ name? }`; copies the **published** document (not a draft) as the copy's version 1 |
| GET | `/pdf-templates/starters?module=QUOTATION` | 🔐 | Starter gallery designs (CRM-432) → `[{ key, module, name, description, document }]`, built fresh (new ids) on each call; not templates (the New template gallery opens a copy in the builder) |
| GET | `/pdf-templates/:id/export` | 🔐 | `?which=published` or `draft` (CRM-429) → `{ fileName, file }`: `file` = `{ format: 'nandini-crm/pdf-template', formatVersion: 1, exportedAt, template: { name, module, description }, document, images: [{ key, fileName, mimeType, data (base64) }] }` (the draft only when there is one; images the design uses). Audited `EXPORT` |
| POST | `/pdf-templates/import` | 🔐 | Body = a template file (≤ 30 MB, ≤ 20 images; CRM-429) → `201 { template, imagesAdded, imagesReused, imagesMissing }`: a new **inactive** template (version 1, name + " (Imported n)" on a clash). `400` "This is not a PDF template file.", a newer `formatVersion`, or a design this CRM refuses (unknown fields…: nothing is stored). Images: same picture reused, free key kept, taken key renamed in the design. Audited `IMPORT` |
| PATCH | `/pdf-templates/:id/active` | 🔐 | `{ isActive }`; any template can be deactivated: a module with no active template shows no Print / PDF button and attaches no PDF (CRM-451). There is no default template any more (`POST /:id/set-default` was removed) |
| PUT | `/pdf-templates/:id/companies` | 🔐 | `{ companyIds }` (CRM-358, many to many since CRM-359): exactly these companies are linked to this QUOTATION template; their links to other templates stay → `Company[]`. `400` for a non-QUOTATION template, an inactive one with companies, or an unknown company; `404` deleted. Each company whose links change is audited `Company UPDATE` |
| DELETE | `/pdf-templates/:id` | 🔐 | Soft delete (not system) |
| POST | `/files` | ✔ | `multipart/form-data`: `module`, `fileName`? (default: the file part's own name), `mimeType`?, then the `file` part (code review P3; anything else `400`, a second file `400`). `opportunities`: PDF, PNG/JPEG/WebP, Word or Excel ≤ 10 MB; `development-projects`: those plus TCP, TDL, TXT, CSV, XML, JSON, ZIP, RAR, 7Z ≤ 25 MB. The type comes from the extension; content checked against it (text types: no NUL byte) → `{ id, fileName, mimeType, sizeBytes, url }` (link it from the record, e.g. `documentFile`, `sampleDataFiles`) |
| GET | `/files/:id` | ✔ | The file, decrypted (stored encrypted with `FILES_ENCRYPTION_KEY`, CRM-340): PDF and images inline, others as a download, never cached by the browser (`Cache-Control: private, no-store`, code review S14). Opens only for someone who may see a record it is on: a development project's file for who may view the project; an opportunity's file for who may view the opportunity (Opportunities or Documents View, as for `/documents`); a file on no saved record yet for its uploader. Anyone else: `404` (ids can't be probed). `500 FILE_KEY_UNAVAILABLE` when the file's key is missing or wrong on the server |
| POST | `/pdf-assets` | 🔐 | `{ fileName, mimeType, data (base64), key? }`, PNG/JPEG/WebP ≤ 1 MB |
| GET | `/pdf-assets/:key` | ✔ | The image, decrypted (stored encrypted, CRM-342; long private cache) |
| DELETE | `/pdf-assets/:key` | 🔐 | Blocked while a template uses it |
| GET | `/pdf-saved-items?module=QUOTATION` | 🔐 | Builder library, newest first |
| POST | `/pdf-saved-items` | 🔐 | `{ module, name, content: { kind: 'section'\|'block', … }, synced? }`; library links inside `content` are dropped. Items carry `synced`, `revision`, `updatedBy`, `updatedAt` |
| PUT | `/pdf-saved-items/:id/sync` | 🔐 | `{ revision, content, templateId? }` (CRM-431, synced items only): `content` becomes revision + 1 and replaces every copy in the module's other templates (not `templateId`; not system ones): a published document is published again as a new version (note "Synced "<name>" from the library", audited `PUBLISH`), a draft is updated → `{ item, templates: [{ id, name }] }`. `409 SYNC_CONFLICT` when `revision` is stale; `400` not synced, other kind, unknown fields |
| DELETE | `/pdf-saved-items/:id` | 🔐 | Soft delete |

Record PDFs (CRM-433, CRM-442): the file name in `Content-Disposition` follows Admin › Document Series › File names
(`documents.fileNames`, CRM-572), and so does the PDF's Title when the template sets none (CRM-578). The CRM's
Preview opens this address in the browser's own PDF viewer; opened that way (`Sec-Fetch-Dest: document`), an error
answers as a short HTML page with the message instead of the JSON envelope (any `/api` address). `GET /:id/pdf?templateId&disposition=inline|attachment` → `application/pdf` on `/contracts`, `/opportunities`, `/leads`, `/organizations`, `/contacts`, `/tickets` and `/development-projects` (`registerRecordPdfRoute`; Edit access to the record since CRM-489, tickets through the ticket access rule; 30/min/user, Redis-cached), printed with a template of that module: the one asked for, else the module default. Company details, branding and bank accounts are the main company's (Admin › Company Details, kind principal), else the template's.

**Audit log** — `/admin/audit-logs` 🔐 (Admin › Audit Log; every change, sign-in and refused access in the CRM)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/?from&to&user&module&action&category&severity&source&entityType&entityId&entityCode&entityLabel&field&ip&requestId&q&cursor&limit` | `{ items: AuditListItem[], nextCursor, limit }`, newest first. **Keyset paging** on `id`: pass `nextCursor` back as `cursor` (null on the last page); there is no `total`. `limit` default 50, max 200. Filters are AND-ed; multi-value filters (`user`, `module`, `action`, `category`, `severity`, `source`, `entityType`, `field`) take repeated params or comma lists. `from` / `to`: `YYYY-MM-DD` (a whole business-timezone day, `to` included) or an ISO date-time with a timezone; either end may be left open. `category` ∈ DATA, CONFIG, SECURITY; `severity` ∈ INFO, NOTICE, WARNING, CRITICAL; `source` ∈ UI, API, IMPORT, JOB; `entityType` = stored type (`Lead`) or route name (`leads`); `entityCode` / `entityLabel` match anywhere in the record number / name at the time; `field` = changed field keys or `customFields.<key>` (any of them); `ip` exact, or a prefix ending in `*`; `q` = free text over record name / number / id, user, IP, request id and the stored values (send a date range with it). Item: `{ id, createdAt, time, category, action, actionLabel, severity, module, moduleLabel, entityType, entityId, entityCode, entityLabel, recordStatus, summary, changedFields, changedBy, actorId, actorRole, impersonatedBy, impersonatorId, source, ipAddress, requestId, page, revertsId }` — `impersonatedBy` / `impersonatorId`: the admin who was signed in as `changedBy` (Sign in as, SEC-11c), else `null`; the export adds an "Impersonated By" column after the others — `entityCode` only for modules with a document series; `recordStatus` = `live` / `deleted` / `missing` for CRM records, null otherwise; `changedFields` lists custom fields as `customFields.<key>` |
| GET | `/facets?from&to` | Filter options with counts for the range (default the last 30 days, max 366): `{ from, to, total, users, modules, actions, categories, severities, sources }`, each `[{ value, label, count }]`, most used first (`users[].label` = full name) |
| GET | `/users?from&to` | Users tab: `{ from, to, users: [{ username, name, role, department, email, status, onLeave, outOfOffice, isGroupUser, photoUrl, lastLoginAt, lastLogin, lastActivityAt, lastActivity, lastActivityLabel, total, data, config, security, signIns, failedSignIns }] }`. Every user in the user list (inactive ones too; group accounts only once they have entries), `system` (background jobs) once it has entries, and any other username with entries in the range (`status`: `active` / `inactive` / `system` / `unknown`). `total` / `data` / `config` / `security` / `signIns` / `failedSignIns` count the range (default the last 30 days, max 366); `lastActivity*` is the user's newest entry any time (`lastActivityLabel` e.g. `Updated · Leads`), `lastLogin*` the user's last successful sign-in; `lastLogin` / `lastActivity` in the business timezone; `photoUrl` is `/api/user-photos/<id>` or null (always null for `system` / `unknown`); `outOfOffice` is `{ from, to, message }` (`YYYY-MM-DD`, inclusive) or null when unset or ended, the same shape and helper (`outOfOfficeOf`) as `/lookups/users` and Admin › Users: only the three UserPreference out-of-office columns are read, the client decides "active" against the business day, and it is always null for `system` / `unknown` (as of 2026-11-26). Most active first. A user's own entries are `GET /?user=<username>`; their report is `POST /exports` with that filter |
| GET | `/stats?from&to` | Summary strip: `{ from, to, today, failedSignIns24h, accessDenied24h, deletes7d, openAlerts (security alerts still open, SEC-12), total, mostActiveUsers: [{ username, label, count }] (top 5, jobs left out), eventsPerDay: [{ date, total, data, config, security }] }`. `today` / `24h` / `7d` are fixed windows; the rest follow the range (default the last 30 days, max 366); every day of the range is listed, empty ones as 0 |
| GET | `/:id` | `{ entry, changes, fields, details, related, relatedCount }`: `entry` = list item plus `sessionId`, `httpMethod`, `route`, `userAgent`; `changes` = the stored JSON; `fields` = `[{ key, label, before, after }]` labelled from the form configuration (custom fields included; `before` null for a create, `after` null for a delete; values read as stored until company formats are saved, then `YYYY-MM-DD` days, date-times and amount-type fields follow the company formats; `details` and the undo preview likewise, exports never); `details` = `[{ key, label, value }]` for everything else the entry recorded (sign-in IP, refused path, import counts, reason, follow-up); `related` = the first 100 other entries of the same request (`relatedCount` = all of them; filter `requestId` for the rest); `actions` = `{ undo, restore }`, each `{ available, reason? }` or null when the entry doesn't offer it; `reversedBy` / `reverses` = the REVERT / RESTORE entry that undid this one, or the entry this one undid (list items, or null). 404 when there's no such entry |
| GET | `/:id/undo` | Undo preview of an UPDATE / STATUS_CHANGE of a CRM record (the 10 record modules: leads, contacts, organizations, opportunities, quotations, products, tickets, contracts, activities, referrals): `{ id, canUndo, fields: [{ key, label, from, to, current, status, reason? }] }` (values as shown on screen). `status`: `ready` (still holds the entry's `to`, can be put back), `conflict` (changed again since), `already` (already holds the earlier value), `blocked` (not editable through the record's update, e.g. a system field). `reason` explains a block (as of 2026-11-26, P2-4): an activity's `lockedFields` (a follow-up activity's type, times, status, owner, related record, with `startDay` / `endDay` / `relatedCode`) are blocked ("A follow-up activity follows its lead / opportunity: change it on the record"), and every field of a Lead / Opportunity entry written by calendar sync (route `job:calendar-sync…`, P2-5) is blocked; other fields of the entry stay undoable. 409 `NOT_UNDOABLE` (any other entry, incl. CONVERT, IMPORT and Form Customization) or `ALREADY_REVERSED`; 404 when the record is deleted or gone |
| POST | `/:id/undo` | `{ fields?: string[] }` (default: every `ready` field) → `{ id, revertId, undone, conflicts, notReverted }` (same field shape). Puts the `from` values back through the module's own update (validation, field locking, name write-through); the module's UPDATE entry is written as `REVERT` with `revertsId` = this entry. An entry can be undone once (409 `ALREADY_REVERSED`); 409 `CONFLICT` with one `errors[]` item per field when none can be put back; the module's own `400 VALIDATION_ERROR` and the duplicate rules' `409 DUPLICATE_RECORD` / `DUPLICATE_WARNING` pass through (the update's `onUpdate` rules apply; resend with `X-Duplicate-Ack` to undo past a warning, §2.9) |
| POST | `/:id/restore` | Brings back the soft-deleted record of a DELETE entry → `{ id, restoreId, entityType, entityId, module }`; writes `RESTORE` with `revertsId`. Every enabled block and warn duplicate rule is checked again (409 `DUPLICATE_RECORD`, or `DUPLICATE_WARNING`: resend with `X-Duplicate-Ack` to restore past it, audited on the RESTORE entry as `_duplicatesAcknowledged`; before DAT-01 these refusals were `CONFLICT`); 409 `NOT_RESTORABLE` (not a record delete), `ALREADY_REVERSED`, or `CONFLICT` (the record isn't deleted any more) |
| POST | `/exports` | `{ format: 'csv' \| 'xlsx', filters }` (`filters` = the `GET /` query, without `cursor` / `limit`) → `AuditExport { id, format, status: queued\|running\|completed\|failed\|expired, rowCount, truncated, cap, fileName, fileSize, message, createdAt, finishedAt, expiresAt }`. Up to 5,000 entries the file is written at once and the export comes back `completed`; larger ones run in the `crm-audit-export` queue (in-process when Redis is off): poll `GET /exports/:id`. Newest first, capped at 1,000,000 entries (CSV) / 500,000 (Excel) with `truncated: true`. 25 columns (time in the business timezone and UTC, user, role, category, action, severity, module, record type / id / number / name, summary, changes, details, source, IP, screen, route, request id, session id, browser, undoes entry). CSV: UTF-8 BOM, CRLF, cells starting `= + - @` prefixed with `'`. Every export writes an `EXPORT` entry (filters, format, row count). File name `audit-log-YYYY-MM-DD-HHmm.csv`; with exactly one `user` in the filter `audit-log-<username>-YYYY-MM-DD-HHmm.csv` (username lower-cased, letters / digits / `.` / `-` only) |
| GET | `/exports/:id` | The export's status (only the admin who asked for it; others get 404) |
| GET | `/exports/:id/download` | The file (`text/csv; charset=utf-8` or `.xlsx`, `Cache-Control: no-store`); 409 `CONFLICT` while not ready; 410 `EXPORT_EXPIRED` after 24 h. The browser downloads it with the session cookie |
| GET | `/integrity` | `{ digestDirConfigured, schedule, digests: { count, latest: { id, blockId, digestTime, time, source, createdBy } \| null }, lastCheck: { entryId, time, result: verified\|failed\|error, message, digests, upToBlock, durationMs, changedBy } \| null, running: { by, startedAt } \| null }` |
| POST | `/integrity/digest` | `{ digest, status }`: saves `sys.sp_generate_database_ledger_digest` now (file under `AUDIT_DIGEST_DIR` + an `AuditDigest` row) |
| POST | `/integrity/verify` | Starts "Verify integrity" in the background (`crm-audit-ledger` queue, job id `ledger-verify`, so one at a time) and returns the status with `running` set; poll `GET /integrity`. The check saves a fresh digest, runs `sys.sp_verify_database_ledger` against every digest file and writes a `LEDGER_VERIFY` entry: `verified` (INFO), `failed` (CRITICAL: a ledger error 37360–37399, i.e. a row, block or transaction doesn't match) or `error` (WARNING: the check couldn't run, e.g. permissions or a timeout; not evidence of tampering). About 100 s per million entries |
| GET | `/alerts?status&page&pageSize` | Security alerts (SEC-12, `modules/security-alerts`; registered before `/:id`): `{ items: SecurityAlertListItem[], total, page, pageSize }`, newest first. `status` = `open` \| `acknowledged` \| `resolved` \| `all` (default all); `page` ≥ 1 (default 1), `pageSize` 1–100 (default 25). `SecurityAlertListItem` = `{ id, rule: failed_sign_ins\|mass_deletes\|large_export\|many_records\|new_device\|admin_granted\|virus_found, severity: WARNING\|CRITICAL, title, subjectKey, eventCount, windowStart, windowEnd, status, acknowledgedBy, acknowledgedAt, resolvedBy, resolvedAt, createdAt }` (instants ISO) Without the alerts about what somebody above the caller did (`many_records`, `new_device`; CRM-724), here, in `/alerts/summary` and by id (404) |
| GET | `/alerts/summary` | `{ open, acknowledged }`: the Open alerts tile (open count, with acknowledged as its hint) |
| GET | `/alerts/:id` | `SecurityAlertDetail` = list item + `{ details, note }` (`details` per rule: system-design §3.6); 404 when there's no such alert |
| POST | `/alerts/:id/acknowledge` | open → acknowledged (`acknowledgedBy` / `At`); already acknowledged: unchanged, no audit entry. Audited `SecurityAlert` SECURITY_ALERT_ACK (Security, Notice). 409 `ALERT_STATE_CHANGED` when it is resolved; 404 |
| POST | `/alerts/:id/resolve` | `{ note? }` (long text, no limit) → the alert, open or acknowledged → resolved (`resolvedBy` / `At`, `note`). Audited SECURITY_ALERT_RESOLVE (with the note). 409 `ALERT_STATE_CHANGED` when it is resolved already; 404 |

Invalid filter values return `400 VALIDATION_ERROR` (never silently widened); a range over 366 days on `/facets` /
`/stats` / `/users`, or `from` after `to`, returns `400 BAD_REQUEST`. Date-ranged queries first read the range's first and last
`id` from the `createdAt` index, then seek the clustered key, so a page costs the same at any depth; nothing counts
the whole range for the list. Performance check: `npm run perf:audit` (scratch database only; results in
[build plan Phase 11](build-plan.md)). Free text (`q`) also reads the stored values, so a search that matches nothing
scans the whole range: send a date range with it.

**System Health** — `/admin/system-health` 🔐 Monitoring area (Admin › System Health, DAT-07 / DAT-08, Jira
CRM-255 / CRM-256, as of 2026-12-04; diagnostics SYS-03, Jira CRM-337, as of 2026-12-09, [system design §3.6e](system-design.md); `backend-crm/src/modules/system-health/systemHealth.routes.ts`, route header
comment = source of truth; [system design §3.6a](system-design.md)). The SQL Server reads (database files, partition
stats, msdb) are live and cached 60 s in the API process; history, warnings and drills are read every time. Bytes are
JS numbers.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/storage` | `{ checkedAt, database: { name, edition, productVersion, isExpress }, limitBytes (the limit in force: the setting's limitGb × 1024³ when set, on any edition; else the Express cap, 50 GB from SQL Server 2025 = ProductVersion major ≥ 17, 10 GB before or when the version can't be read; else null), limitSource: express_2025\|express\|override\|none (CRM-259), automaticLimit: { limitBytes, source: express_2025\|express\|none } (the edition's own limit, also while an override is in force), percentUsed (data in use / limit, one decimal, null without a limit), level: ok\|warning (≥ 70%)\|critical (≥ 85%)\|no_limit, data: { allocatedBytes, usedBytes }, log: { allocatedBytes, usedBytes } (the log doesn't count towards the limit), files: [{ name, type: data\|log\|other, physicalName, allocatedBytes, usedBytes, maxSizeBytes (null = unlimited), growth ('64 MB' \| '10%' \| 'None') }], tables: { available, reason?: permission\|error, hint?, rows: [{ name, rows, reservedBytes, usedBytes }] (top 15 by reserved, LOB pages included) }, auditLog: { rows, reservedBytes (null without VIEW DATABASE STATE), last30DaysEntries, bytesPerMonth (reserved / rows × last 30 days' entries, or null), monthly: [{ month: 'YYYY-MM', entries }] (12 UTC months, zero-filled) }, history: [{ day: 'YYYY-MM-DD', dataUsedBytes, dataAllocatedBytes }] (last 90 days of DbSizeSnapshot), projection: { bytesPerDay, daysUntilFull } (last 30 days, ≥ 7 days of span, else null; daysUntilFull null when not growing or no limit), warnings: SystemHealthWarningDto[] (last 10 storage) }`. Without VIEW DATABASE STATE the `tables` section is `available: false, reason: 'permission', hint: 'GRANT VIEW DATABASE STATE TO [<user>];'` and the page still answers |
| GET | `/backups` | `{ checkedAt, recoveryModel, available, reason?: permission\|error, hint?, maxAgeHours (the setting), level: ok\|stale\|unknown (unknown = msdb can't be read), lastFull, lastDifferential, lastLog: BackupDto \| null, fullAgeHours (one decimal, null without a full backup), logBackupsExpected (recovery model FULL or BULK_LOGGED), recent: BackupDto[] (30 newest of any type), recentFull: BackupDto[] (10 newest full backups: the restore drill's backup picker, so frequent log backups can't crowd them out), drills: { last: RestoreDrillDto \| null, recent: RestoreDrillDto[] (10 newest by date), overdue (no drill, or the last over 90 days ago) }, warnings: SystemHealthWarningDto[] (last 10 backup) }`. `BackupDto` = `{ type: full\|differential\|log, startedAt, finishedAt (ISO UTC: msdb's server-local times shifted by the server's current UTC offset), sizeBytes, compressedBytes, copyOnly (copy-only fulls count as full backups), device (first file of the media set, or null), damaged }`. Only backups this server took: rows that a RESTORE wrote into `backupset` (named by `msdb.dbo.restorehistory`) are left out. Without msdb access: `available: false, reason: 'permission', hint: 'USE msdb; CREATE USER [<login>] FOR LOGIN [<login>]; GRANT SELECT ON dbo.backupset TO [<login>]; GRANT SELECT ON dbo.backupmediafamily TO [<login>]; GRANT SELECT ON dbo.restorehistory TO [<login>];'` (login = `SUSER_SNAME()`); any other msdb error is `reason: 'error'` (logged), never a 500 |
| POST | `/restore-drills` | Strict body `{ performedOn: 'YYYY-MM-DD' (not after today in IST, not before 2020), result: passed\|failed, backupFinishedAt? (ISO date-time with a zone; null / '' = none), restoreMinutes? (whole minutes 0–10,080; null / '' = none), stepsDone: step keys (pick_backup, verify, restore_copy, check_data, app_smoke, time_it, drop_copy; each once; default []), note? (long text, no limit) }` → `201 RestoreDrillDto { id, performedOn, result, backupFinishedAt, restoreMinutes, stepsDone (checklist order), note, recordedBy, recordedByName, createdAt }`. Audited `RestoreDrill` CREATE (Configuration, module `system-health`) in the same transaction |
| GET | `/diagnostics` | `{ checkedAt, services: [{ key: api\|database\|redis\|pdf\|mail\|workers, label, status: ok\|warning\|error, summary, detail (or null), ms }], versions: [{ label, value }] (Nandini CRM, Node.js, Prisma, SQL Server, Redis, PDF browser, Environment, Business time zone; 'Not reachable' / 'Not started' when unknown), migrations: { applied, latest: { name, appliedAt } \| null, pending: string[] (folder names with no finished row), failed: string[] (started and never finished, or rolled back), folderRead }, readiness: [{ key, label, status: ok\|warning\|info, message, href (or null) }] }`. Every service is checked in parallel with a timeout (8 s, PDF 20 s); a dead one is its line, never a 5xx. The first call after a restart starts the PDF browser |
| POST | `/clear-caches` | No body → `{ keys }` (number of Redis `cache:*` keys deleted; 0 without Redis) and message "N cached entries cleared". Also drops the in-process mail config and re-reads the job schedules. Audited `SystemMaintenance` UPDATE (Configuration, module `system-health`) |
| GET | `/diagnostics/bundle` | A JSON attachment `nandini-crm-diagnostics-<YYYYMMDDHHMMSS>.json`: `{ generatedAt, generatedBy, diagnostics (as above), jobs (the Jobs Monitor overview, no job data), jobSchedules, config }`, where `config` is the server configuration with secret values shown only as `set (hidden)` / `not set` and URL credentials as `***`. Audited `SystemMaintenance` EXPORT |

`SystemHealthWarningDto` = `{ id, kind: storage\|backup, level: warning\|critical\|stale, title, details, recipients,
createdAt }`. Errors: `400 VALIDATION_ERROR` (`errors[].path` = field, `stepsDone.<n>` for a step), `401` / `403` from
the guards (a 403 is audited as ACCESS_DENIED). The warning settings are `PUT /admin/settings/system.healthWarnings`
(Company settings above).

**Booking links** — `/booking-links` (signed in; Calendar Phase 4, as of 2026-11-26; `backend-crm/src/modules/booking-links/bookingLink.routes.ts`, route
header comment = source of truth). An employee's public scheduling pages (`/book/<slug>`). Owner or admin only: another
user's link is `404`. The company switch (`ModuleSetting activities/bookingLinks`, default **off**) must be on to create or
change a link; `{ isActive: false }` alone always works. `whoCanCreate`: `everyone` | `managers` (global-access roles and
admins) | `admins`; admins can always create a link for an active, non-group colleague (`ownerUsername`). Writes audited
`BookingLink` CREATE / UPDATE (module `booking-links`).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/access` | `{ enabled, canCreate, isAdmin, whoCanCreate, ownsLinks }` (`ownsLinks`: the user owns at least one link, active or not; as of 2026-11-26 review fix). The user menu shows "Booking links" when `(enabled && (canCreate \|\| isAdmin)) \|\| ownsLinks`; `Cache-Control: no-store`. `GET /` returns the same `access` |
| GET | `/` | `?scope=mine\|all` (`all`: admins, else 403) → `{ access, links: BookingLinkDto[] }`, active first, newest first, at most 500. `BookingLinkDto` = `{ id, slug, path ('/book/<slug>'), ownerUsername, ownerName, title, followupType, durations, slotStepMinutes, location, videoMeeting (meet\|teams\|null, as of 2026-11-27), note, availability, bufferBeforeMinutes, bufferAfterMinutes, minNoticeMinutes, horizonDays, maxPerDay, reminder, askPhone, askCompany, relatedModule, relatedId, relatedCode, relatedLabel, isActive, bookings: { total, upcoming, lastBookedAt }, ownerCalendar: synced\|not_connected\|error, createdBy, createdAt, updatedAt }` |
| POST | `/` | `{ title, ownerUsername? (admins), followupType? (an active Followup Type, not Task / Note; default Meeting), durations? (1–4 of 10–240 min in 5-min steps, first = default; [30]), slotStepMinutes? (15\|30\|60), location?, videoMeeting? (meet\|teams\|null; '' = null; Zoom refused: the default video meeting of booked meetings, as of 2026-11-27: the type must offer video, `400 VALIDATION_ERROR` on `videoMeeting`, and the **owner's** company calendar must create that kind of link, `409 VIDEO_PROVIDER_NOT_CONNECTED`; the dialog lists the choices from `GET /api/activities/video-options?owner=<owner>`), note?, availability? ({ "1".."7": [{ start: 'HH:mm', end: 'HH:mm'\|'24:00' }] }, ≤ 3 sorted non-overlapping ranges a day, ≥ 1 in the week; default Mon–Fri 10–13 and 14–18), bufferBeforeMinutes? / bufferAfterMinutes? (0–120; 0 / 10), minNoticeMinutes? (0–20160; 240), horizonDays? (1–60; 30), maxPerDay? (1–50 or null), reminder? (an activity reminder or null; '15 minutes before'), askPhone?, askCompany?, relatedModule? + relatedId? (both or neither; a record the caller can access), isActive? }` → `201 BookingLinkDto`; the slug is generated (`<first name>-<title>-<8 random chars>`, never typed, never reused). Strict body |
| PUT | `/:id` | Any subset of the POST fields except `ownerUsername` → `BookingLinkDto`. `videoMeeting` is checked again (same `400` / `409`) only when the save changes it or the type; re-saving the stored value passes even if the owner's calendar or the type's video switch changed since (bookings then go without a link and say why in the activity's remarks), and clearing it always works (as of 2026-11-27). Every save changes `updatedAt`, the link version signed into slot tokens, so times shown before the edit can no longer be booked |
| POST | `/:id/new-address` | A new random slug; the old address answers 404 at once → `BookingLinkDto` |
| GET | `/:id/bookings` | Latest 50 bookings, newest first: `[{ id, activityId, activityStatus (or 'Deleted'), start, end, visitorName, visitorEmail, visitorPhone, visitorCompany, contactId, createdAt }]` |
| GET | `/settings` | Admins: `{ enabled, whoCanCreate }` |
| PUT | `/settings` | Admins: `{ enabled?, whoCanCreate? }` → settings (written through `formConfigService.updateModuleSetting`, audited as a form-config change; the public link cache is dropped so "off" is immediate) |

Errors: `403 IMPERSONATION_FORBIDDEN` on `POST /`, `PUT /:id` and `POST /:id/new-address` while an admin is signed in as the user (SEC-11c), `409 BOOKING_LINKS_OFF`, `403 BOOKING_LINKS_NOT_ALLOWED` (role), `409 BOOKING_LINK_LIMIT` (20 links per person, active
or not), `400 VALIDATION_ERROR` (`errors[].path` = field; `availability.<weekday>`), `409 VIDEO_PROVIDER_NOT_CONNECTED`
(`errors[].path` `videoMeeting`, as of 2026-11-27).

**Roles** — `/admin/roles` 🔐 (Admin › Roles; `backend-crm/src/modules/roles/role.routes.ts`, route header comment =
source of truth). Roles with the admin panel only (`requireAdmin`). Bodies are strict. Writes are audited (entity
`Role`, admin-only in the audit log), refresh the role registry at once (a changed role applies on the holders' next
request, without signing anyone out) and drop the `lookups:users` cache area.

`RoleDto`: `{ id, name, description, adminPanel, adminAreas, fullAdmin, isSystem, permissions, exportRowLimit, pulse: { view: all\|team\|none, export }, access: admin\|all-records\|own-records\|custom,
userCount (active), inactiveUserCount, createdAt, createdBy, updatedAt, updatedBy }`. `permissions` =
`{ <module>: { <action>: all\|group\|own\|none } }` for leads, contacts, organizations, opportunities, quotations, contracts,
tickets, referrals, activities, documents (view and export only), products (no owner: `all` /
`none`); every other module has the actions view, create, edit, delete, export, import (not development projects) and
bulk (CRM-490: the list's Bulk action menu and bulk routes) (create / export / import / bulk: `all` = Yes, `none` = No). Sent permissions are normalized (`roles/permissions.ts`, contract-tested with
`frontend-crm/src/utils/permissions.ts`): a missing value is `none`. View is the module's list only (CRM-480): Create,
Edit, Delete, Import and module rights are kept whatever View says; Export is forced to `none` while View is `none`.
List routes (`POST /query`, `/summary`, `/ids`, `/count`, the calendar, reports) answer 403 "Your
role doesn't allow you to see the <Module> list." without View; a record (`GET /:id`, search, pickers, related lists,
duplicate matches; the form pickers' `POST /lookup`, `/lookup/summary`, `/rows`, `/resolve`, CRM-494) opens at `openLevel`: the most generous of View, Edit and Delete, or All when View is `none` and the
role has any other right on the module but bulk (CRM-486); a module with every right `none` is off. `exportRowLimit` is kept as saved while no module may export (the
editor hides it, CRM-483).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/` | `RoleDto[]`, Super Admin first, then by name |
| GET | `/:id` | `RoleDto`; 404 |
| POST | `/` | `{ name (≤ 50, required), description? (long text, no limit), adminAreas?, permissions, pulse? }` → `201 RoleDto`. `pulse` (CRM-711): `{ view, export, location }`: whose activity the role sees in Pulse, whether it may export it and whether it may see and ping their location (CRM-728; left out = no); `pulse` left out = the people who report to them, without export and location; `view: all` needs a caller who sees everyone (`403 ADMIN_AREA_NOT_HELD` on `pulse`). `adminAreas`: `null` = full admin, a list of area keys = those areas (every key = full admin, `[]` = none); an older client's `adminPanel` (true = full admin, false = none) is still read when `adminAreas` is absent. `403 ADMIN_AREA_NOT_HELD` when a non-full admin gives an area (or full admin) they don't hold. `409 DUPLICATE_RECORD` on `name` when another role has the name by `normalizeRole` |
| PATCH | `/:id` | `{ name?, description?, adminAreas?, permissions?, pulse? }` → `RoleDto`. A rename renames the role on every user holding it. `400 SYSTEM_ROLE` (Super Admin can't be changed); `400 SELF_LOCKOUT` (taking an area away from your own role) / `400 LAST_ADMIN` (no active user would be left a full admin), on `adminAreas`; `403 ADMIN_AREA_NOT_HELD` (a non-full admin editing a role that holds, or would hold, an area they don't); 409 / 404 |
| DELETE | `/:id` | `?reassignTo=<role id>` → `{ id, movedUsers }`. The role's users (active and inactive) move to `reassignTo` in the same transaction (their sessions are not signed out: the new role applies on their next request). `400 ROLE_IN_USE` when the role has users and no `reassignTo`; `400 VALIDATION_ERROR` on `reassignTo` (unknown, or the role itself); `403 SUPER_ADMIN_ONLY` when someone other than a Super Admin moves users to Super Admin; `400 SELF_LOCKOUT` / `LAST_ADMIN` when the move takes an area from you / leaves no active full admin; `403 ADMIN_AREA_NOT_HELD` when a non-full admin deletes a role holding (or moves users to one holding) an area they don't; `400 SYSTEM_ROLE`; 404 |

**Enforcement.** Every module route checks the caller's role: `registerCrudRoutes(router, controller, module)` maps
`GET` → view, `POST` → create, `PUT` / `PATCH` → edit, `DELETE` → delete, `POST /bulk-delete` → delete and bulk (CRM-490)
(`requirePermission(module, action)`: `403` "Your role doesn't allow you to <action> <Module>."). At **Own**, lists are
scoped to records the user is assigned to or created; at **Group**, to records assigned to or created by anyone in the
user's security groups (and their sub-groups); a record outside it is `403` (`assertRecordAccess`; also
for edit and delete); at **None** the route is `403`. Custom routes follow the same actions (lead convert: leads edit
and opportunities create; organization bulk status: edit; activity calendar: view; calendar retry and send-invites:
edit). Imports need Import and Create on the target module. Global search hides the categories the role can't view.
Admin features use `requireAdmin` (the role's admin panel switch) instead of a list of role names.

**Security Groups** — `/admin/security-groups` 🔐 (Admin › Security Groups;
`backend-crm/src/modules/security-groups/securityGroup.routes.ts`, route header comment = source of truth). Roles with
the admin panel only. Bodies are strict. Writes are audited (entity `SecurityGroup`, admin-only in the audit log) and
refresh the role registry at once, so a changed group applies to its members' next request (other API instances
within 15 s). A role's **Group** level reads these groups.

`SecurityGroupDto`: `{ id, name, description, parentId, parentName, isActive, members: [{ id, username, name, role,
isActive }], subGroupCount, createdAt, createdBy, updatedAt, updatedBy }`.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/` | `SecurityGroupDto[]` by name |
| GET | `/users` | Member picker: every user `{ id, username, name, role, isActive, groups: string[] }`, active first |
| GET | `/:id` | `SecurityGroupDto`; 404 |
| POST | `/` | `{ name (≤ 100, required), description? (long text), parentId?, memberIds? }` → `201 SecurityGroupDto`. `409 DUPLICATE_RECORD` on `name` (any case); `400 VALIDATION_ERROR` on `parentId` (unknown) / `memberIds` (unknown user); `403` on `memberIds` as for `PUT /:id/members` |
| PATCH | `/:id` | `{ name?, description?, parentId?, isActive? }` → `SecurityGroupDto`. `isActive: false` archives (keeps members, grants nothing). `400 GROUP_CYCLE` on `parentId` when the parent is the group or one of its sub-groups; 409 / 404 |
| PUT | `/:id/members` | `{ memberIds }` → `SecurityGroupDto`; replaces the member list (audited as `membersAdded` / `membersRemoved`); 400 / 404. Every member added or removed follows the Admin › Users manage rule (unchanged members aren't checked): `403 SUPER_ADMIN_ONLY` (a Super Admin, unless the admin is one) / `403 ADMIN_AREA_NOT_HELD` (a role holding admin areas the admin doesn't hold), on `memberIds`. One user's groups can also be set from Admin › Users' Add / Edit user (`groupIds` on `POST` / `PATCH /admin/users`) |
| DELETE | `/:id` | `{ id }`; memberships go with it, records stay with their owners. `400 HAS_SUB_GROUPS` while groups sit under it; 404 |

**Email logging** — `/email-logs` (signed in) and `/admin/email-logging` (roles with the admin panel, `requireAdmin`)
(Calendar Phase 4, spec §17, as of 2026-11-27 with the review fixes; `backend-crm/src/modules/email-log/emailLog.routes.ts` and
`emailLogAdmin.routes.ts`, route header comments = source of truth). Emails between enrolled employees and CRM contacts,
leads and referrals (CRM-666; and those contacts' opportunities) are logged automatically from the company mailboxes; see
[system design › Email logging](system-design.md) for who is logged, matching and privacy. Only metadata and a short
plain-text snippet are returned: never a body, HTML, an attachment or Bcc. **Visibility** (company setting): `restricted`
(default) = the record's owner and global-access roles (managers, admins) see every email logged on a record they can
open, everyone else who can open it sees only the emails they took part in (their mailbox holds a copy); `record` =
everyone who can open the record sees all of them. "Open in Gmail / Outlook" (`openLink`) is set only on the caller's own
copy. `participants` lists the employees whose mailbox holds the email as sender, To or Cc; a copy received as Bcc or
through a list is listed only to that employee (a Bcc is never revealed). While "Keep a short snippet" is off, `snippet`
is always null (snippets kept from before are cleared). While the company switch is off the record list is empty
(`enabled: false`) and Email History shows only the emails sent from the CRM.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/email-logs` | `?module=contacts\|leads\|opportunities&recordId&page (1)&limit (20, ≤ 50)` → `{ enabled, visibility, seesAll, total, page, limit, items: [{ id, subject, from: { email, name? }, to: [], cc: [] (≤ 25 kept together), moreRecipients, sentAt, direction: in\|out, snippet (plain text, ≤ 500) \| null, hasAttachments, provider, participants: [{ username, name }], openLink: { provider, url } \| null }] }`, newest first (`sentAt`). `404` record missing or deleted, `403` no access to the record (the usual record rules); `403 IMPERSONATION_FORBIDDEN` while an admin is signed in as the user (SEC-11c: logged email is private). `Cache-Control: no-store` |
| GET | `/email-logs/me` | The caller's own status, read-only (employees have no switch): `{ companyEnabled, logging, reason: server_off\|company_off\|user_inactive\|person_off\|not_synced\|null, provider, accountEmail, status: idle\|ok\|error\|null, lastSuccessAt, storeSnippets, retentionMonths, visibility }` (no error text: admins fix problems) |
| GET | `/admin/email-logging` | `{ settings, serverEnabled (EMAIL_LOG_ENABLED), pollMinutes, scopes: { google (gmail.readonly), googleAdminConsole (the full comma-delimited DWD list: the two calendar scopes + gmail.readonly), microsoft ('Mail.Read') }, providers: [{ provider, label, problem: { code, message, at } \| null, people, mailboxes: { ok, error } }], counts: { people, emails } }`. `problem` = the newest app-level mail error (missing scope / permission) newer than the provider's last successful mail run |
| PUT | `/admin/email-logging/settings` | `{ enabled?, defaultForPeople?: on\|off, visibility?: restricted\|record, retentionMonths?: 6\|12\|24\|36, storeSnippets? }` (at least one; strict) → settings (plus the read-only stamps `enabledAt`, `defaultOnAt`: ISO \| null, set by the server when the switch / the default for people turns on; a body can't set them). Written through `formConfigService.updateModuleSetting('activities', 'emailLogging')` (audited as a form-config change; reaches every client in the form configs). Side effects: switch on → nothing from before `enabledAt` is logged; switch off → every mailbox cursor is cleared (default for people off → the cursors of people on the default), so switching on again starts from a fresh baseline instead of catching up; snippets off → stored snippets are cleared (≤ 20 × 500 at once, the nightly finishes the rest) |
| GET | `/admin/email-logging/people/:username` | `{ username, fullName, mode: on\|off\|null (null = company default), effective, companyDefault, logging, reason, mailbox: { provider, accountEmail, status, errorLevel: user\|app\|null, lastErrorCode, lastErrorMessage, lastRunAt, lastSuccessAt, nextRunAt, loggedCount, purgedAt } \| null, copies }`; `404` unknown user |
| PUT | `/admin/email-logging/people/:username` | `{ mode: on\|off\|null }` (strict) → person. Audited `LoggedEmailMailbox` CREATE / UPDATE `{ username, mode: { from, to } }` (module `admin-integrations`); unchanged mode writes nothing. When the person's effective switch turns on: `loggingSince` = now (nothing from before is logged) and the mailbox is due at the next tick; when it turns off: the cursor is cleared |
| POST | `/admin/email-logging/people/:username/run` | "Log now" → person + `run: { status: 'queued' }` (Redis up: a job on the calendar sync queue) or `{ status, logged, copies }` (no Redis: run inline, bounded). `409 EMAIL_LOGGING_OFF` while the person isn't logged; 6 / min per admin → `429 RATE_LIMITED` + `Retry-After` |
| DELETE | `/admin/email-logging/people/:username/emails` | Purge: first takes the person's mailbox lease and sets `purgedAt` (clearing the cursor), then deletes the person's copies and every email left without a copy (bounded batches, outside a transaction), frees the lease → `{ copies, emails }`. Audited `LoggedEmailMailbox PURGE` `{ username, copies, emails }` (NOTICE) after the lease is freed. A run that was working removes what it stored; mail from before `purgedAt` is never logged again for this person. Emails another enrolled employee also holds stay. The person's switch is unchanged (turn it off to stop new logging) |

Errors: `400 VALIDATION_ERROR`, `404`, `409 EMAIL_LOGGING_OFF`, `429 RATE_LIMITED`. Mail provider problems never fail a
request: they show on the mailbox (`lastErrorCode`: `mail_scope_missing`, `mail_permission_missing`, `mailbox_out_of_scope`,
`mail_unavailable`, `no_mailbox`, `provider_error`, …) and the provider's `problem`.

**Public booking page** — `/public/booking` (**no sign-in**; Calendar Phase 4, as of 2026-11-26;
`bookingLink.public.routes.ts`). Mounted before the global body parser with its own **16 KB** JSON limit; every answer
`Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`. CORS, helmet and CSP are unchanged (the page `/book/<slug>`
is served from the app's own origin). **One 404** (`NOT_FOUND`, the same message) for a malformed slug (checked before any
read), a missing or turned-off link, the company switch off, or an owner who is inactive or a group login, so links and
people can't be enumerated. Only the link's public fields and **free start times** leave the server: never busy blocks,
subjects, usernames, emails or the owner's calendar status.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/:slug` | `{ slug, title, ownerName, typeLabel, durations, defaultDuration, location, videoMeeting, note, askPhone, askCompany, timeZone, firstDay, lastDay }` (days `YYYY-MM-DD` in the business zone). `videoMeeting` = `{ provider: meet\|teams, label }` when the link has one and its type still offers video, else `null` (as of 2026-11-27): from the link and the type's settings only, never the owner's calendar status; the page says "Google Meet link: sent by <owner>". 60 / min / IP |
| GET | `/:slug/slots` | `?from=YYYY-MM-DD&days=1..14 (7)&duration=<an offered duration>` → `{ timeZone, duration, days: [{ date, slots: [{ start, token }] }], firstDay, lastDay, prevFrom, nextFrom }`. A start is offered when it is on the step grid inside a range of that weekday, after now + minimum notice, before now + horizon, not on a company holiday, the day is under `maxPerDay` (planned / completed bookings of this link), and `[start − bufferBefore, end + bufferAfter)` overlaps no busy block of the owner (P2-6 `busyTimes` with the owner as requester: CRM activities + company calendar; busy times are read in fixed Monday-aligned 14-day blocks covering the asked days, never the asked window itself, so every visitor of a link shares the same few reads and cache keys; provider calls on the per-link budget `booking:<linkId>`). `token` = signed slot token (system design §3.6, Public booking pages), good for 30 min. `503 CALENDAR_UNAVAILABLE` when the owner's company calendar status is `error` / `unavailable` (fail closed: no times rather than a double booking); `not_connected` = CRM activities only. 60 / min / IP (every request) and 3000 / min / link (counted only for a live link and a valid query) |
| POST | `/:slug/book` | `{ token, name (≤ 100, no < >), email (≤ 120, lower-cased), phone? (≤ 30, phone rule), company? (≤ 200), message? (≤ 1000), website? (honeypot, must be empty) }`, strict → `201 { booking: { id, title, typeLabel, ownerName, start, end, durationMinutes, timeZone, location }, video, ics }`. `video` (as of 2026-11-27) = `{ provider, label, joinUrl }` when the meeting has a Meet / Teams link requested, else `null`; `joinUrl` only when the link is already `ready` (allow-listed host, re-checked) at the time of this answer, which in practice means a resubmit after the push ran, else `null` and the page says "<label> link: sent by <owner>". The page never polls for it. The `.ics` carries the same line in `DESCRIPTION` (and `URL:` when ready). Video meeting: when the link has `videoMeeting`, its type still offers video and the owner's company calendar still creates that kind of link (one connection read, outside the transaction), the activity is inserted with `videoMeeting` (`conferenceState = requested`, so the P3-1 push asks for the link with the event); otherwise it is booked without one and its remarks get "No <label> link was requested: <why>" (the visitor's confirmation then has no `video`). Checks: honeypot (`400 BOOKING_REJECTED`), token signature / link version (`409 SLOT_UNAVAILABLE`); **a token that already booked** (its hash on a booking of this link) → that booking's confirmation again for the same email (case-insensitive), even after the token expired (a resubmit after a lost response), else `409 SLOT_UNAVAILABLE`, before any of the checks below (review fix, as of 2026-11-26); token expiry / offered duration (`409 SLOT_UNAVAILABLE`); only then is the per-link limit counted; the link's rules again (notice, horizon, holiday, hours, grid), the company calendar again (outside the transaction, on its own provider budget `booking-book:<linkId>`); then **one transaction under the per-owner lock `booking:owner:<username>`**: the token used before (a request racing the first one) → the same confirmation for the same email, else 409; the owner's CRM activities re-read through the transaction (`busyActivityWhere`, buffers included) → `409 SLOT_UNAVAILABLE`; `maxPerDay` re-counted → `409 BOOKING_DAY_FULL`; a live Contact with exactly that email (exactly one) is linked when the link has no (live) related record; the **Meeting activity** (`insertSystemActivity`: owner = link owner, `createdBy` = owner, actor `system`, `origin = 'booking'`, subject "<title> with <name>", the link's type / location / reminder / related record, the visitor as an `email` attendee, remarks "Booked online through …" + phone / company / message); the `BookingLinkBooking` row (`tokenHash` unique); the owner's `booking_created` notification. A unique violation aborts and the whole booking is retried once (D45). Audit: the activity's CREATE entry with route `public:booking`, the visitor's IP and user agent. No email is sent. 10 / hour / IP (every request) and 30 / hour / link (only valid, unused tokens: junk can't use up a link's quota) |

### 2.8 Calendar webhooks (`/webhooks`, no sign-in, signature-verified; P2-7)

As of 2026-11-26, Calendar Phase 2 P2-7; `backend-crm/src/modules/calendar-sync/webhook.routes.ts` (header comment =
source of truth) and `webhook.service.ts`. Called by Google and Microsoft, not by the web app. Mounted in `app.ts`
**before** the global cookie / JSON parsers with their own limits; every answer `Cache-Control: no-store`; no header
value, token, `clientState` or body is ever logged. The provider gets its answer at once (Graph needs it within 3 s,
validation within 10 s); the work runs right after it. Nothing is processed unless webhooks are live (`https`
`PUBLIC_API_URL`, `CALENDAR_WEBHOOKS_ENABLED`, `CALENDAR_SYNC_ENABLED`, encryption key set). Outside
`CALENDAR_SYNC_HOURS` change notifications are acknowledged and dropped without a database read (the morning poll
covers them); Graph lifecycle notifications are handled at any hour, once their `clientState` HMAC verified (before any
read, so a forged one never wakes the database).

| Method | Path | Description |
| --- | --- | --- |
| POST | `/google/calendar` | Google push notification: headers `X-Goog-Channel-ID`, `X-Goog-Channel-Token`, `X-Goog-Resource-ID`, `X-Goog-Resource-State` (`sync` \| `exists` \| `not_exists`) → **200** with no body, always (also for unknown or forged channels, so nothing can be probed). Verified: token = b64url HMAC-SHA256(webhook subkey of any ring key, channel id), checked before any database read; then the channel must be active, on Google, signed with that key, with the stored resource id. `sync` does nothing; otherwise the person's pull is queued. A `Content-Length` over 16 KB → **413** |
| POST | `/microsoft/calendar` | `?validationToken=…` (subscription validation) → **200** `text/plain` echo of the decoded token (≤ 4096 characters, else **400**). Otherwise Graph change notifications `{ value: [{ subscriptionId, clientState, tenantId, changeType, resource, … }] }` (≤ 100 items read, body ≤ 256 KB) → **202** with no body. Each item: `clientState` = `<connectionId>.<generation>.<b64url HMAC of connectionId:generation>` checked against every ring key before any database read; then the active Microsoft channel for the subscription must have that connection, generation and key; `tenantId` = the configured tenant when that is a GUID (a tenant configured by domain can't be compared with the GUID Graph sends; the HMAC decides then); one pull per person however many items |
| POST | `/microsoft/lifecycle` | The same validation echo; lifecycle notifications (`lifecycleEvent`: `reauthorizationRequired` → the subscription is renewed, `subscriptionRemoved` → re-created and the person pulled, `missed` → the person pulled), same checks → **202** |

Unreadable JSON → **400**; a body over the limit → **413**; **429** `RATE_LIMITED` past 600 / min per IP (§3).
Replays are harmless: a notification only causes an idempotent pull (`pull-<connectionId>-w<10 s bucket>`: pings in
one bucket share the pending job; once that job runs, the D26 stamp queues `pull-<connectionId>-n<stamp ms>` after it;
once it finished, `…-w<bucket>-<ms>`), and a lifecycle event for a channel that is no longer active is ignored.

### 2.9 Duplicates (DAT-01, Jira CRM-258)

Duplicate rules decide, per module (leads, contacts, organizations, referrals, products, opportunities, sub-opportunities), what counts
as a duplicate and whether a match **blocks** the save, **warns** (the user may save anyway, audited) or is only
**shown** while typing (allow). Matching runs only on the server (system-design §3.11). Every create, update and
restore of those six modules, lead conversion, audit undo / restore, mass update and import go through it.

**Rules.** The company setting `data.duplicateRules` (`GET` / `PUT` / `DELETE /api/admin/settings/data.duplicateRules`,
§2.7, area Data): `{ version: 2, modules: { <module>: DuplicateRule[] } }` (CRM-357: a stored version 1 reads upgraded;
a `PUT` with another version is 400 on `value.version`, "Reload it and save again"), a rule being `{ id, label, enabled, field,
method: exact|phone|email|gstNumber|pan|companyName|fuzzyName|value, targets: [{ module, fields, scope: live|open|all }], action:
block|warn|allow, onUpdate: whenChanged|always|never, builtIn, locked? }`. A save is validated by the shared core
(`validateRulesDoc`: 400 `VALIDATION_ERROR` on `value.modules.<module>.<index>.<field>`): built-in rules can't be
deleted or change field / method; the **floor** (`organizations.legalName`, `locked`,
mirroring a database unique index) can't be disabled, lowered or re-targeted; fuzzy rules can't block; at most 20
rules per module; a rule may be on any live field of the module's form, custom fields included (CRM-462: fields
outside the fixed catalog take method `value`, "Same value", and compare with the same field of the same module only;
file uploads can't); two enabled rules with the same field and method can't both compare
with one column of one module (CRM-357; the stored rules are read without this check). A stored module list that no longer validates reads as that module's
defaults (logged); a rule whose field has left the form is left out (logged), the module's other rules stay.

**409 contract.** A refused save answers `409 DUPLICATE_RECORD` (something blocks; `ackToken: null`) or
`409 DUPLICATE_WARNING` (only warn matches), with `errors[]` one entry per refused field (`path: [field]`; the message
keeps the old wording for the old checks, e.g. "A contact with mobile +919811234567 already exists (CON-12 · Ravi
Kumar).") and

```jsonc
"duplicates": {
  "ackToken": "v1.…", "expiresAt": "2026-12-04T10:15:00Z",       // null on DUPLICATE_RECORD
  "matches": [{ "ref": "…22 chars…", "ruleId": "contacts.mobile", "ruleLabel": "Same mobile number", "action": "warn",
    "acknowledged": false, "field": "mobile", "fieldLabel": "Mobile", "method": "phone", "value": "+919811234567",
    "module": "contacts", "matchedField": "officePhone", "matchKind": "exact|variant|canonical|fuzzy", "score": null,
    "visible": true, "id": "…", "code": "CON-12", "name": "Ravi Kumar", "organizationName": "ACME",
    "ownerName": "Asha K", "deleted": false }],
  "moreCount": 0 }
```

A match the caller can't open (`visible: false`) carries no `id`, `code`, `name`, `organizationName` or `ownerName`.
`code` is sent only for modules whose numbers are shown (Document Series: leads, contacts, organizations, products).
At most 6 matches are found per rule; 5 are listed and the rest counted in `moreCount`.

**Acknowledgement (`X-Duplicate-Ack`).** To save past a warning, resend the same request with the warning's
`ackToken` in the `X-Duplicate-Ack` header (comma-separated; at most 5 tokens, each ≤ 4,096 characters, 12 KB in all;
extra or oversized entries are ignored). A token is signed by the server (HMAC, key derived from `JWT_SECRET`), bound
to the user, the module and the record id (null for a create), valid 15 minutes and reusable until then; it covers
exactly the matches found, so a new match answers a fresh `DUPLICATE_WARNING`. Lead conversion can need two (the
organization's, then the contact's): send every token collected. A saved warning is audited on the record's own
CREATE / UPDATE / RESTORE entry as `_duplicatesAcknowledged: [{ ruleId, module, id, code, visible, field, value }]`
(shown as "Saved despite possible duplicates"); `id` and `code` are null for a match the saver couldn't open, and
`GET /audit-logs/:entityType/:entityId` drops `id` and `code` from every item unless the reader is an audit admin
(Monitoring). Imports, jobs and mass updates carry no request header: a mass update item that
hits a warn rule fails with the 409 message; an import skips a row a warn rule refuses, or creates it anyway and
audits the matches (as of 2026-12-04, `duplicates.onWarn` on `POST /import/:entity`, system-design §3.11).

**API clients:** lead / contact / organization / referral / product saves, undo and restore used to
answer `409 CONFLICT` for duplicates; they now answer `DUPLICATE_RECORD` / `DUPLICATE_WARNING`. Contact and referral
mobiles and every GST Number / PAN went from a hard refusal to a warning.

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/duplicates/check` | `{ module, recordId? (≤ 50), values: { <field>: string \| string[] } (≤ 20 fields, keys ≤ 80; a value has no length limit, lists ≤ 20 like a record's emails, each ≤ 320; a multi-select's options as one JSON list text, a ticked box as `true`, a Record Link as its id, CRM-462), excludeRecords?: [{ module, id }] (≤ 5) }` → `{ matches: DuplicateMatch[] (every action, ≤ 6 per rule), ackToken, expiresAt, normalised: { <field>: string[] } }`. What the save would find, without locks. Needs the module's Create permission (Edit with `recordId`, `403`); with `recordId` the record must exist (`404`) and be editable by the caller (`403`), and its stored values are the "before" values, so unchanged legacy twins aren't reported. A field no rule of the module can be on (the fixed catalog plus the module's live form fields, custom ones by their `cf_` key) is `400`. `ackToken` covers the warn matches (the save re-verifies it). A POST so numbers and emails stay out of URLs and logs; `Cache-Control: no-store` |
| GET | `/duplicates/rule-fields?module=` | `{ fields: [{ key, label, custom, valueType? }] }`: the fields the module's enabled rules are on (CRM-462), so a form checks them as typed; `valueType` (`text`, `number`, `date`, `yesNo`, `options`, `record`, `phone`) only for "Same value" fields. Needs the module's Create or Edit permission (`403`) |
| POST | `/admin/duplicate-rules/test` 🔐 | Admin area Data. `{ module, values, rules? }` → `{ normalised, matches }`: the matches under `rules` (the page's draft list of that module, validated: `400` on `rules.<index>.<field>`), or the saved rules; every action, redacted as above; `Cache-Control: no-store` |
| POST | `/leads/:id/convert/preview` | What Convert would link (§2.2 `/leads`) |

**Duplicate finder (DAT-02 PR 1, Jira CRM-260).** Admin › Data › Duplicates **only** (owner decision 2026-12-04: nothing
on forms, record drawers, list views or module pages). Every finder route is `requireAdminArea('data')` (403 "You
don't have access to this part of Admin." otherwise; the service checks it again) and needs no module
permission: a Data admin sees every group, and members they can't open (their row access, as everywhere) are redacted.
Modules: `leads`, `contacts`, `organizations` (the ones a later PR can merge). Values travel in POST bodies; every
response is `Cache-Control: no-store`. Only **live** records group (a deleted or merged record never does); a lead rule
whose lead target is `open` leaves Converted leads out; an organization's GST Number groups only under a GST registration
type (as the save's check compares it). Phone rules group over **every** same-module target column of the rule
(`leads.mobile`: Mobile and Other Phone; `contacts.mobile`: Mobile and Office Phone), counting distinct records, so one
record holding a number twice is not a group. Phones group on the stored value: numbers not yet in international
format (`phoneBackfillPending`) only group once `npm run phones:normalize -- --apply` has run.

```jsonc
// DuplicateGroupDto
{ "key": "+919811234567",          // the stored value the records share (phone, email, GST Number, PAN, company name key)
  "size": 3,                       // distinct records
  "hiddenCount": 1,                // members the caller can't open (redacted below)
  "oversized": false,              // size > 50: only the first 50 listed; "Ignore this value" is the action offered
  "members": [                     // oldest first (created, then id)
    { "visible": false },
    { "id": "…", "visible": true, "code": "LD-12", "name": "Ravi", "organizationName": "ACME", "ownerName": "Asha K",
      "status": "New", "createdAt": "2026-11-02T09:00:00.000Z", "mobile": "+919811234567" } ] }
```

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/duplicates/finder-rules?module=` 🔐 | Admin area Data. → `{ rules: [{ id, label, method, field, targets, enabled, supported, reason? }], phoneBackfillPending, nameKeyBackfillPending }`. Every rule of the module, disabled ones too (the finder reviews stored data whatever a save does). Not supported: similar names (`fuzzyName`: "Similar names are only checked when a record is saved; they are not grouped here"), `organizations.legalName` ("Names are unique": a unique index keeps live names unique), a rule with no same-module target column. `phoneBackfillPending`: live records of the module with a phone value not starting with `+` (counted up to 1,000; 0 for organizations). `nameKeyBackfillPending`: live organizations with a name or trade name but no stored name key yet (saved before DAT-02; counted up to 1,000; 0 for leads and contacts): they join "Same company name" groups only after `npm run orgs:namekeys -- --apply` |
| POST | `/duplicates/groups` 🔐 | Admin area Data. `{ module, ruleId, cursor? (≤ 400), limit? (1–50, default 25) }` → `{ groups: DuplicateGroupDto[], nextCursor: string \| null, hiddenByDismissal, view: 'admin' }`. Groups in key order; `nextCursor` is null only on the last page. Values ignored for the rule are left out in SQL; a group whose every pair of members is marked Not duplicates is dropped and counted in `hiddenByDismissal`, and the page is refilled from the next scan page up to 3 times, so a page can come back short (even empty) **with** a `nextCursor`: keep offering Load more while it is set. `404` unknown rule; `400 NOT_SUPPORTED` a rule that can't group; `400 VALIDATION_ERROR` a bad page size. `view` is always `admin` (kept for the contract) |
| POST | `/duplicates/dismissals` 🔐 | Admin area Data. `{ module, kind: 'pair', ids: string[2..25], ruleId? }` marks **every pair** of the ids Not duplicates (one row per pair, ids sorted; at most 300); each id must be a live record of the module (`404`), and two distinct ids are needed (`400`). `{ module, kind: 'value', ruleId, value (≤ 450) }` ignores a value (a placeholder phone or email) for that rule; `value` is the group's `key` as listed, stored trimmed and lower-cased (the text the scan compares, not the match key). A phone rule's value not yet in E.164 form (stored before `npm run phones:normalize -- --apply`) is refused with `400 VALIDATION_ERROR` (`path: ['value']`): the backfill would rewrite the column and the mark would stop matching. → `{ created }` (marks already there are kept, not counted). Audited as `DuplicateDismissal` / `DUPLICATE_DISMISS` (NOTICE) with `{ module, kind, ids, ruleId?, pairs }` or `{ module, kind, ruleId, valueHash }`: an ignored value only as the first 12 hex characters of its key's sha256, never the number or address |
| GET | `/duplicates/dismissals?module=&cursor=` 🔐 | Admin area Data. → `{ items: [{ id, module, kind, ruleId, ruleLabel, records?: [member, member] (pair; redacted like a group member), value? (value: the stored key, trimmed and lower-cased), dismissedBy, dismissedByName, dismissedAt }], nextCursor }`, newest first, 50 a page (`limit` 1–100). `400 VALIDATION_ERROR` for a cursor that no longer reads |
| DELETE | `/duplicates/dismissals/:id` 🔐 | Admin area Data. Removes one mark (the pair or value shows up again) → `204`; `404` when already removed. Audited `DUPLICATE_UNDISMISS` (same `changes` shape, one pair) |

### 2.10 Record merge (DAT-02, Jira CRM-260) 🔐

Admin › Data › Duplicates is the only place that merges (owner decision 2026-12-04): every `/record-merge` route needs
the **Data admin area** (403 otherwise), and a merge or undo also needs the module's **Edit** permission and **edit
access to both records** (no admin bypass of row access; Inactive organizations also need the Data area, as for an
edit). Responses are `Cache-Control: no-store`. A merge keeps one record (the survivor) and hides the other (the loser:
soft-deleted with `mergedIntoId`); everything linked to the loser moves to the survivor, soft-deleted children included.
Pair merges only; a converted lead can only be kept (database-design §4.39, system-design §3.12).

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/record-merge/preview` | `{ module: leads\|contacts\|organizations, survivorId, loserId }` → `MergePreviewDto` (below). `400` same record; `404` missing or deleted; `409 RECORD_MERGED` either already merged; `403` no Edit / no edit access |
| POST | `/record-merge` | `MergeRequestDto` (below), optional `X-Duplicate-Ack` (DAT-01 warns against **third** records, bound to the survivor). **200** `{ mergeId, status: 'done', survivor: <module DTO> }` when merged in the request (up to 1,500 related rows); **202** `{ mergeId, status: 'running' }` when the related rows move in the background (poll `GET /record-merge/:mergeId`). Errors below |
| GET | `/record-merge?module=&recordId=&cursor=&limit=` | History, newest first (`limit` 1–100, default 25): `{ items: RecordMergeDto[], nextCursor }`. `recordId` matches the survivor or the loser |
| GET | `/record-merge/:mergeId?moves=1&cursor=` | `RecordMergeDto` with `fields` (the survivor's changes), `loserSnapshot` (the merged-away record as it was), `survivorBefore` and `warnings`; with `moves=1` also `moves: { items: [{ id, kind, table, rowId, column, oldValue, newValue, oldName, oldCode }], nextCursor }` (200 a page, manifest order) |
| POST | `/record-merge/:mergeId/retry` | A `failed` merge (or `undo_failed` undo) carries on from its phase → `RecordMergeDto`; `409 MERGE_UNDO_STATUS` for any other status. Re-checked first, under the two record locks: a failed merge needs the survivor live and unmerged and the loser still merged into it, a failed undo needs neither record merged since (`409 MERGE_RETRY_STALE` otherwise: undo the merge instead); no other run may touch them (`409 RECORD_MERGE_RUNNING` / `RECORD_MERGE_UNFINISHED`) |
| GET | `/record-merge/:mergeId/undo` | `MergeUndoPlanDto`: `{ mergeId, survivor, loser, fields: [{ key, label, before, after, current, status: ready\|conflict\|already\|blocked, reason? }], rows: [{ table, label?, back, drifted }], recreate, unchanged }`. `409` with the codes below when it can't be undone |
| POST | `/record-merge/:mergeId/undo` | `{ fields: string[], acceptConflicts?: boolean }` (`fields`: keys of the plan to put back, `customFields` for the custom field bag; a `conflict` one only with `acceptConflicts`) → **200** `{ status: 'undone' }` or **202** `{ status: 'undoing' }` (more than 1,500 manifest rows). The loser comes back (re-checked against the duplicate rules: a warn passes, a block refuses with `409 DUPLICATE_RECORD`). Like a merge, an undo needs edit access to both records, and is refused with `409 RECORD_MERGE_RUNNING` / `RECORD_MERGE_UNFINISHED` while another merge or undo touching either record runs or is left failed (the plan `GET` answers the same) |

**`MergePreviewDto`** `{ survivor, loser (module DTOs), versions: { survivor, loser } (updatedAt ISO), fields: [{ key,
label, type, section, group?, survivorValue, loserValue, differs, pickable, reason? }], groups: [{ key, label, keys,
differs }], phones?: { slots, options: [{ value, display, from }], defaults, labels, required }, emails: [{ id, email,
from, isPrimary, isOptedOut, verificationStatus, collidesWith? }], defaults: picks, related: [{
relation: '<Table>.<column>', label, count }], estimatedRows, mode: inline\|job, blockers: MergeIssue[], warnings:
MergeIssue[], suggestedSurvivorId }`. `MergeIssue = { code, message, field? }`. Field keys are the module DTO's keys,
custom fields `customFields.<key>`; groups (`address.primary` / `address.other` for leads, `address.billing` /
`address.shipping` for organizations, plus value groups such as `leadSource`, `gst`, `organization`, `bank`,
`verification`) are picked whole. Never picked: codes, status, the lead Rating and follow-up block, conversion links,
`isPrimaryContact`, the organization parent link and viewer flags. `related` holds counts only (no ids or labels of rows
the user can't see). `suggestedSurvivorId`: the converted lead, else the record with more related rows, else the older.

**`MergeRequestDto`** `{ module, survivorId, loserId, picks: { <key>: 'survivor'\|'loser' } (a missing key keeps the
survivor's value), phones?: { <slot>: number\|null } (each a number one of the records holds; contact Mobile required),
emails?: { leaveOnLoser?: EntityEmail ids, primaryId? }, renameNameLinks?: boolean (organizations, default true),
versions: { survivor, loser } }`.

**`RecordMergeDto`** `{ id, module, survivorId, loserId, survivor: { id, code, label }, loser: { id, code, label },
status: running\|done\|failed\|undoing\|undone\|undo_failed, mode, phase, estimatedRows, movedRows, counts: {
'<Table>.<column>': n }, related: [{ relation: '<Table>.<column>', label, count }] (the counts labelled, largest first), requestedBy, requestedByName, createdAt, finishedAt, undoneAt, undoneBy, undoneByName, error }`.

**Errors**: `409 MERGE_STALE` (a `versions` value is not the record's `updatedAt`: preview again), `409
RECORD_MERGE_RUNNING` (a running merge or undo touches either record), `409 RECORD_MERGE_UNFINISHED` (a merge or undo
touching either record failed half way: retry or undo it in Merge history first), `409 RECORD_MERGED` (either record already
merged), `400 MERGE_NOT_ALLOWED` (a blocker, `errors[]` lists them: `MERGE_BOTH_CONVERTED`, `MERGE_CONVERTED_LOSER`),
`400 VALIDATION_ERROR` (a pick of a key inside a group, a never-picked or unknown key, a phone no record holds, a
number twice, a blank required slot, an unknown email id), `409 TOO_MANY_EMAILS` (over 20 emails: leave some on the
merged record), `409 DUPLICATE_RECORD` / `DUPLICATE_WARNING` (DAT-01 against third records). Undo: `MERGE_UNDO_STATUS`,
`ALREADY_REVERSED`, `MERGE_UNDO_ORDER`, `MERGE_UNDO_LOSER_CHANGED`, `MERGE_UNDO_NAME_TAKEN`, `MERGE_UNDO_CONVERTED`,
`MERGE_UNDO_SURVIVOR_DELETED`, `MERGE_UNDO_INCOMPLETE`, `RECORD_MERGE_RUNNING`, `RECORD_MERGE_UNFINISHED` (§4). Retry:
`MERGE_UNDO_STATUS`, `MERGE_RETRY_STALE`, `RECORD_MERGE_RUNNING`, `RECORD_MERGE_UNFINISHED`.

**Merged records elsewhere.** `GET /leads/:id`, `/contacts/:id` and `/organizations/:id` of a merged-away record
follow `mergedIntoId` (up to 5 hops) and, when the caller may view the live survivor, answer `404 RECORD_MERGED` with
`merged: { module, id, code, fromCode }` (§1.1); otherwise the plain 404. The status stays 404, so every caller that
skips a deleted record (mass update: "Already deleted") behaves as before. Search, lookups and imports don't follow a
merge (owner decision Q-codes). Audit entries: `MERGE` on the survivor (its field diff plus `_merge: { mergeId, role,
label, code, loser, counts, mode }` and `_duplicatesAcknowledged`), `MERGED_INTO` on the loser, and on undo `REVERT`
(survivor, `revertsId` = the MERGE entry, always written) and `RESTORE` (loser). The audit entry detail of a MERGE
carries `actions.undoMerge: { mergeId, available, reason? }`.

### 2.11 Import history (DAT-04, Jira CRM-261) 🔐

`/admin/imports` 🔐 Data area (Admin › Data › Import history; database-design §4.40, system-design §5 *Import flow*).
Every bulk import of the import wizard has one `ImportRun` (its id is the import id, which every audit entry of the
import carries as `requestId`: Audit log `?requestId=<id>` lists what it wrote). Imports from Admin › Users › Bulk add
(SEC-11b, `entity: 'users'`) are listed too, read-only, and only for admins who also hold the **Users** area. History
starts at deploy. Responses are `Cache-Control: no-store`. "Undo this import" (PR D, as of 2026-12-05; system-design
§5.11) adds `GET /:id/undo`, `POST /:id/undo` and `POST /:id/undo/cancel`.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/admin/imports?entity=&requestedBy=&status=&cursor=&limit=` | `{ items: ImportRunDto[], nextCursor }`, newest first (`limit` 1–50, default 20; `nextCursor` null on the last page). `entity` ∈ the wizard modules or `users`; `requestedBy` a username; `status` ∈ queued, running, completed, cancelled, failed, interrupted. `entity=users` without the Users area: `403`; without it, user imports are left out of every other listing. `400 VALIDATION_ERROR` for an unknown entity / status, `400` "Invalid cursor." |
| GET | `/admin/imports/:id` | `ImportRunDetailsDto`; `404 IMPORT_NOT_FOUND` for an unknown id, or a user import without the Users area |
| GET | `/admin/imports/:id/undo` | `ImportUndoPlanDto` (below): what an undo would do now. `409` refusal (codes below) by the run's state; `403` when the admin lacks module **Delete** (the import created records) or **Edit** on a module whose records it updated ("Your role doesn't allow you to delete Leads. You need it to undo this import."); `409 IMPORT_UNDO_NOTHING` when the import wrote no record. A plan with nothing left to act on answers `200` with `canUndo: false` and `refusal: { code: 'IMPORT_UNDO_NOTHING', message }` |
| POST | `/admin/imports/:id/undo` | Body `{ deleteChanged?: boolean }` (default false; other keys `400 VALIDATION_ERROR`). **202** `{ undoStatus: 'queued' }`: the plan is made again, its items frozen on the run and one job queued (`crm-import-undo`; in the API process without Redis). A `partly_undone` / `undo_failed` undo starts again from a fresh plan (records already done come back `already`); a `queued` / `running` undo silent for 2 minutes is resumed instead (**202** with its status; a queued undo never claimed is not silent while another import's undo is running: it is waiting its turn in the one-at-a-time queue, so `409 IMPORT_UNDO_RUNNING`). Same `409` / `403` as the plan; `409 IMPORT_UNDO_NOTHING` also when only records changed since are left and `deleteChanged` is false ("Nothing to undo unless you also delete the added records changed since the import.") |
| POST | `/admin/imports/:id/undo/cancel` | A queued undo (or one whose runner is gone) ends at once: **200** `{ undoStatus: 'partly_undone' }` (an `IMPORT_UNDO` entry with `cancelled: true` is written). A running one stops before its next 25 items: **200** `{ undoStatus: 'running', cancelRequested: true }` (or the undo's status now when it ended in between); poll `GET /:id` for `partly_undone`. Either way the `IMPORT_UNDO` entry is the canceller's: `changedBy`, actor, IP and session of the Cancel request (never the starter's, nor their "Sign in as" admin), under the undo's request id. `409 IMPORT_UNDO_NOT_RUNNING` when no undo is queued or running |

`ImportRunDto = { id, entity, fileName, mode: 'add' | 'update', onWarn: 'skip' | 'create', matchBy: 'number' | 'email' |
'mobile' | 'name' | null, addUnmatched, mappingId, mappingName, status, total, processed, created, updated, unchanged,
skipped, failed, warnedCreated, message, requestedBy, requestedByName, createdAt, startedAt, finishedAt, undoStatus:
'queued' | 'running' | 'undone' | 'partly_undone' | 'undo_failed' | null, undoProcessed, undoTotal, undoRequestedBy,
undoRequestedAt, undoFinishedAt }` (dates ISO strings or null). Counts are rows of the file the wizard sent (rows its
own checks refused are never sent); `skipped` = possible duplicates (plus unmatched rows in update mode, PR B); a user
import adds each batch's counts, and a batch sent again counts only the users it added. `status`: `interrupted` = the
server stopped mid-import (a queued or running import silent for 5 minutes with no live job; imports are not resumed,
rows written before stay), `message` says why a run failed, was interrupted or was cancelled before it started.

`ImportRunDetailsDto = ImportRunDto & { options: { mode, onWarn, matchBy, addUnmatched }, mapping: { [fieldKey]: header }
| null, headersKey: string | null, details: [{ rowNumber, outcome: 'failed' | 'skipped_duplicate', reasons: string[],
matches? }], undoOptions: { deleteChanged, cancel?, cancelledBy? } | null, undoCounts: { deleted, reverted, partial, kept, already, failed } |
null, undoDetails: [{ item, label, outcome, reason }] }`. `details` lists the first 500 failed and skipped rows in row
order (`reasons`: a failed row's errors, a skipped row's "Possible duplicate of an existing record (Mobile)" and a row a
Block rule refused "Matches an existing record (Mobile)"; `matches`: the rule, field, module and the row's own value,
with `visible: false`, `redacted: true` and no `id`, `code`, `name`, organization or owner, whoever reads them: the
viewer's access to the matched records is not checked, so none is named, D4); user imports list none. The undo fields
are filled by "Undo this import": `undoOptions.deleteChanged` (and `cancel: true` with `cancelledBy` once Cancel was
asked for while it ran; the canceller's IP and session stay on the server for the summary entry), `undoCounts` per item, `undoDetails` the first 500 items in run order (`item`: `u:<auditId>` an update put back,
`c:<recordId>` a created record; `item: 'run'` for why a run stopped; `label` "LD-0012 · Asha Rao" as the audit entry
named it; once full, kept / partial / failed items replace routine ones).

**Undo this import** (PR D; owner decision D12). Data admins, and (CRM-475, as of 2026-12-14) the person who ran the import through `/api/import/runs/:id/undo` (§2.6), within **30 days** of the import finishing (`finishedAt`,
or `createdAt` for a run that never finished: interrupted, cancelled and failed imports can be undone too). What an
import wrote is read back from the audit log (`requestId` = the import id): its module's CREATE entries are the records
to delete, and UPDATE / STATUS_CHANGE / FOLLOW_UP entries on records it did not create (update rows of PR B, a
contact import's primary-contact demotion, a quotation import's opportunity stage move) are the changes to put back,
newest first, before any delete. Each item is **checked again just before it acts**:

- *Put back* (`revertEntry`, the Audit Log's own Undo): only fields that still hold the imported value go back, through
  the module's update, as a `REVERT` of the entry; a field changed since is **never overwritten** (`partial` "Kept
  Status: changed since the import", or `kept` when no field can go back); an entry already undone or a record holding
  its old values again is `already`; a deleted record or one the admin can't edit is `kept`. Warn duplicate rules
  accept (an old value is going back), Block rules still refuse (`failed` with the reason). A FOLLOW_UP is `kept`. A
  contact's **primary-contact demotion** goes back only while every live primary contact of its organization now is a
  record this undo deletes (normally the one the import added; an organization with none loses nobody): a primary set
  since is `kept` "Kept Is Primary Contact: the organization’s primary contact changed since the import", and an added
  primary that is kept keeps it too ("… the new primary contact CON-0042 · Ravi is kept"). Known limit: the demotion is
  put back before the added contact's delete, which is checked again then and can still end `kept`.
- *Delete* (the module's own delete: soft delete, its follow-up activities cancelled, a `DELETE` entry), unless the
  record is already deleted (`already`), was merged into another record or had another merged into it ("Undo the merge
  first"), is a converted lead, can't be deleted by the admin (module Delete at their level for that record), has
  records **linked since** (never deleted, whatever is ticked: "Has 3 contacts and 1 opportunity added since"; links
  in `imports/importUndo.links.ts`), or was **changed since** (an audit entry after its CREATE from another request
  than the import or its undo; email checks, PDFs and the nightly Lead Rating ageing don't count): `kept`, or deleted
  when `deleteChanged` is true.

The run ends `undone` (nothing kept, partial or failed), `partly_undone` (also after Cancel), or `undo_failed` (an
error, or the admin was deactivated / lost the Data area; their module rights are checked again every 25 items). One
`IMPORT_UNDO` entry (`Import:<id>`) sums it up: `{ entity, fileName, outcome, deleted, reverted, partial, kept, already,
failed, deleteChanged, cancelled? }` (after a Cancel, written as the admin who cancelled); the record changes share the undo's request id (kept across re-runs of the same
import's undo). Not undone: dropdown options a product import added to Manufacturer, emails / automations / calendar
invitations already sent, email verification already run. User imports can't be undone.

`ImportUndoPlanDto = { canUndo, refusal?: { code, message }, expiresAt, created: { total, ready, changedSince,
linkedSince, merged, converted, alreadyDeleted, noAccess }, updated: { records, ready, conflicts, already, noAccess },
side: { followUpsCancelled, followUpsKept, otherReverts }, samples: { [category]: [{ id, code, name, reason }] },
notUndone: string[] }`. `created` sorts every created record into one category (in that order of precedence:
alreadyDeleted / merged / converted / noAccess / linkedSince / changedSince / ready); `updated` counts the records of the
import's module it updated, by their newest change not yet undone (a record with fields to put back and fields changed
since counts in both `ready` and `conflicts`; a record deleted since, or a primary-contact demotion that stays, counts
as a conflict); `side.otherReverts` = changes on other modules (an opportunity's stage) that can still be put back (not
already undone, the record still there and editable, a field still holding the imported value), so once only undone
ones are left the plan answers `IMPORT_UNDO_NOTHING`, `followUpsCancelled` / `followUpsKept` = open follow-up activities the import
created, deleted with their record or kept with it. `samples` (≤ 20 per category: `changedSince`, `linkedSince`,
`merged`, `converted`, `alreadyDeleted`, `noAccess`, `conflicts`) only name records the admin may view (a created record
that is no longer in the database is never sampled). Nothing is reserved: the run checks
every item again.

Refusal codes (`409` unless noted): `IMPORT_STILL_RUNNING` (queued / running import), `IMPORT_UNDO_RUNNING` (an undo in
progress, not stale: a claimed undo with a heartbeat in the last 2 minutes, or a queued one never claimed that is under 2
minutes old or waiting while another undo runs), `IMPORT_ALREADY_UNDONE`, `IMPORT_UNDO_EXPIRED` (over 30 days), `IMPORT_UNDO_NOTHING`,
`IMPORT_UNDO_NOT_SUPPORTED` (user imports), `IMPORT_UNDO_NOT_RUNNING` (cancel), `404 IMPORT_NOT_FOUND`, `403` (module
rights, above).

Admin › Audit Log: the detail of an `Import` / `IMPORT` entry carries `actions.undoImport: { importId, available, reason? }`
(from the run's state: unavailable with the refusal's message, or "This import was made before Import history existed"
when a wizard or user import has no run); `null` on a holiday import's `IMPORT` entry (not in Import history, never
undoable) and on every other entry. The new action `IMPORT_UNDO` ("Undid import", NOTICE, DATA, filed
under the import's module) reads "Undid the import of leads.xlsx (partly): 114 deleted, 4 kept".

### 2.12 Export history (DAT-05, Jira CRM-262) 🔐

`/api/admin/exports` (`modules/exports/exportHistory.routes.ts`; `authenticate`, Data admin area, `Cache-Control:
no-store`), as of 2026-12-05. Nothing new is stored: every list export already writes an `EXPORT` audit entry on
`ListExport` (SEC-12), and the history reads those.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/` | `?module=&user=&from=&to=&truncated=true&cursor=&limit=` (≤ 100, default 25; `module` = Audit Log module key, `from` / `to` = business days, both included; `400` when `from` is after `to`) → `{ items: [{ id, at, user, role, impersonatedBy, module, moduleLabel, rows, total, truncated, limitedBy: 'role' \| 'system' \| null, selection: 'ids' \| 'view' \| null, format: 'csv' \| 'xlsx' \| null, fieldSet: string \| null, ipAddress }], nextCursor }`, newest first (keyset on the audit id) |
| GET | `/field-sets` | `?module=` (CrmModuleKey) → `ExportFieldSet[]` `{ id, module, name, fieldKeys, isDefault, createdBy, updatedBy, updatedAt }`, default first, then by name (DAT-05 PR B) |
| GET | `/field-sets/columns` | `?module=` → `{ key, label, group }[]`: every column the module can export (record number, the live form fields in form order, created / modified), `group` = the form tab or `Record` |
| POST | `/field-sets` | `{ module, name (≤ 120), fieldKeys (1–300, each a column of the module), isDefault? }` → 201; audited CONFIG `CREATE` on `ExportFieldSet`. 400 `VALIDATION_ERROR` for a key the form doesn't have; 409 `EXPORT_FIELD_SET_NAME_TAKEN`; 409 `EXPORT_FIELD_SET_LIMIT` (20 per module). `isDefault: true` clears the module's other default (audited) |
| PATCH | `/field-sets/:id` | `{ name?, fieldKeys?, isDefault?, updatedAt }` → the set; keys already saved may stay after their field left the form; 409 `STALE_WRITE` when `updatedAt` is not the stored one |
| DELETE | `/field-sets/:id` | → 204; audited CONFIG `DELETE` |
| POST | `/files/preview` | File Export (CRM-345, `fileExport.service.ts`): `{ modules: ('opportunities' \| 'development-projects')[] (≥ 1), from?, to? (YYYY-MM-DD business days, upload date) }` → `{ files, totalBytes, byModule: [{ module, label, files, bytes }], infected }` (files of live records; infected ones left out) |
| POST | `/files/tickets` | The same plus `password` (12–128, made by the browser) → `201 { ticket, expiresInSeconds: 120, …preview }`: a one-time download ticket for this admin, held in process memory only (the password is never stored or logged); `400` when no file matches |
| GET | `/files/download/:ticket` | The ZIP (`application/zip`, `nandini-crm-files-<YYYYMMDD-HHMM>.zip`), AES-256 password-protected (WinZip AE-2, zip64), streamed: `_index.csv` (every file, infected ones as left out) then `<Module>/<Record>/[<Field>/]<file>`, each decrypted on the fly. `404` unknown / expired / used / another admin's ticket; `409` an export of this admin already running. Audited as EXPORT on `ListExport:files` (`format: 'zip'`, `rows` = files written), so it shows in Export history and counts for the Large export alert |

**Export limit per role (DAT-05 PR A).** `Roles.exportRowLimit` (Admin › Roles, `exportRowLimit` on create / update:
a whole number 1 to 1,000,000, or null for none; audited with the role) caps every list export (`POST /<module>/export`)
of the role's users, the selection included: the export holds the first N rows in the list's order and answers
`truncated: true`. The export answer also carries `limit` (the cap that applied: the role's or the system's 10,000) and
`limitedBy` (`role` \| `system` \| null), and the `EXPORT` audit entry `limitedBy` when cut. Super Admin has no role
limit.

**Server-built export files (DAT-05 PR B).** Every list with a form (all but Documents) also has, under the module's
Export permission:

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/<module>/export/field-sets` | → `{ id, name, isDefault }[]`: the module's export field sets for the Export dialog |
| POST | `/api/<module>/export/file` | The export body (`ListBody` + `ids?`) plus `format: 'csv' \| 'xlsx'` (default csv; in an xlsx, number, amount and percentage columns are numeric cells, CRM-695), `fieldSetId?` (a set of the module; absent = the module's default set) and `allFields?` (every column even with a default set) → the file (`Content-Disposition: attachment; filename="<module>-YYYY-MM-DD.<ext>"`, `Cache-Control: no-store`), with headers `X-Export-Rows` (rows written), `X-Export-Total` (records that matched) and `X-Export-Limited-By` (`role` / `system`, only when cut short). Up to the role's export limit and 100,000 rows (`MAX_FILE_EXPORT_ROWS`); a selection is still at most 10,000 ids. Columns: the field set's keys in order (unknown ones skipped), else every column of `/field-sets/columns`; cells in one fixed format (dates `28-Nov-2026`, instants on the business clock, plain numbers, option labels, user display names, country names, lists joined with `; `). Audited `EXPORT` on `ListExport` like `/export`, with `format` and `fieldSet` |

### 2.13 Recycle bin (DAT-06, Jira CRM-263) 🔐

`/api/admin/recycle-bin` (`modules/recycle-bin/recycleBin.routes.ts`; `authenticate`, Data admin area, `Cache-Control:
no-store`), as of 2026-12-05. Nothing new is stored: the bin reads the soft-deleted rows (`isDeleted = 1`) of the 10
CRM modules with records (leads, opportunities, quotations, organizations, contacts, products, tickets, contracts,
activities, referrals), of development projects and of sub-opportunities (CRM-693). A lead, contact or organization merged away (`mergedIntoId` set) is never
listed: only the merge's undo brings it back.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/` | `?module=` (required, one of the 12 keys) `&search=&deletedBy=&page=&limit=` (≤ 100, default 25; `search` matches the record number, name and second line) → `{ items: [{ id, module, code, name, secondary, owner, deletedAt, deletedBy, purgeAt }], total, page, limit, purgeAfterDays }`, latest delete first. `deletedBy` is the user who deleted it (the row's `updatedBy`); `purgeAt` = `deletedAt` + the keep setting, null while it is Never |
| GET | `/counts` | → `{ [module]: number }`: records in the bin per module |
| POST | `/restore` | `{ module, ids (1–100) }` → `{ restored, failed: [{ id, message, code }] }`. Each record goes through the module's own restore (the Audit Log's Restore: app lock, duplicate re-check, `RESTORE` audit entry), so one refused record (409 `RECORD_MERGED_USE_UNDO`, a duplicate, 404 after a purge) doesn't stop the others |

**Keep setting.** `data.recycleBin` in the settings registry (`GET / PUT /api/admin/settings/data.recycleBin`):
`{ purgeAfterDays: number | null }`, 7 to 3,650 days, default null (Never). While it holds a number, the purge job
deletes records for good that many days after their delete (system-design §8.20), each with a `PURGE` audit entry.

### 2.14 Business hours (ORG-02, Jira CRM-264) 🔐

The hours are the `company.businessHours` company setting (`GET / PUT /api/admin/settings/company.businessHours`,
Company admin area, audited as Configuration), as of 2026-12-05: `{ week: { "1" … "7": [{ start, end }] }, holidaysClosed }`.
Keys are ISO weekdays (1 = Monday); each day has 0 to 3 windows of `HH:mm` wall clocks in the business time zone
(`end` may be `24:00`), in order and not overlapping (400 `VALIDATION_ERROR` with the day and window in the path). An
empty day is closed. Default: Monday to Saturday 09:00 to 19:00, Sunday closed, holidays closed.

`/api/admin/business-hours` (`modules/business-hours/businessHours.routes.ts`; `authenticate`, Company admin area,
`Cache-Control: no-store`):

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/preview` | `{ hours? }` (the setting's shape; absent = the saved hours) → `{ timeZone, now, openNow, closesAt, nextOpening, in4BusinessHours, in2BusinessDays, days: [{ day, weekday, open: [{ start, end }], holiday }] }`: wall clocks (`YYYY-MM-DDTHH:mm`) in the business time zone, `closesAt` only while open, `nextOpening` only while closed (null when nothing opens within a year), `in2BusinessDays` a day, `days` the next 14 days with the holiday that closes a day |

### 2.15 Auto-assignment and the rule run log (AUT-02 + F-05, Jira CRM-265) 🔐

On / off per module and the fallback owner: the `automation.autoAssignment` company setting (`GET / PUT
/api/admin/settings/automation.autoAssignment`, Automation admin area, audited as Configuration), as of 2026-12-05:
`{ leads: { enabled, fallbackOwner } }`, default off. While on, a lead created with **Assigned To blank** (`POST
/api/leads`, import rows, later IndiaMART and web forms) gets its owner from the rules: the first active rule whose
conditions hold (and, with `onlyDuringBusinessHours`, while open) picks one person, takes turns, or picks whoever has
the fewest open leads (status not a closing one), passing over inactive and out-of-office people; then the fallback
owner (when active), then the creator. A rule-picked owner skips the creator's own assignment limits (SEC-07). While
off, a blank Assigned To still answers 400 "Assigned Representative is required." (the form fills in the creator).

**Tickets** (CRM-436): the setting also holds `tickets: { enabled, fallbackOwner }` (off by default; a value saved
before it reads as off). While on, a ticket created with **neither Assigned to nor a Helpdesk Team** (`POST
/api/tickets`, import rows) goes through the ticket rules (fewest open = tickets not Resolved / Closed). A ticket rule
may name a helpdesk team (`teamId`, §2.29): the ticket goes to that team with the person picked, or, with method
`queue`, with nobody yet (it waits in the team's queue; `teamId` required). A `queue` rule whose team is gone or
archived hands on to the next rule (`no_team`). A ticket sent with a team picked by hand stays in that team's queue
and the rules don't run.

`/api/admin/auto-assignment` (`modules/auto-assignment/autoAssign.routes.ts`; `authenticate`, Automation admin area,
`Cache-Control: no-store`):

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/rules` | `?module=leads\|tickets` → `[{ id, module, name, sortOrder, isActive, conditions, onlyDuringBusinessHours, method, assignee, pool: { users, groupIds }, teamId, createdBy, updatedBy, updatedAt }]`, in order. `method` also `queue` and `teamId` for ticket rules only (400 on `method` / `teamId` for leads; 400 on `teamId` when it isn't an active helpdesk team) |
| POST | `/rules` | `{ module, name (≤ 120), isActive?, conditions? (F-02 tree, checked against the fields), onlyDuringBusinessHours?, method: 'user' \| 'roundRobin' \| 'leastOpen', assignee? (user: an active user), pool? ({ users ≤ 200, groupIds ≤ 50 }, at least one) }` → 201; added last; audited CONFIG `CREATE` on `AssignmentRule`. 400 `VALIDATION_ERROR` (path to the condition, `assignee`, `pool`); 409 `ASSIGNMENT_RULE_LIMIT` (100 per module) |
| PATCH | `/rules/:id` | Any of the above plus `updatedAt` → the rule; 409 `STALE_WRITE`; a new pool or method restarts its turns |
| DELETE | `/rules/:id` | → 204; audited CONFIG `DELETE` |
| PUT | `/rules/order` | `{ module, ids }` (exactly the module's rules) → the rules in the new order; 409 `STALE_WRITE` when they differ |
| GET | `/groups` | → the security groups a rule can take turns between: `[{ id, name, isActive, parentId, members }]` (archived ones flagged; members of active sub-groups count at run time) |
| GET | `/teams` | → the helpdesk teams a ticket rule can send to: `[{ id, name }]` (active teams) |
| GET | `/fields` | `?module=` → the condition fields `{ key, label, kind, options? }` (Form Builder fields, record fields, users as options of user fields) |
| POST | `/test` | `{ module, record (id or number, e.g. LD-1004), rule? (a draft, tested alone without the fallback) }` → `{ record: { id, code, name, assignedTo }, decision: { outcome, username, rule, trials, businessOpen, fallback? }, enabled }`. Nothing is written or turned (F-05 "Test on a record") |
| GET | `/runs` | `?module=&ruleId=&outcome=rule\|fallback\|creator&cursor=&limit=` (≤ 100, default 25) → `{ items: [{ id, at, engine, module, entityType, entityId, entityCode, entityName, ruleId, ruleName, outcome, result, trigger, actor, detail: { trials, businessOpen, fallback } }], nextCursor }`, newest first |

`/api/auto-assignment` (any signed-in user):

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/status` | → `{ leads: { enabled }, tickets: { enabled } }`: whether a new record's Assigned To may be left blank |
| GET | `/why/:module/:id` | → the record's latest assignment run (as in `/runs`) or null ("Why was this assigned?"); 404 / 403 like opening the record |

### 2.16 Integrations › All integrations (INT-07, Jira CRM-274 / CRM-275; IndiaMART INT-01, CRM-282) 🔐

Part of `/api/admin/integrations` (`modules/integrations/integration.routes.ts`, served by `connector.service.ts` and
`indiamart.service.ts`;
`authenticate`, Channels and integrations admin area, `Cache-Control: no-store` on reads and tests). Secrets are write-only.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/overview` | → `[{ key, label, category (calendar \| video \| email \| leads \| messaging \| telephony), description, availability (live \| coming_soon \| planned), planItem, managedOn (calendar \| overview \| null), enabled (null when not built), health (ok \| warning \| error \| off \| not_configured \| unavailable), healthText, lastRunAt, lastOkAt, lastErrorAt, lastError, usage: { value, label } \| null, setup? }]` in catalog order. Google / Microsoft from `IntegrationProvider` and the people they sync (usage = people syncing); QuickEmailVerification from `Connector` (usage = calls in the last 30 days) with `setup: { keySource: page \| server \| null, savedKey: { last4, updatedAt, updatedBy } \| null, serverKey, encryptionReady, serverEnabled, paused }` |
| PUT | `/quickemailverification` | `{ enabled?, apiKey? (8–200, sealed) }` → the connector. 503 `INTEGRATIONS_NOT_READY` (no `INTEGRATIONS_ENCRYPTION_KEY`) when a key is sent. Audited CONFIG on `Connector` (`apiKey: added \| replaced`, never the key) |
| DELETE | `/quickemailverification/key` | → the connector; the server's `QUICKEMAILVERIFICATION_API_KEY`, if any, is used again. Audited (`apiKey: removed`) |
| POST | `/quickemailverification/test` | `{ apiKey? }` (a typed key, else the key in use) → `{ ok, code: ok \| invalid_key \| out_of_credits \| rate_limited \| unreachable \| provider_error, message, remainingCredits, testedAt, keySource }`. One credit (checks `test@example.com`). 6 / min per admin (shared with the calendar tests); 409 `CONNECTOR_NOT_CONFIGURED` without a key |
| PUT | `/indiamart` | INT-01. `{ enabled?, apiKey? (20–200, sealed), settings? { pullMinutes 5–60, owner (active user, not a group login) \| null, queryTypes (W \| B \| P \| WA \| BIZ, ≥ 1), productMap: [{ text (2–100), category (active Product Category) }] ≤ 100 } }` → the connector (with `indiamart: { savedKey, encryptionReady, unreadable, settings, autoAssign, lastPull, running, nextPullAt, behind, retrying, givenUp }`). Switching on needs a saved key (409 `CONNECTOR_NOT_CONFIGURED`); the first key save switches it on. 400 on an inactive owner or category. Audited on `Connector` (`apiKey`, `enabled`, each changed setting) |
| DELETE | `/indiamart/key` | → the connector; the key is removed and IndiaMART switched off. Audited |
| POST | `/indiamart/test` | `{ apiKey? }` (typed, else the saved key) → `{ ok, code: ok \| invalid_key \| expired_key \| rate_limited \| bad_request \| provider_error \| unreachable, message, testedAt }`. One call for the last 10 minutes, nothing added; recorded as a `test` run. 409 `INDIAMART_TOO_SOON` inside IndiaMART's 5-minute gap ("Try again in N minutes"), 409 `INDIAMART_BUSY` while a pull runs; 6 / min per admin |
| POST | `/indiamart/pull` | Pull now → 202 + the `ConnectorRun` (it carries on in the background). 409 `CONNECTOR_NOT_CONFIGURED`, `CONNECTOR_OFF`, `INDIAMART_TOO_SOON`, `INDIAMART_BUSY` |
| GET | `/indiamart/runs` | `?before` (ISO `startedAt`, for the next page)`&limit` (≤ 100, default 25) → `[{ id, trigger: schedule \| manual \| test, triggeredBy, status: running \| ok \| failed \| interrupted, windowStart, windowEnd, startedAt, finishedAt, fetched, created, linked, skipped, failed, error }]` newest first |
| GET | `/indiamart/runs/:id/items` | → `[{ id, externalId, receivedAt, kind, senderName, summary, outcome: created \| linked \| skipped \| failed, recordModule, recordId, recordLabel (code + name while the record exists), error, attempts, givenUp, updatedAt }]` the enquiries the run last handled; 404 |
| GET | `/indiamart/items` | `?outcome` → the same rows, newest first (≤ 200): the run log's "could not be added" list |
| POST | `/indiamart/items/:id/retry` | → the item: a failed enquiry the pulls gave up on (5 tries) is retried by the next pull. 409 when it isn't failed. Audited |

### 2.17 Web forms (SAL-05, Jira CRM-287) 🔐 and the public web form page (no sign-in)

**Admin** `/api/admin/web-forms` (`modules/web-forms/webForm.routes.ts`; `authenticate`, Channels and integrations
admin area, `Cache-Control: no-store`). Form writes are audited CONFIG on `WebForm`.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/meta` | → `{ fields: [{ key, label, type, custom }], defaultSuccessMessage }`: the lead fields a form can ask now (Form Builder labels, lead form order, `message` last) |
| GET | `/` | → `[{ id, slug, name, title, intro, fields: [{ key, required }], submitLabel, successMessage, leadSource, owner, consentText, sendThankYou, isActive, createdBy, updatedBy, createdAt, updatedAt, recentSubmissions (30 days), lastSubmittedAt }]` by name |
| POST | `/` | `{ name ≤120, title ≤150, intro?, fields ≤40, submitLabel ≤40, successMessage?, leadSource, owner, consentText?, sendThankYou, isActive }` → 201 the form. 400 on a field no longer available, an inactive Lead Source or owner |
| PUT | `/:id` | the same body → the form; 404 |
| DELETE | `/:id` | the page stops answering at once; submissions stay in the log (`formId` cleared) |
| GET | `/submissions` | `?formId&outcome (created \| linked \| skipped \| failed)&page&pageSize ≤100` → `{ items: [{ id, formId, formName, submittedAt, outcome, recordModule, recordId, recordLabel, error, attempts, name, email, phone, values, utm: { source, medium, campaign, term, content }, pageUrl, referrer, consentText, thankYouSent }], total, page, pageSize }` newest first |
| POST | `/submissions/:id/retry` | adds a failed submission again with its form as it is now → the submission. 409 when it isn't failed or its form was deleted. Audited (`retrySubmission`) |

**Public company branding** `/api/public/company` (`companyBranding.public.routes.ts`, ORG-01; no sign-in, mounted before
the global body parser): `GET /branding` → `{ logoUrl }` (`''` = the built-in logo; `Cache-Control: no-cache`), read by the
sign-in pages, the app header and the public booking / web form pages. `GET /logo` → the image bytes (`404` while none is
uploaded); with the current `?v=` it is cached for a year (`immutable`), otherwise for 60 s; `Cross-Origin-Resource-Policy:
cross-origin` so emails and another web host can show it.

**Public** `/api/public/web-forms` (`webForm.public.routes.ts`): mounted before the global body parser with a 16 KB
JSON limit, `Cache-Control: no-store`, `X-Robots-Tag: noindex`; a malformed slug is the same 404 as a missing or
switched-off form.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/:slug` | → `{ slug, title, intro, submitLabel, consentText, fields: [{ key, label, type, required, placeholder, hint, options }], token }` (`token`: signed load time, sent back with the submission) |
| POST | `/:slug/submit` | `{ token, website (honeypot), values: { <key>: value }, consent?, pageUrl?, referrer?, utm?: { source, medium, campaign, term, content } }` → `{ message }`. 400 `VALIDATION_ERROR` (errors on `['values', key]` or `['consent']`), 400 `FORM_EXPIRED` (token malformed or over 24 h old). A filled honeypot or a send under 3 s after loading gets the usual `{ message }` and nothing is stored. A lead that can't be added (no owner, a refused value on the server side) is kept as `failed` for Retry; the visitor is thanked either way |

### 2.18 Jobs monitor (SYS-02, Jira CRM-288) 🔐

`/api/admin/jobs` (`modules/jobs/jobs.routes.ts`; `authenticate`, Monitoring admin area, `Cache-Control: no-store`).
`:queue` is a queue key of `src/jobs/queues.ts` (`import`, `audit`, `leadRating`, `auditExport`, `auditLedger`,
`reminders`, `mail`, `calendarSync`, `recordEvents`, `massAction`, `recordMerge`, `importUndo`); any other → 404
`QUEUE_NOT_FOUND`. Job data is never returned (it can hold people's details). Changes are audited CONFIG on `JobQueue`
(id = the queue key, `_meta.label` its name). Each Redis call gives up after 5 s.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/overview` | → `{ available, checkedAt, workers: [{ host, pid, startedAt, lastBeatAt, live, queues }], downSince, queues: [{ key, label, description, paused, counts: { waiting, active, delayed, failed, completed }, schedules: [{ name, repeat, nextRunAt }], lastRun: { name, outcome: completed \| failed, at } \| null, error }] }`. `available: false` while Redis is down (no counts). `workers`: every process seen in the last day, live ones first (live = a beat within 90 s). `downSince`: with no live worker, when the last one was seen (`''` when none was). A queue that can't be read has `error` set; the rest still loads |
| GET | `/queues/:queue/jobs` | `?state=failed \| waiting \| active \| delayed \| completed (default failed)&page` → `{ items: [{ id, name, state, addedAt, runAt, startedAt, finishedAt, attempts, maxAttempts, error, stack }], total, page, pageSize: 20 }`. Failed and finished newest first; waiting (prioritized, then the wait list), running and scheduled next first. `stack`: failed jobs only, the last attempt's first 8 lines |
| POST | `/queues/:queue/jobs/:id/retry` | runs a failed job again → `null`. 409 `JOB_NOT_FAILED`. Audited `{ retryJob: { id, name } }` |
| DELETE | `/queues/:queue/jobs/:id` | deletes a job that isn't running → `null`. 409 `JOB_RUNNING`. Audited `{ removeJob: { id, name, state } }` |
| POST | `/queues/:queue/pause` / `/resume` | pauses / resumes the queue for every worker (running jobs finish; waiting ones stay) → the queue as in `/overview`. Audited `{ paused: { from, to } }` when it changed |

404 `JOB_NOT_FOUND` when the job is gone; 503 `JOBS_UNAVAILABLE` on every route but `/overview` while Redis is down.

### 2.19 Currencies and exchange rates (ORG-04, Jira CRM-291)

Settings: the `company.currencies` company setting (`GET / PUT /api/admin/settings/company.currencies`, Company admin
area, audited as Configuration), as of 2026-12-08: `{ quotationCurrencies: string[] (ISO codes of the catalog, not INR,
no repeats), sources: { frankfurter, openErApi }, refreshHours: 6 | 12 | 24, fixedRates: { [code]: number } }` (a fixed
rate follows the Exchange Rate rules above). Default: USD, EUR, GBP, AED; both sources on; 12 hours; no fixed rates.
The catalog of 31 currencies is `modules/currencies/currency.catalog.ts`.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/currencies` | Any signed-in user. → `{ base: 'INR', fetchedAt, currencies: [{ code, name, symbol, rate, rateOrigin: 'fixed' \| 'frankfurter' \| 'openErApi' \| null, rateDate }] }`: INR (rate 1) then the offered currencies in the admin's order, each with the rate a quotation starts with (fixed rate, else the latest fetched; `null` when neither). Fetches the rates first when they are older than `refreshHours` (one fetch at a time; after a failure no new try for 10 minutes); with no rates stored at all it waits at most 8 s for that fetch, then answers with `rate: null` (CRM-375) |
| GET | `/api/admin/currencies` | Company admin area, `no-store`. → `{ base, fetchedAt, lastAttemptAt, nextRefreshAt, sources: [{ key, label, enabled, lastOkAt, lastError, lastErrorAt }], currencies: [{ code, name, symbol, fetchedRate, fetchedSource, rateDate }] }` (every catalog currency but INR) |
| POST | `/api/admin/currencies/refresh` | Fetches now → the overview plus `outcome: { ok, results: [{ source, label, ok, count, error }] }`. 409 "Switch on a rate source first." while both are off |
| POST | `/api/admin/currencies/test` | `{ source }` → `{ source, label, ok, error, ms, rateDate, rates }`; asks one source (on or off), saves nothing |

### 2.20 Reports (RPT-02, Jira CRM-314; standard reports RPT-03, CRM-321) 🔐

The Reports page (`modules/reports`, as of 2026-12-08). Any signed-in user; each call checks the role's **View** on the
report's module (403 otherwise; **Export** for `/export`), and every run goes through the module's list engine, so a
reader only sees records their role lets them view. Modules: every module with a form (`leads` … `development-projects`;
not Documents), and `sub-opportunities` (CRM-476: its fixed fields, checked against **Opportunities** rights).

Definition (`report.definition.ts`): `{ kind: 'table', columns: [column key] (1–50), conditions?, sortBy?: column key,
sortOrder: 'asc' | 'desc', view, chart, chartBy?, chartMeasure? }` or `{ kind: 'summary', groups: [{ fieldKey, bucket?:
'day' | 'week' | 'month' | 'quarter' | 'year' | 'due' }] (0–2), measures: [{ fn: 'sum' | 'avg' | 'min' | 'max', fieldKey
}] (0–6), conditions?, view, chart }`. Column keys are the export column keys (§2.12). A date
group defaults to `month`; dates are business days (IST). `due` sorts a date against today: Overdue, Today, Next 7
days, Later (keys `1-overdue` … `4-later`). Keys no longer on the form are skipped when running.

`conditions` (RPT-05, Jira CRM-398) are the report's **condition groups**: a condition engine tree (system-design §3.9)
`{ match: 'all' | 'any', conditions: [rule | group] }`, nested up to 3 levels with at most 50 rules, a rule being
`{ field, op, values? | value?, value2? }` on one of the module's filter fields (its Filter dialog fields; the same
field may be tested more than once). Operators by field kind: options `in`, `not_in`, `empty`, `not_empty`; text
`contains`, `not_contains`, `equals`, `not_equals`, `empty`, `not_empty`; number and days `equals`, `gt`, `gte`, `lt`,
`lte`, `between` (number also `not_equals`), `empty`, `not_empty`; date the Filter dialog's operators plus
`within_next_days`, `within_last_days`, `older_than_days`, `empty`, `not_empty`; boolean `is`. Null or an empty tree
= every record. When running, a rule that can't be tested (unknown field, missing value, a `changed` operator)
matches no record; saving one is a 400. A definition sent or saved with the older `criteria` (the Filter dialog's
model) is read as one `match: 'all'` group, and every answer carries `conditions` only.

**Views and charts** (RPT-07, Jira CRM-400). `view` is how the report opens: `'table'`, `'chart'` or `'both'` (default
`both` for a summary, `table` for a table report). `chart` is the chart's type: `'bar'` (sideways), `'column'`,
`'stacked'` (columns split by the second grouping), `'line'`, `'area'`, `'pie'`, `'donut'`, `'funnel'` or `'number'`
(one figure); default `bar`. A summary's chart plots its first grouping by its first total (or the record count). A
table report's chart counts its records per value of `chartBy: { fieldKey, bucket? }` (a `groupBy` key of the catalog,
as a summary's grouping), or totals `chartMeasure: { fn, fieldKey }` per value; without `chartBy` it has no chart
(but a `number`). A type the data doesn't fit is drawn as bars, or as the one figure when nothing is grouped:
`stacked` needs two groupings; `stacked`, `pie`, `donut` and `funnel` need a count or a sum; every type but `number`
needs a grouping. The server stores `view` and `chart` and uses them for the PDF, dashboard chart widgets and
scheduled emails; a run returns the same data whatever they are. A summary saved before RPT-07 (no `view`; `chart`
may be `'none'`) is answered as it looked: `none` → `view: 'table'`, else `view: 'both'` with Bar on a date grouping
as `column` and Pie as `donut`.

**Fields from related modules** (RPT-06, Jira CRM-399). A report also reads the records its module's records link to,
one link away. A link is a live form field that holds another record's id: a built-in one (`RECORD_LINK_FIELDS`:
Organization and Contact on most modules, Referred By, a contract's Opportunity) or an admin-created "Record link"
field; not an activity's Related To (its module varies) and not a link to Documents. A linked record's field is
`rel.<link>.<key>`: `link` is the linking field's key and `key` the linked module's own key of that place, so
`rel.organizationName.billingCity` as a column, `rel.organizationName.customFields.region` as a column of an
admin-created field, `rel.organizationName.customerType` as a grouping, `rel.contact.mobile` in a condition. They work
as `columns`, `sortBy`, `groups[].fieldKey` and a rule's `field`; `measures` total only the module's own numbers. A
reader gets a link only with View on the linked module, and reads only the linked records their role lets them view:
any other linked record is as if there were none (a blank cell, the `(Empty)` group, no match). In a condition, a
negation (`not_in`, `not_contains`, `not_equals`, `empty`) also keeps the records that link to nothing. A key of a
link the reader can't follow is treated like a key no longer on the form: skipped as a column or grouping, matching
no record as a condition, and refused by a save.

**Nested related modules** (Jira CRM-406). The links above are followed either way and again from the module they
reach, up to 4 links: to the one record a field points to, or to the many records whose field points here (an
opportunity's Quotations, an organization's Contacts). Besides form fields, a link may be a column with no field: a
quotation's `opportunityId`, a lead's `convertedOrganizationId` / `convertedContactId` / `convertedOpportunityId`, an
organization's `parentOrganizationId`; an activity's Related To is followed back from the modules it can point to. A
path is named by a token, its links joined by `>`: a field followed forwards is its key, a field followed back is
`<module>:<field key>`. So `rel.quotations:opportunityId.subject` is a quotation's Subject on an Opportunities report
and `rel.organizationName>contacts:organizationName.mobile` the Mobile of each contact of the opportunity's
organization; a one-link forward path is the `rel.<link>.<key>` above. Path fields work as `columns`, `sortBy`,
`groups[].fieldKey`, `measures[].fieldKey` (a related record's numbers, `rel.<path>.builtin.grandTotal`), `chartBy`,
`chartMeasure` and a rule's `field`. The paths named by anything but the conditions are *shown*: the report lists one
row per related record of each (a record with three quotations is three rows, one with none is one row with blanks;
two shown many-paths side by side give every combination), and `total`, a summary's counts and its totals count those
rows. A path only the conditions name never multiplies rows: its rule holds when some record along the path passes,
and a negation when none does. A condition on a shown path tests the row's own related record. `rowPaths` (optional,
path tokens, not saved) lists more paths to show: the builder sends it so a table report's chart counts the rows its
table lists, and a chart's mark opens the rows it counted. A reader needs View on every module along a path.

**Totals of child records** (RPT-08, Jira CRM-401). A report also counts or adds up, for each of its records, the
records of other modules that link to it (RPT-06 the other way round): each organization's open opportunities and their
value, the leads with no follow-up planned. Both kinds of definition carry `childTotals` (at most 6, default `[]`):
`{ id, module, link, fn, fieldKey?, conditions?, label? }`. `id` is 1 to 12 lowercase letters or digits, unique in the
report; `module` and `link` name a child module and its field that links here (an entry of the catalog's `children`);
`fn` is `count`, `sum`, `avg`, `min` or `max`; `fieldKey` (needed unless `count`) is one of that child's `measures`
keys; `conditions` is a condition tree over the child module's own filter fields (which child records count; null =
all); `label` (≤ 80) names it, default `Number of Opportunities` / `Sum of Opportunities › Grand Total`. The total is
then `child.<id>`: a table report's column and `sortBy`, a summary's `measures[].fieldKey` (and a table report's
`chartMeasure`), and a number field in the report's `conditions` (`{ field: 'child.t1', op: 'equals', value: '0' }` =
records with none). A count or a sum of no records is 0; an average, lowest or highest of none is empty. Child modules
are those with a live form field linking to the report's module, plus Activities through Related To for the modules it
can point to. A reader gets a child module only with View on it, and only the child records their role lets them view
are counted, so two readers of one shared report may see different figures. A total the reader can't work out (no View
on the child module, its link or number field gone) is treated like a key no longer on the form: skipped as a column
or total, matching no record as a condition, and refused by a save (as is a total whose own conditions can't be
tested).

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/reports/links` | → `{ <module>: [{ hop, label, module, many }] }` (CRM-406): for every module the reader can view, its links to other viewable modules, forwards (`hop` = the field key, `many: false`) then backwards (`hop` = `<module>:<field key>`, `many: true`). The builder's module tree is drawn from it; a path token is hops joined by `>`. |
| GET | `/api/reports/catalog/:module` | `?path=<token>` (repeatable, CRM-406: the related modules whose fields to list besides the module's own; unknown ones are dropped; 400 for a path of more than 4 links). → `{ related: [{ key, parent, label, module, many }], children: [{ module, link, label, measures }], columns: [{ key, label, group, type, link? }], groupBy: [{ key, label, group, type, link? }], measures: [{ key, label, group, type, money }] }`. `related` are the links the reader can follow (RPT-06); their columns and groupings follow the module's own, keyed `rel.<link>.<key>`, labelled `Organization › Billing City`, grouped `Organization › <form tab>`, with `link` = the link's key. `children` are the modules whose records link to this one that the reader can view (RPT-08), one entry per linking field (`label` `Opportunities`, or `Activities (Related To)` when a module links more than once), each with the child's own `measures`. Groups: single-value fields (dropdowns, lookups, checkboxes, dates, text) plus Date Created / Last Modified / Created By; totals: number / amount / percentage fields, and on opportunities and quotations the line item totals `builtin.totalAmount` … `builtin.grandTotal` (quotations in rupees at each quotation's saved rate) |
| POST | `/api/reports/run` | `{ module, definition, page?, limit? (≤ 100), drill? }` (`drill` (RPT-07), table definitions only: `[{ fieldKey, bucket?, value }]` (≤ 2) lists only the records behind one mark of a chart: those whose grouping `fieldKey` has `value`, a summary row's `keys[].value`, `''` for the empty group; 400 when the grouping isn't in the reader's catalog or the definition is a summary. A table report's chart data is a run of the summary `{ groups: [chartBy], measures: [chartMeasure], conditions }`) → table: `{ kind: 'table', columns: [{ key, label, type }], rows: [{ id, cells: [text] }], total, page, limit }` (cells in the export format: `28-Nov-2026`, option labels, user names); summary: `{ kind: 'summary', groups: [{ fieldKey, label, type, bucket? }], measures: [{ key: '<fn>:<fieldKey>', fn, fieldKey, label ('Sum of Grand Total'), money }], rows: [{ keys: [{ value, label }], count, values }], subtotals (two groups: the first group's own totals, same shape; else []), total: { count, values }, truncated }` (at most 1,000 group rows, largest kept; rows ordered dates by time, dropdowns by option order, else largest first; empty value label `(Empty)`). 400 on an unknown group / total, or a table with none of its columns left |
| POST | `/api/reports/export` | `{ module, definition, format: 'csv' \| 'xlsx' \| 'pdf' (default xlsx), name? }` → the file `<name>-<day>.<ext>`: a table report's matching records (role export limit and 100,000 rows; `X-Export-Rows`, `X-Export-Total`, `X-Export-Limited-By`), or a summary's rows (each first-level value's `<value> total` line after its rows when there are two groups) and a Total row. `pdf` (CRM-336): `application/pdf`, a table report's first 2,000 records (`X-Export-Limited-By: system` when the PDF cut it), what the report's `view` shows (RPT-07): its chart in the report's chart type, its table, or both (a table report that opens as its chart only is the chart alone); numbers in the company formats. Audited as EXPORT on `ListExport` with `report` (and `format`) |
| GET | `/api/reports/share-roles` | → `[{ id, name }]` (every role) |
| GET | `/api/reports/standard` | → `[{ id, name, description, module, definition }]`: the standard reports (`report.standard.ts`) on modules the user can view, date windows worked out from today (contract renewals: the next 90 days; activities: the last 30). Run and export them like any definition. "Sign-ins by user" is not listed: the page builds it from `GET /api/admin/audit/users` (Monitoring) |
| GET | `/api/reports/standard/:id` | → one standard report. 404 when unknown or its module isn't viewable |
| GET | `/api/reports` | → `ReportDto[]` by name: the user's own and those shared with their role, on modules they may view. `ReportDto = { id, name, description, module, definition (null when it no longer reads), sharedRoleIds, owner, ownerName, isOwner, createdAt, updatedAt }` |
| GET | `/api/reports/:id` | → `ReportDto`; 404 when the user may not open it |
| POST | `/api/reports` | `{ name (≤ 120), description? (no limit), module, definition, sharedRoleIds? }` → 201 `ReportDto`. 400 `VALIDATION_ERROR` (fields not on the form, unknown roles; a condition that can't run, each with its path `['definition', 'conditions', 'conditions', '<i>', …]`) · 409 `DUPLICATE_RECORD` (the owner has one of that name) |
| PUT | `/api/reports/:id` | `{ name?, description? ('' / null clears), definition?, sharedRoleIds?, updatedAt }` → `ReportDto`. Owner only (404 for anyone else) · 409 `STALE_WRITE` · 409 `DUPLICATE_RECORD` |
| DELETE | `/api/reports/:id` | → `{ id }`. Owner only (404) |

### 2.21 Dashboards (RPT-01, Jira CRM-322; redesigned 2026-12-22; dashlets, 2026-12-23) 🔐

The Dashboard page (`modules/dashboards`) shows **boards** of **widgets**, which people know as **dashlets**. Five
boards are built in, the **tabs** `today`, `sales`, `support`, `team` and `renewals` (`dashboard.tabs.ts`; what they
count is in `modules/dashboards/screens`), and so are the "Standard reports" (`id: 'starter'`); the others are the
**dashboards** people save. Any signed-in user. What is built in is everyone's, and each person can arrange it for
themselves. Personal dashboards are their owner's; role dashboards are shown to the roles they name and made and changed
by admins with the **Users & roles** admin area (who see every role dashboard). Everything is counted with the viewer's
own access.

**Shared fields.** `people` (default everyone the viewer can see): `{ kind: 'everyone' | 'me' | 'team' } | { kind:
'user', username }`; 403 for a person who is neither below the user in Reports to nor picked by a Users & roles admin.
`period`: `{ preset, from?, to? }` with `preset` one of `all`, `today`, `yesterday`, `tomorrow`, `this_week`,
`last_week`, `next_week` (Monday to Sunday), `this_month`, `last_month`, `next_month`, `this_quarter`, `last_quarter`,
`next_quarter`, `this_year` (of the company's financial year), `last_7_days`, `last_30_days`, `last_90_days` (up to
today), `next_7_days`, `next_30_days`, `next_90_days` (from today on) and `custom` (`from` and `to`, `YYYY-MM-DD`, both
for `custom`, real days between 1900 and 2999, else 400). A period that hasn't begun is compared with nothing. `fresh:
true`: somebody pressed Refresh, so the answer is counted again instead of taken from the cache.

**Widget**: `{ id, source, view: 'number' | 'chart' | 'list', title?, size: 'small' | 'medium' | 'wide' | 'large',
under, period?, followsPeriod, periodField?, people?, rows?, options?, locked }`, at most 24 on a board, each with an id
of its own.

- `source` is what it shows: a report, `{ kind: 'saved' | 'standard', reportId }`; records of its own, `{ kind: 'own',
  module, definition }` (a report definition, §2.20, that lives in the widget alone); or a widget of the library that
  draws itself, `{ kind: 'builtin', widgetKey }` (its `view` is not used). A saved widget whose key the library doesn't
  have is left out of the answer; one the viewer may not see is in it with `report` and `builtin` null.
- `title` (≤ 120) is its own name, null = the name of what it shows. `size`: a third, half, two thirds or the whole of
  the row (default `medium`). `under` (default false): it stands under the widget before it, in the same column; the
  first one never does.
- `period` is a time of its own, whatever the page shows; null: with `followsPeriod` (default true) the page's, else
  every date. `periodField` is the date field of its module the period goes by, null = worked out. `people` are people
  of its own, null = the page's. `rows` (1 to 50) is how many rows its list shows, null = as many as it is made for.
- `options` (built-in widgets only, else null): `{ parts: string[] | null (what it shows of all it can, in order),
  measure: string | null (the one figure it goes by), conditions: { <module>: condition groups as in a report },
  columns: { <module>: field keys (≤ 8) } }`: which records count, by module, and the fields added to the rows of its
  list.
- `locked` (default false): a role dashboard's widget that stays on everyone's own arrangement; always false elsewhere.

Library keys: `today-tiles`, `today-queue`, `next-up`, `week-ahead`, `my-goals`, `today-schedule`, `overdue-work`,
`approvals-waiting`, `my-tickets`, `my-renewals`, `needs-attention`, `recently-opened`, `monthly-goals`, `sales-trend`,
`sales-pipeline`, `deals-to-push`, `sales-sources`, `sales-people`, `sales-categories`, `lead-sources`,
`product-categories`, `renewal-tiles`, `contract-renewals`, `renewal-calendar`, `won-and-billed`, `renewal-people`,
`ticket-tiles`, `ticket-queue`, `ticket-load`, `ticket-trend`, `ticket-topics`, `team-tiles`, `team-table`,
`team-leaderboard`, `team-workload`, `system-health`, `signed-in-now`.

`DashboardDto = { id, name, scope: 'personal' | 'role' | 'starter' | 'screen', canEdit, isHome, tab, createdAt,
description, roleIds, owner, ownerName, widgets: [widget + report + builtin], defaultPeriod, canPersonalize,
personalized, layoutAt, updatedAt }`. A tab has `scope: 'screen'` and its key as `id`; `createdAt`, `owner`, `ownerName`
and `updatedAt` are null for what is built in.

- `report`: `{ name, module, kind: 'table' | 'summary', chart }` of a widget that runs a report or records of its own
  (`chart`: the type of its chart, null when there is nothing to plot: a table without `chartBy`); null when it was
  deleted, when the viewer's role doesn't list its module, and for a built-in widget. `builtin`: `{ key, name,
  description, category, module | null, defaultSize }`; null for one the viewer may not use, and for any other widget. A
  widget with neither isn't open to the viewer: it comes without its `options`, and records of its own with an empty
  definition, because conditions can name customers and colleagues. Sent back like that with the rest of the board, it is
  saved as it was.
- `tab`: it stands among the tabs all the time: a built-in one, a dashboard the user made, or one made for their role.
- `defaultPeriod`: the period the page opens it on until the viewer picks another (`today`, `this_week`, `this_month`,
  `last_month`, `this_quarter`, `last_quarter`, `this_year`, `last_7_days`, `last_30_days` or `last_90_days`), null =
  all time.
- `canPersonalize`: the viewer can't change it for everybody, but arrange it for themselves: everything built in, and
  their role's dashboards. `personalized`: `widgets` are that arrangement (with the locked widgets as the default has
  them), not the default; `layoutAt`: when it was saved, null while there is none.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/dashboards` | → `{ screens: [{ key, name, people, period, tv }], boards: [DashboardDto], dashboards: [{ id, name, scope, canEdit, isHome, tab, createdAt }], homeId, canSetGoals }`: `screens`: the tabs the user's role opens, in order (`people` / `period`: what each can be narrowed by; `tv`: it has a wall version); `boards`: the same tabs with their widgets, as the user arranged them or as everybody starts with them (a widget their role doesn't show is in them with `builtin: null`); `dashboards`: the user's own and their role's (every role dashboard for Users & roles admins) by name, the standard reports last; `homeId` = what the page opens on, a tab's key or a dashboard's id (the chosen home while it can still be opened, else the first dashboard of the user's role, else `today`); `canSetGoals`: the user may set somebody's monthly goals |
| POST | `/api/dashboards/screens/:key` | `{ people?, period? (default this month), records?, kinds?, rows?, fresh? }` → the numbers of a tab: `TodayScreenDto`, `SalesScreenDto`, `SupportScreenDto`, `TeamScreenDto` or `RenewalsScreenDto` (`screens/screen.types.ts`, kept word for word in the frontend's `types/dashboardScreens.types.ts`). All say `asOf`, `day` and `empty` (no record to count yet). `records`: `{ <module>: { conditions? (as in a report), within?: { field, period }, columns? (≤ 8 report column keys) } }`: only the records of that module that meet the conditions and whose date `field` falls in `period` count, and the rows of its lists carry the named fields (`cells: [{ key, label, type, text }]`); not read by `team`. A `within` by the very date a list is about takes the place of that list's own days: contracts by `endDate` (then `contracts.windows` is one, `own`, instead of the four), quotations by `validUntil` (the expiring ones). `rows` (1 to 50): as many rows as a list is to show, where the answer holds fewer (8 of each part in `sales` and `renewals`, 10 in `support`). `today` is always the viewer's own: of `period` it takes other days than today (then the queue is what is planned for them, with the tickets due and the contracts that end on them), and `kinds` (`activities`, `followups`, `tickets`, `approvals`, `renewals`) is what its queue holds; `renewals` reads no period. A part the role doesn't list is null. A figure is `{ value, previous }`: `previous` covers as many days of the period before as have begun of this one, null when there is nothing to compare with. Cached 60 s (`today`, `support`) or 120 s per user (§system-design 8.33). 404 (no such tab) · 403 (one the role doesn't open; a person the user may not pick) |
| POST | `/api/dashboards/records` | `{ set, people?, period? (default this month), records? (as for a tab), from?, to?, where?: [{ field, value }] (≤ 3), page? (default 1), limit? (default 25, ≤ 100) }` → `{ asOf, count, amount, money, page, limit, rows: [RecordRowDto] }`: the records a number counts, by the same rule. `set`: `won`, `leads`, `opportunities`, `quotations`, `open-deals`, `quiet-deals`, `expiring-quotes`, `open-tickets`, `late-tickets`, `soon-tickets`, `pressing-tickets` (late or due soon), `unassigned-tickets`, `opened-tickets`, `closed-tickets`, `answered-tickets`, `resolved-tickets`, `activities-done`, `overdue-work`, `ended-contracts`, `ending-contracts`, `unbilled-deals` (sets that show how things stand now don't read the period). `from` / `to`: only these days of the set; `where`: only the records that hold a value of `owner`, `source`, `category`, `stage`, `nature`, `organization`, `priority` or `age` ('' = not set). `count` and `amount` are of the whole set. A row names its record (`module`, `id`), how it stands (`state`, `tone`), whom to call (`contact`; `null` on an activity the viewer sees only because they are invited) and what the viewer may do from it (`actions`). The number in `contact` is the one on the record itself, else the linked contact's when the viewer may open that contact. Not cached. 400 (unknown set, or a field the set doesn't have) · 403 (records the role doesn't list; a person the user may not pick) |
| PUT | `/api/dashboards/home` | `{ dashboardId: a tab's key \| id \| null (the default) }` → `{ homeId }`. 400 for `starter` (the page never opens on it) · 404 for one the user can't open |
| GET | `/api/dashboards/library` | → `{ widgets: [{ key, name, description, category: 'My work' \| 'Sales' \| 'Support' \| 'Team' \| 'Admin', module \| null, defaultSize }] }`: the built-in widgets the user may add (their role lists the widget's modules; `today-tiles`, `today-queue`, `next-up` and `week-ahead` for everyone; approvals only while Approvals are on; the team ones for a role whose View on one of their modules is All or Group; `system-health` for Monitoring admins, `signed-in-now` for Users & roles admins) |
| GET | `/api/dashboards/recent` | `?rows` (1 to 50) → `{ rows: [{ module, recordId, title, subtitle, meta \| null, href, openedAt }] }` (CRM-598, the Recently opened widget): the last 8 records, or as many as `rows` says, the user opened across leads, opportunities, quotations, organizations, contacts, tickets, contracts and products, newest first, each as global search shows a result (§2.4: the admin's title and subtitle, `meta` = stage or status). Only live records the user may still open |
| POST | `/api/dashboards/attention` | `{ people?, rows?, fresh? }` → `{ asOf, day, groups: [{ kind: 'tickets' \| 'overdue' \| 'approvals' \| 'deals', set \| null, count, amount, rows: [RecordRowDto] }] }` (CRM-672): the Needs attention widget. Tickets late or due soon, overdue work, approval requests waiting on the user (always their own) and quiet deals, as the tabs count them. Up to 8 rows a kind (or `rows`, 1 to 50), the most urgent first; `count` counts them all; `set` names the record set that lists them (null for approvals, which have a page of their own); only the kinds the user's role lists. Cached 60 s per user. 403 for a person the user may not pick |
| GET | `/api/dashboards/goals` | → `{ month, metrics: [{ key, label, money }], people: [{ username, name, photoUrl \| null, targets: [number \| null] }] }` (CRM-606): the active people whose goals the user may set (everyone below them in Reports to; every user for an admin with Users & roles), by name, each with their goals of the running month, one per metric. 403 for a user who sets nobody's |
| PUT | `/api/dashboards/goals` | `{ goals: [{ username, metric: 'won' \| 'leads' \| 'activities', target: number \| null }] }` (1 to 3000) → as GET (CRM-606). Sets goals from the running month on; they stand until changed. `target` 0 to 999,999,999,999, a whole number unless `won` (two decimals kept); null or 0 ends the goal. Only goals that differ from the standing one are written. 400 (validation; a person no longer active) · 403 (a person whose goals the user may not set) |
| GET | `/api/dashboards/people` | → `{ seesOthers, team, members: [username], users: [{ username, name }] }`: who the page can be narrowed to. `seesOthers`: the role lists other people's records in some module; `team`: how many people are below the user in Reports to (every level), `members` their usernames, also of those who left (whose records "My team" counts); `users`: those people who are active, or every other active user for a Users & roles admin |
| POST | `/api/dashboards/widget-run` | `{ source (a report, or records of its own), view, people?, period? (default all time), ownPeriod? (default false), followsPeriod? (default true), periodField?, rows? (1 to 50, default 10), fresh? }` → `{ view, result, filters: { people: boolean, period: { field, label, from, to, replaces } \| null }, previous: { from, to, result } \| null }`: the report run as the user (`POST /api/reports/run`'s result; a table's first row for a number, its first `rows` for a list; for a chart, the summary its chart plots), narrowed to the people's records (by Assigned To) and to the period. `people` and `period` are the widget's own when it has some, else the page's. The period goes by `periodField`, else the report's own date grouping, else Created On; it isn't applied to a report that keeps dates of its own (a date condition, a grouping against today) unless `periodField` names a field, or `ownPeriod` says that it is the widget's own (`Widget.period`): then it goes by the date the report keeps, and takes the place of the report's own conditions on that date (`filters.period.replaces`). `filters` says what was applied; `previous` is a number widget's result over the days it is compared with, null for days ahead. Cached 120 s per user (§system-design 8.33). 400 (a custom period without both dates; a definition with no column that is on the form) · 403 (a person who is neither below the user in Reports to nor picked by a Users & roles admin) · 404 (the report was deleted or isn't open to the user; records of a module their role doesn't list) |
| POST | `/api/dashboards/widget-export` | As `widget-run` without `rows` and `fresh`, and `{ format?: 'xlsx' (default) \| 'csv' \| 'pdf', name? (≤ 120, the file's name) }` → the file: every record of the widget's list, or the lines of its summary, for the same people and period. Export headers, limits and audit as `POST /api/reports/export`. 403 (no Export right on the module; a person the user may not pick) · 404 as `widget-run` |
| GET | `/api/dashboards/:id` | → `DashboardDto` (a tab's key and `starter` too). 404 when the user can't open it |
| POST | `/api/dashboards` | `{ name (≤ 120), description? (no limit), scope?: 'personal' (default) \| 'role', roleIds?, widgets?, defaultPeriod? (null = all time) }` → 201 `DashboardDto`. 403 for a role dashboard without Users & roles, or a widget about a person the saver may not pick · 400 when a widget shows something the saver can't open, when its own records or conditions can't run (a field that isn't on the form, a condition without its value; the message names the widget), or when a role doesn't exist |
| PUT | `/api/dashboards/:id` | `{ name?, description? ('' / null clears), roleIds? (role dashboards), widgets?, defaultPeriod? (null clears), updatedAt }` → `DashboardDto`. Scope can't change. Only widgets that are added, or whose source, conditions or people change, are checked as in POST, so one that can't run any more doesn't stand in the way of the others. 404 (can't open; what is built in) · 403 (can open, can't change; a widget's people) · 400 (a widget, a role) · 409 `STALE_WRITE` |
| DELETE | `/api/dashboards/:id` | → `{ id }`; homes pointing at it go back to the default, and everyone's own arrangement of it goes with it. 404 · 403 |
| PUT | `/api/dashboards/:id/layout` | `{ widgets, layoutAt? }` → `DashboardDto` (`personalized: true`): saves the user's own arrangement of a tab, of `starter`, or of a role dashboard they can't change. `layoutAt` is that of the arrangement the page read, null when there was none. A locked widget of the default keeps only the place and width sent (what it shows, and for which time, people and conditions, stays the admin's, and one left out is put back); nothing else can be locked. Widgets are checked as in PUT. 404 (can't open) · 400 (a dashboard the user can change themselves; a widget; more than 24) · 403 (a widget's people) · 409 `STALE_WRITE` (they saved another one since, in another window) |
| DELETE | `/api/dashboards/:id/layout` | → `DashboardDto` (`personalized: false`): "Reset to default", drops that arrangement if there is one. 404 · 400 (a dashboard the user can change themselves) |

### 2.22 Issuing company's quotation PDF template (Jira CRM-355)

Admin › Quotation Settings (SAL-01, CRM-297 / CRM-335) is gone: its Terms library duplicated the Form Builder's
dropdowns, and its Round Off and per-company Validation Period / Terms / Payment Terms defaults were dropped
(`GET /api/quotation-settings` and the `sales.quotationSettings` setting are removed). What stays is which Quotation templates each
company uses (many to many, CRM-359), picked per template in Admin › PDF Templates (`PUT /api/pdf-templates/:id/companies`).

`GET /api/quotations/:id/pdf` without a `templateId` prints with one of the quotation's issuing company's active
templates (company matched by name like the issuer details), the first by name; a company with none (or none active)
prints with the module's first active template by name. No template is a module default (CRM-451): the same rule picks
the PDF a customer email (`attachPdf`) and a workflow Send email attach, and with no active Quotation template the email
draft offers no PDF (`pdf: null`) and the workflow sends without one. `404` when the module has no active template.

### 2.23 Notification centre and browser notifications (COM-02, Jira CRM-338)

Settings: the `notifications.center` setting (`GET / PUT /api/admin/settings/notifications.center`, Channels and
integrations admin area, audited as Configuration): one entry per notification kind, `{ email: boolean, push: boolean,
userChoice: boolean, alsoManager: boolean, alsoRoleIds: number[] }` (at most 20 roles). Missing kinds read as the
default (email off, push on, "People may turn it off" on only for activity reminders, assignments, invitations and
contract renewals, no extra people); unknown kinds are dropped; `email` is forced off for types that send their own
email or none (Development Projects, Security alert, System health, Background jobs stopped). Errors carry the path
`[kind, field]`.

- **Email**: a type with `email` on also sends each bell row as an email (template `notification`, Admin › Email ›
  Templates; merge fields `title`, `details`, `type`, `url`), queued with dedupe key `notify:<bell dedupeKey>`.
- **Browser push**: a type with `push` on also shows the bell row as a browser notification on every device the
  recipient turned on (below). Sent in the API / worker process right after the rows are written; never blocks them.
- **Also notify**: `alsoManager` gives the recipient's manager (`Users.reportsTo`) a copy, `alsoRoleIds` every active
  user of those roles; the copy's body starts "For <names> ·" and has its own dedupe key `cc:<hash>:<user>`. A person
  already a recipient gets nothing extra. Copies follow the copy-holder's own switches.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/admin/notifications` | Channels admins. → `{ types: [{ kind, group, label, description, recipients, email: 'switch' \| 'own' \| 'none', emailNote, emailHref, userChoiceDefault }], roles: [{ id, name }], push: { available, reason: 'no_keys' \| 'keys_unreadable' \| null, source: 'env' \| 'generated' \| null }, mail: { ready } }`: the catalog the Admin › Notifications page draws |
| GET | `/api/me/push` | Any signed-in user. → `{ available, reason, publicKey (VAPID, null while unavailable), devices: [{ id, label, createdAt, lastSentAt }] }`, `Cache-Control: no-store` |
| POST | `/api/me/push/subscriptions` | `{ endpoint (https, ≤ 2000), keys: { p256dh, auth } }` (the browser's `PushSubscription.toJSON()`) → `201` the device. The same endpoint again updates its row (and moves it to the caller). `400` "Browser notifications are not set up on the server yet." |
| DELETE | `/api/me/push/subscriptions` | `{ endpoint }`: this browser turned off; no error when it wasn't on |
| DELETE | `/api/me/push/devices/:id` | Removes one of the caller's devices; `404` "That device is not in your list." |
| POST | `/api/me/push/test` | A test notification to every device of the caller → `{ sent, failed }`. `400` when push isn't set up or the caller has no device |
| | | `POST` / `DELETE` routes answer `403 IMPERSONATION_FORBIDDEN` while an admin is signed in as the user |

### 2.24 Customer emails: templates and Send email (COM-01, Jira CRM-339)

Any signed-in user (`modules/customer-emails/customerEmail.routes.ts` is the source of truth). Writes answer `403
IMPERSONATION_FORBIDDEN` while an admin is signed in as the user.

`EmailTemplateDto`: `{ id, name, module: 'general' | 'leads' | 'opportunities' | 'quotations' | 'contacts' | 'tickets',
folder, subject, body, shared, owner, ownerName, canEdit, createdAt, updatedAt }`.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/email-templates?module=` | The caller's own and the shared templates (≤ 500, by folder then name); with `module`, that module's and the `general` ones |
| GET | `/api/email-templates/merge-fields/:module` | The merge field catalog a template for `module` may use (`general`: Sender, Company, System) |
| GET | `/api/email-templates/:id` | `404` when it is neither the caller's nor shared |
| POST | `/api/email-templates` | `{ name (≤ 120), module, folder? (≤ 80), subject (≤ 200), body (long text, no limit), shared? }` → `201`. `shared: true` needs the Channels admin area (`403`). An unknown merge field → `400` with `errors[].path` `['subject']` / `['body']` |
| PUT | `/api/email-templates/:id` | Same body. Personal: only the owner; shared: Channels admins (`403` otherwise) |
| DELETE | `/api/email-templates/:id` | Same rights |

`/api/record-emails/:module/:recordId` (`module`: leads, opportunities, quotations, contacts, tickets, referrals (CRM-666)): `404` / `403`
like opening the record; `POST /draft` and `/send` also need Edit on the record (CRM-489: `403` "You can only view this
record. …" when the role's Edit doesn't reach it, tickets through their helpdesk team).

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/` | `RecordEmailDto[]` newest first (≤ 200): `{ id, sentBy, sentByName, fromEmail, fromName, to[], cc[], subject, body, attachments: [{ fileName, size }], templateId, createdAt, status: 'queued' \| 'sending' \| 'sent' \| 'failed' \| 'skipped' \| null, retrying }` |
| POST | `/draft` | `{ templateId? }` → `{ to[] (the first address that may be emailed), suggestions: [{ email, name, primary }], subject, body, signature, empty[] (merge fields without a value), pdf: { fileName } \| null (quotations), mail: { ready } }`. The record's (leads, contacts) or its contact's addresses, opted-out ones and ones whose check result is `invalid` left out. A template for another module → `400` |
| POST | `/send` | `{ to[] (1+), cc[], subject (≤ 200), body (no limit), templateId?, attachPdf?, files: [{ fileName, contentType?, data (base64) }] }` → `201 RecordEmailDto`, `message` says sent / queued / retrying. At most 20 addresses, 5 attachments, 10 MB of attachments together (the quotation PDF, rendered with its issuing company's template, counts). An opted-out address of the record → `400`; outgoing email off → `503 MAIL_DISABLED`. Attached files are virus scanned before sending (code review S15): `422 VIRUS_FOUND` / `503 VIRUS_SCANNER_UNAVAILABLE` as for uploads. The body may be up to 15 MB (base64 files), read only with a valid session token (`401` first otherwise, code review S5). 30 sends / 10 min per user |

Setting `email.customerEmails` (`GET / PUT /api/admin/settings/email.customerEmails`, Channels area, audited as
Configuration): `{ sendAsUser: boolean }`, default `false`. On with Gmail: an email goes out from the sender's own
mailbox when their address is on the sender's domain; otherwise from the company sender with the sender's name and
Reply-To their address.

### 2.25 Workflow rules (AUT-01, Jira CRM-341)

`/api/admin/workflows`, Automation admin area (`modules/workflows/workflow.routes.ts` is the source of truth). Nothing
cached. Rule changes are audited as Configuration (`WorkflowRule`). Modules (`module`): leads, contacts, organizations,
opportunities, quotations, contracts, tickets, referrals, activities, products, development-projects (CRM-638; its
conditions can test `status`, not on `schedule` rules), sub-opportunities (CRM-640: `ownerChanged`
and `assign` are refused with `400`; "Test on a record" takes its number `OPP-0042-S1`). `GET /options`
answers `ownerSettable` too.

`WorkflowRuleDto`: `{ id, module, name, description, isActive, sortOrder, trigger, conditions, actions, elseActions,
stopLater, runOnce, dailyCap, logSkipped, createdBy, updatedBy, updatedAt }`. `elseActions` (0–10, CRM-636): run when the conditions
don't hold (`400` under `elseActions` on a `schedule` rule); `stopLater`: when the conditions hold, later rules skip the
change. A `wait` may not be the last action of its list nor follow another `wait` (`400`).
- `trigger`: `{ type: 'created' | 'updated' | 'saved' | 'ownerChanged' | 'converted' | 'deleted' | 'restored' }`,
  `{ type: 'fieldChanged', fields: string[] (1–20) }`, `{ type: 'date', field, days (0–365), direction: 'before' |
  'after', hour (0–23) }` or `{ type: 'schedule', frequency: 'daily' | 'workdays' | 'weekly' | 'monthly', dayOfPeriod
  (weekly 1 Monday … 7; monthly 1–28 or 31 = the last day; else null), hour (0–23) }` (CRM-630). `400` on `trigger.type`
  for `ownerChanged` on a module without an owner (products) and `converted` outside leads; a `deleted` rule takes only
  `notify` and `webhook` actions (`400` on `actions.<i>.type`); a `schedule` rule's conditions must be ones a report
  can filter by (`400` under `conditions`, no "changed" tests).
- `conditions`: an F-02 condition tree (`{ match: 'all' | 'any', conditions }`). Besides the module's fields it can name
  related records' fields (`organization.<key>`, `contact.<key>`, `opportunity.<key>`, the module's merge relations) and
  the change (CRM-631): `run.changedBy` (usernames, `workflow`, `system`), `run.changedByRole` (role names),
  `run.changedByOwner` / `run.businessHours` (`Yes` / `No`), `run.changedThrough` (`form` \| `import` \| `api` \|
  `workflow` \| `background`); `GET /options` lists them in `fields`. A `schedule` rule takes only the module's own
  fields (`400` under `conditions`).
- `actions` (1–10), CRM-632 shapes (older stored actions are read with these defaults):
  - `{ type: 'setField', fieldKey, value, from: 'value' | 'field' | 'today', sourceField (from `field`), days (from
    `today`, −3,650–3,650; date fields only) }`;
  - `{ type: 'updateRelated', relation: 'organization' | 'contact' | 'opportunity' (the module's), fieldKey, value }`
    (a field Mass Update can set on that module);
  - `{ type: 'assign', mode: 'user' | 'roundRobin' | 'relatedOwner', username (user), users[] (roundRobin, 2–50 active
    users), relation (relatedOwner, a relation with an owner) }`;
  - `{ type: 'createActivity', activityType, subject (≤ 300, merge fields), dueInDays (0–365), assignTo: 'owner' |
    'user', username, remarks (long text) }`;
  - `{ type: 'addNote', text (long text, merge fields) }` (modules activities link to, with an owner);
  - `{ type: 'createRecord', targetModule: 'leads' | 'contacts' | 'organizations' | 'opportunities' | 'contracts' |
    'tickets' | 'referrals', fields: [{ fieldKey, value (merge text, read like an import cell), days (date fields:
    today ± days, else null) }] (0–30), copy (default false), products: [{ productId, quantity (1–1,000,000) }] (0–20,
    opportunities only) }` (CRM-635, CRM-645; `400` on a field the target form lacks, one set twice, or a required
    field left out (Assigned To may be left out when the module has an owner; what `copy` fills counts as set); `copy`
    where the rule's module can't be copied into the target (contracts ← opportunities, opportunities ← opportunities
    or contracts); an opportunity without products and without `copy`; a product twice, or one that is deleted,
    Inactive, or has no MRP or Tax Rate (`actions.N.products.M.productId`); no field, no copy and no product);
  - `{ type: 'sendEmail', templateId, customer, owner, manager, users[] (≤ 50), roleIds[] (≤ 20), addresses[] (≤ 20),
    cc[] (≤ 20), fromOwner }` (a shared customer email template of the module or `general`; `customer` only on customer
    email modules; at least one recipient; `fromOwner`: the owner's own Gmail when saved, else the CRM mailbox);
  - `{ type: 'wait', amount (1–8,760 hours or 1–365 days), unit: 'hours' | 'days', recheck (default true) }`
    (CRM-636): the actions after it run then; `recheck`: only while the conditions still choose the same branch;
  - `{ type: 'notify', owner, manager, users[] (≤ 50), roleIds[] (≤ 20), title (≤ 200), message (long text) }`;
  - `{ type: 'webhook', url (https, port 443, a public host), method: 'POST' | 'PUT' | 'PATCH', headers: [{ name,
    value }] (≤ 10, not reserved ones), body (JSON with merge fields, or null = the record), signed, signingId,
    signingKid }` (CRM-635: `signed` adds `X-CRM-Timestamp` / `X-CRM-Signature`; the save keeps a valid `signingId` /
    `signingKid` and makes them when missing; `400` on `signed` without the server's encryption key).
- `runOnce` default `false`; `dailyCap` 1–10,000, default 500; `logSkipped` default `false` (CRM-637: a run whose
  conditions don't hold and that has no "Otherwise" writes a `skipped` run log row with the failed conditions).

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/rules?module=` | The module's rules, in order |
| POST | `/rules` | `{ module, name (≤ 120), description?, isActive?, trigger, conditions?, actions, runOnce?, dailyCap? }` → `201`. Checked against the module: trigger fields, conditions (`errors[].path` under `conditions`), each action (`errors[].path` `['actions', i, …]`: a field Mass Update can't set, a value the field refuses, an inactive user, a missing role, a personal or other-module template, an unknown merge field, a private webhook address). 100 rules per module (`409 WORKFLOW_RULE_LIMIT`) |
| PUT | `/rules/order` | `{ module, ids }`: exactly the module's rules (`409 STALE_WRITE` otherwise) |
| PUT | `/rules/:id` | The whole rule plus `updatedAt` (`409 STALE_WRITE` when it changed since). A new trigger or "once per record" forgets what the rule already ran on |
| PATCH | `/rules/:id/active` | `{ isActive, updatedAt }` |
| DELETE | `/rules/:id` | `204` |
| GET | `/options?module=` | `{ fields: ConditionField[], settableFields: MassFieldDto[], ownerLabel, activityTypes: [{ value, label }] (empty: the module's records can't have activities), emailTemplates: [{ id, name, module }] (shared templates of the module and general), customerEmail (the module can email its customer), notes (Add a note offered), roles: [{ id, name }], relations: [{ key, label, module, hasOwner, settableFields }], createTargets: [{ module, label, fields: [{ key, label, fieldType, isRequired, options }] }], signing (webhooks can be signed) }` |
| GET | `/rules/:id/signing-secret?branch=&action=` | `{ secret }` of the saved rule's signed webhook at that action index of `branch` (`then` default, or `else`) (CRM-635). `404` when it isn't one; `409 SIGNING_KEY_MISSING` when the server no longer has its key |
| POST | `/test` | `{ module, record (id or number), rule (as the editor holds it) }` → `{ record: { id, label }, matched, conditions: [{ path, field, op, matched }], branch: 'then' \| 'else' \| null, actions: [{ type, status, message }] \| null }` (a Wait says how long, and the actions after it are shown too). Nothing is written or sent; "changed" tests are false. Unknown record → `404` |
| GET | `/runs?module=&ruleId=&outcome=&cursor=&limit=` | The run log (`RuleRun`, engine `workflow`; `detail.trigger` created \| updated \| fieldChanged \| ownerChanged \| converted \| deleted \| restored \| `date <day>` \| `schedule <day>`), newest first, keyset `cursor` (≤ 100 a page): `{ items: [{ id, at, module, entityId, ruleId, ruleName, outcome: 'done' \| 'partial' \| 'failed' \| 'capped' \| 'stopped' \| 'skipped', result, detail: { trigger, record, depth, conditions, actions, cap?, branch?, resumed?, waitingUntil?, startedBy? } }], nextCursor }`; `detail.trigger` `manual` = Run workflow, by `startedBy` |
| POST | `/rules/:id/copy` | `201` the new rule (CRM-637): "Copy of …", turned off, last; checked like `POST /rules` (`400` on what no longer exists, `409 WORKFLOW_RULE_LIMIT`); a signed webhook gets a new secret |
| GET | `/templates?module=` | `[{ key, name, description, rule }]`: ready-made rules the module can use (`rule` as `POST /rules` takes it, unsaved) |
| POST | `/run` | `{ module, ruleId, ids (1–10,000, distinct) }` (Run workflow, CRM-637): the active rule now, as its trigger would, not held by its daily cap, every run logged. One id → `{ queued: 0, alreadyQueued: 0, result: { record: { id, label }, matched, conditions, branch, held: 'once' \| null, outcome, actions } }`; more → `{ queued, alreadyQueued, result: null }` (run within seconds by the record events worker; ids already queued for the rule are skipped). `404` rule or record; `409 WORKFLOW_RULE_OFF`, `WORKFLOW_RULE_DELETED_ONLY` (a `deleted` rule), `WORKFLOW_QUEUE_FULL` (over 10,000 waiting for the rule) |
| GET | `/rules/:id/matching` | `{ count (≤ 10,000), more }`: records meeting the rule's conditions now (picked like a scheduled rule's). `409 WORKFLOW_CONDITIONS_NOT_LISTABLE` when they test related records, the change or "changed"; `WORKFLOW_RULE_OFF` / `WORKFLOW_RULE_DELETED_ONLY` as above |
| POST | `/rules/:id/run-existing` | Queues the rule on those records (the first 10,000): `{ queued, alreadyQueued, result: null }`, same `409`s |
| PUT | `/rules/:id/built-in` | A built-in rule (CRM-642): `{ isActive, conditions (the record's own fields), settings: { <key>: option value \| [{ from, to }] \| whole number }, updatedAt }` → the rule. `400` on a setting that is not an option of its dropdown or a number outside its range, `404` for a rule of the admin's own, `409 STALE_WRITE` |
| POST | `/rules/:id/reset` | `{ updatedAt }` → the built-in rule as shipped (on, no conditions, built-in settings) |

**Built-in rules (CRM-642).** `GET /rules` also returns the module's built-in rules (stored on first read, id
`builtin-…`), each with `builtIn: { key, when, does, changeTests, settings: [{ key, kind: option \| optionMap \| number, label, fromLabel?,
toLabel?, min?, max?, value, builtInValue, options, toOptions }], pristine }` (`null` on other rules) and `actions: []`. They run
inside the record's save (the notification rules of CRM-643: in the code that sends them), not from the engine: `PUT /rules/:id`, `DELETE`, `/copy`, `/run`, `/matching` and
`/run-existing` answer `409 WORKFLOW_RULE_BUILT_IN`; `PATCH /rules/:id/active` works; `PUT /rules/order` takes the
admin's own rules only. Their runs are in `/runs` with `detail.trigger` `save` and one action of type `builtIn`.

### 2.26 Scheduled reports (RPT-04, Jira CRM-343) 🔐

`/api/report-schedules`, every signed-in user (`modules/report-schedules/schedule.routes.ts` is the source of truth).
Each person manages their own schedules; admins of the Automation area see and change everyone's. Nothing cached.
Changes are audited as Configuration (`ReportSchedule`). A dashboard is sent as its owner arranged it, "Standard reports"
too: the dashlets that run a report or records of their own, each for the time, people and rows it was given; a built-in
tab (§2.21) can't be sent.

`ReportScheduleDto`: `{ id, name, targetKind: 'report' | 'dashboard', reportSource: 'saved' | 'standard' | null,
targetId, targetName (null: deleted), module (the report's, null for a dashboard), format: 'pdf' | 'xlsx' | 'csv',
frequency: 'daily' | 'workdays' | 'weekly' | 'monthly', dayOfPeriod (weekly 1–7 from Monday; monthly 1–28 or 31 = last
day; else null), hour (0–23, business time zone), timing ("Every Monday at 09:00"), recipients: { users: string[],
roleIds: number[] }, skipEmpty, isActive, nextRunAt, lastRunAt, lastOutcome: 'done' | 'partial' | 'failed' | 'skipped'
| null, lastResult, owner, ownerName, createdAt, updatedAt }`.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/options` | `{ users: [{ username, fullName }] (active users with an email), roles: [{ id, name }], managesAll }` |
| GET | `/` | The caller's schedules (everyone's for an Automation admin), by name |
| GET | `/runs?scheduleId=&outcome=&cursor=&limit=` | The run log (`RuleRun`, engine `schedule`) of the schedules the caller sees, newest first, keyset `cursor` (≤ 100 a page): `{ items: [{ id, at, scheduleId, scheduleName, outcome, result, detail: { trigger, dueAt, target, results: [{ username, status: 'sent' \| 'skipped' \| 'failed', message }], left, problem } }], nextCursor }` |
| POST | `/test` | `{ name, targetKind, reportSource?, targetId, format }` → `{ username, status, message }`: the file made as the caller and emailed to them now. `400` (deleted report, no email address on the user). 10 per 10 minutes per user (`ratelimit:report-schedule-test`, `429`) |
| GET | `/:id` | `404` when the caller can't see it |
| POST | `/` | `{ name (≤ 120), targetKind, reportSource? (reports), targetId, format (a dashboard: pdf), frequency, dayOfPeriod?, hour, recipients: { users (≤ 50), roleIds (≤ 20), at least one }, skipEmpty?, isActive? }` → `201`. `400 VALIDATION_ERROR`: a report or dashboard the owner can't open (`targetId`), inactive users (`recipients.users`), missing roles. 50 per person (`409 SCHEDULE_LIMIT`) |
| PUT | `/:id` | The whole schedule plus `updatedAt` (`409 STALE_WRITE` when it changed since; `409 SCHEDULE_OWNER_INACTIVE` when the owner's account is off). The next send time is worked out again when the timing changes or it is turned on |
| PATCH | `/:id/active` | `{ isActive, updatedAt }` |
| DELETE | `/:id` | `204` (its runs stay in the log) |

### 2.27 Approvals (AUT-03, Jira CRM-419)

On / off: the `automation.approvals` company setting (`{ enabled }`, default off; `GET / PUT
/api/admin/settings/automation.approvals`, Automation admin area). Turning it off cancels the pending requests and
clears every record's Approval Status. Modules: leads, contacts, organizations, opportunities, sub-opportunities,
quotations, contracts, tickets, referrals, development-projects, activities, products (CRM-655).

`/api/admin/approvals`, Automation admin area (`modules/approvals/approval.routes.ts` is the source of truth). Nothing
cached. Process changes are audited (`ApprovalProcess`).

`ApprovalProcessDto`: `{ id, module, name, description, isActive, sortOrder, conditions, steps, reminderHours,
escalateHours, escalateTo, fallbackApprover, whenNobody, exemptAdmins, holds, createdBy, updatedBy, updatedAt }`.
- `conditions`: an F-02 condition tree on the module's condition fields; quotations and opportunities also offer
  `maxLineDiscountPercent`, `totalDiscountPercent`, `lumpSumDiscount` and `grandTotalInr`; opportunities the discount
  policy's Yes / No fields too (`is` `yes` / `no`, CRM-668, CRM-696): `discountPolicyBreach` ("Over the Discount Policy"),
  `discountProductBreach` ("Over a Product's Permissible Discount") and `discountBenefitBreach` ("Over the Combined
  Permissible Limit"). "Changed" operators are refused.
- `steps` (1–5): `{ manager: boolean, users (≤ 20), roleIds (≤ 10), groupIds (≤ 10), mode: 'any' | 'all' }` (CRM-650):
  any mix of the requester's manager, people, roles and groups, at least one (`400` on `steps.<i>.users` otherwise).
  Everyone it names is asked at once; `any` (OR) passes on the first approval, `all` (AND) needs everyone. A step that
  asks only the manager is stored as `any`.
- `whenNobody`: `'admins'` (default) | `'skip'` (CRM-651): what a step that finds nobody and has no fallback approver
  does: ask the Automation admins, or skip it.
- `exemptAdmins` (boolean, default `false`, CRM-699): the process passes over what a full admin who reports to nobody saves.
- `reminderHours`, `escalateHours`: 1–500 business hours or null; `escalateTo`, `fallbackApprover`: an active user or null.
- `holds` (CRM-653): what a record the process applies to can't do until it is approved, from its module's list:
  `pdf`, `email`, `convert`, `closedWon`, `quoteStage` (system design §8.43). Optional on write: left out (or null),
  every hold of the module; others are dropped.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/processes?module=` | The module's processes, in order |
| POST | `/processes` | `{ module, …the process }` → `201`. `400 VALIDATION_ERROR` with a path per problem (unknown field, inactive user, missing role or group, empty step). 50 per module (`409 APPROVAL_PROCESS_LIMIT`) |
| PUT | `/processes/order` | `{ module, ids }` (exactly the module's processes); `409 STALE_WRITE` when they differ |
| PUT | `/processes/:id` | The whole process plus `updatedAt` (`409 STALE_WRITE`) |
| PATCH | `/processes/:id/active` | `{ isActive, updatedAt }`. Turning a process off cancels its pending requests |
| DELETE | `/processes/:id` | `204`; cancels its pending requests |
| GET | `/options?module=` | `{ fields, roles, groups }` for the editor |
| GET | `/requests?module=&status=&processId=&cursor=&limit=` | Every request, newest first: `{ items: ApprovalRequestDto[], nextCursor }` |

`/api/approvals`, any signed-in user. Nothing cached.

`ApprovalRequestDto`: `{ id, module, entityId, recordHref, recordLabel, recordType, processName, status, step, steps:
[{ step, label, mode, state: done | current | upcoming | skipped, tasks: [{ approver, approverName, status, source:
step | fallback | admins | escalation, comment, decidedAt }] }], reasons, discounts, submittedBy, submittedByName, submittedAt, closedAt, closedByName, closeComment,
canDecide, canRecall }`. `discounts` (CRM-736): the reasons that are discounts over the policy, as figures in rupees: `[{ kind:
'product' | 'combined', productName, asked, permissible, overBy, askedPercent, permissiblePercent, parts: { productDiscount,
commission, lumpSumDiscount } | null, reason }]` (`reason` is its sentence in `reasons`; empty for a request that
ended before they were kept). `canRecall`: the requester, or an Automation admin who isn't one of the request's approvers.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/summary` | `{ enabled, waiting }`: approvals are on; requests waiting for the caller's decision |
| GET | `/mine?tab=waiting\|sent\|decided&cursor=&limit=` | `{ items, nextCursor }` |
| GET | `/requests/:id` | The requester, anyone asked, Automation admins, or whoever may open the record (else the record's own 403 / 404) |
| POST | `/requests/:id/approve` | `{ comment? }` → the request. `403` unless asked on the current step; `409 APPROVAL_CLOSED` when it already ended |
| POST | `/requests/:id/reject` | `{ comment }` (required) |
| POST | `/requests/:id/recall` | `{ comment? }`: the requester, or an Automation admin who isn't one of its approvers (`403` otherwise, CRM-736) |
| GET | `/records/:module/:id` | `{ enabled, state: open \| pending \| needed \| rejected \| recalled, request, history (≤ 10), reasons, canSubmit, holds }`; View access to the record. `holds`: what it can't do until approved (empty while open); `reasons`: why it needs approval, as sentences (while `needed`, `rejected` or `recalled`). An opportunity is never `needed`: it reads `open` until it is sent (CRM-684). Never makes a request |
| POST | `/records/:module/:id/submit` | "Send for approval" for the record as it is now, the only way a request is made besides `sendForApproval` below (CRM-678) → the same shape. `409` for an opportunity: only `sendForApproval` sends one (CRM-684). Needs Edit on the record (CRM-489, `403` otherwise); `canSubmit` is false for a user who can't edit it and for every opportunity |

Effects on other endpoints: `PUT / PATCH / DELETE /api/<module>/:id`, `POST /bulk-delete`, `POST
/api/quotations/:id/revise` and a sub-opportunity's Mark as Closed Won answer `409 APPROVAL_PENDING` while the record
has a pending request. Until a record that needs approval has it, and when its process holds the action, `409
APPROVAL_REQUIRED` answers: the record's PDF (`GET /api/<module>/:id/pdf`), its customer email (`POST
/api/record-emails/:module/:id/send`), `POST /api/leads/:id/convert`, an opportunity update to Sales Stage Closed
Won, a sub-opportunity's Mark as Closed Won, and an opportunity update whose new Sales Stage would move a quotation
that isn't approved on to Negotiation, Confirmed or an admin's own Quote Stage (the message names the quotation).

Closing a deal as won (CRM-682): `POST /api/opportunities` and `PUT /api/opportunities/:id` that make a deal Closed Won
over a limit answer `409 APPROVAL_REQUIRED` with `approval: { reasons, discounts }` (as in `ApprovalRequestDto`, CRM-737) and save nothing. The same body with
`sendForApproval: true` saves it at Sales Stage Approval Pending and sends it for approval (the flag does nothing
otherwise). With the workflow rule `opportunity.askApproval` off, or its conditions not met, the deal
closes without it (CRM-683). `salesStage: 'Approval Pending'` typed by a client is a `400` on `salesStage`.

Approval Status (CRM-652): list, export and report rows of the approval modules carry `approvalStatus` (`Needs
Approval` | `Waiting for Approval` | `Approved` | `Rejected` | `Recalled` | `''` none); `criteria` filter and `sortBy`
take the key `approvalStatus`; report columns `record.approvalStatus`, grouping `approvalStatus`.

### 2.28 Discount policy (Jira CRM-696; first built as SAL-03)

The policy is the `sales.discountPolicy` company setting (`GET / PUT /api/admin/settings/sales.discountPolicy`, Sales
setup admin area; default off): `{ enabled, defaultPercent, checkProducts, checkCombined, countCommission, countLumpSum }`.
`defaultPercent` is 0 to 100 with at most 2 decimals, or `null` (not set); the rest are booleans. `400` on
`value.defaultPercent` when it is switched on without a percentage and on `value.checkProducts` when it is on with neither
check. What the checks compare is in system design §8.44. Saving it as on makes an approval process for opportunities when
none tests the policy.

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| GET | `/api/discount-policy` | signed in | The policy as it works now: `enabled` is `false` while approvals are off or no active process asks for it. For the limit and benefit on the opportunity form |
| GET | `/api/admin/discount-policy/status` | Sales setup area | `{ approvalsEnabled, asked }`: approvals are on; an active approval process of the opportunities tests the policy and holds Closed Won |

No save is refused for its discounts. An opportunity over the policy answers `409 APPROVAL_REQUIRED` with
`approval: { reasons, discounts }` when it is changed to Closed Won (`PUT /opportunities/:id`) or when one of its sub-opportunities is
marked as Closed Won (`POST /sub-opportunities/:id/close-won`), until it is approved; `sendForApproval: true` sends it.

### 2.29 Helpdesk teams (SVC-01, Jira CRM-435)

A helpdesk team is a Security Group marked as one; its members are the group's members (`/api/admin/security-groups`).

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| GET | `/api/admin/helpdesk-teams` | Service setup area | `{ teams: [{ id, name, isActive, leadId, leadName, email, emailToTicket, emailAcknowledge, mailConnection, mailbox, members: [{ id, username, name, isActive }], openTickets, unassignedTickets }], groups: [{ id, name }], people: [...] }`: `groups` are the active groups that aren't teams yet, `people` the active users a lead can be. SVC-02: `mailConnection` is the mail provider serving `email`'s domain (`google` / `microsoft`, null = none), `mailbox` where the reading stands while Email to ticket is on: `{ status: idle \| ok \| error, startedAt, lastRunAt, lastSuccessAt, lastError, ticketsOpened, repliesAdded, skipped }` |
| PUT | `/api/admin/helpdesk-teams/:id` | Service setup area | `{ leadId \| null, email \| null, emailToTicket?, emailAcknowledge? }` → the list above. `400` on `emailToTicket` without an `email`; turning it on or changing the address starts reading from that moment (SVC-02). Makes group `id` a team when it isn't one. `400` (archived group, lead not an active person), `404`, `409 DUPLICATE_RECORD` on `email` (another team's address) |
| DELETE | `/api/admin/helpdesk-teams/:id` | Service setup area | The group stops being a team (it stays a Security Group) → the list above. `400 TEAM_QUEUE_NOT_EMPTY` while open tickets wait in its queue; archiving or deleting the group answers the same |
| GET | `/api/helpdesk-teams` | signed in | `{ teams: [{ id, name }], mine: number[] }`: the ticket form's Helpdesk Team options (active teams) and the teams the reader is in or leads |

### 2.30 SLA policies (AUT-04, Jira CRM-437)

Nothing cached. Every change re-matches the open tickets in the background (`reapplySlaPolicies`).

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| GET | `/api/admin/sla-policies` | Service setup area | The policies in order: `[{ id, name, description, isActive, conditions, firstResponseMinutes, resolutionMinutes, pauseStatuses, escalateTo, escalatePriority, sortOrder, createdBy, updatedBy, updatedAt }]` |
| GET | `/api/admin/sla-policies/options` | Service setup area | `{ fields, statuses, priorities }`: condition fields (the ticket's, plus `organizationContractType`), the Ticket Status options that can pause (all but New, Resolved, Closed), the Ticket Priority options |
| POST | `/api/admin/sla-policies` | Service setup area | `{ name, description?, isActive?, conditions?, firstResponseMinutes?, resolutionMinutes?, pauseStatuses?, escalateTo?, escalatePriority? }` (minutes 1–120000, business time) → the policy, 201. `400` (no target, first response longer than resolution, unknown status / priority, inactive person, bad conditions), `409 SLA_POLICY_LIMIT` (50) |
| PUT | `/api/admin/sla-policies/order` | Service setup area | `{ ids }` (every policy once) → the list. `409 STALE_WRITE` |
| PUT | `/api/admin/sla-policies/:id` | Service setup area | The policy plus `updatedAt` → the policy. `404`, `409 STALE_WRITE` |
| PATCH | `/api/admin/sla-policies/:id/active` | Service setup area | `{ isActive, updatedAt }` |
| DELETE | `/api/admin/sla-policies/:id` | Service setup area | 204 |
| GET | `/api/admin/sla-policies/report?days=7\|30\|90\|365` | Service setup area | `{ days, from, total, byPolicy[], byTeam[] }`, rows `{ key, label, tickets, response: { met, breached, open }, resolve: { met, breached, open }, metPercent }`: tickets whose clock started in the period (default 30 days); `metPercent` = met / (met + breached) over both clocks, null when none is decided |

A ticket read (`GET /api/tickets/:id`, the list rows, the create and update answers) carries `sla`: `null` when no
policy covers it, else `{ policyName, paused, state, response, resolve }`, each clock `null` (no target) or
`{ state: running | warning | paused | met | breached, dueAt, doneAt }`; `state` is the worse clock. The Tickets list
has the pill `sla_breached` (open tickets with a missed clock) and the sort key `sla` (the next due time of a running
clock; none last).

### 2.31 Ticket emails (SVC-02 email to ticket, Jira CRM-439)

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| GET | `/api/tickets/:id/emails` | whoever can see the ticket (`assertTicketAccess` view) | The emails of the ticket, oldest first, at most 200: `[{ id, direction: in \| out, kind: opened \| reply \| reopened \| acknowledgement, fromEmail, fromName, to, cc, subject, body, sentAt, attachments: [{ id, fileName, mimeType, sizeBytes, url, skipped }], status }]`. `url` is `/api/files/<id>` of a kept file (null when not kept; `skipped` says why); `status` is a sent acknowledgement's email log status. `404` |

`GET /api/files/:id` serves a ticket email's file (module `tickets`) to whoever can see its ticket. A customer email
sent from a ticket whose team has Email to ticket on (`POST /api/record-emails/tickets/:recordId/send`, COM-01) gets the ticket number in
brackets in its subject and the team's address as Reply-To, so the answer threads back into the ticket.

### 2.32 Pulse (epic CRM-685)

Who is using what in the CRM (system design §8.65). Its settings are the company setting `monitoring.pulse`
(`GET / PUT / DELETE /api/admin/settings/monitoring.pulse`, admin area `pulse`). Every answer is `Cache-Control: no-store`.
An admin signed in as somebody else records nothing but what they print, as themselves. Whose activity a person sees and whether they may export it is set on
their role (`RoleDto.pulse`). `/overview`, `/now`, `/team`, `/usage`, `/exports`, `/neglected`, `/location` and somebody else's `/day` or places are
noted in the audit log, one entry a visit (`VIEW` on `PulseView`), and every ping. Too many requests: 429 (§3).
No route tells of somebody above the caller (CRM-724, system design §8.65: a Super Admin for who isn't one, the caller's own
managers, a full admin of another team for who isn't one): lists, exports and the view log leave them out, and their `/day`,
`/remind`, places and `/ping` answer 403.

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| GET | `/api/pulse/me` | any signed-in user | `{ enabled, recording, sees: everyone \| people \| nobody, canExport, setsGoals, manages, ownDay, locating, locates }`: whether my activity is recorded (auto-on for everyone while Pulse is on, CRM-721; no notice or accept step), whose activity I may see, whether I may export it, whether I set somebody's daily goals and whether I hold the Pulse settings area; `locating`: my location is recorded once I say yes; `locates`: I may see where those people are, and ping them |
| POST | `/api/pulse/beat` | any signed-in user | `{ page, record?: { module, id }, idleSeconds }` → `{ recording }`. What I have open now; the web app sends one a minute and on every change. `recording: false` tells it to stop. Outside business hours (when the setting says so) nothing is written |
| POST | `/api/pulse/print` | any signed-in user | `{ page, record?: { module, id } }` → `{ recording }`. I opened the browser's Print window on that page; false, and nothing written, while Pulse is off. Written to the audit log (`PRINT` on `PagePrint`: `{ module, recordId? }`) at any hour. 400 without a page |
| GET | `/api/pulse/views` | Pulse area | `?viewer=&person=` (usernames) `&cursor=&limit=` (50, at most 100) → `{ items: PulseViewDto[], nextCursor }` (`pulse.views.ts`): who looked at whose activity, exports included, the newest first |
| GET | `/api/pulse/overview` | who sees somebody's activity | The query of `/team`, with `last_30_days` as the default → `PulseOverview` (`pulse.types.ts`): `{ asOf, today, period, since, limits, people: { total, used, onLeave }, activeSeconds, averageSeconds, levels, days: [{ day, workday, activeSeconds, people }], work: [{ kind, count, people }], taken: { export, pdf, print }, teams }`. `work` has kinds created \| changed \| imported \| followUps \| calls \| meetings \| emails, the most first. 400 as `/team` |
| GET | `/api/pulse/now` | who sees somebody's activity | `?team` (a manager: them and the people below them) → `PulseNow` (`pulse.types.ts`): `{ asOf, day, workday, hours, people: PulseNowRow[], inUse, latest, teams }`, who needs attention first. A row has `state` (active \| idle \| offline \| leave), `flags` (missing \| idle \| late \| slipping), what is open, the day's stretches, `due: { total, done, late }`, `goals: { share, goals: [{ key: calls \| meetings \| followUps, target, done }] }` (today's so far; null without any). Records the viewer may not open come without `id` and `name`. No people while Pulse is off |
| GET | `/api/pulse/team` | who sees somebody's activity | `?team` (a manager), `?period=today \| yesterday \| this_week \| last_week \| this_month \| last_month \| last_7_days` (default) `\| last_30_days \| custom` (with `from` and `to`) → `PulseTeamWork` (`pulse.types.ts`): `{ period, previous, columns, people, total, before, byHour, modules, onTimeBelow, teams … }`; `goals` (as in `/now`) on people, `total` and `before` hold the days before today. 400 for days still to come, days nothing is kept of, more than 92 days, and while Pulse is off |
| GET | `/api/pulse/team/export` | who sees somebody's activity and may export it (else 403) | The same query and `?rows=people` (default) `\| days` → an `.xlsx` file. Audited (`EXPORT` on `ListExport:pulse`) |
| GET | `/api/pulse/usage` | who sees somebody's activity | The query of `/team`, with `last_30_days` as the default → `PulseUsage` (`pulse.types.ts`): `{ asOf, today, period, since, limits: { highMinutes, mediumMinutes }, people, modules, teams }`. A person has `level` (high \| medium \| low \| inactive, by `activeSeconds` and the limits; null when it can't be told), `days` used `of` those counted, `activeSeconds` on an average working day, `changes`, `lastSeen`, `onLeave`, `recorded`, `invited`, and the `modules` they opened and the `unused` ones their role opens. `modules` is `[{ module, people, of }]`, the least used first; null while Pulse doesn't record pages. `since` = the first recorded day when the period begins before it. 400 as `/team` |
| GET | `/api/pulse/exports` | who sees somebody's activity | The query of `/usage`, `?kind=export \| pdf \| print`, `?person` (username), `?thingKind=&thingModule=&thingName=` (one thing; the name is that of the report or the PDF template), `?offset` → `PulseExports` (`pulse.types.ts`): `{ asOf, today, period, counts: { export, pdf, print }, people, things, taken, total, next, teams }`, 50 `taken` a page, newest first; `next` = the offset of the next page (null on the last). One of `taken` has `kind`, `module`, `name`, `at`, `person`, `signedInAs`, `rows` (of an exported file) and `record` (without `id` and `name` when the viewer may not open it). `things` are the 15 most common. `counts`, `people` and `things` follow the other filters, not their own. 400 as `/team` |
| GET | `/api/pulse/signed-in-as` | who sees somebody's activity | The query of `/usage`, `?by` and `?as` (usernames: who it was, whose account), `?offset` → `PulseSignedInAsList` (`pulse.types.ts`): `{ asOf, today, period, by, as, times, total, next, teams }`, only the times whose two people the viewer both sees, 20 `times` a page, newest first; `next` = the offset of the next page (null on the last). One of `times` has `by`, `as`, `from`, `to` (null unless they went back to their own account), `active`, `endsBy` (over by then at the latest), `changes`, `taken` and `moments` (the newest 100): `kind` change \| export \| pdf \| print, `action`, `text`, `record` (without `id` and `name` when the viewer may not open it) and `fields: [{ label, before, after }]` (null = empty). `by` and `as` (each with a `count`) follow the other filter, not their own. 400 as `/team` |
| GET | `/api/pulse/neglected` | who sees somebody's activity | `?team` (a manager), `?days=7 \| 14` (default) `\| 30 \| 60 \| 90`, `?kind=leads \| opportunities \| missed \| unplanned`, `?owner` (username), `?offset` → `PulseNeglected` (`pulse.types.ts`): `{ asOf, today, days, counts, owners, records, total, next, teams }`, 50 records a page, untouched longest first; `next` = the offset of the next page (null on the last). A record has `owners`, `stage`, `amount`, `since`, `missed` (the day its last follow-up was due; null = none was planned) and `remindedAt`; one the viewer may not open comes without `id`, `name`, `stage` and `amount`. `counts` (per kind) are of the `owner` asked for, `owners` (with a `count`) of the `kind` asked for. 400 for other days and while Pulse is off |
| GET | `/api/pulse/people/:username/day` | who sees that person's activity; the person themselves when the setting lets staff see their own day | `?date=YYYY-MM-DD` (default today), or `?from=&to=` for at most 92 days → `PulsePersonDay` (`pulse.types.ts`): `{ period, person, now, rows, open, moments, momentsTotal, signedInAs, signedInAsTotal, calls, meetings, followUps, emails, changes, activeSeconds, due, tasks, modules, records, days … }`; a figure is `{ value, usual }`, `usual` null with too few days to compare and for several days, whose figures, goals and `due` are added up. `rows`: a day each, newest first, with its `hours`, `stretches` and counts; `open`: what was open when (one day only); `moments`: of several days the newest 300 of `momentsTotal`; `signedInAs`: the newest 50 times they were signed in as somebody else or somebody else as them, as in `/signed-in-as`; calls, meetings and followUps have a `goal` too (null without one that day). `tasks` only for today, `now` when the last day is today. 400 for `from` without `to`, a day to come or one nothing is kept of (`firstDay`), and while Pulse is off; 403 for somebody else's day; 404 for somebody inactive |
| GET | `/api/pulse/goals` | who sets somebody's daily goals (a manager of theirs, or Users & roles) and sees their activity; else 403 | → `PulseDailyGoals`: `{ metrics: [{ key, label, money: false, max }], people: [{ username, name, photoUrl, targets }] }`, one target per metric as it stands today (null = none). Only follow-ups while Pulse leaves calls and meetings out |
| PUT | `/api/pulse/goals` | the same | `{ goals: [{ username, metric: calls \| meetings \| followUps, target: 0 to 1,000 \| null }] }` (1 to 3000) → as GET. Goals from today on, until changed; null or 0 ends one. Only those that differ are written. 400 (validation; a person no longer active) · 403 (a person whose goals the user may not set) |
| POST | `/api/pulse/people/:username/remind` | who sees that person's activity | `{ record?: { module: activities \| leads \| opportunities \| tickets, id } }` → `{ remindedAt }`: a `pulse_reminder` notification about their work, or one open or neglected record of theirs. Reminded of the same within 2 hours: nothing is sent and the time of the last one comes back. 400 for yourself, or a record that is neither open work of theirs nor neglected (nothing for 7 days); 404 for somebody inactive |
| POST | `/api/pulse/location/check` | any signed-in user | `{ signal: granted \| denied \| prompt \| insecure \| unavailable, inFront }` → `LocationCheck` (`location.types.ts`): `{ on, noticed, wanted, everyMinutes, keepDays }`. What my browser says about giving my location; `wanted: true` = send the place now (it is time, or somebody pinged). The web app asks every 15 s in front, else once a minute |
| POST | `/api/pulse/location/noticed` | any signed-in user | → `{ noticed }`: I read that my location is recorded, and went on |
| POST | `/api/pulse/location/place` | any signed-in user | `{ latitude, longitude, accuracy }` (metres) → `{ recorded }`; false, and nothing stored, before `/noticed`, outside business hours, while it is off and for an admin signed in as somebody else |
| GET | `/api/pulse/location` | who sees somebody's activity and whose role has the location right (else 403) | `?team` (a manager) → `LocationScreen`: `{ asOf, today, on, everyMinutes, openNow, opensAt, teams, people }`. A person has the last `place` (`{ at, latitude, longitude, accuracy, asked }` or null), `noticed`, `signal`, `open`, `inFront` and `pingedAt` (a ping still waiting). No people while locations aren't recorded |
| GET | `/api/pulse/location/people/:username` | who may locate that person | `?date=YYYY-MM-DD` (default today; moved into the days kept) → `LocationDay`: `{ person, day, today, firstDay, places }`. 400 while it is off, 403, 404 for somebody inactive |
| POST | `/api/pulse/location/people/:username/ping` | the same | → `LocationRow`. Asks their open CRM for the place now; the answer shows on the next reading. 400 for yourself, outside business hours and while it is off; 403; 404 |

### 2.33 Customer 360 (epic CRM-716)

The 360 tab of an organization (system design §8.67). Whoever may open the organization may ask: 404 when it is gone, 403
when their role doesn't open it. Each part is of the records the role opens. `/health` is about all customers of the user's
organization list. The shapes are in `customer360.types.ts`, the
same text in backend and frontend. Every answer is `Cache-Control: no-store`.

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| GET | `/api/customer-360/health` | View on organizations (their list); else 403 | `?level=attention \| risk \| watch \| good \| new` (default attention: At risk and Watch) `&why=<kind of reason>&owner=<username>&offset=&limit=` (10, at most 100) → `CustomerHealthDto`: `{ asOf, day, total, counts, atRisk, ending, quiet, months, why, owners, people, rows, found, can: { export } }`. `total`, `counts` and the other numbers are of all customers, or the owner's; `rows` and `found` of what was asked for, who needs us most first. `atRisk` (₹ a year) and each row's `yearly` are null for a role that doesn't open contracts and opportunities, `ending` and `months` without contracts, `tickets` without tickets. A reading is up to 30 seconds old |
| GET | `/api/customer-360/health/export` | Export on organizations; else 403 | The same `level`, `why` and `owner` → an `.xlsx` of all of them, up to the role's export limit, with the `X-Export-*` headers of a list's export |
| GET | `/api/customer-360/:organizationId` | who may open the organization | → `Customer360Dto`: `{ asOf, day, health, since, owner, partial, numbers: { business, contracts, deals, tickets, talk }, pending: { ours, theirs }, contracts, serials, people, years, notBought, can }`. A part is null when the role doesn't open its module; the amounts of contracts are null for a role that doesn't open opportunities; `partial` = it opens only some records of a module. `health` = `{ level: risk \| watch \| good \| new, reasons: [{ kind: ended \| ending \| tickets \| quiet \| main \| quote, serious, text }], was: { level, month } \| null }`, null for an organization that isn't a customer now; `was` = last month's level when it was another. `years` = `{ list: [{ from, business, tickets }], perLakh: { now, before } \| null }`, at most five financial years, this one last; null for a new customer or with nothing to count. `notBought` = `{ nature, customers, products: [{ category, label, customers, offered: { as: quotation \| deal, record } \| null }] }`: what others bought, `nature` null when they are all customers; null without opportunities or when nothing can be said. `ours` has `kind` (renewal \| ticket \| activity \| followup \| project \| testing \| visits \| quote), `late`, `owner`, `remindedAt` and `action` (quote \| plan \| remind \| open: what the viewer may do about it); `theirs` has `kind` (quote \| answers \| ticket), `since`, `contact` and `email` (the record an email about it is sent from; null when the viewer may not write one) |
| GET | `/api/customer-360/:organizationId/timeline` | the same | `?kind=talk \| email \| ticket \| deal \| project` (default: everything) `&offset=&limit=` (12, at most 100) → `Timeline360Dto`: `{ asOf, day, items, total, counts }`, the latest first; `counts` = how many there are of each kind. 400 for another kind or limit |
| POST | `/api/customer-360/:organizationId/remind` | the same | `{ module: opportunities \| quotations \| contracts \| tickets \| activities \| development-projects, id }` → `{ remindedAt }`: a `pulse_reminder` notification to whoever has to do what is pending on that record. Reminded within 2 hours: nothing is sent and the time of the last one comes back. 400 when nothing the viewer could remind of is pending on it any more, or its owner is no longer active |

### 2.34 Employee 360 (epic CRM-744)

One page per employee (system design §8.69). Everybody opens their own; a manager those of the people who report to them, at any
depth; who manages users (admin area `users`) everybody's; nobody that of somebody above them: 403. The shapes are in
`employee360.types.ts`, the same text in backend and frontend. Every answer is `Cache-Control: no-store`; a reading is up to 60
seconds old.

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| GET | `/api/employee-360` | who may open anybody's page; else 403 | `?team=<username of a manager>`: them and the people below them → `EmployeesDto`: `{ asOf, day, rows, teams, month, totals: { away, open, late, won, onTime, customers }, lateKinds, can: { setGoals, export } }`, without the viewer. Each row: `{ person, load: { level: heavy \| normal \| light \| null, open, others, team }, late, reasons, help, room, customers, goals, onTime, onLeave, away: { from, to, due, handed } \| null, goodAt }`, who needs help first. `won`, `customers` and `goodAt` only as far as the viewer's role opens those records |
| GET | `/api/employee-360/export` | the same, with Export on Pulse; else 403 | `?team=` → an `.xlsx` with the `X-Export-*` headers of a list's export. 10 / 10 min per user |
| GET | `/api/employee-360/me` | everybody | → `Employee360Dto` of the viewer; `activity` is always null |
| GET | `/api/employee-360/people/:username` | who may open their page; else 403, 404 for who no longer signs in | → `Employee360Dto`: `{ asOf, day, self, person, load, reasons, work: { counts, rows }, customers, month, goals, won, deals, products, solved, onTime, visits, done, beforeTo, activity, can }`. `work.rows` = the 300 most urgent, each with `open` (false: the viewer may not open the record, so it has no words of its own) and `action` (remind \| quote \| call \| open \| null). A part is null when the viewer's role doesn't open those records, or when the person does no such work. `activity` from Pulse, for who may see it there |
| POST | `/api/employee-360/people/:username/remind` | the same, not oneself (400) | `{ module: leads \| opportunities \| quotations \| contracts \| tickets \| activities \| development-projects, id }` → `{ remindedAt }`: a `pulse_reminder` notification to them about that late thing. Reminded within 2 hours: nothing is sent and the time of the last one comes back. 400 when it isn't late or theirs any more |
| GET | `/api/employee-360/people/:username/away`, `/api/employee-360/me/away` | the same; their own for everybody | `?from=&to=` (both or none; without them their days out of office, or today; 400 for days that are over, begin more than a year ahead or are more than 365) → `WhileAwayDto`: `{ day, days, ownDays, back, onLeave, due, handed, deputies }`. `due`: what falls due then and is still theirs, each with `stays` (shared \| testing \| rights \| null: why it can't be handed over) and `suggested: { username, why, count, label } \| null`. `handed`: what others have of theirs, each with `handOver` (its id), `deputy`, `done` and `back`. `deputies`: whom the viewer may pick, with the `modules` they can edit, how much they have open and when they are away |
| POST | `/api/employee-360/people/:username/hand-over`, `/api/employee-360/me/hand-over` | the same | `{ from, to, items: { module: leads \| opportunities \| contracts \| tickets \| activities \| development-projects, id, to: <username> }[] }`, 1 to 50 → `{ results: { module, id, handed, note }[] }`: each record's Assigned To becomes that person, with the caller's own rights. One that is refused has `handed: false` and says why in `note`; the others go through |
| POST | `/api/employee-360/people/:username/hand-over/undo`, `/api/employee-360/me/hand-over/undo` | the same | `{ ids: number[] }`, 1 to 50 of `handed[].handOver` → `{ returned, notes }`: with their owner again now; `notes` = why others aren't |

## 3. Rate limits

| Key | Limit | Scope | On exceed |
| --- | --- | --- | --- |
| Failed logins | `LOGIN_RATE_LIMIT_MAX` (10) per `LOGIN_RATE_LIMIT_WINDOW_SECONDS` (900 s) | IP | 429 `RATE_LIMITED` + `Retry-After` |
| Account lockout (`Users.lockedUntil`, not a Redis key) | 5 wrong passwords within 15 min → locked 15 min | account | 423 `ACCOUNT_LOCKED` |
| Forgot password (`ratelimit:forgot-password`) | 5 / 15 min (every request); 3 links / hour per account | IP; account (quietly dropped) | 429 `RATE_LIMITED` |
| Record PDF | 30 / 60 s | user | 429 |
| Template preview | 20 / 60 s | user | 429 |
| Change password (`ratelimit:change-password`) | 10 / 15 min (every request) | user | 429 "Too many password attempts. Please wait a few minutes." |
| Sign out sessions (`ratelimit:session-revoke`, both `DELETE /me/sessions` routes) | 30 / 10 min | user | 429 |
| Admin password reset (`ratelimit:admin-password-reset`) | 20 / 10 min (every request) | admin | 429 "Too many password resets. Please wait a few minutes." |
| Bulk add users (`ratelimit:admin-user-import`, `POST /admin/users/import` with `dryRun: false`) | 60 / 10 min (≤ 10 users each, so ≤ 600 users and invite emails) | admin | 429 `RATE_LIMITED` "Too many users added in a short time. Please wait a few minutes, then try the rest." (dry runs aren't counted) |
| Sign in as (`ratelimit:admin-impersonate`, `POST /admin/users/:id/impersonate`) | 10 / 10 min (every request) | admin | 429 "Too many sign-ins as other users. Please wait a few minutes." |
| Pulse (`ratelimit:pulse-beat` / `-read` / `-print` / `-export` / `-goals` / `-remind` / `-locationCheck` / `-place` / `-ping`) | 120 beats / 60 s; 120 reads / 60 s; 30 prints / 60 s; 10 exports / 10 min; 60 saves of goals / 10 min; 60 reminders / 10 min; 120 location checks / 60 s; 30 places / 60 s; 60 pings / 10 min | user | 429 `RATE_LIMITED` + `Retry-After` (in-memory per process whenever Redis can't count; never fails open) |
| Customer health and Employees exports (`ratelimit:customer-health-export`, `ratelimit:employees-export`) | 10 / 10 min each | user | 429 `RATE_LIMITED` + `Retry-After` |
| Handing work over and undoing it (`ratelimit:employee-360-hand-over`) | 60 / 10 min | user | 429 `RATE_LIMITED` + `Retry-After` |
| Customer 360 and Employee 360 reminders (`ratelimit:customer-360-remind`, `ratelimit:employee-360-remind`) | 60 / 10 min each | user | 429 `RATE_LIMITED` + `Retry-After` |
| Scheduled report test (`ratelimit:report-schedule-test`, `POST /report-schedules/test`) | 10 / 10 min | user | 429 |
| Busy times (`ratelimit:activity-busy`, `GET /activities/busy`) | 60 / 60 s | user | 429 `RATE_LIMITED` + `Retry-After` (in-memory per process whenever Redis can't count it; never fails open, since Redis down also means no busy-times cache) |
| Busy times provider calls (`ratelimit:activity-busy-calls`) | 120 Google / Microsoft calls / 60 s | user | no 429: the calendar part of people not yet read is `unavailable` and the CRM part is still returned (in-memory per process whenever Redis can't count it) |
| Public booking page view (`ratelimit:booking-view`, `GET /public/booking/:slug`) | 60 / 60 s | IP | 429 `RATE_LIMITED` + `Retry-After` (in-memory per process whenever Redis can't count; never fails open) |
| Public booking slots (`ratelimit:booking-slots-ip` / `-link`) | 60 / 60 s per IP (every request); 3000 / 60 s per link (live link, valid query only) | IP, link id | 429 + `Retry-After` (same fallback) |
| Public booking (`ratelimit:booking-book-ip` / `-link`, `POST /public/booking/:slug/book`) | 10 / hour per IP (every request); 30 / hour per link (valid, unused slot tokens only) | IP, link id | 429 + `Retry-After` (same fallback) |
| Booking page provider calls (busy-times budgets `booking:<linkId>` for slot pages, `booking-book:<linkId>` for bookings) | 120 Google / Microsoft calls / 60 s each | link | no 429: the owner's calendar part is `unavailable`, so the page answers `503 CALENDAR_UNAVAILABLE` (no times). Slot pages read fixed 14-day blocks, so a link needs only a handful of calls a minute |
| Public web form view (`ratelimit:web-form-view`, `GET /public/web-forms/:slug`) | 60 / 60 s | IP | 429 `RATE_LIMITED` + `Retry-After` (in-memory per process whenever Redis can't count; never fails open) |
| Public web form submit (`ratelimit:web-form-submit-ip` / `ratelimit:web-form-submit:form:<id>`) | 10 / hour per IP (every request); 300 / hour per form (valid, timely tokens only) | IP, form id | 429 + `Retry-After` (same fallback) |
| Calendar webhooks (`ratelimit:calendar-webhooks`, `/webhooks/*`, P2-7) | 600 / 60 s | IP | 429 `RATE_LIMITED` + `Retry-After` (in-memory per process whenever Redis can't count; never fails open) |
| Integration connection test and People "Check now" | 6 / 60 s | admin | 429 `RATE_LIMITED` + `Retry-After` (in-memory per process whenever Redis can't count it: down, or a command failing while it reports ready; this one never fails open) |

**IP** scope means `req.ip`: through the Next.js `/api` proxy or a load balancer it comes from `X-Forwarded-For`,
believed only from the proxies `TRUST_PROXY` names ([system design §9](system-design.md#9-deployment-topology)).

Limited responses carry `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`. All limits except the integration connection test, busy times, the public booking page, the public web forms and the calendar webhooks fail open when Redis is down.

## 4. Error codes

| HTTP | `code` | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Zod failure; `errors[].path` points at the form field |
| 400 | `INVALID_JSON`, `BAD_REQUEST`, `VALUE_TOO_LONG` | Malformed body / oversized value |
| 400 | `WRONG_PASSWORD` | Change password: the current password is wrong (`errors[].path` `currentPassword`) |
| 400 | `WEAK_PASSWORD` | Change password: the new password breaks a password rule (`errors[].path` `newPassword`, message = the rule) |
| 400 | `INVALID_IMAGE`, `IMAGE_TOO_LARGE` | Profile photo: not a PNG / JPEG / WebP image; over 512 KB |
| 400 | `CURRENT_SESSION` | My Profile or Admin › Sessions: signing out the request's own session from the sessions list (use Sign out) |
| 400 | `ASSIGNEE_NOT_ALLOWED` | Assigned To (Contract Manager) outside the caller's assignment rules (Admin › Assignment rules, SEC-07: people in their security groups / the people who report to them); `errors[].path` the field. Themselves, an unchanged assignee and Convert Lead's / a quotation's inherited one (its opportunity's assignee, when the caller may view that opportunity) are always allowed. Also on an activity "This and following events" save that would make the occurrence's own owner the new series' owner. When the rules can't be read the write fails (5xx, retry) instead of passing unchecked |
| 409 | `SESSION_LIMIT` | Sign-in (and a password set from a link) refused: the person already has the most sessions their session rules allow and the rules refuse new sign-ins at the limit (SEC-02) |
| 400 | `INVALID_INVITE` | `/auth/invite/*`: the set-password link is malformed, unknown, expired, used, revoked or the account is deactivated (one message for all) |
| 400 | `INVITE_USED` | `/auth/invite/*`: the set-password link was used, or the user set a password after it was sent (CRM-485); the page offers Sign in only |
| 400 | `USER_INACTIVE` / `NO_EMAIL` | Admin › Users send-invite: the user is deactivated / has no work email |
| 502 / 503 | `INVITE_EMAIL_FAILED` / `MAIL_DISABLED` | Admin › Users send-invite: the email couldn't be sent (the mail server's reason) / outgoing email is off (`MAIL_ENABLED`) |
| 400 | `INVALID_MANAGER` | Admin › Users: "Reports to" is the user, someone below them, missing, inactive or a group login (`errors[].path` `reportsToId`) |
| 200 (per row) | (row `errors`) | Admin › Users › Bulk add (`POST /admin/users/import`): what `POST /` answers with `409 DUPLICATE_RECORD`, `400 VALIDATION_ERROR` / `INVALID_MANAGER` or `403 SUPER_ADMIN_ONLY` / `ADMIN_AREA_NOT_HELD` comes back per row as `errors: [{ field, message }]` (`field` the sheet column, `reportsTo` for the manager, `row` for the row as a whole) with outcome `error` (dry run) or `failed`; the request itself succeeds |
| 400 | `SELF_LOCKOUT` | Admin › Users: an admin removing their own admin role or deactivating themselves; Admin › Roles: turning off the admin panel of your own role, or moving yourself to a role without it |
| 403 | `ADMIN_AREA_NOT_HELD` | Admin › Roles / Users (SEC-10): a non-full admin giving, or managing a role or user that holds, an admin area (or full admin) they don't hold; the message names the missing areas |
| 403 | `SUPER_ADMIN_ONLY` | Admin › Users (and Admin › Sessions sign-outs): someone other than a Super Admin adding, editing, deactivating, activating or sending a set-password link to a Super Admin, or giving / taking the Super Admin role (path `role` when the role is the cause) |
| 400 | `LAST_ADMIN` | Admin › Users: demoting or deactivating the only active admin-role user; Admin › Roles: turning off the admin panel of, or deleting, the last role an active user opens it with |
| 400 | `SYSTEM_ROLE` | Admin › Roles: changing or deleting Super Admin |
| 400 | `ROLE_IN_USE` | Admin › Roles: deleting a role that users hold without `reassignTo` |
| 401 | (none) / `INVALID_CREDENTIALS` | Missing, invalid, expired or revoked session; wrong password |
| 403 | `ACCOUNT_INACTIVE` / (none) | Deactivated user; role or row-level access denied (Admin › Roles: "Your role doesn't allow you to … ", or the record is outside an Own scope) |
| 403 | `IMPERSONATION_FORBIDDEN` | Admin › Users › Sign in as (SEC-11c): "Not available while you’re signed in as someone else." on change password, the My Profile writes (profile, photo, preferences, signing sessions out), booking link writes, the email log list, and signing in as someone again |
| 403 | `CROSS_SITE_REQUEST` | A POST / PUT / PATCH / DELETE carrying the sign-in cookie that didn't come from the CRM's own pages (another website, a sandboxed frame), code review S2; see system-design.md, *Cross-site request guard* |
| 403 | `INVITE_PENDING` | Sign-in with the right password by a user who hasn't set a password from their invite link yet |
| 404 | `NOT_FOUND` | Missing or soft-deleted record; unknown route |
| 423 | `ACCOUNT_LOCKED` | Sign-in while the account is locked after too many wrong passwords (the message says for how many more minutes) |
| 409 | `DUPLICATE_RECORD` | Unique violation (organization name, codes, partner name, a user's username or email …), or a **block** duplicate rule (DAT-01, §2.9): carries `duplicates` (below) with `ackToken: null`; the warn matches found are listed too |
| 409 | `DUPLICATE_WARNING` | A **warn** duplicate rule (DAT-01, §2.9): the save goes ahead when resent with `duplicates.ackToken` in `X-Duplicate-Ack`. Body: `errors[]` one entry per refused field (`path: [field]`), and `duplicates: { ackToken, expiresAt, matches: DuplicateMatch[] (≤ 5 per rule, blocks first), moreCount }`. Lead, contact, organization, referral and product saves answered `CONFLICT` for these before DAT-01 |
| 409 | `RECORD_MERGED_USE_UNDO` | Restore (Admin › Audit Log, later the recycle bin) of a lead, contact or organization that was merged into another record (DAT-02): "This record was merged into {code}. Undo the merge instead." Its related records now sit on the surviving record, so only the merge's own undo brings it back |
| 409 | `RECORD_MERGED` | Record merge (§2.10): either record was already merged into another |
| 404 | `IMPORT_NOT_FOUND` | Import history: unknown import id, or a user import for an admin without the Users area (§2.11) |
| 409 | `IMPORT_STILL_RUNNING` / `IMPORT_UNDO_RUNNING` / `IMPORT_ALREADY_UNDONE` / `IMPORT_UNDO_EXPIRED` / `IMPORT_UNDO_NOTHING` / `IMPORT_UNDO_NOT_SUPPORTED` / `IMPORT_UNDO_NOT_RUNNING` | "Undo this import" (§2.11): the import is still running; an undo is in progress; it was already undone; it finished more than 30 days ago; nothing left to undo; a user import; cancel with no undo running |
| 404 | `RECORD_MERGED` | `GET /leads\|contacts\|organizations/:id` of a record merged into another the caller may view; `merged: { module, id, code, fromCode }` names the survivor (§1.1, §2.10) |
| 409 | `MERGE_STALE` | Record merge: a record changed since the preview (`versions`) |
| 409 | `RECORD_MERGE_RUNNING` | Record merge / undo / retry: a running merge or undo touches one of the records |
| 409 | `RECORD_MERGE_UNFINISHED` | Record merge / undo / retry: a merge or undo touching one of the records failed half way (`failed` / `undo_failed`): "Retry or undo it in Merge history first" |
| 409 | `MERGE_RETRY_STALE` | Merge retry, and a background merge's phases: the kept record was deleted or merged, or the merged record changed, since the merge started (a failed undo: one of the records was merged since). Undo the merge instead |
| 400 | `MERGE_NOT_ALLOWED` | Record merge: a blocker (`errors[]`; two converted leads, or a converted lead as the one merged away) |
| 409 | `TOO_MANY_EMAILS` | Record merge: the merged record would have more than 20 emails |
| 409 | `MERGE_UNDO_STATUS` | Merge undo / retry: the merge is still running, or its status allows neither |
| 409 | `MERGE_UNDO_ORDER` | Merge undo: the survivor was merged into another record since ("Undo merge {code} first") |
| 409 | `MERGE_UNDO_LOSER_CHANGED` | Merge undo: the merged-away record is no longer merged into the survivor |
| 409 | `MERGE_UNDO_NAME_TAKEN` | Merge undo (organizations): another live organization, or the survivor after the ticked fields, holds the merged organization's name; or Organization Name is ticked and another live organization now holds the survivor's old name ("Untick Organization Name or rename it first"; the plan marks that field `blocked` instead) |
| 409 | `MERGE_UNDO_CONVERTED` | Merge undo (leads): the survivor was converted after the merge and rows would move back |
| 409 | `MERGE_UNDO_SURVIVOR_DELETED` | Merge undo: the survivor is deleted ("Restore {code} first") |
| 409 | `MERGE_UNDO_INCOMPLETE` | Merge undo: the manifest row count isn't the merge's `movedRows` |
| 400 | `NOT_SUPPORTED` | Duplicate finder (`POST /duplicates/groups`, §2.9): the rule can't group records (similar names, the unique legal name, no same-module column); the message says why |
| 409 | `WRITE_CONFLICT` | Concurrent write after retries were exhausted |
| 409 | `RELATED_RECORD_CONSTRAINT` | FK violation |
| 409 | `VERSION_CONFLICT` | Stale PDF template version |
| 409 | `CITY_IN_USE` | Deleting a city still used by records |
| 409 | `DUPLICATE_HOLIDAY` | Holidays: that occasion is already a holiday on that date |
| 409 | `INTEGRATION_NOT_CONFIGURED` | Integrations: switching a provider on without complete credentials (Google: a readable key; Microsoft: client id, readable secret, tenant) |
| 409 | `INTEGRATION_NOT_TESTED` | Integrations: switching a provider on without a passing app-level Test connection since its credentials last changed |
| 409 | `DOMAIN_IN_USE` | Integrations: a domain already served by the other calendar provider, or removing a company domain a provider still serves |
| 409 | `CALENDAR_NOT_SYNCED` | Integrations › People: "Check now" for a person without a live calendar row |
| 409 | `INTEGRATION_NOT_AVAILABLE` | Integrations: Zoom before video meetings ship (Phase 3) |
| 409 | `EXTERNAL_EVENT_LOCKED` | Activities: changing the subject, times, all-day, location, attendees or owner of a meeting a customer organized in their calendar (P2-8, as of 2026-11-26) |
| 409 | `MEETING_IMPORT_OFF` | Integrations › People: turning "Import customer meetings" on for a person while the company switch is off (P2-8) |
| 409 | `FOLLOW_UP_ACTIVITY_LOCKED` | Activities: changing the type, times, status, owner or related record of a lead / opportunity follow-up activity, or deleting one (change it on the record) |
| 409 | `VIDEO_PROVIDER_NOT_CONNECTED` | Activities: a new Video meeting choice the (new) owner's company calendar can't make (no live calendar, the other provider, or Zoom for now) (`errors[].path` `videoMeeting`; P3-1). An owner change alone is never refused: the link shows `failed provider_unavailable` instead |
| 409 | `VIDEO_MEETING_LOCKED` | Activities: the owner removing or changing a ready Microsoft Teams link ("Cancel and create a new meeting to remove the Teams link."; P3-1); a new owner may |
| 409 | `NOTHING_TO_RETRY` | Activities: Retry of a video link that hasn't failed, that failed with `provider_unavailable`, or on an activity that isn't live and Planned (P3-1) |
| 400 | `BOOKING_REJECTED` | Public booking: the honeypot field was filled (no detail given) |
| 403 | `BOOKING_LINKS_NOT_ALLOWED` | Booking links: the user's role may not create links (`whoCanCreate`) |
| 409 | `BOOKING_LINKS_OFF` | Booking links: the company switch is off (creating or changing a link; turning one off still works) |
| 409 | `BOOKING_LINK_LIMIT` | Booking links: the owner already has 20 links |
| 409 | `EMAIL_LOGGING_OFF` | Email logging: "Log now" for a person whose email isn't being logged (switch off, no synced calendar, …) |
| 409 | `SLOT_UNAVAILABLE` | Public booking: the time is taken, the token is invalid / expired / for an older version of the link, or the time breaks the link's rules now |
| 409 | `BOOKING_DAY_FULL` | Public booking: that day reached the link's bookings-a-day limit |
| 409 | `NOT_UNDOABLE`, `NOT_RESTORABLE`, `ALREADY_REVERSED` | Audit log: the entry can't be undone / restored, or was already; record merge undo (§2.10): the merge was already undone |
| 409 | `ALERT_STATE_CHANGED` | Security alerts: the alert is resolved already (by someone else), so it can't be acknowledged or resolved again |
| 400 | `MASS_ACTION_NOTHING` | Mass update: no records match the filter |
| 400 | `MASS_ACTION_TOO_MANY` | Mass update: more than 10,000 records match ("N records match. A run can change at most 10,000: narrow the filter.") |
| 400 | `MASS_ACTION_CONFIRM` | Mass update delete: `confirmCount` isn't the number of records that match now (`errors[].path` `confirmCount`) |
| 409 | `MASS_ACTION_RUNNING` | Mass update: another run is queued or running (one at a time across the app) |
| 409 | `MASS_ACTION_FINISHED` | Mass update: cancelling a run that has already ended |
| 404 | `QUEUE_NOT_FOUND`, `JOB_NOT_FOUND` | Jobs monitor (§2.18): no such queue key, or the job was removed / cleared |
| 409 | `JOB_NOT_FAILED`, `JOB_RUNNING` | Jobs monitor: Retry of a job that isn't failed; Remove of a running job |
| 410 | `EXPORT_EXPIRED` | Audit log export older than 24 h |
| 413 | – | Body over its limit |
| 429 | `RATE_LIMITED` | See §3 |
| 503 | `SERVER_BUSY` | Lock timeout / DB couldn't start a transaction (`Retry-After: 2`) |
| 503 | `INTEGRATIONS_NOT_READY` | Integrations: storing a secret or key while `INTEGRATIONS_ENCRYPTION_KEY` is not set |
| 503 | `CALENDAR_UNAVAILABLE` | Public booking: the owner's company calendar can't be read now, so no times are offered and nothing is booked |
| 503 | `IMPORT_QUEUE_UNAVAILABLE` | Large import or cancel without Redis; status poll without Redis for an import with no `ImportRun` |
| 503 | `SESSIONS_UNAVAILABLE` | Signing out one session while Redis is down |
| 503 | `JOBS_UNAVAILABLE` | Jobs monitor job lists and changes while Redis is down |
| 503 | `SERVICE_UNAVAILABLE` | Admin › Users › Sign in as (SEC-11c) while Redis is down, or from a session opened while it was (the admin's own session can't be checked) |
| 503 | `PDF_RENDERER_UNAVAILABLE`, `SHUTTING_DOWN` | Chromium can't start (the message names the likely cause: not installed, `PUPPETEER_EXECUTABLE_PATH` wrong, a missing system library, the sandbox, permissions, a timeout; the server log has the error, the path and the fix, CRM-329); server stopping |
| 422 | `VIRUS_FOUND` | Any upload (`POST /files`, `/pdf-assets`, profile photo, company logo) and files attached to a customer email (`POST /record-emails/…/send`): the virus scanner found a virus; nothing saved, audited, `virus_found` alert (CRM-344) |
| 503 | `VIRUS_SCANNER_UNAVAILABLE` | Any upload while ClamAV can't be reached or errors and `VIRUS_SCAN_WHEN_DOWN=block` |
| 403 | `FILE_INFECTED` | `GET /files/:id`, `/user-photos/:id`, `/pdf-assets/:key`: `npm run files:scan` found a virus in this stored file |
| 500 | `FILE_KEY_UNAVAILABLE` | `GET /files/:id`, `GET /user-photos/:id`, `GET /pdf-assets/:key` and PDF rendering with a template image (CRM-342): the file is encrypted with a key that `FILES_ENCRYPTION_KEY` doesn't hold (or holds wrongly); logged with the file id and key id only |
| 500 | – | Unhandled; message hidden in production |

## 5. Frontend integration

- `frontend-crm/src/services/<entity>.service.ts` builds each client with `createCrudService('/<endpoint>')`, which
  gives `list`, `getAll` / `streamAll` (pages of 100, capped at 10,000 rows: page 1 first for the total, then the
  rest four at a time in parallel; `streamAll` yields each batch as it lands), `getById`, `create`, `update`, `delete`,
  `deleteBulk`. Every write calls `notifyCrmUpdate(endpoint)` for cross-tab cache invalidation.
- React Query hooks in `hooks/queries/` wrap those services; query keys in `queryKeys.ts`.
- DTO types live in `frontend-crm/src/types/*.types.ts`; the backend mappers must return exactly those shapes.
- Admin › Users is not a `createCrudService` module (the list answers `{ data, meta }`); its constants the forms check
  live in `utils/username.ts` and `utils/roleAccess.ts`, contract-tested against `modules/user-admin/username.ts` and
  `roles.ts` (`backend-crm/src/validators/contractSync.test.ts`).
- My Profile is not a CRUD module: `services/profile.service.ts` (profile, photo, sessions, preferences) and
  `auth.service.ts` `changePassword`, hooks in `hooks/queries/useProfile.ts`, types in `types/profile.types.ts`; the
  password rules in `utils/passwordPolicy.ts` and the out-of-office rules in `utils/notificationPreferences.ts` are
  contract-tested against the API's copies.
- Notifications are not a CRUD module: `services/notification.service.ts` (list, unread count, read, read all,
  morning summary preview / test), hooks in `hooks/queries/useNotifications.ts`, `CrmNotification` and the preview
  types in `types/notification.types.ts`. Read / read all broadcast `notifyCrmUpdate('/api/notifications')`.
- Own calendar status is self-contained in `components/integrations/` (as of 2026-11-26, P2-2b):
  `calendarConnections.service.ts` (`getOwn` only), `useCalendarConnections.ts` (`useOwnCalendarSync`, query key
  `calendarConnections`), `calendarConnections.types.ts` (contract-tested against the API constants),
  `CalendarConnectionsCard.tsx` (status only; its props are kept for compatibility and ignored) and
  `CalendarSyncStatusAlert.tsx` (Calendar page notice while the status is error / paused). Admin › Integrations
  writes broadcast `notifyCrmUpdate('/api/admin/integrations')`; QueryProvider also refreshes the `calendarConnections`
  keys on them.

## 6. Adding an endpoint — checklist

1. Zod schema in `<module>.validator.ts` (mirror the frontend schema in `frontend-crm/src/validations`).
2. Service function: use `runInTransaction`; lock existing records with `lockRecords`; check scope with
   `assertRecordAccess`; write `auditService.record(tx, …)` in the same transaction; call
   `cacheService.invalidateEntityCaches` after commit. Cache a read of data that writes invalidate with
   `cacheService.getOrSetGuarded`, not `getOrSet` ([system design §4.2](system-design.md#42-cache-invalidation)).
3. Route: `authenticate` (router-level), `requireAdmin` for admin features, `requirePermission(module, action)` for
   module actions (`registerCrudRoutes(router, controller, module)` adds them to CRUD routes),
   `validateRequest({ params, query, body })`. Register custom paths **before** `registerCrudRoutes` so `/:id` doesn't
   capture them.
4. Frontend service method + React Query hook + `notifyCrmUpdate` on writes.
5. Update the route file's header comment and this document.

## 7. Planned / missing endpoints

| Endpoint | Purpose | Notes |
| --- | --- | --- |
| `GET /opportunities/:id/pdf` etc. | PDFs for more modules (Quotations and Contracts have them) | Follow "Adding a module" in system design §6 |
| Export (`GET /<entity>/export`) | Server-side CSV/XLSX export of a filtered list | Stream; respect row-level scope and the module's Export permission. As of 2026-11-28 every list exports CSV in the browser from the rows it has loaded (no API); this endpoint is only needed for XLSX or lists too large to load |

### Record pickers (CRM-496)

`/api/record-pickers` (any signed-in user): `GET /settings` → `{ showRecent, resultLimit }`, the company setting
`customization.recordPickers` (edited through `/api/admin/settings`, Customization area; `resultLimit` 1–50, default 5;
`showRecent` default on). The rows come from each module's `POST /lookup/recent`, `/lookup` and `/lookup/picked` above.
