# Nandini CRM — Build Plan

> **Status:** living document. Part 1 records what has been built (reconstructed from git history, 115 commits
> from 2026-10-15 to 2026-11-18; the snapshot as of 2026-11-27, Calendar Phase 2 P2-1, P2-2, P2-2b (admin-managed calendar connections), P2-3a, P2-3b (calendar push engine), P2-3c (backfill, send invitations, sync status), P2-4, P2-5 (calendar → CRM pull), P2-6 (busy times), P2-7 (calendar webhooks) and P2-8 (customer meetings from the calendar, replies both ways), Calendar Phase 4 booking links, recurring activities and email logging, Profile Phase 1: My Profile, Profile Phase 2: Admin › Users, Profile Phase 3: notifications & preferences, Profile Phase 4: connected accounts and Profile Phase 5 PR5a + PR5b: company formats, which completes Phase 17; Calendar Phase 3 P3-1: Google Meet and Microsoft Teams links; as of 2026-11-27 booking links' default video meeting and the follow-ups below; as of 2026-12-01 Phase 19, the admin panel plan; as of 2026-12-04 DAT-01 duplicate rules done; as of 2026-12-26 Phase 36, Customer 360, begun). Part 2
> is the roadmap. Tick
> items off and add new ones as work lands.
> Related: [System design](system-design.md) · [Database design](database-design.md) · [API plan](api-plan.md)

---

## Part 1 — What has been built

| Phase | Dates | Delivered |
| --- | --- | --- |
| **0. Frontend prototype** | Oct 15 – Oct 28 | Next.js app, MUI theme, forms and Zod schemas for organizations, leads, contacts; address components and RHF wrappers; tickets module (forms, drawers, list views) — all on mock data |
| **1. Backend foundation** | Oct 29 – Oct 31 | Express 5 + Prisma 7 on SQL Server; `Users` baseline; JWT cookie auth with Redis sessions; API client and AuthContext; CRUD for every core entity; soft delete; audit log; lookups; global search; Redis cache; rate limiting; BullMQ import/audit queues; organization name uniqueness; partner companies as full records |
| **2. Admin customisation** | Nov 2 – Nov 5 | Form customisation (fields, tabs, sections, required/visible) and dropdown management; custom fields in `customDataJson`; server-side enforcement; organization duplicate checks; lead GST |
| **3. PDF generation** | Nov 6 – Nov 12 | PDF templates and assets, Puppeteer renderer with semaphore + Redis cache; then the drag-and-drop block builder (`documentJson`), saved library items; scoped list indexes; assignee clean-up |
| **4. Numbering, filters, data quality** | Nov 13 – Nov 15 | Document series (company prefix, financial year, per-module rules, gap-free counters); table filters (recent/saved); trade name, shared registration type, field locking policy |
| **5. Masters & naming** | Nov 16 – Nov 18 | City master (seeded from ISO data, admin-managed, city ids on addresses with name write-through); uppercase organization/trade names; dropdown labels = stored values; UI-name alignment script; master view and table polish |
| **17. User profile** | Nov 26 | My Profile (profile, photo, password, signed-in sessions, notifications and preferences, connected calendars); Admin › Users (add / edit / deactivate, emailed invite and password reset links, Invited / Active status); Admin › Company formats (company-wide date, time and number display formats on every screen, PDFs, the morning email, bell texts and the audit log; legacy styles until the first save) |

### Current capability snapshot

| Area | State |
| --- | --- |
| Leads, Opportunities, Quotations, Organizations, Contacts | ✅ CRUD, list filters, row-level access, audit, import (quotations too since 2026-11-28: one row = one quotation for an opportunity, with one line item or the opportunity's), CSV export of every list (2026-11-28), lead conversion; one line items model on opportunities and quotations (Product, Quantity, Rate from the catalog MRP, Gross Amount, Discount as a Percentage or an Amount, GST from the product's Tax Rate, Taxable Amount, Description, Note; drag to reorder; currency on quotations only) in the forms, view pages, drawers, scorecards and PDFs (Jira CRM-111, 2026-11-27); Summary Breakdown: Total Taxable Amount, Lump Sum Discount, Actual (Before Tax), GST per rate as IGST or CGST + SGST by the Company State (Admin › Company Details), Round Off checkbox, Grand Total, to the paisa, with a one-time recalculation of saved records; line item columns left-aligned (Jira CRM-111, 2026-11-27); GST rows combined over every rate into one IGST row, or one CGST and one SGST row, without percentages (Jira CRM-184, 2026-11-30) |
| Tickets, Products | ✅ CRUD, import, CSV export (since 2026-11-28); Partner Companies module removed 2026-12-08 (CRM-304, migration `20270208090000_remove_partner_companies`); product Status (Active / Inactive, Admin only, reason dialog, Inactive Since (date + time) on the view page and drawer, Status pills; inactive products are not offered on new line items) (2026-11-27) |
| Contracts | ✅ CRUD, list filters, status cards, row-level access, audit, import and CSV export (2026-11-28) |
| Referrals | ✅ CRUD, Active / Inactive status, audit, drawer layout, Form Builder, import and CSV export (2026-11-28); Referred By on leads, opportunities and Convert Lead is picked from the active referrals (2026-11-25); free-text Company Name instead of the Organization picker, one form section, and Create Referral Contact inside the Referral Search picker, whose filters are Name, Any Number and Any Email (2026-11-26) |
| Activities & calendar | ✅ data model, API, Form Builder fields; Activities list, form, quick create, drawer, record Activities tabs and the Calendar page (FullCalendar v7, business timezone, drag to reschedule); reminders, assignment / invitation and contract renewal notifications in the navbar bell; 9 AM morning summary email (off until SMTP is set up); activity import and CSV export of the Activities list (2026-11-28). Google / Microsoft 365 sync is Phase 2 |
| Documents | ✅ read-only list (filters, export / file download), drawer and detail page of the opportunities' documents |
| Quotation PDF | ✅ templates, builder, preview, cached render |
| Admin: forms, dropdowns, document series, cities, PDF templates, holidays, company formats | ✅ |
| Responsive layout | ✅ phones (from 320 px), tablets and desktops: menu drawer below 1200 px, icon-only navbar controls up to 1420 px, related records as a button on phones, no sideways page scroll |
| Audit log | ✅ ledger table with who / where / how per entry, Admin › Audit Log screen (`/api/admin/audit-logs`), undo / restore, CSV / Excel export, ledger integrity checks; security alerts (failed sign-ins, many deletes, large exports, admin access granted) to the bell and email of Monitoring admins, on an Alerts tab (2026-12-04, SEC-12); list exports audited |
| Bulk actions | ✅ Bulk action › Bulk update on every module list (2026-12-14, CRM-467): change fields of the ticked records at once from the form's fields, in the background with per-record results; Form Builder › Bulk Actions (CRM-468) sets which actions each list offers, their order and the Bulk update fields; Undo this bulk update (CRM-469) puts a whole run back from its audit entries |
| Duplicate rules | ✅ Admin › Data › Duplicate Rules (2026-12-04, DAT-01): per-module block / warn / allow rules enforced by one server engine in every create, update, restore, conversion, undo, mass update and import (skip or create anyway, audited); `409 DUPLICATE_RECORD` / `DUPLICATE_WARNING` with "Save anyway"; operator phone backfill `npm run phones:normalize` |
| Storage & backups | ✅ Admin › System Health (2026-12-04, DAT-07 / DAT-08): database size against its size limit (the SQL Server Express cap: 10 GB, 50 GB from SQL Server 2025; or an admin's own, CRM-259), biggest tables, audit log growth, daily size history; last backups from msdb; warnings to Monitoring admins (70% / 85% full, full backup over 26 hours old); restore drill log |
| My Profile | ✅ own name, mobile, office phone and photo; change password (signs out other sessions); list and sign out signed-in sessions; notification preferences, default reminder and out of office (2026-11-26) |
| Users admin | ✅ Admin › Users (`/admin/users`): add, edit, deactivate / activate, reset password with must-change-password at next sign-in; job title and reports to (2026-11-26) |
| Roles & permissions | ✅ Admin › Roles (`/admin/roles`, 2026-11-27): roles with View / Create / Edit / Delete / Export / Import per module at All, Group, Own or None and an admin panel switch, enforced on every module route, list and record; the app hides what a role can't do. ✅ Admin › Security Groups (2026-11-28): teams / branches with sub-groups and a Group level (records of anyone in the user's groups). Password policy settings and security settings are next (Phase 18) |
| Dashboard | ✅ five built-in tabs (Today, Sales, Support, Team, Renewals) and saved dashboards, for a person or a role, each in a tab of its own; all of them boards of dashlets that everybody sets up for themselves (RPT-01; redesigned 2026-12-22, dashlets 2026-12-23) |
| Tests | ⚠️ 100 backend unit test files (`node:test`); no API integration, no frontend, no E2E |
| CI/CD, containers | ❌ none in repo |

## Part 2 — Roadmap

Priorities: **P1** = needed before wider production use, **P2** = next, **P3** = later.
Each phase lists exit criteria so "done" is unambiguous.

### Phase 6 — Production hardening (P1)

- [x] **Uploaded files protected** (CRM-340, 2026-12-09). File contents encrypted at rest (AES-256-GCM,
      `FILES_ENCRYPTION_KEY`, `npm run files:encrypt` for older files), opportunity files open only for who may see the
      opportunity, the database connection encrypted by default in production (system-design §9.0); profile photos and PDF
      template images encrypted the same way (CRM-342); every upload scanned by ClamAV, infected files refused and
      alerted, `npm run files:scan` for older files (CRM-344); Admin › Data › File Export: a password-protected ZIP of every record file (CRM-345).
      Next: moving file content out of SQL Server into object storage once files reach several GB.
- [x] **Server-side list paging** (performance point 1, CRM-152). Every `useList` loads pages in parallel and
      streams the first page (#141); Leads (#142), then Opportunities, Quotations, Contacts, Organizations, Products,
      Tickets, Contracts, Partner Companies, Referrals and Documents filter, count, sort, page, search and export on
      the server through the shared engine in `modules/shared/listQuery/` (`POST /api/<module>/query`, `/summary`,
      `/export`, `/ids`). Next: a server count for the Filter dialog's live "N match" line, and moving the remaining
      full-table callers (lookups, Scorecard preview, related-record columns) to paged or narrowed requests.
- [x] **Lean list responses** (performance point 8, CRM-159, 2026-11-29). Opportunity and quotation list rows
      (`POST /query` and `GET /`) no longer carry line items (≈ 415 bytes per line); opportunities carry
      `lineItemProducts` for the Products column. Line items stay on `GET /:id`, search hits and the CSV export;
      `GET /?withLineItems=true` for the Drawer Layout preview; the related records endpoint reads full rows on the
      server (`fullRows`). A drawer whose record load fails shows an error and Try again on its Line items instead
      of loading forever. Long text and custom fields stay (any form field can be a column).
- [x] **Forms share the record's query; saves update the cache** (performance point 6, CRM-157, 2026-11-29). The entity
      forms (11; Documents have none) read their record through the module's `useX(id)` query (the one the record page
      and drawer use) instead of a direct `getById` in an effect, seeded with the row from a cached list so a record
      opened from a list draws at once; a background refresh keeps the user's edits (`useRecordFormSync`,
      `KEEP_USER_EDITS`). Save and the Opportunity / Quotation line items wait for the record itself (list rows are
      lean). A save writes the returned record into the detail cache and the cached list pages and refreshes only that
      module's lists (plus the cross-module ones), not every query of the module; other tabs refetch the record by id;
      sync events for an unknown entity no longer refresh the whole app (`applyCrmUpdate`, system design §8.2).
      LeadForm, ContactForm, ReferralForm and ProductForm read fields with `useWatch` instead of `watch()` during
      render.
      Follow-up (cache-and-sync review): because forms now read the cached record, writes that change other
      records on the server refresh those records too: a quotation write refreshes its opportunity (Sales Stage),
      organization / contact / referral renames refresh the records that copy the name, and module writes refresh
      global search and mark Related tabs stale.
- [x] **Owner-scoped list indexes** (performance point 9, CRM-160). Every scoped module now has both halves of
      row-level access indexed, `(isDeleted, assignedTo, createdAt)` and `(isDeleted, createdBy, createdAt)`, as Lead
      had (migration `20270101090000_owner_list_created_by_indexes`; database design §5).

- [x] **Render and query extras** (CRM-162, 2026-11-29). The React Compiler is on in the frontend
      (`reactCompiler: true`, `babel-plugin-react-compiler` 1.0); list endpoints run the COUNT and the page query in
      parallel (`Promise.all`) instead of one after the other inside an array `prisma.$transaction`.

- [x] **A useful prerendered shell** (performance point 3, CRM-155, 2026-11-29). `src/proxy.ts` now also sends page
      requests without the session cookie to `/login?next=…` before any HTML (public pages excepted), and pages show
      the real navbar over a page-shaped skeleton (`PendingPage`, `AdminPageShell`) instead of a full-screen loader
      while the session check runs, so the Partial Prerendering shell of `/leads` and every other page is the app's
      frame (system design §8.2). Next: render list filter bars and record headers before the user is known.

- [x] **Start-up requests in parallel, configuration kept across reloads** (performance point 7, CRM-158,
      2026-11-29). Form & dropdown configs, scorecards, lookup masters, display formats and the record-number modules
      start alongside `GET /api/auth/me` instead of after it, and that configuration is kept in `localStorage`
      (`@tanstack/react-query-persist-client`, allow-listed configuration queries only, never the lookup masters or
      other record data, busted by build id and user id, cleared on sign-out and on 401, refreshed in the background
      on every load) so a reload paints it at once (system design §8.2). A combined `GET /api/bootstrap` was
      left out: the requests already run in parallel.

- [x] **Same-origin API and compression** (performance point 2, CRM-154). The browser calls `/api/...` on the app's
      own origin and the Next.js server forwards it to `BACKEND_URL` (no CORS preflight per request;
      `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_API_MODE=direct` keep direct calls). The API compresses responses of 1 KB
      and more (not event streams or compressed downloads), caches preflights for 2 h, and reads the client IP behind
      the proxy through `TRUST_PROXY` (system-design §2, §9).

- [x] **Smaller first-load JavaScript** (performance point 5, CRM-156, 2026-11-29). `config/constants.ts` no longer
      pulls the address master; the session-expired dialog, background-import cards, import wizard and column chooser
      load on demand; Inter replaces two unused Geist fonts. `/login` first load 515 → 363 KiB gzip, `/leads`
      797 → 766 KiB (system design §8.1a). Next: the lead/contact forms still bring the address master and
      libphonenumber into list pages.

- [x] **Cheaper global search** (performance point 10, CRM-161). The results page no longer runs an exact COUNT
      next to its id query: one `TOP 1001` id query per module gives the ids, a count capped at 1,000 and a `more`
      flag ("1,000+"), halving its queries; the navbar suggestions already read only the top 3 per module, in
      parallel. Also fixed product results, which selected a removed `isActive` column and failed every search that
      reached products. Next: opening "View all" on the module's own server-side list once its search covers the same
      fields.
- [x] **Global search index** — code review P1 (CRM-522, 2026-12-15): free-text searches first look up the
      `SearchGram` trigram table (kept by triggers) and run the usual `contains` test only on the records holding every
      piece of the text, so results don't change; on 100,000 leads a rare name went from 0.2–0.4 s to 10–40 ms. Short
      common text, numbers, phones, codes and non-ASCII text read as before (database design §4.60).

- [x] **User management** — done as Phase 17, Profile Phase 2 (Admin › Users, 2026-11-26): `/api/admin/users`
      (list, add, edit, deactivate / activate, reset password; sessions revoked on deactivate / reset / role change)
      and the admin page at `/admin/users`. Self-service `POST /auth/change-password` with sign-out of other sessions
      shipped in Phase 17, Profile Phase 1.
- [x] **Run workers separately** — code review P4 (CRM-521, 2026-12-15): the workers and every recurring sweep start
      together (`jobs/backgroundJobs.ts`), in the API only while `RUN_WORKERS=true`; steps to run `npm run worker:prod`
      as a service in `docs/system-design.md` §9.1. The default stays `true` (one process) until the worker runs.
- [ ] **CI pipeline** — on every PR: `npm ci`, `prisma validate`, backend `typecheck` + `test`, frontend `lint` + `build`.
- [ ] **Deployment artefacts** — Dockerfile for API (with Chromium, see README) and frontend; env checklist.
- [ ] **Backups & migration runbook** — how `db:deploy` runs, rollback approach, SQL Server backup schedule and retention.
      Since 2026-12-04 (DAT-08) Admin › System Health shows the last backups from msdb, warns when the full backup is
      older than 26 hours and keeps a restore drill log; the runbook itself is still to write.
- [ ] **Fix stale docs** — README PDF section (Handlebars → block documents); `SequenceCounter` comment path; (the import route comment now lists all 11 import entities, 2026-11-28).

Exit: an admin can manage users from the UI; CI is green on main; a fresh server can be deployed from the repo docs alone.

### Phase 7 — Testing (P1)

- [ ] API integration tests against a disposable SQL Server (Docker) for: auth + session revocation, row-level
      access (scoped vs global roles), lead conversion, document numbering under concurrency, import job.
- [ ] Frontend: component tests for forms with form-config rules; one Playwright smoke path
      (login → create lead → convert → quote → PDF).
- [ ] Contract check: keep `contractSync.test.ts` and extend it to DTO types where feasible.

Exit: the critical flows above run in CI.

### Phase 8 — Dashboard & reporting (P2)

- [x] Dashboard aggregates (pipeline by stage, follow-ups due today / overdue, open tickets by priority, quotations this
      month), cached under `cache:dashboard:*`: `POST /api/dashboards/screens/:key` (RPT-01).
- [ ] Conversion rate of leads on the Sales screen (`Lead.convertedAt` holds it). Quotations have none: nothing records
      when one was confirmed.
- [x] Dashboard page with charts; respects row-level scope (RPT-01).
- [x] List export (CSV) honouring filters and scope (2026-11-28): every CRM list has an Export button (Admin › Roles
      Export permission) that writes the selected rows, else every row matching the filters, from the rows the role may
      view. Not yet: XLSX, a server-side export for lists larger than what the browser holds.

### Phase 9 — Sales workflow depth (P2)

- [x] **Lead Rating rules** (2026-11-21) — automatic Hot / Warm / Cold `Lead.rating` from each recorded follow-up,
      admin-set limits per Customer Response option and for new leads (Form Builder › Leads › Rating Rules), closing
      statuses, nightly ageing, follow-up history. [lead-rating-rules.md](lead-rating-rules.md)
- [x] **Opportunity stage cards** (2026-11-24) — the Opportunities list shows one card per sales stage (plus "All
      Opportunities") with its count, share and Actual (Before Tax) total; clicking a card filters the list. Same
      component and admin scorecard settings as Leads (the built-in stage cards are the default an admin can recolor,
      hide or replace). Pills are now non-stage views that toggle off on re-click, and Followup Today filters by the
      follow-up date. The scorecard's currency dropdown also offers the deal's line-item totals (Total, Subtotal,
      Discount, Tax, Grand Total, Subtotal + Tax, Commission Amount, Lump Sum Discount).
- [x] **Quotation stage cards** (2026-11-24) — the same cards on the Quotations list: one per quote stage (plus "All
      Quotations") with its count, share and Grand Total, in one row that scrolls sideways. The old Draft / Sent /
      Accepted / Rejected pills (a status the quote form never sets) gave way to High Value (₹1L+) and My Quotes,
      which toggle off on re-click.
- [x] **List Scorecards admin page** (2026-11-25) — the scorecard settings moved from a dialog on each list to
      Admin › List Scorecards (`/admin/scorecards`): pick a list, switch its cards on or off, choose the dropdown it
      counts by, the "All" card's wording, card order (drag), shown cards and colors, the total and
      the list column / drawer colors, with a live preview over the list's records. Saves are refused (409) when
      another admin saved first. Contacts, Organizations, Products, Tickets and Partner Companies can now have cards
      too (off until an admin switches them on). On the lists, admins get a gear on the "All" card that opens the page.
- [x] Activities / follow-ups (calls, meetings, notes) linked to any record, with reminders (2026-11-25) — built as
      [Phase 14](#phase-14--activities--calendar-p2-started-2026-11-25) (Calendar Phase 1, PR1–PR3).
- [ ] PDFs for Opportunities (and later Tickets) via the module adapter pattern.
- [ ] Email quotation PDF to the contact. The mail layer now exists (Phase 14 PR3): `sendMail` in
      `backend-crm/src/services/mail.service.ts` over the Google Workspace SMTP relay, with an `EmailLog` row per send
      (add a `quotation` kind and a dedupe key per send); it still needs the attachment, the compose dialog and the
      decision on who may send.
- [x] Quotation import (2026-11-28): one row = one quotation for an opportunity, with one line item from the
      `line*` cells or the opportunity's line items; contracts, referrals and activities import too.

### Phase 10 — Scale & operations (P3)

- [x] ~~`AuditLog` retention / archiving~~ — decided 2026-11-21: keep every entry forever (append-only ledger table,
      Phase 11). Revisit only together with a move off SQL Server Express (database size cap).
- [ ] Full-text search indexes for large tables.
- [ ] Migrate owner/creator columns from usernames to user ids (then usernames can be renamed).
- [ ] Structured log shipping and alerting (pino JSON → log service); health checks for Redis and Chromium.
- [ ] Drop legacy `Quotation` alias columns once no client uses them.

### Phase 11 — Admin Audit Log (P1, started 2026-11-21)

A CRM-wide audit log in Admin: every change in the application, filterable by date, user, module, record, field,
action, category, source and IP, with undo / restore. Decisions (owner, 2026-11-21): **admin-only** for now (wider
access decided later); log **all changes** plus sign-ins and refused access; **keep forever**; tamper-proof
(SQL Server ledger); restore and undo **in scope**; old entries backfilled; production-grade from the start
(~60 users at launch); built before User Management.

**A. Foundation** ✅ (2026-11-21)
- [x] Record history access: follows the record's own access rule; sign-in, PDF template and Form Customization trails
      admin-only (it was open to any signed-in user).
- [x] `AuditLog` rebuilt as an append-only **ledger table** (BIGINT clustered key, PAGE compression, 9 indexes) with
      who / where / how columns; 684 existing rows copied with labels, actors, modules and changed fields filled in.
      [database-design §4.16](database-design.md#416-auditlog)
- [x] Request context (AsyncLocalStorage): actor id + role, session, source (UI / API / IMPORT / JOB), route, screen,
      IP, browser and request id on every entry without touching the audit calls; `X-Request-Id` on every response.
- [x] Record number + name stored per entry; category / module / severity / changed fields; sensitive keys redacted.
- [x] Email check results on records (`EMAIL_CHECK`: post-save check, bulk runs, the admin's "accept"); saved list
      filters stay unaudited (personal view settings, owner's decision 2026-11-23).
- [x] New events: refused access (403), failed sign-in on a deactivated account, scorecard save / reset; imports and the
      nightly Lead Rating job tagged with their own source and request id.
- [x] Unit tests: `auditCatalog.test.ts`, `auditContext.test.ts`.

**B. Query API** ✅ (2026-11-23, admin-only, `/api/admin/audit-logs`, [API plan §2.7](api-plan.md#27-administration-))
- [x] `GET /` — filters (date range, users, modules, actions, categories, severities, sources, record id / number /
      name, changed field, IP, request id, free text) + keyset paging on `id` (no `COUNT(*)` over the whole range).
      A date range is first turned into an `id` range (from the `createdAt` index), so every page seeks the
      clustered key.
- [x] `GET /:id` — one entry with a labelled Field / Before / After table (form-config labels incl. custom fields;
      record numbers only for modules with a document series), and the other entries of the same request.
- [x] `GET /facets` (filter options with counts for the chosen range) and `GET /stats` (today, failed sign-ins 24 h,
      refused access 24 h, deletes 7 days, most active users, events per day by category).
- [x] Performance check: 1 M seeded rows in a scratch database, a 30-day all-module page in < 300 ms
      (`npm run perf:audit`, 2026-11-23: 1 M entries over 180 days, 167 k in the window: first page **52 ms**, any
      filter 40–55 ms, a deep page 44 ms, one record's history 3 ms, entry 10 ms, facets 380 ms, stats 310 ms; free text
      that matches nothing scans the window's stored values, ~1 s — a full-text index is the fix if that matters).
- [x] Unit tests: `auditAdmin.query.test.ts`, `auditAdmin.present.test.ts`.

**C. Admin screen** ✅ (2026-11-23, `/admin/audit-log`, the "System Audit & Security" card is Available)
- [x] Summary strip (events in the period, today, failed sign-ins and refused access 24 h, deletes 7 days; a click
      shows those entries) + events-per-day chart by category (a click on a day filters to it) + most active users;
      filter bar: search box, date choice and the `TableFilter` dialog with recent / saved filters (`module=audit-log`,
      run on the server through `useFilterController`; options from the last year's facets, changed fields from the
      form configuration); table (time, user, action, module dot, record link or "Deleted" / "Removed", summary,
      source) with "Load 50 older" keyset paging; detail drawer (Field / Before / After, details, who / where / how,
      other entries of the same request); category tabs (All, Data, Configuration, Security); links "History of this
      record" / "Everything this user did that day". User fields (Assigned To …) show names, not usernames.
- [x] Light / dark per the theme rules; module identity colours only for the module dots; chart series tokens
      `--crm-chart-audit-*` with their own dark steps (checked for colour-blind separation).

**D. Undo, restore, export, integrity** ✅ (2026-11-23, [API plan §2.7](api-plan.md#27-administration-))
- [x] **Restore** a soft-deleted record from its DELETE entry (uniqueness re-checked; writes `RESTORE` with `revertsId`).
      `restore()` on the 8 record services; "Restore record" band in the entry drawer.
- [x] **Undo** an UPDATE / STATUS_CHANGE: put the `from` values back through the module's normal update path
      (validation, field locking, name write-through); refuse fields changed again since (conflict list), write `REVERT`
      with `revertsId`; an entry can be undone once. Not for CONVERT, IMPORT or Form Customization (form config deletes
      stay permanent by design). The drawer's "Undo this change…" dialog lists every field (put back / changed since /
      already / not editable) with a tick box per field that can go back.
- [x] CSV / XLSX export of the current filter (over 5,000 entries in BullMQ `crm-audit-export`, streamed with constant
      memory; caps 1 M CSV / 500 k Excel newest entries); every export is itself audited (`EXPORT`), and only the admin
      who asked can download it, for 24 h. Checked on 1 M entries: 169 k-entry CSV in 24 s, Excel in 27 s.
- [x] Integrity: nightly (00:15) `sys.sp_generate_database_ledger_digest` saved outside the database (file under
      `AUDIT_DIGEST_DIR` + an `AuditDigest` row for the screen); "Verify integrity" runs
      `sys.sp_verify_database_ledger` against the saved digest files in the background and logs a `LEDGER_VERIFY`
      entry (verified / FAILED / couldn't run). Needs snapshot isolation (migration
      `20261123120000_audit_snapshot_isolation`). 1 M entries verified in 95–97 s.
- [x] Unit tests: `auditUndo.test.ts`, `auditExport.format.test.ts`, `auditLedger.test.ts`, `xlsxWriter.test.ts`.

**E. Users tab** ✅ (2026-11-25, owner's request: a user's own log and report for admins)
- [x] `GET /api/admin/audit-logs/users`: every user (inactive ones too), the background jobs and any other username
      with entries, each with entries in the period per category, sign-ins, failed sign-ins, newest entry (any time)
      and last sign-in ([API plan §2.7](api-plan.md#27-administration-)). Newest entry = one `TOP 1` seek per user on
      `(changedBy, createdAt)`. `npm run perf:audit` (1 M entries, 167 k in the window, ~90 usernames): 30 days
      **249 ms**, 366 days 1.3 s.
- [x] "Users" tab after Security: searchable list (status filter, sort by activity / recently active / name / last
      sign-in; the period follows the date choice), each user with entries and their Data / Configuration / Security
      split, failed sign-ins, last active and last sign-in. A click opens the user's activity log: who they are, last
      active / sign-in, category chips with counts, then the normal search, date, filter, entries table and drawer; Export
      (CSV / Excel) downloads that user's report, named `audit-log-<username>-<date>-<time>`. Phones: two-row cards; the
      tabs wrap.
- [x] Unit tests: `auditUsers.test.ts`, per-user file names in `auditExport.format.test.ts`.

**F. Alerts and later**
- [x] Alert rules (2026-12-04, SEC-12, CRM-223): 5 failed sign-ins from one IP in 10 minutes, 50 or more deletes by
      one person in 10 minutes, an export of 1,000 rows or more (list screens and the Audit Log), admin access granted;
      thresholds, windows, cooldown and email in the company setting `security.alertRules`. Each alert rings the bell of
      every Monitoring admin and emails them (template `security_alert`), and is listed on the Audit Log's Alerts tab
      to acknowledge and resolve (`SecurityAlert` table, migration `20270120090000_security_alerts`;
      system-design §3.6, §5.8). List screens' exports are audited now (`ListExport`).
- [ ] Wider (manager) access if decided; optional record-view logging.

Exit: an admin can answer "who changed this lead's Assigned To last week, from which screen and IP?" in under a
minute, undo it, and prove the log hasn't been altered.

### Phase 12 — Admin-designed record drawers (P2, started 2026-11-23)

Admins lay out a record's side drawer (header, badges, each form tab's sections) by drag and drop, like the PDF
builder. Decisions (owner, 2026-11-23): one layout per module; header, badges and tab contents customizable, footer
later; drawer tabs mirror the form's tabs; today's coded cards become ready-made pieces that can be rebuilt; side drawer
only (not the full record page); Save goes live straight away; Leads first.

- [x] **Leads pilot** (2026-11-23): `DrawerLayout` / `DrawerPiece` tables, `/api/drawer-layouts` + `/api/drawer-pieces`
      ([API plan §2.5b](api-plan.md#25b-record-drawer-layouts-form-customization--drawer-layout)), audited in the Form
      Customization trail; the lead drawer renders from the layout (built-in layout = the old hand-built drawer);
      Form Customization › Leads › Drawer Layout builder: fields / blocks / pieces palette, live drawer canvas with a
      sample or real lead, settings panel, undo / redo, Save / Reset, Pieces library; avatar = preset icon, initials or
      a set of emoji; responsive (3 panes / 2 panes / phone with a bottom sheet) with touch drag and
      add / move buttons.
- [x] **Every other drawer** (2026-11-23): Opportunities, Quotations, Organizations, Contacts, Products, Tickets and
      Partner Companies render from their layout (built-in layouts reproduce the old hand-built drawers); new blocks
      Line items and Totals (opportunities, quotations), new field looks User / Code pill / Hidden until revealed,
      system values per module (record numbers, Grand Total, AMC / Cloud / Verified flags), more avatar icons
- [x] Lead Rating (Hot / Warm / Cold) in its own box under the drawer's header buttons, and the same icon + colour
      badge (`RatingBadge`: fire, sun, snowflake) in the leads table, follow-up history and Rating Rules; drawer
      footers show only buttons
      (each needs its system values, address prefixes, built-in layout and pieces).
- [ ] Footer actions in the layout.
- [x] **Detail view submodules** (CRM-280, 2026-12-07): Form Builder › Submodules tab on every form with a detail page
      switches each sidebar submodule on / off and orders it (every form offers every submodule, the extra ones start
      off); a shown one is listed even at 0
      ([system design §8.26](system-design.md#826-detail-view-submodules-form-builder--submodules-crm-280)).

### Phase 13 — Support contracts (P2, 2026-11-25)

- [x] **Contracts module** (2026-11-25) — Support › Contracts, next to Tickets (modelled on the old CRM's AOS
      Contracts): title, status, value, Contract Manager, organization / contact / opportunity links, Tally serial no.,
      term (start / end date, period, renewal reminder), contract types and billing. Built like the other modules: form
      builder config (one Overview tab, dropdowns `contract_title` / `contract_status` / `contract_period` /
      `contract_type`), drawer layout, document series (`contract`, `CTR-0001` until a series is set), audit with undo /
      restore, row-level access on the Contract Manager, organization / contact name write-through, global search.
      The list has one card per contract status (plus "All Contracts") totalling Contract Value, and My Contracts /
      Expiring in 30 Days pills. The form moves End Date with Start Date and the period, and the reminder to 15 days
      before the end at 11:00, until the user types their own.
- [x] **Renewal reminders** (2026-11-25, Phase 14 PR3) — the reminder sweep (every 15 minutes, 07:00–21:45) notifies
      the Contract Manager in the navbar bell once the Renewal Reminder Date has come (window of 7 days, not for
      Expired contracts; a changed date notifies again), and the morning summary email lists contracts whose
      reminder is today or that end within 30 days. Renewal reminders also show on the calendar feed (PR1).
- [ ] Left out of the first version: contract PDF, creating a contract from an opportunity or product.

### Phase 14 — Activities & Calendar (P2, started 2026-11-25)

Phase 1 of the activities / calendar work, in three PRs. Activity times are true UTC instants (the rest of the CRM
keeps wall-clock times); all-day activities are entered as business-timezone days.

- [x] **PR1: database + API + Form Builder** (2026-11-25) — `Activity` / `ActivityAttendee` tables (migration
      `20261126090000_activities`, filtered unique indexes per attendee), `/api/activities` CRUD + `GET /meta`,
      `GET /calendar` (activities plus lead / opportunity follow-ups and contract renewal reminders, capped),
      `GET /link-targets`, `POST /:id/response` (audited `RSVP`). Access: owner, creator, invited colleagues (view and
      reply only) and global roles. Related record (lead, opportunity, contact, organization, quotation, ticket,
      contract) checked against the caller's access; organization / contact derived from it; renames written through
      to activities and contact attendees. Form Builder: Activities module (15 fields, `activity_status`,
      `activity_reminder`; Customer Response is its own `activity_customer_response`, or the related lead's / opportunity's list, recorded
      only: no Rating, Sales Stage or follow-up rules), Task / Note as Activities-only Followup Types (hidden on
      lead / opportunity / Convert Lead forms, refused by their APIs unless unchanged, never the dropdown default),
      option meta `durationMinutes` / `icon`. Audit: undo / restore for activities. Frontend: types, service, React
      Query hooks, module registries and the module colour Olive (`--crm-module-activities-*`, `CLAUDE.md`; Brown is
      Documents') (no screens yet). Unit tests for time zones, schedule rules, attendee sync, access, calendar ranges,
      links.
- [x] **PR2: screens** (2026-11-25) — Activities list (pills My Activities / Today / Overdue / Next 7 days / Calls /
      Meetings / Tasks / Notes, a load window of the last 30 to the next 60 days, adjustable), form (Form Builder
      driven; timed / all-day in the business timezone, related record and attendee pickers, fields a type doesn't use
      hidden), quick create dialog, detail drawer (mark complete, reschedule, cancel, delete, RSVP), Calendar page
      (FullCalendar v7 classic theme with CRM tokens; month / week / 3 days / day / agenda, drag and resize to
      reschedule, long press on touch, read-only follow-ups and renewals, user / type / source / status filters),
      Activities tab in the record drawers (removed again in CRM-452: the record page Related tab lists them) and the
      related-records panels, nav items (the Activities menu keeps its Documents entry, Phase 15), Quick Create entry,
      Form Builder coded defaults, audit log links. Contract tests keep the frontend time-zone and schedule rules
      equal to the API's.
- [x] **PR3: notifications, reminders and the morning email** (2026-11-25) — `Notification` and `EmailLog` tables
      (migration `20261126120000_notifications`, unique dedupe keys, nightly retention), `/api/notifications` (list
      with keyset cursor, unread count cached in Redis, read / read all, morning summary preview and admin test send),
      BullMQ `crm-reminders` worker: a delayed job per activity reminder (claim on `reminderSentAt` and insert in one
      transaction), a 15-minute business-hours sweep (missed reminders, contract renewals), nightly purge + re-arm,
      catch-up on every Redis `ready` and a one-minute fallback while Redis is down. Assignment / invitation
      notifications after activity saves (never blocking the save). Unread count cache that never keeps a count read
      during a write (placeholder + compare-and-set) and is dropped on every Redis reconnect and nightly. Mail layer on
      nodemailer 10.6.1 (Google Workspace SMTP relay or an app-password mailbox, STARTTLS required; off until
      `MAIL_ENABLED=true`) and the 9 AM morning summary email on its own `crm-mail` queue and worker (today's
      schedule with "Add to Google Calendar" links, overdue activities, follow-ups due / overdue, contract renewals,
      full counts with "and N more" links to the day's calendar agenda and to `/contracts?view=expiring_soon`; a
      missed run queued as a one-off job before noon). Frontend: the navbar
      `NotificationBell` replaces the sample notifications (badge polled every minute while the tab is visible,
      module-tinted rows, mark read and open, mark all read,
      cross-tab refresh), "Preview morning email" (sandboxed preview, "Send me a test" for admins) and the contracts
      list's `?view=` pill (`expiring_soon`, `my_contracts`). Docs: system
      design §4–§5, §8.4, §9 (worker and SMTP relay setup). Unit tests for recipients, stale policy, keys, texts,
      producer chunking, delivery claims, EmailLog claims, cron catch-up, summary sections, Google links and escaping,
      STARTTLS enforcement (fake SMTP server), the guarded cache and the overdue / today split.
- [x] **Phase 2: calendar sync** (Google / Microsoft 365; all of P2-1 to P2-8 done as of 2026-11-27) — **admin-managed** since the owner's plan change of
      2026-11-26 (P2-2b): admins connect the company once (Google service account with domain-wide delegation,
      Microsoft Entra app with application permissions) and everyone with a company email is synced automatically;
      employees have no connect / disconnect. Zoom stays per-user OAuth in Phase 3. Needs (for webhooks, P2-7) the app
      on HTTPS under a nandiniinfosys.com hostname (`PUBLIC_API_URL`), unique company emails on users, `CalendarConnection` and `ActivityExternalLink` tables, Admin ›
      API Integrations with encrypted credentials, `Activity.iCalUid` + organizer fields for inbound events, recurring
      series materialized as occurrence rows, and inbound events clamped to the 31-day limit. The morning email's
      "Add to Google Calendar" links (one-time copies) are then hidden for users whose calendar is synced.
      Delivered in these PRs:
  - [x] **P2-1: Admin › API Integrations (foundation)** (2026-11-26) — secret box (`services/secretBox.ts`,
        AES-256-GCM with a key ring from `INTEGRATIONS_ENCRYPTION_KEY`, rotation script
        `npm run integrations:reencrypt`), `PUBLIC_API_URL`, URL redaction in request / error logs, extra logger
        redact paths, audit `SENSITIVE_KEY` exact + suffix rule, `IntegrationProvider` table (migration
        `20261126220000_integrations`), `/api/admin/integrations` (read, save provider with write-only secrets and
        `clientVersion`, remove secret, Google / Microsoft "Test connection" probes rate-limited 6 / min, company
        calendar settings as the module setting `activities/calendarSync`, Followup Types that go to calendars as
        option meta `calendarSync`, people and company emails through the reusable `users/userEmail.service.ts`),
        Admin › API Integrations page (readiness alerts, server facts, provider cards, settings, "What goes to
        calendars", People with the email editor), admin hub card, navbar Integrations admin-only. Every provider
        starts off; nothing changes for users until an admin turns one on (and P2-2 ships). Not run against a real
        SQL Server, Google or Microsoft in the build environment (migration checked with `prisma migrate diff`).
        Owner before deploy: generate and set the key on the API and the worker, keep a copy (system design §9.2);
        after deploy: fix company emails on the People table. Review fixes (2026-11-26): request logs mask the parsed
        `req.query` too, the connection-test limit falls back to memory whenever Redis can't count, a test result is
        stored only if the credentials didn't change meanwhile (`credentials_changed`), the email body requires
        `email`, docs give Microsoft-without-tenant as 400, a failed refetch keeps the cards and drafts mounted, and an
        email change refreshes master data in every tab (`MASTER_DATA_SYNC_ENTITY`).
  - [x] **P2-2: connect / disconnect** (2026-11-26; per-user OAuth, **replaced by P2-2b** the same day) — `CalendarConnection` table and the filtered unique indexes
        `UX_CalendarConnection_user_kind`, `UX_CalendarConnection_account` and `UX_Users_email` (migration
        `20261127090000_calendar_connections`, which lower-cases stored emails and stops on duplicates; pre-check
        `npm run calendar:check-emails`), `modules/calendar-sync` (provider adapters for Google, Microsoft and a
        dev-only `fake` (`CALENDAR_FAKE_PROVIDER`), `providerFetch` with retries / Retry-After / typed errors, OAuth
        code + PKCE + state + nonce with the sealed `crm_oauth` cookie, id_token claim checks, Google `hd` / Entra
        tenant checks, scope checks, token refresh with compare-and-set on `tokenVersion`, `calendar_reconnect`
        notifications, revoke on disconnect), `/api/calendar-connections` (list, start, callback, disconnect) and the
        admin `GET /connections` + `POST /connections/:id/disconnect`, People table with connection details and an
        admin disconnect, an empty company email filled from the verified account, `EMAIL_CONNECTED` guard on email
        edits, nightly disconnect of inactive users and a "your access ends soon" warning (from the reminders worker's
        nightly job until the calendar worker exists), `integrations:reencrypt` also re-seals connection tokens.
        Frontend: self-contained `components/integrations/CalendarConnectionsCard` on the temporary page
        `/connected-calendars` (user menu and mobile drawer item "Connected calendars"; since moved to My Profile ›
        Connected accounts, Profile Phase 4), a
        reconnect banner on the calendar, the bell icon for `calendar_reconnect`, and login `?next=` (CRM paths only).
        Nothing synced yet at the time (P2-3b added the push): the card said sync arrives in the next update. Providers stay off until an admin
        switches one on. Not run against a real SQL Server, Google or Microsoft (migration checked with
        `prisma migrate diff --from-empty`; the whole connect → callback → refresh → disconnect flow runs against the
        fake provider and replayed Google / Microsoft answers in tests). The morning email only has a parked hook
        comment (`hasActiveCalendarConnection`).
  - [x] **P2-2b: admins connect the company calendars** (2026-11-26; replaces P2-2's per-user OAuth) — migration
        `20261128090000_calendar_admin_connect` (`CalendarConnection` becomes token-free per-user sync state: statuses
        pending / ok / error / stopped, `source`, check columns, renamed `enrolledAt` / `stoppedAt` / `stoppedBy`, new
        filtered unique indexes `UX_CalendarConnection_user` / `UX_CalendarConnection_mailbox`; new `CalendarSyncUser`
        for the admin's override / exclusion / note; `IntegrationProvider` health columns, Google key and domains in
        the sealed / settings JSON; live P2-2 rows stopped `oauth_retired`, Google's OAuth client cleared, Microsoft
        switched off, `calendar_reconnect` rows deleted). Backend: `tokenSource.ts` (Google JWT bearer signed with
        `node:crypto` RS256, Microsoft client credentials, in-memory LRU cache with single flight, 5-minute leeway and
        negative caching; nothing persisted), `syncErrors.ts` (user / app / transient codes with admin sentences),
        `calendarAccess.ts` (`withCalendarAccess`, retry once on 401, provider health), `enrolment.ts` (pure
        `resolveTarget` / `planEnrolment`, `reconcileUser` / `reconcileAll` under the per-user lock, due checks with
        backoff), `calendar_sync_issue` notifications to admins (app-level per provider and day, nightly people
        digest), triggers from provider / settings saves, People email and calendar changes, Admin › Users create /
        update / activate / deactivate and the nightly job. API: provider save takes the Google key (write-only, ≤ 10
        KB) and domains (`DOMAIN_IN_USE`), switching on needs a passing test (`INTEGRATION_NOT_TESTED`), two-step test
        with `asUsername`, People `calendar` column, `PUT /people/:username/calendar`, `POST
        /people/:username/calendar/check`, read-only `GET /api/calendar-connections`; removed the OAuth start /
        callback / disconnect routes, the admin `/connections` routes, `EMAIL_CONNECTED`, `CALENDAR_ALREADY_CONNECTED`,
        `PROVIDER_DISABLED` and `PUBLIC_API_URL` as a readiness gate; `integrations:reencrypt` covers provider secrets
        only. The dev-only `fake` provider works in admin mode (serves unclaimed company domains, no key). Frontend:
        provider cards (key upload / paste, client ID, scopes text and service account email to copy, domains, health,
        counts, two-step test with "Also test as", switch gated on a test), People calendar column and
        `CalendarChoiceDialog` (override, leave out with a note, Check now), `?tab=people&issue=` links, status-only
        `CalendarConnectionsCard` (props kept, ignored), `CalendarSyncStatusAlert` on the calendar instead of the
        reconnect banner, the bell icon for `calendar_sync_issue`. Tests: JWT header / claims / signature against a local
        RSA key, token cache, error classification, enrolment rules and reconcile, People API, test connection, no dead
        routes. Not run against a real SQL Server, Google or Microsoft. Owner setup: system design §9.2.1. Review
        fixes (2026-11-26): "Test connection" as a person is audited `TEST_AS_USER` and limited to people the provider
        would sync (409 `CALENDAR_TEST_NOT_ALLOWED`); a test clears provider health only for problems it proves fixed;
        the Microsoft 403 escalation needs no `ok` row on the provider (RBAC-scoped tenants); card `excluded` counts
        come from `CalendarSyncUser`; the People link follows bell navigation on the open page; a 32 px tap target on
        "N with problems".
  - [x] **P2-3a: activity write-path refactor** (2026-11-26, no behaviour change) — `activity.system.ts`
        (`insertSystemActivity` / `applySystemPatch`: owner verbatim, no past-start / admin-required / related-access /
        lock checks; audit, revision, `remindAt`, attendee sync kept; `loadFollowUpContext()`), the write hook
        `activity.writeHook.ts` (`activityWriteHook.onWrite`, called inside every Activity write with the acting
        username; a no-op until P2-3b), `insertActivityRow` / `updateActivityRow` shared by CRM and system writes,
        `runActivityPostCommit` replacing `afterActivityCommit` (now also after delete / bulk delete, where it does
        nothing), and the lock seam (`activityLocks.lockFor` / `lockedFieldsFor` in `activity.access.ts`, returning
        none; enforced in update (only for fields the request asks to change), delete and bulk delete,
        `BulkDeleteResult.skipped` optional); system writes may also set `rowData` (columns the API can't) and
        re-align `createdBy`. No migration, no API change.
  - [x] **P2-3b: CRM → calendar push engine** (2026-11-26, adapted to the admin-managed model) — migration
        `20261128100000_activity_calendar_sync` (`ActivityExternalLink` with `heldAttendeesJson`, the Activity
        calendar columns, hand-written `UX_ActivityExternalLink_event` / `UX_Activity_syncKey`). Outbox
        (`sync.outbox.ts`) in `activityWriteHook.onWrite`; after-commit wake-up (`sync.wake.ts`) in
        `runActivityPostCommit`; `pushLink` (`sync.push.ts`): gates, per-connection lease, `planPush`, create / patch /
        cancel / detach, 412 three-way merge, remote deletion, error handling; Google and Graph event adapters
        (`/users/{mailbox}/events`, through `withCalendarAccess`; no SDKs), the fake provider's events; queue
        `crm-calendar-sync` and `calendarSync.worker.ts` (push, `enrolled`, `check`, `calendar-poll` every 5 min
        07:00–21:55, `calendar-nightly` 00:25 taking over the reminders nightly's calendar steps and the follow-up
        backfill, Redis-down fallback tick, heartbeat). Stopping a connection detaches its links; re-activation
        re-attaches them. D41 (invites only on the owner's save; guests a colleague adds held by address on every
        link that invites, detached ones and provider-off periods included; an owner change by anyone but the new
        owner makes the new owner's earlier link a new copy), D42 (private events), D45. Review fixes: an error never
        overwrites `cancelled` / `removed_remote` (a failed restore is retried as a restore, also by the nightly), the
        lease is checked before every provider call, a failed push is put back while BullMQ retries it, an `enrolled`
        job per recovery, a row stopped mid-push leaves the link `detached`. Notification kinds `calendar_sync_error`, `calendar_invites_held`, `integration_secret_expiring` (system,
        always deliver; bell icons). `ActivityView.calendar` (data only). `CALENDAR_SYNC_ENABLED`. Deviations: the
        `enrolled` job (replaces the per-user connect job) pushes dirty links only; the backfill of existing
        activities is P2-3c (done); a follow-up activity moved in the calendar is moved back (the write-back to the record is
        P2-5); the organizer columns joined the audited DTO and deleted `origin = 'calendar'` activities detach their
        links (both in P2-8, as of 2026-11-26); activities created while a row was stopped get no link until the P2-3c backfill.
        Tested against the fake provider, recorded Google / Graph answers and in-memory doubles; not run against a
        real SQL Server, Google or Microsoft.
  - [x] **P2-3c: backfill, send invitations, sync status UI** (2026-11-26, admin-managed model, addendum §8.3) — no
        migration. First-sync backfill (`sync.backfill.ts`): the `enrolled` job of a row that is `ok` with
        `backfillCount` null copies the owner's Planned, create-eligible activities that aren't over and start within
        `backfillDays` (keyset pages of 200, short transactions under the activity locks, D45 retry outside the
        transaction), activities with guests as private copies (`invites='withhold'`, D23), then pushes them 100 per
        round (`ENROLLED_PUSH_BATCH` = the spec's CONNECT_PUSH_BATCH); `backfilledAt` = a run stamp claimed first and reused by a re-run, `backfillCount` (links with the stamp) written last;
        the poll tick re-queues rows `ok` without a backfill after a 10-minute grace, the Redis-down fallback tick
        backfills one per tick. `POST /api/activities/:id/calendar-sync/retry` (owner / editors; Add again = a new
        generation for an event deleted in the calendar; a non-owner's Add again on an activity with guests makes a
        private copy, D41) and `/send-invites` (owner only, D41; refused while the event is gone; audited
        `SEND_INVITES`). Held guests are kept by identity (`user:` / `contact:` keys), so a contact who gets an email
        later stays held. `ActivityView.calendar.invitesWaiting` / `copyReason`, `CalendarItem.syncState`, own
        calendar `backfill` progress, admin `workerStatus` / `syncEnabled`. UI: `ActivitySyncStatus` in the activity
        drawer (state line, private copy / held boxes, Send invitations, Waiting for <owner>, Retry / Add again,
        Open in Google Calendar / Outlook), calendar-aware delete / cancel / owner-change confirmations, the
        Attendees hint, the list's hidden Calendar column, server skips in the bulk-delete toast, the calendar's
        error dot, the admin Sync worker fact, the provider switch-on confirmation and the profile card's backfill
        line. Deviations: Add again resets the link to a new generation (no `force` flag in job data); a backfilled
        copy is told from others by `link.createdAt = connection.backfilledAt` (no column; done = `backfillCount` set); the `enrolled` job fires
        on every recovery (P2-3b's push on recovery kept), the backfill runs only once; no per-activity notification
        for backfilled private copies (the profile card shows the count). Tested with in-memory doubles and the
        fake provider; not run against a real SQL Server, Google or Microsoft.
  - [x] **P2-4: follow-ups create activities** (2026-11-26) — migration `20261127130000_followup_activities`
        (`Activity.origin` `crm` / `followup` / `calendar`, hand-written filtered unique index
        `UX_Activity_openFollowUp`). `activity.followUp.ts`: pure planner `planFollowUpChange`,
        `reconcileRecordFollowUp` (needs a `FollowUpContext` loaded before the transaction), cancel on delete, relink on
        Convert Lead, `retryOnceOnUniqueViolation` (D45), and `rescheduleRecordFromCalendar` (inert until P2-5). Hooked
        into lead / opportunity create, update (the lead transaction returns `{ after, plan }`), remove, bulk remove,
        restore, conversion and imports, under the record lock. Follow-up activity `createdBy` = the record's creator;
        Task / Note / blank type → Call; Closed Won / Lost → always Cancelled (no response at a closed stage); an early
        completion keeps its slot. Locks: `409 FOLLOW_UP_ACTIVITY_LOCKED`, delete refused, bulk delete skips,
        `ActivityView.lockedFields`, audit undo blocks the locked fields with a reason. Calendar feed: follow-up
        activities under the follow-up sources (not draggable), derived items deduped per caller's scope. Morning
        email leaves follow-up activities out. Backfill `npm run followups:backfill [-- --dry-run]` + nightly step.
        Switch "Follow-ups create activities" on Admin › API Integrations (D44). Frontend: Follow-up chip, Record
        follow-up action, locked fields in the form, Next follow-up box on Activities tabs, form hint and save
        message, lead / opportunity writes refresh every activity query. Not run against a real SQL Server (migration
        checked with `prisma migrate diff`). Review fixes (2026-11-26): system writes keep a deleted organization /
        contact the mirrored record still points at (an opportunity save no longer fails with 400); an organization
        rename rewrites the derived subject of its opportunities' follow-up activities
        (`renameOrganizationFollowUps`); a follow-up activity whose slot already passed is written with its reminder
        marked sent (`quietPastReminder`, no reminder burst on the deploy-day backfill); the Activities tab's Next
        follow-up box uses the record's own date while the switch is off.
  - [x] **P2-5: calendar → CRM (polling)** (2026-11-26) — no migration (uses `syncCursor` / `syncWindow*` /
        `fullSyncAt` / `lastPulledAt`, `Activity.externalUpdatedAt`, link `etag` / `baseJson`). Adapter method
        `listChanges` (Google `events.list` + sync token, full resync on 410; Graph `calendarView/delta`, monthly
        re-baseline), `pull` jobs on `crm-calendar-sync` (poll fan-out inside `CALENDAR_SYNC_HOURS` every
        `CALENDAR_POLL_MINUTES`, Redis-down fallback ≤ 5 per tick, nightly Outlook re-baseline), `pullConnection`
        (lease, classify, three-way merge, deletions / reconfirm, relinks by marker / syncKey, verify-missing on full
        syncs, cursor held while changes fail), follow-up moves written to the lead / opportunity
        (`rescheduleRecordFromCalendar`, timed → all-day keeps the time with a 7-day note). `POST
        /api/calendar-connections/sync` (Sync now / page pull, 6 / min / user) and admin `POST
        /people/:username/calendar/sync`. UI: Sync now on the Company calendar card and in the admin's calendar dialog,
        the silent pull on opening the calendar page, "Updated from Google Calendar / Outlook" and unsupported /
        too long / follow-up notes in the activity drawer. Recurring and > 31-day events are skipped with a reason
        (R20, owner decision). Tested with the fake provider and hand-written provider answers; no real SQL Server,
        Google or Microsoft call. Follow-up (2026-11-27): Sync now / page / admin pulls follow P2-7's pending-only rule
        (`pendingOnlyPullJobId`): a finished or running job of the same 10 s bucket no longer silently absorbs them
        (fresh id `pull-<conn>-<bucket>-<ms>`); the poll fan-out keeps its bucket id. A state read that times out
        returns null at once (in-process pull after one 3 s wait, not two).
  - [x] **P2-6: busy times** (2026-11-26) — no migration. `GET /api/activities/busy?users&from&to&exclude&suggest`
        (`modules/calendar-sync/busy.*`): up to 20 people, ≤ 31 days, times only (D11). CRM part: Planned activities
        (owner, or invited colleague not declined; Site Visit all-day → `away`), cached 30 s and dropped by activity
        writes. Calendar part: new adapter method `freeBusy` (Google `POST /freeBusy` as the requester, then per
        colleague; Microsoft app-only `getSchedule`; the fake provider too), through `withCalendarAccess`, 5 s, one
        try, ≤ 14-day windows, ≤ 5 at once, cached 60 s per person in Redis (in-process memo while Redis is down).
        Not enrolled / excluded / row in error / provider failing → CRM only, marked by `status`. `exclude` stops an
        activity being moved from blocking itself; `suggest` returns the first common free slot (09:00–19:00, 15-min
        grid, 7 days). Rate limit 60 / min / user with an in-memory fallback. Review fixes (2026-11-26): `exclude`
        drops only an identical calendar block; a requester call that fails as a whole doesn't fan out per
        colleague; busy reads are `readOnly` (a refused call marks no row / provider health); 8 s provider deadline,
        120 provider calls / min / user, windows and cache keys on the 15-minute grid; the strip debounces, ignores
        the previous answer while loading and keeps gap buttons ≥ 32 px (chips on phones). Independent of P2-3b (no
        `ActivityExternalLink`). Frontend: `ActivityBusyTimes` strip with "Everyone free" gaps and "Find a free
        time" in the activity form (page, quick-create behind "Check availability") and the Reschedule dialog;
        calendar "Show busy times" background bands in week / 3-day / day views. Not run against a real SQL Server,
        Google or Microsoft (fake provider and recorded-shape `fakeFetch` tests only). Owner check before relying on
        Microsoft: `getSchedule` under the Exchange RBAC scope (first-run check F7).
  - [x] **P2-7: webhooks and HTTPS go-live** (2026-11-26) — migration `20261215090000_calendar_watch_channels`
        (`CalendarWatchChannel`). Adapter methods `watch` / `renewWatch` / `stopWatch` / `watchExists` (optional on the
        interface): Google `events.watch` on `primary` as the person (7-day ttl) and `channels.stop`; Graph app-only
        subscriptions on `users/{mailbox}/events` (10,000 of the documented 10,080 minutes, lifecycle URL) with
        `PATCH` / `DELETE` / `GET`; the fake provider too. `sync.channels.ts`: ensure / renew (Google: new channel then
        stop the old; Graph: `PATCH`, 404 → re-create) / stop / lifecycle, token and `clientState` = HMAC with the key
        ring's HKDF `webhook` subkey (no secret column; every ring key verifies, so rotation works), channel ids tagged
        with the public address so an address change replaces them; created after enrolment, by the poll (≤ 20 per
        tick) and nightly (Graph existence check, strays stopped, old rows deleted); a refused watch leaves a `failed`
        row retried after 6 h and never marks the person or provider. Stopped best effort when a row stops or the
        provider is switched off, and nightly while webhooks are off. `/api/webhooks/google/calendar`,
        `/microsoft/calendar`, `/microsoft/lifecycle` (no sign-in, HMAC-verified, own body limits, 600 / min / IP,
        answer first then work; forged Google pings and Graph notifications refused before any database read, Graph
        `clientState` = `<conn>.<generation>.<HMAC>`). D26: a ping stamps Redis and queues `pull-<conn>-w<10 s bucket>`
        (2 s delay) unless that job is still pending; while it runs the stamp queues `pull-<conn>-n<stamp ms>` after
        it, once finished a fresh `…-w<bucket>-<ms>`. A refused replace backs off 6 h while the old channel delivers.
        Outside `CALENDAR_SYNC_HOURS` change notifications are dropped unread (SQL Server stays quiet; the morning poll
        covers them), lifecycle ones handled at any hour. Safety-net poll every `CALENDAR_POLL_MINUTES_WITH_WEBHOOKS`
        (default 30) for people with a healthy channel. `CALENDAR_WEBHOOKS_ENABLED` (default true), live only with an
        https `PUBLIC_API_URL`. Admin › API Integrations: server-wide state and interval, a webhook line per provider
        card, a per-person chip on People. Go-live checklist and runbook: system design §9.2.2. Tested with the fake
        provider, hand-written Google / Graph answers and in-memory doubles; no real SQL Server, Google or Microsoft
        call.
  - [x] **P2-8: customer meetings from the calendar + replies both ways** (2026-11-26; optional, off by default) — no
        migration (the `Activity` organizer / `syncKey` columns, `ActivityExternalLink.role = 'attendee'` and
        `CalendarSyncUser.importMeetings` already existed). Pull (`sync.import.ts`): with the company switch
        `allowMeetingImport` and the admin-set per-person "Import customer meetings" on, a customer meeting (D17:
        timed, single, not private, not declined, not too long, now − 1 day … now + 180 days, a known contact among
        the guests) becomes an activity with `origin = 'calendar'`, type `importFollowupType`, `createdBy =
        'calendar-sync'`. D18: a colleague organizer who imports owns it; an outside organizer → the person owns it,
        `externalOrganizer`, organizer columns, CRM locks on subject / times / all-day / location / attendees / owner
        (`409 EXTERNAL_EVENT_LOCKED`; related record, remarks, customer response, Completed and custom fields stay
        editable; undo / revert refused). D45: two colleagues on one meeting share one activity (pre-read `syncKey`
        holder) with one link each (the second an `attendee` link); a deleted imported activity keeps its `syncKey`
        and detaches its links (never imported again). Replies both ways: an attendee copy's own reply comes in
        three-way against `baseJson { self }`, audited `RSVP` by that person; a CRM reply queues the `rsvp` job
        (`rsvp-<activityId>-<username>-<respondedAtMs>`): Google GET + PATCH `attendees` with `If-Match` and
        `sendUpdates=all`, Graph `accept` / `tentativelyAccept` / `decline` with `sendResponse: true` (app-only),
        the copy found lazily by iCalUID; a refusal (F3) is recorded on the link (`rsvp_refused`) and marks nothing
        unhealthy. The nightly completes past imported meetings with no related record. Handing a meeting to an
        invitee turns their attendee link into their organizer link. The owner of a customer's meeting replies too
        (Decline cancels it, Accept / Maybe revive it; kept on their link as `baseJson.mine`). Turning either switch
        on starts one full pull per affected calendar (meetings already there come in). Without Redis a reply is
        retried in-process up to 5 times. Races: this person's own organizer copy is relinked, never attended; an
        invitation copy of a colleague's CRM meeting whose push hasn't stored its identity yet attends it. A push of
        an imported organizer link whose type stopped going to calendars detaches instead of deleting the event
        (review fixes, as of 2026-11-27). Admin › API Integrations: the company switch and the import type (active,
        ticked under What goes to calendars, not Task / Note); People dialog: "Import customer meetings" (admins only, `409
        MEETING_IMPORT_OFF` while the company switch is off; no self-service). Drawer: "Imported from …" / "Organized
        by …" caption, an Organizer field, no Reschedule or time edits for outside meetings; the form shows the
        locked fields. No new wake-up (imports ride the pulls, the auto-complete the 00:25 nightly). Owner steps:
        run first-run check F3 (a Google reply to an invitation copy); if refused, decide on the broader
        `calendar.events` scope (code + Admin console). Tested with the fake provider, hand-written Google / Graph
        answers and in-memory doubles; no real SQL Server, Google or Microsoft call.
        Merged with P3-1 and recurring activities (as of 2026-11-27): `videoMeeting` joins the outside-meeting lock
        (`409 EXTERNAL_EVENT_LOCKED`, checked before the P3-1 video rules); the organizer's `ready` Meet / Teams join
        link is taken over read only on import and mirrored by the designated attendee link (cleared when the
        organizer removes it; no audit entry, never pushed); imported meetings never repeat (`assertRepeatable`) and a
        series edit never rewrites or cancels an `externalOrganizer` row (`isRewritable`).
        Second review fixes (as of 2026-11-27): an outside meeting can't become Task / Note (`409 EXTERNAL_EVENT_LOCKED`
        on `followupType`; the form leaves them out) and no join link is mirrored onto a Task / Note; a meeting the
        employee organized brings its own Meet / Teams link along at import (adopted as on a pull; the CRM never writes
        an imported meeting's description, so its agenda / Teams block stays); a cancelled copy can't be answered (no reply buttons, `403`); the `rsvp` job keeps an owner's newer
        reply saved while its call was in flight; when the last copy the CRM follows is cancelled and the owner holds
        none, the meeting is Cancelled (so the nightly never completes it), and Planned again if the copy returns; a
        restored activity (imported or CRM-made) and a re-activated connection row re-attach their invitation copies,
        which the next pull reads back once (a copy cancelled meanwhile cancels as usual); a cursor dropped while a pull
        runs stays dropped (the cursor is saved only over the one the pull started from) and the import switch-on's full
        pull is never absorbed by a running poll job; import can't
        be on with a type that stopped going to calendars (checked on every save while on; the card blocks Save).
- [ ] **Calendar Phase 3: video meetings** (spec §16, adapted to admin-managed connections; as of 2026-11-27 P3-1 Meet / Teams is done and P3-2 Zoom is parked by the owner because Zoom has no company-wide admin connection)
  - [x] **P3-1: Google Meet + Microsoft Teams links** (2026-11-26) — migration `20261215100000_activity_conference`
        (`Activity.conferenceProvider` / `conferenceState` / `conferenceJoinUrl` / `conferenceId` / `conferenceError` /
        `conferenceRequest`; option meta `videoMeeting: true` on Meeting and Demo / Presentation). Built-in form field
        `videoMeeting` (Activities › Schedule, after Location; hidden for Task / Note); Admin › API Integrations › What
        goes to calendars › "Offer a video meeting on" (`PUT /api/integrations/video-types`). The **owner's** company
        calendar makes the link through `withCalendarAccess` (no per-user OAuth): Meet with Google
        (`conferenceDataVersion=1`, `createRequest` `<requestedId>-c<n>`, `pending` → `conference` job, 5 s × 5),
        Teams with Microsoft 365 (`isOnlineMeeting`, `onlineMeeting.joinUrl`; locked once ready, `409
        VIDEO_MEETING_LOCKED`). `409 VIDEO_PROVIDER_NOT_CONNECTED`, `GET /api/activities/video-options`,
        `POST /api/activities/:id/conference/retry`; inbound Meet / Teams links on push answers and on P2-5 pulls of organizer copies taken over read only (a pull
        records `ready` links only, never clears a requested one);
        join details in the event description (one extra quiet push once ready). Review fixes: every wait ends in
        `ready` or `failed` (400 refusal → event synced without the link, `not_created` / `no_event` /
        `event_refused`, worker last attempt, nightly sweep of links `requested` > 1 h); owner changes never blocked
        (new request, or `failed provider_unavailable`); Teams lock out of `lockedFields`; Video meeting can't be made
        Required. Frontend: form select (owner's options, Zoom disabled "later"),
        drawer Join / copy / "Creating Meet link…" / error + Retry, calendar chip icon and agenda Join, record
        Activities tab icon + Join (agenda clicks on Join / copy no longer open the drawer; 32 px copy target),
        hidden list column "Video meeting", `newActivityHref` `video=`. Not run against a
        real SQL Server, Google or Microsoft (fake provider and recorded-shape `fakeFetch` tests only). Owner steps:
        Meet on for the Workspace org, Teams licences for owners, first-run check that `calendar.events.owned` under
        domain-wide delegation accepts `createRequest` (else switch the delegated scope to `calendar.events`).
        Follow-up done (2026-11-27, migration `20261216110000_booking_video`): booking links' default video meeting
        (see Booking links below). `DrawerCopyButton` now has a 32 px hit area everywhere (default `minTarget` 32 via
        an invisible `::before`, visual size and layouts unchanged; Join keeps its 32 px box through `boxSize`).
  - [ ] **P3-2: Zoom** (per-user OAuth, `CalendarConnection kind='video'`; the option stays disabled until then)
- [x] **Phase 4 (later; spec §17)**: booking links, recurring activities, email logging (all three done as of 2026-11-27).
  - [x] **Booking links (public scheduling page on free/busy)** (2026-11-26) — migration `20261128120000_booking_links`
        (`BookingLink`, `BookingLinkBooking`; `Activity.origin` gains `booking`, notification kind `booking_created`).
        Company switch (default off) and "who may create links" (everyone / managers and admins / admins) on Admin ›
        API Integrations (`ModuleSetting activities/bookingLinks`). `/booking-links` (user menu and mobile drawer):
        an employee's links (admins: everyone's, and links for a colleague), create / edit (type, durations, location,
        note, weekly hours in the business zone, buffers, notice, days ahead, bookings a day, reminder, phone /
        company questions, optional related record), copy, on / off, new address, latest bookings. Public page
        `/book/<slug>` (no sign-in, no app shell, phone first): free starts from the owner's CRM activities and
        company calendar through P2-6 `busyTimes` (fail closed when the calendar can't be read), HMAC-signed slot
        tokens (`BOOKING_SIGNING_KEY` or derived from `JWT_SECRET`), booking re-checked in one transaction under a
        per-owner lock (D45), a Meeting activity through `insertSystemActivity` (actor `system`, origin `booking`,
        the visitor as an `email` attendee, a single matching Contact linked), the owner's bell notification, an
        on-page confirmation with an `.ics` file (no email: the mail layer stays parked). Public API: own router,
        16 KB body, one identical 404, rate limits per IP and per link (in-process fallback, never open), honeypot,
        audit route `public:booking`. No job, no polling (DB wakes only when a page is open). Calendar push follows
        automatically once P2-3b's write hook is merged (invitation held for the owner under D41). Review fixes
        (2026-11-26): per-link limits count only real attempts; slot pages read busy times in fixed 14-day blocks and
        bookings re-read on their own provider budget; a resubmitted token gets its confirmation even after the busy
        check or expiry would refuse it; owners of links always see the menu item (`ownsLinks`); the page keeps typed
        details, hides another duration's times while loading and retries after network errors. Not run against a
        real SQL Server, Google or Microsoft (doubles only). Later: email confirmations and visitor cancel /
        reschedule (mail layer), team / round-robin links, custom questions.
        Default video meeting (2026-11-27, migration `20261216110000_booking_video`): `BookingLink.videoMeeting`
        (meet / teams / none; Zoom never) chosen in the dialog from the link owner's calendar (`GET
        /api/activities/video-options?owner=`, unavailable choices disabled with the reason; all left selectable when
        that check fails, so the API's 409 decides), validated on save (type
        offers video, else 400; `409 VIDEO_PROVIDER_NOT_CONNECTED`), copied onto the booked activity so the P3-1 push
        asks for the link (booked without one, with a note in the remarks, when the type or the owner's calendar no
        longer allows it). The page and `.ics` say "Google Meet / Microsoft Teams link: sent by <owner>"; the
        confirmation shows the join URL only if it is already ready (no polling). Doubles and the fake connection
        reader only; no real SQL Server, Google or Microsoft.
  - [x] Recurring activities (CRM-authored series, R12 occurrence rows). Done 2026-11-26 (migration `20261215110000_recurring_activities`): an `ActivitySeries` rule (daily / weekly on weekdays / monthly on a day or the nth weekday, every N, ends on a date or after a count, business timezone) with one `Activity` row per occurrence (`seriesId` + `originalStartAt`, filtered unique index) over a rolling 90-day horizon extended by the 00:20 nightly job; a Repeat control on the activity form and quick create (not Notes, not follow-ups); "This event / This and following / All events" for saves, cancels and deletes; occurrences pushed to calendars as single events inside a 14-day window; "Repeats …" in the drawer and a repeat mark on the calendar. Tested with in-memory doubles only, not against a real SQL Server, Google or Microsoft.
  - [x] **Email logging** (2026-11-26) — migration `20261216100000_email_logging` (`LoggedEmail` with the filtered
        unique `UX_LoggedEmail_messageIdHash`, `LoggedEmailCopy`, `LoggedEmailLink`, `LoggedEmailMailbox`). Admin-managed
        only: company switch "Log emails with customers" (default off), default for people (off), visibility
        (`restricted` default / `record`), retention (6–36 months, 24) and snippets on Admin › API Integrations
        (`ModuleSetting activities/emailLogging`); per-person switch, status, "Log now" and purge in People › calendar;
        read-only status on My Profile. Mail from the existing Google service account (DWD `gmail.readonly`) and
        Microsoft app (`Mail.Read`, Exchange RBAC for Applications recommended): Gmail `history.list` (404 → bounded
        7-day resync), Graph inbox + sentitems delta, ≤ 200 messages / 20 pages per run, a DB lease per mailbox, riding
        the calendar poll tick inside `CALENDAR_SYNC_HOURS` (≤ 25 mailboxes a tick, every `EMAIL_LOG_POLL_MINUTES`,
        default 15). From / To / Cc only (never Bcc) against live contact / lead emails, plus the contacts'
        opportunities; internal-only, private ("Private" / "Personal" / "No CRM" labels, Outlook sensitivity) and
        automated mail skipped unless a matched contact sent it. One row per Message-ID across employees (D45: inserts
        outside transactions, the index decides). Headers and a ≤ 500-character plain-text snippet only. "Emails" tab on
        Contact / Lead / Opportunity drawers (newest first, "Open in Gmail / Outlook" for the employee's own copy).
        Nightly bounded retention; audit of switches and purges. Missing scopes show as a provider problem and pause
        mail runs, never calendar sync. Not run against a real SQL Server, Google or Microsoft (fake provider and
        recorded-shape `fakeFetch` tests only). Review fixes (2026-11-27): mail from before the logging start (switch,
        person or default turned on, last purge) is never logged and switching off clears cursors; a purge takes the
        mailbox lease and a run it overtakes removes its rows; Bcc / list copies never show as participants to others;
        dedupe keyed on Message-ID + sender and a 48 h sent-time check; times capped at now + 5 min (Graph received
        mail by `receivedDateTime`); snippets cleared and hidden when switched off; continuation runs get their own
        job id, poll jobs run at a low priority; a Graph message deleted before its header read is skipped; service
        tests for the record list. Owner steps: add `gmail.readonly` to the DWD entry, grant `Mail.Read`
        (scoped with RBAC for Applications), tell employees. Later: an Emails tab on the full record pages, an
        explicit "Log this email" from the record, Graph `$filter` on delta checked against a real tenant.

### Phase 15 — Documents (P2, 2026-11-25)

- [x] **Documents module** (2026-11-25) — Activities › Documents (modelled on the old CRM's Documents list): the
      documents added on opportunities (Documentation section: Document No, Document Date, Upload Doc; Remarks was removed on 2026-11-26), now
      kept in their own `Document` table (one per opportunity; existing ones migrated). Read-only at first; added, changed
      and deleted there too since CRM-693 (Phase 25). Table with Document No, Upload Doc (opens the file),
      Document Date, Opportunity, Sales Stage, Organization Name, Assigned to, Added By and Date Created; search,
      the Filter dialog, My Documents / Added in 7 Days pills, bulk Export to CSV and Download Selected Files,
      pagination; row → side drawer, eye → detail page with an inline preview of PDFs and images.
- [ ] Not in the first version: Category / Sub Category / Expiration Date (the opportunity form doesn't ask for them),
      several documents per opportunity, a Documents tab on the opportunity's related records, global search.

### Phase 16 — Holidays (P2, 2026-11-26)

- [x] **Admin › Holidays** (2026-11-26) — the company holiday list (modelled on the old CRM's Holidays list):
      Occasion, Holiday Date, Day and Status (Active / Inactive, as on Referrals; a Holiday Type column was dropped the
      same day). Add and edit in a dialog; search, year / status filters, sorting, pagination; bulk Mark Active,
      Mark Inactive and Delete. Import from .csv / .xlsx with a downloadable template, column mapping and a server
      check before saving that marks each row new, duplicate (already in the list or repeated in the file, skipped) or
      error. Same date + occasion can't be saved twice (unique index, 409 `DUPLICATE_HOLIDAY`). Audited (entity
      `Holiday`, CONFIG). Active holidays show on the Calendar page as amber day shading plus an all-day chip (agenda
      too), and the activity Start / End fields (form, quick create, reschedule) note when a day is a holiday. Import
      date cells are now read as the day written (they came out a day early east of UTC). **Repeats every year**
      (2026-11-26): a switch on the form swaps the date for Day and Month pickers; the list shows "Every year", the
      calendar puts the holiday on its day in any year (29 Feb on 28 Feb in other years), and import reads dates
      without a year (or a Repeats Every Year column) as yearly.
- [ ] Later, if wanted: holidays in the morning summary email, a warning on lead / opportunity Next Follow-up dates,
      per-branch holiday lists, and a "copy last year's holidays" action.

### Phase 17 — User profile (P2, 2026-11-26)

- [x] **Profile Phase 1 (PR1): My Profile and Security** (2026-11-26) — a `/profile` page for every signed-in user, opened from the
      navbar user menu ("My Profile") and the mobile drawer. Header card with a large avatar (change photo: pick, crop
      to a circle with zoom and drag / arrow keys, saved as a 256 × 256 WebP ≤ 512 KB; remove photo), name, role,
      department, username and last sign-in. **Profile** tab: first name (required), last name, mobile and office
      phone (E.164), saved with `PATCH /api/me/profile`; read-only work details (username, work email, role,
      department, member since). **Security** tab: change password (current / new / confirm with a live checklist:
      8–128 characters, a letter and a number, not the username, not the current password; the API enforces the same
      rules) which signs out every other session; "Where you're signed in" lists the Redis sessions (device from the
      User-Agent, IP, signed-in time, "This device") with Sign out per row and "Sign out of all other sessions"; when
      the password was last changed. Users table gains `firstName`, `lastName` (existing names split at the first
      space), `officePhone`, `passwordChangedAt`; `fullName` stays and is rebuilt from the names when a name changes (names are split from `fullName` when the
      stored parts are missing or stale, e.g. users created outside the app); photos
      in a new `UserPhoto` table served from `/api/user-photos/:id` (immutable URLs). The navbar and mobile drawer show
      the photo (initials otherwise) and the full name, read from `GET /api/auth/me` (now from the database). Audited:
      profile / photo edits (User `UPDATE`), `PASSWORD_CHANGE`, `SESSION_REVOKE` (SECURITY, NOTICE). User pickers'
      cache is now read guarded and dropped by profile edits. Not in Form Builder (user fields are admin settings);
      old-CRM fields such as Nature of Calls, Principal Company, cost and live tracking are not carried over.
- [x] **Profile Phase 2 (PR2): Admin › Users** (2026-11-26) — `/admin/users` (admin roles; a card on the admin
      landing page; not in Form Builder): a searchable, filterable list (Active / Inactive / All, role, department;
      cards on phones) with status chips (inactive, on leave, group login, must change password, email issue) and row
      actions; add / edit in a drawer: first / last name, username (set once at creation: lower-case letters, digits,
      `.`, `-`, `_`, 3–50, never changes), work email under the company email rule shared with Admin › API Integrations
      (`users/userEmail.service.ts`), role picked from the roles in use or typed (badges for "Admin" = admin panel and
      "Sees all" = every record; access stays decided by the role's name), a new free-text **job title**, department
      picked or typed, **reports to** (no cycles), mobile / office phone, group login and on-leave switches. New users
      and admin resets get a generated temporary password (or one the admin types), shown once, and **must change
      it** at next sign-in: the token's `mcp` claim limits the API to the change-password routes
      (`403 PASSWORD_CHANGE_REQUIRED` elsewhere) and the app sends them to My Profile › Security until they do.
      Deactivate / activate (guards: not yourself, not the last active admin); deactivation, a reset and a role change
      sign the user out of every tracked session. My Profile shows job title and reports to (read-only). Users table
      gains `jobTitle`, `reportsToId`, `mustChangePassword`, `createdBy`, `deactivatedAt`. Audited as the acting admin:
      User `CREATE` / `UPDATE` / `STATUS_CHANGE` and the new `PASSWORD_RESET` (SECURITY, NOTICE). Other screens'
      avatars are unchanged in this PR. Out-of-office dates are Phase 3 (only the on-leave switch here).
      *Temporary passwords and must-change-password were replaced on 2026-11-27 by emailed set-password links (next
      item).*
- [x] **Invite links instead of temporary passwords** (2026-11-27) — adding a user emails their work address (now
      required) a one-time link `${APP_PUBLIC_URL}/set-password?token=…` (256-bit token, only its SHA-256 stored in the
      new `UserInvites` table, 72 h, single use). The public `/set-password` page asks for the new password twice with
      the app's rules (no current password, no sign-in), then signs the user in and opens the dashboard. Admin › Users
      shows **Invited** / Active (plus "Invite expired" / "Invite not sent" / "Reset link sent"), and a row action
      **Resend invite** (an Invited user; also renews an expired link) or **Send password reset link** (an active
      account; the current password works until the link is used, which signs them out everywhere), each revoking older
      links. A failed email is shown to the admin with the mail server's reason (also right after Add user). Public
      routes `POST /api/auth/invite/verify` and `/invite/accept`: one generic `INVALID_INVITE` for every bad link,
      constant-time hash compare, 30 / 15 min per IP, tokens never logged. Removed: temporary passwords, the
      `mustChangePassword` column (users who still had one become Invited and need an invite), the `mcp` claim and
      `403 PASSWORD_CHANGE_REQUIRED`, `POST /admin/users/:id/reset-password` (now `/send-invite`). New audit actions
      `INVITE_SENT`, `PASSWORD_SET`. Deploy: `npm run db:deploy`; email must be on (`MAIL_ENABLED`, `SMTP_*`) and
      `APP_PUBLIC_URL` set to the CRM's public address.
      2026-12-14 (CRM-485): a link that was used, or whose user set a password after it was sent, answers
      `INVITE_USED` and the page offers only Sign in (no "Request a new link"); other bad links are unchanged.
- [x] **Profile Phase 3: Notifications & preferences** (2026-11-26) — a **Notifications** tab on My Profile
      (`/profile?tab=notifications`, not in Form Builder; `GET` / `PATCH /api/me/preferences`), stored in a new 1:1
      `UserPreference` table (no row = defaults, so nothing is backfilled). A user can turn off each bell kind
      (activity reminders, assignments, invitations, contract renewals; applied in the notification producer, on every
      path; kinds added later, such as `calendar_reconnect`, always deliver) and the morning summary email; pick a
      **default reminder** for activities they create (company default, No reminder or a reminder label; pre-fills the
      form only); and set **out of office** dates (inclusive, at most 365 days) with an optional message: while out of
      office (or on leave) the morning summary is skipped and pickers, the assigned-user card and Admin › Users show
      "Out of office until <date>" / "On leave". Bell notifications keep arriving. The bell footer links to the tab and
      the morning email preview says when and why it won't be sent. Changes audited as User `UPDATE`. The admin On
      leave hint now says what it does (shown when picked, no morning summary). Not done, by decision: reminder emails
      (no bell kind sends email, so the matrix shows only an In app column), per-invitee reminder offsets, admins
      editing someone's out-of-office (they see it), and hiding away users from pickers (they are labelled).
- [x] **Profile Phase 4: Connected accounts** (2026-11-26) — a **Connected accounts** tab on My Profile
      (`/profile?tab=connected-accounts`, between Notifications and Security; hidden while the user must change their
      password) hosting the Calendar thread's `CalendarConnectionsCard` unchanged (at the time: Google / Microsoft 365
      connect, reconnect, disconnect; status only since Calendar P2-2b, same export and props). The OAuth callback (`CALENDAR_CONNECTIONS_PAGE`, `…&calendar=connected|error&reason=&provider=`),
      its sign-in `?next=`, `calendar_reconnect` notification links (computed on read, so older rows follow) and the
      calendar's reconnect banner now open the tab; the card drops only its own callback params, so `?tab=` stays. The
      "Connected calendars" user menu and mobile drawer items are removed (the tab is reached from My Profile); the temporary
      `/connected-calendars` page is only a client redirect to the tab that keeps the query string (old bookmarks,
      callbacks in flight). Contract test: `ROUTES.PROFILE_CONNECTED_ACCOUNTS` equals the API constant and ProfileView
      has that tab. The company email editor and its unique index (`UX_Users_email`) already shipped with Calendar
      P2-1 / P2-2 (Admin › API Integrations › People, `users/userEmail.service.ts`). Only calendars are listed for now
      (no other account kinds).
- [x] **Profile Phase 5: Admin › Company formats** (PR5a + PR5b, 2026-11-26) — one company-wide setting on a new admin page
      (`/admin/company-formats`, not in Form Builder; `GET` / `PUT` / `DELETE /api/company-formats`, new single-row
      `CompanyFormatSettings` table): date format (`DD-MMM-YYYY` default, `DD MMM YYYY`, `DD/MM/YYYY`, `DD-MM-YYYY`,
      `MM/DD/YYYY`, `YYYY-MM-DD`), 12- or 24-hour time, Indian or international number grouping, with a live preview.
      A shared pure formatter core (`company-formats/core/displayFormats.ts`, copied to `frontend-crm/src/lib/display-formats`
      by `npm run sync:display-formats`, guarded by `contractSync.test.ts`). **No row = not customized**: every converted
      site keeps its own pre-Phase-5 style (legacy hints, golden "today" table in `displayFormats.test.ts`), so nothing
      changes until an admin saves; the first save unifies the styles; "Reset to CRM defaults" deletes the row.
      Applies to the main frontend choke points (`utils/date`, drawer fields, activity labels, form view mode, custom
      field values, record footer, list amounts, line items, scorecards, the calendar's time labels) and on the backend
      to quotation PDFs (dates, amounts, numbers, amount in words: million / billion for international grouping; PDF
      cache key includes the formats), the morning summary email, new bell notification texts and audit display
      times. Audited as `CompanyFormats UPDATE` (CONFIG). Not done, by decision: a currency choice (fixed INR; opportunities
      and quotations keep their per-record currency), a per-user locale, the timezone (stays `BUSINESS_TIMEZONE`),
      native date / time pickers (browser format) and exports (fixed format), and re-formatting stored text
      (notifications already sent, lead rating reasons, saved PDFs). Exactness exceptions: `Sept` → `Sep`, `-₹5`
      instead of `₹-5`, frontend instants in the business timezone instead of the device's.
- [x] **Profile Phase 5b: remaining format call sites** (2026-11-26) — moved the ad-hoc formatters still outside the PR5a
      choke points onto `utils/formats`, each with its legacy hint so nothing changes until an admin saves; after a save
      every screen follows the company formats and the admin page says "all screens": private date / time helpers
      (`integrationUi.tsx`, `profileUi.tsx`, `auditLogUi.tsx`, `TableFilterModal.tsx`, `followUpEvents.ts`,
      `FollowUpDecision.tsx`, `TicketBadges.tsx`, `contractDates.ts` + `contractColumns.tsx`, `holidayDisplay.tsx` (needs a
      yearly `DD-MMM` pattern), `applyFilter.ts`, `EmailVerification.tsx`, `EmailValidationView.tsx`,
      `ScorecardsAdminView.tsx`, `PdfTemplatesListView.tsx`, `DocumentSeriesView.tsx`, `AuditEventsChart.tsx`); raw ISO
      or baked strings (`leadColumns.tsx`, `opportunityColumns.tsx`, `relatedModules.config.tsx`); record counts
      (`DataTablePagination`, `DataTableToolbar`, `DataTableFilterPills`, `SearchResultsView`, `OrganizationsMasterView`,
      `ActiveFilterChips`, the five audit count helpers, `AuditIntegrityPanel`, `ScorecardPreview`, `utils/documentSeries.ts`);
      inline formats (`DrawerLayoutRenderer` %/discount, calendar titles and `CalendarFilters` for MM/DD order,
      `TimePicker` hints under 24h); backend `auditAdmin.present.ts` `cellValue` / `namedValue` (new behaviour once saved:
      days, date-times and amount-type fields in audit Before / After values, entry details and the undo preview; exports
      stay fixed), the `summarize()` export count and the `opportunity.validator.ts` commission message (mirrored in the
      frontend schema; `₹1,000` in both groupings). The legacy hints stay for now.

### Phase 18 — Security module (P1, started 2026-11-27)

Modelled on SuiteCRM's Users admin area. Audit of what existed (2026-11-27): User Management done (Admin › Users);
Role Management partial (fixed role names in code, admin panel and "sees every record" by name); Password
Management partial (fixed policy in code, change password, invite and reset links, sign-in rate limit per IP);
Security Groups and Security Settings missing.

- [x] **Role Management** (2026-11-27) — `Roles` table (migration `20261220100000_roles`) seeded at start-up from the
      role names in use with the access they had, so nothing changes on deploy. `/api/admin/roles` (list, create,
      edit, delete moving the users to another role; Super Admin locked; guards against removing your own or the
      last admin panel). Per-module View / Create / Edit / Delete / Export / Import at All, Own or None for leads,
      contacts, organizations, opportunities, quotations, contracts, tickets, referrals, activities, documents,
      products and partner companies, enforced by `requirePermission` on every module route, `buildAccessScopeWhere`
      / `assertRecordAccess` on lists and records, the import route and global search. `requireAdmin` (the role's
      admin panel switch) replaced the hard-coded admin role list. Admin › Roles page (card grid, editor with the
      permission grid and presets, duplicate, delete with reassign); Admin › Users picks roles from the table only;
      the app hides New, Import, Edit, Export, Convert, Quick Create items and modules the role can't use.
- [x] **One-click Forgot password** (2026-11-28, CRM-147) — clicking "Forgot password?" on the sign-in page sends the
      reset link straight to the typed username's company email and says "If this account exists, we’ve emailed a
      reset link to a***@company.com" (masked; a stand-in address when nothing matches). With no username typed, the
      link opens the Forgot password page, which now asks for the username only.
- [x] **Forgot password and account lockout** (2026-11-28) — "Forgot password?" on the sign-in page emails the same
      single-use 72 h reset link an admin sends (same answer whether or not the account exists; 5 requests / 15 min
      per IP, 3 links / hour per account). 5 wrong passwords within 15 min lock the account for 15 min (`423
      ACCOUNT_LOCKED`), cleared by a sign-in, a password reset or Admin › Users **Unlock account**; locks and unlocks
      audited. Defaults in `auth/accountLockout.ts` (`DEFAULT_LOCKOUT_POLICY`, read through `getLockoutPolicy()`).
- [x] **Company email: Gmail sender, email queue and templates** (2026-11-28, CRM-121) — Admin › Email: Outbound
      Email (Gmail API through the Google Workspace service account of API Integrations with domain-wide delegation
      and `gmail.send`, or the SMTP environment settings; sender, display name, reply-to, daily limit, Check
      connection, Send test email), Templates (invite, admin reset, Forgot password reset; account locked and morning
      email reserved; merge fields, preview, reset to default), Email Queue (every email, retry). One mail service with
      a background queue, retries with backoff and a daily limit (system-design §5.2a). Not yet: the morning email on
      templates, inbound email, campaigns, the account-locked email itself.
- [x] **Password Management** (done as Phase 19 SEC-01, 2026-12-02) — admin-set password rules (length, character classes, expiry, reuse history), an
      admin screen for the lockout policy (attempts, window, lock length: today the defaults in `accountLockout.ts`),
      forced change on expiry.
- [x] **Security Groups** (2026-11-28, CRM-129) — `SecurityGroups` / `SecurityGroupMembers` (migration
      `20261230090000_security_groups`), Admin › Security Groups (`/admin/security-groups`: groups as a tree with
      parent groups, members picker, archive / restore, delete; audited as `SecurityGroup`). A **Group** level next to
      All / Own / None for View / Edit / Delete on every module with an owner: records assigned to or created by anyone
      in the user's groups, a parent group also seeing its sub-groups. Enforced through the same `buildAccessScopeWhere`
      / `canAccessRecord` path as Own (lists, records, exports, scorecards, calendar, product usage, morning summary);
      the app hides Edit / Delete outside the group (`access.teammates`). No role gets Group until an admin picks it.
      Not yet: a user's groups shown and edited in Admin › Users; per-record sharing with a group regardless of owner.
- [x] **Security Settings** (now Phase 19 SEC-07, done 2026-12-02: who may assign to whom, pickers by group) — company switches: inherit the creator's / assignee's groups on new records, who may
      assign to whom, session timeout, sign-in IP allow-list.
- [x] Export and Import on every module (2026-11-28): every module has View / Create / Edit / Delete / Export / Import
      except Documents (View and Export); stored roles read a module's new Export / Import as No until an admin
      turns it on.
- [ ] Not yet: field-level permissions (now Phase 19 SEC-06).

Exit: an admin can create a role, limit it to own records or no access per module, assign it in Admin › Users, and
the API refuses (403) and the app hides everything the role doesn't allow.

### Phase 19 — Admin panel (P1, approved 2026-12-01)

The full plan, with the old SuiteCRM admin mapped item by item, the comparison with Salesforce, HubSpot, Zoho,
Dynamics 365 and Odoo, and every item's reasons and details, is the Claude Doc "Nandini CRM: Admin Panel Build Plan"
(v2, 2026-12-01). This phase mirrors its items and order. Each item gets one Jira ticket in the CRM project (L and XL:
one ticket per PR) when its work starts, and is ticked here when it merges.

About 80 items in 15 sub-phases, grouped into three milestones: **M1** covers P0–P5 (about 110 PRs, target early February
2027), **M2** makes the CRM industrial grade (P8–P11), **M3** adds extra
channels and platform features (P12–P14). Size is in PRs: S = 1, M = 2–3, L = 4–6, XL = 7 or more.

**Two rules the engines follow.** Anything that must hold before a record is saved (layout and validation rules,
duplicate rules, assignment on create) runs inside the write, synchronously. Anything that reacts after a save
(workflows, SLA timers, approvals, webhooks, notifications) runs from the record events worker (F-03) and never blocks
the save. Business hours (ORG-02) is shared by SLA timers, assignment and "N business days" conditions.

**Conventions for every item:** Jira ticket first and Done after merge; settings through the F-01 registry, audited as
Configuration; secrets sealed with the secret box and never returned; each admin route checks its admin area (SEC-10);
engines respect row-level access and have a run log, test mode and "why" view (F-05); new CRM form fields registered in
Form Builder (admin pages excepted); one label and key per field everywhere; dropdowns are MUI Autocomplete / Select;
pills from `useDropdownPillOptions`; long text unlimited; responsive; theme tokens only; docs in the same PR.

#### Foundations

| ID | Item | Size | Priority | Phase |
| --- | --- | --- | --- | --- |
| F-01 | Settings registry: typed company settings (key, Zod schema, default, scope, audit label, cache) over `ModuleSetting`; `GET / PUT /api/admin/settings/:key` with `clientVersion` and 409 on a stale save | M | Must | P0 |
| F-02 | Condition engine: one pure TypeScript core shared by API and app (contract-tested like the display formats core), the Filter dialog's condition model, AND / OR groups | L | Must | P0 |
| F-03 | Record events: a `RecordEvent` outbox row in the same transaction as the audit entry, and a `crm-events` worker that hands each event to the engines (claimed rows, replay, 30-day retention) | M | Must | P0 |
| F-04 | Merge fields: one catalog per module from Form Builder, formatted with Company Formats, and one renderer for email, WhatsApp, SMS, notification and workflow texts | M | Must | P0 |
| F-05 | Rule run log and test mode: a run row per rule and record, "Why did this happen?", "Test on a record" (built with AUT-02, P3) | M | Should | P2 |
| F-06 | Admin home and admin areas: nine sections, search over pages and settings, recently opened pages, no "Coming soon" cards; each page belongs to an admin area | M | Must | P0 |

#### Sub-phases

| Sub-phase | Items | Exit check | About |
| --- | --- | --- | --- |
| P0 Foundations and admin home (M1) | F-01, F-02, F-03, F-04, F-06, dead menu links | Admin home with sections and search; condition engine with unit and contract tests; every module write leaves a record event | 15 PRs |
| P1 Security and users (M1) | SEC-01, SEC-02, SEC-07, SEC-10, SEC-11, SEC-12, DAT-03 | Admin sets password, lockout and session rules; a leaver's records move in one step; an HR role manages users only | 17 PRs |
| P2 Data quality and data tools (M1) | DAT-01, DAT-02, DAT-04 to DAT-08, F-05 | Duplicates caught the same way in forms, import and API; two organizations merged with all their records; database size and backup age on screen | 21 PRs |
| P3 Lead intake (M1) | ORG-02, AUT-02 (leads), INT-07, INT-01, SAL-05, SYS-02 | An IndiaMART enquiry becomes a de-duplicated lead within minutes, assigned round robin to someone at work, and the job shows in the jobs monitor | 21 PRs |
| P4 Sales setup (M1) | SAL-01, SAL-02, ORG-01, ORG-04 | **Done** 2026-12-08 (Jira CRM-305): closed by the owner. SAL-01 was removed, brought back on 2026-12-09 (CRM-335), then cut down the same day to each company's quotation PDF template (CRM-355); COM-01 moved to P8 | 20 PRs |
| P5 Reports and dashboards (M1) | RPT-02, RPT-03, RPT-01 | Management's weekly reports run in the CRM; each role opens on its own dashboard | 16 PRs |
| P8 Automation (M2) | SYS-01, SYS-03, COM-02, COM-01, AUT-01, RPT-04 | **Done** 2026-12-09 (also report PDF export, CRM-336). An admin builds "when X, then notify, assign, create a task, send an email" and sees each run | 18 PRs |
| P8b Report depth (M2) | RPT-05, RPT-06, RPT-07, RPT-08, RPT-09 | Planned 2026-12-09 at the owner's request (Jira CRM-396); RPT-05 done 2026-12-10 (CRM-398), RPT-06 done 2026-12-10 (CRM-399), RPT-07 done 2026-12-10 (CRM-400), RPT-08 done 2026-12-10 (CRM-401). A report filters with nested AND / OR groups, shows an opportunity's organization city, switches between table and chart, and counts each record's linked records | 12 PRs |
| P9 Approvals and targets (M2) | AUT-03, SAL-03, SAL-04 | A quotation over the discount limit waits for the manager's approval; the forecast page shows each person against target | 13 PRs |
| P10 Service desk (M2) | SVC-01, AUT-02 (tickets), AUT-04, SVC-02 | An email to support opens a ticket, assigned to a team, with an SLA timer that escalates on breach | 18 PRs |
| P11 Security depth (M2) | SEC-06, SEC-09, SEC-08 | A role can't see commission anywhere: screens, exports, search, PDFs or reports | 16 PRs |
| P12 WhatsApp and SMS (M3) | COM-03, COM-04 | A quotation PDF goes out on WhatsApp from the record and replies show on it | 11 PRs |
| P13 Telephony and field app (M3) | COM-05, MOB-01, MOB-02 | Click-to-call logs the call; field staff check in from the installed app | 16 PRs |
| P14 Platform and extras (M3) | INT-02 to INT-06, SEC-03 to SEC-05, ORG-03, SAL-06, SAL-07, SVC-03, AUT-05, DAT-10, COM-06 | Picked one by one, when asked | as needed |

Approvals, discount limits and assignment rules ship switched off (assignment stays Manual by default), so nothing
changes for users until an admin turns them on.

#### Items

**P0 — Foundations and admin home**
- [x] F-01 Settings registry (2026-12-01, CRM-211): `defineSetting` in `modules/settings`, rows in `ModuleSetting
      (company, key)` with a new `version` column, `GET / PUT / DELETE /api/admin/settings[/:key]` with `clientVersion`
      and 409 `SETTING_VERSION_CONFLICT`, audited `Setting` (Configuration), `useAdminSetting` on the frontend
     (system-design §3.8). No setting is registered yet: P1's security pages are the first.
- [x] F-02 Condition engine (2026-12-01, CRM-212): the shared core in `modules/conditions/core`, copied to
      `frontend-crm/src/lib/conditions` (`npm run sync:conditions`, contract-tested), with ALL / ANY groups, the Filter
      dialog's operators plus rule operators, fields from Form Builder, evaluation with a per-rule explanation, and
      validation with paths (system-design §3.9). "N business days" follows ORG-02.
- [x] F-03 Record events outbox and worker (2026-12-01, CRM-213): `RecordEvents` written by the audit write path in
      the same transaction for every CRM record change, the `crm-events` worker (claims with READPAST, handlers,
      backoff, failed after 5 attempts, stale-claim recovery, 30-day purge, replay) (system-design §5.6). No handler
      yet: workflows and SLAs are the first.
- [x] F-04 Merge field catalog and renderer (2026-12-01, CRM-214): `{{path | fallback}}` tags, a catalog per module
      from the Form Builder (record, related records, assigned user, sender, company, system), values in Company
      Formats, one renderer shared with the frontend (system-design §3.10). The email templates use it; the "Insert
      field" picker comes with the P4 template editors.
- [x] F-06 Admin home with sections and search (2026-12-01, CRM-210): `/admin` grouped into the admin areas that
      have pages, search over pages and the settings inside them, "Recently opened" (system-design §8.16). Rating and
      Response Rules get their own entry under Automation (a link into Form Customization). Each page's area is set;
      granting areas to roles is SEC-10.
- [x] Dead menu links (2026-12-01, CRM-209; was CUS-07 part 1): the side menu's dead links (SLA Policies, Helpdesk Teams, Categories,
      Stock Movements, Reports all pointed at the dashboard) are hidden until their pages exist.

**Users, access and security (SEC)**
- [x] SEC-01 Password and lockout policy — M, Must, P1 (replaces Phase 18 "Password Management") (2026-12-02, CRM-217):
      Admin › Password & Sign-in (`/admin/password-policy`, company setting `security.passwordPolicy`): minimum length,
      letter / capital / small letter / number / symbol, not the username, remembered passwords (`PasswordHistory`),
      expiry (a short set-password link at sign-in) and the lockout numbers; one rules core shared with the frontend
      (`npm run sync:auth-rules`).
- [x] SEC-02 Sessions and concurrent login, "Who's signed in" — M, Must, P1 (CRM-218): Admin › Sessions
      (`/admin/sessions`): Who's signed in (everyone's sessions with device, IP and last active; sign out one or all of
      a person's) and Session rules (company setting `security.sessionPolicy`, for everyone and per role): sessions at
      once with sign-out-oldest or refuse at the limit, idle timeout (a sliding Redis TTL) and the longest session.
- [ ] SEC-03 Two-step verification — M, Later (not wanted for now), P14
- [ ] SEC-04 Sign in with Google or Microsoft — M, Later (not wanted for now), P14
- [ ] SEC-05 Office network only (IP allow-list) — S, Later, P14
- [ ] SEC-06 Field-level security (replaces Phase 18 "field-level permissions") — XL, Should, P11
- [x] SEC-07 Security settings (replaces Phase 18 "Security Settings") — S, Must, P1 (CRM-219): Admin › Assignment
      rules (`/admin/assignment-rules`, company setting `security.assignmentRules`): who people can assign records to
      (anyone, people in their security groups, the people who report to them; admins never limited), enforced on
      every Assigned To including imports (`400 ASSIGNEE_NOT_ALLOWED`), and user pickers listing only people in the
      same security groups. Not done here: inheriting groups on new records and a sign-in IP allow-list.
- [ ] SEC-08 Record sharing and sharing rules — L, Later, P11
- [ ] SEC-09 "My team" access level — M, Should, P11
- [x] SEC-10 Admin areas per role — M, Should, P1 (2026-12-02, CRM-220): a role holds no admin access, full admin or
      some admin areas (Admin › Roles › Admin access); every admin route checks its area, the admin home, search and
      recent pages show only the person's areas, a non-full admin can only give or manage areas they hold, and the
      last full admin is protected (system-design *Authorization*).
- [x] SEC-11 User admin extras (leavers, reassign on deactivate) — M, Must, P1 (2026-12-02, CRM-222: a, b and c below)
      - [x] Leaver record transfer (2026-12-02, CRM-222): on deactivate, or later for an inactive user, move their records
            to a new owner per module, open records or all, follow-ups and repeating activities included, in one
            audited background Mass Update run (`module = 'leaver'`, system-design §5.7; new owners get one bell).
      - [x] Delete user (2026-12-14, CRM-465): Admin › Users deletes a deactivated user who owns no records (move them
            first with the leaver transfer); history keeps the username (`DELETE /api/admin/users/:id`, system-design §8.7).
      - [x] Security groups on the user (2026-12-02, CRM-222): shown and edited in the Admin › Users drawer
            (`PUT /api/admin/users/:id/security-groups`), audited on each group and on the user; adding or removing a
            member follows the manage rule on both screens (system-design §8.7b).
      - [x] One Save for the user's groups (2026-12-14, CRM-499): no separate "Save groups" button; Save changes /
            Add user stores the picked groups with the other fields (`groupIds` on POST / PATCH /api/admin/users).
      - [x] Bulk add users from a sheet (2026-12-02, CRM-222): Admin › Users › Bulk add uploads an .xlsx / .csv, maps
            its columns, checks every row on the server with Add user's rules (blank usernames made from the name,
            Reports to by username / email / name, managers in the same sheet above their people) and adds the ready
            ones in small sequential requests, each with its invite; rows not added download with their errors
            (`POST /api/admin/users/import`, system-design §8.7). A re-sent batch (answer lost to a timeout) never adds
            a row twice (`UserImportRows`, migration `20270115090000_user_import_rows`).
      - [x] Sign in as (2026-12-02, CRM-222, SEC-11c): an admin holding the Users area signs in as an active user from
            the Admin › Users row menu to see the CRM as they do, for at most an hour (never past their own session),
            outside the user's session limit; a banner offers "Return to your account". Everything is saved as the
            user and audited with the admin (`AuditLog.impersonatorId` / `impersonatedBy`, migration
            `20270116090000_audit_impersonator`; `IMPERSONATE_START` / `IMPERSONATE_END`); password, profile, sessions,
            booking links and logged email stay off limits (`403 IMPERSONATION_FORBIDDEN`). The session ends at once
            when the admin's own session does (`POST /api/admin/users/:id/impersonate`,
            `POST /api/auth/impersonation/return`, system-design §3.6 *Sign in as*).
- [x] SEC-12 Security alerts — M, Should, P1 (2026-12-04, CRM-223): rules for failed sign-ins from one IP, mass
      deletes by one person, large exports (any list screen's Export, now audited as `ListExport`, and the Audit Log's)
      and admin access granted (a role change, a new, bulk-added or re-activated user, a role edit, a deleted role's
      people moved); a minute sweep of the audit log plus an instant per-IP sign-in counter; one alert per rule, subject
      and cooldown; bell (`security_alert`) and email (`security_alert` template) to every Monitoring admin; Admin ›
      Audit Log › Alerts lists them (open / acknowledged / resolved, Open alerts tile) with the Alert rules editor
      (company setting `security.alertRules`). `SecurityAlert` table (migration `20270120090000_security_alerts`);
      `GET/POST /api/admin/audit-logs/alerts…` (API plan §2.7); system-design §3.6, §5.8.

**Company and localization (ORG)**
- [x] ORG-01 Company profile extras — S, Must, P4 (2026-12-08, CRM-295): Admin › Company Details › **Company Profile**:
      the company logo (app header, sign-in and public pages, emails, PDFs whose template has no logo), the financial
      year start month (moved here from Document Series, which shows it read only) and the business time zone (read
      only, `BUSINESS_TIMEZONE`). `CompanySettings` logo and `fyStartMonth` columns, `/api/public/company` (api-plan,
      system-design §8.30).
- [x] ORG-02 Business hours — M, Must, P3 (2026-12-05, CRM-264): Admin › Company › **Business hours**
      (`company.businessHours`: up to three windows per weekday, holidays closed or not, Monday to Saturday 09:00–19:00
      by default) with a preview, and the business time core (`modules/business-hours/businessTime.ts`: open now, next
      opening, add business minutes or days, business time between) for AUT-02, AUT-04 and conditions (api-plan §2.14,
      system-design §8.21).
- [ ] ORG-03 Holidays extras — S, Later, P14
- [x] ORG-04 Currency setter with automatic rates — M, Must, P4 (2026-12-08, CRM-291): Admin › Company
      Formats › **Currencies** tab (own page until CRM-294) (`company.currencies`: which currencies the quotation dropdown offers besides INR, default USD, EUR,
      GBP, AED; Frankfurter first, ExchangeRate-API's open endpoint for anything it didn't quote; fetched again every
      6 / 12 / 24 hours, on read; fixed rates per currency), Test and Fetch rates now. Quotations store an ISO code and
      `exchangeRate` (rupees for one unit): the form starts with the latest rate, the user may change it, and a new rate
      or currency converts the amounts already entered. No GST outside INR. Both sources quote INR (checked). See
      system-design §8.29, api-plan §2.19. Quotation scorecard totals and the High Value pill count
      in rupees at each quotation's rate (CRM-292). Follow-up: the rate sources are not listed on Admin › Integrations.

**Customization (CUS)**: dropped 2026-12-08 at the owner's request (Jira CRM-302). None of CUS-01 to CUS-10 will be
built: no stage settings, layout or validation rules, dependent dropdowns, new field types, shared list views,
navigation switches, search settings, drawer footer builder or custom modules. CUS-01 Stage settings had been built
(CRM-296, #278, #279) and was removed (CRM-301, #282); the dead menu links fix above (CRM-209) stays.

- [x] Field Rules (2026-12-10, Jira CRM-407, with CRM-387 / CRM-388; the owner asked for "linkages" back): part of
      CUS-02 Layout rules, CUS-03 Validation rules and CUS-04 Dependent dropdowns revived as one Form Builder tab on
      every form. A rule's conditions (the shared condition engine, groups up to 3 levels) show, hide or require
      fields, fill one in, limit a dropdown's options or check a value against another field or a fixed value. Forms,
      the Live Preview and drawers follow them; the server checks them on every save, import and mass update. Hidden
      fields keep their values. First use: Opportunities Advance Amount (new column), shown at Sales Stage Advance
      Received and Closed Won, required at Advance Received, never above Actual (Before Tax). Stage order /
      "required to enter a stage" were not brought back. Web forms and IndiaMART intake don't apply the rules (they
      never refuse an enquiry). system-design §8.42, api-plan §2 form-configs.
- [x] Built-in conditional fields became editable Field Rules (2026-12-10, Jira CRM-410; the owner asked "the built
      in rules should also show in the field rules to be editable"): Lead Source → Referred By / Partner Company, GST
      Number for Registered / SEZ, Nature of Partner for Partner organizations, Commission → amount / type / payee
      bank details, Sales Stage PO → Add Document Yes (locked), Add Document → document fields. Seeded as ordinary
      rules (migration `20270226090000_field_rules_built_in`); the coded checks on forms, API, imports and Convert Lead
      are gone. Rules gained "empty the values while hidden" (show / hide) and "lock the value" (fill in).
- [x] Last coded field rules moved into Field Rules (2026-12-17, Jira CRM-607; the owner: "don't make anything
      hardcoded"): Commission Type from the amount (Self up to 1,000, Other above, two locked fill-ins the API also
      writes), development project Advance Amount, product Contract Title and MSP ≤ MRP, contract End ≥ Start Date,
      quotation Valid Until ≥ Quotation Date (migration `20270403090000_field_rules_from_code`). Activity Note / Task
      stay coded (owner's choice). system-design §8.42.

**Partner Companies module removed** (2026-12-08, Jira CRM-304): its pages, API (`/partner-companies`,
`/lookups/partner-companies`, `/lookups/partner-contacts`), Form Builder form, drawer layout, roles, import / export,
duplicate rules, mass update, leaver transfer, recycle bin, global search and seeds are gone, as is the Ticket form's
Partner Company tab. Migration `20270208090000_remove_partner_companies` drops its tables and columns and every
setting saved for it. The Lead / Opportunity Partner Company field (an organization whose Customer Type is Partner)
stays. Earlier entries below that mention partner companies are history.

**Automation and process (AUT)**
- [x] AUT-01 Workflow rules — XL, Should, P8. Jira CRM-341. **Done 2026-12-09.** **PR A** (2026-12-09) the engine and API: `WorkflowRule`,
      `WorkflowFire` (migration `20270215090000_workflow_rules`), `modules/workflows` (triggers created / updated /
      created or updated / field changed / N days before or after a date; actions set a field, assign, create an
      activity, send a shared email template, notify people (`workflow_alert`), call a webhook), the record events
      handler and the 15-minute date sweep on `crm-events`, chain guard (a rule never sets itself off, depth 3), daily
      cap, run once per record, run log (`RuleRun` engine `workflow`) and "Test on a record" (api-plan §2.25,
      system-design §8.37). **PR B** (2026-12-09) the Admin › Automation › Workflows page (`/admin/workflows`): rules
      per module with drag to reorder, the rule editor with "Test on a record", and the run log. WhatsApp waits for P12.
  - [ ] **Workflows, highly customizable** (owner's ask 2026-12-18), Jira epic CRM-629, in five phases:
    - [x] Phase 1 (CRM-630) more "Run the rule when" options: the owner changes, a lead is converted, deleted, restored, and
          on a schedule (every day / working day / weekday / day of the month, for each record meeting the conditions);
          the list grouped (system-design §8.37).
    - [x] Phase 2 (CRM-631) richer conditions: who made the change (user, role, the owner), how (form, import, API or
          web form, another workflow, a background job), inside business hours, related records' fields.
    - [x] Phase 3 (CRM-632) more actions: email to anyone (customer, owner, manager, users, roles, typed addresses,
          CC) and from the owner's own Gmail, set a field from another field or today ± days, update a related record,
          add a note, round-robin and related-owner assign, a full webhook (method, headers, JSON body).
    - [x] Phase 3b (CRM-635) Create a record (lead, contact, organization, ticket, referral) and signed webhooks.
    - [x] (CRM-645) Create a record also makes opportunities (named products, copied lines) and contracts (copied
          from an opportunity, one per Contract Title, no duplicates); Closed Won contract and renewal templates.
    - [x] Phase 4 (CRM-636) flow: Wait actions (hours / days, go on only if the conditions still hold), "Otherwise"
          actions, stop the rules after this one, catch-up of missed date / scheduled runs (3 days back).
    - [x] Phase 5 (CRM-637) tools: Run workflow on a record and as a list bulk action, run on existing records, a log of
          runs that didn't match (per rule, and every manual run), copy a rule, rule templates.
    - [x] Phase 6 (CRM-638) workflows on Development Projects (Status testable; Run workflow in their list and drawer).
    - [x] Phase 6b (CRM-640) workflows on Sub-opportunities (owner's pick "Both modules"): record events, their own,
          the opportunity's, organization's and contact's fields in conditions, merge fields, Invoice No / Date settable,
          Run workflow in their drawer, "invoice raised" template. Owner is the opportunity's (no owner change).
    - Epic CRM-641 (2026-12-19): no hardcoded workflow; each becomes a built-in rule in Admin › Workflows.
    - [x] Phase 1 (CRM-642) built-in rules that run inside the save, with the stage and owner rules of leads,
          quotations and opportunities (on / off, conditions, settings, reset).
    - [x] Phase 2 (CRM-643) notification rules: channel lead first call (minutes setting), ticket reopened by a
          reply (status setting), ticket email notices, contract renewal notice, activity assigned / invited.
    - [x] Phase 3 (CRM-644) Development Projects: update notifications, testing reminder (working days setting) and
          overdue reminder as built-in rules; the Admin › Development Projects reminders page is removed.
- [x] AUT-02 Assignment rules (Manual stays the default) — L, Must, P3 (leads), P10 (tickets). **Leads done**, with F-05 built
      in (owner's choice 2026-12-05), Jira CRM-265: **PR A** (2026-12-05) the engine, rules API, run log and the lead
      create / import hook (`AssignmentRule`, `AssignmentCursor`, `RuleRun`, migration `20270129090000_auto_assignment`;
      api-plan §2.15, system-design §8.22); **PR B** (2026-12-05) the Admin › Automation › Auto-assignment page with
      "Test on a lead" and the run log; **PR C** (2026-12-05) "Why was this assigned?" on the lead drawer and a blank, optional Assigned To on the
      lead create form while auto-assignment is on. **Tickets done 2026-12-11** (Jira CRM-436): ticket rules on the same
      engine and page (Leads / Tickets tabs), a rule can send the ticket to a helpdesk team with a person or to the
      team's queue (`AssignmentRule.teamId`, method `queue`, migration `20270304090000_assignment_rule_team`).
- [x] AUT-03 Approvals (off by default) — L, Should, P9. Jira CRM-419. **Done 2026-12-11.** Engine and API (`ApprovalProcess`, `ApprovalRequest`, `ApprovalTask`; lock while pending; quotation PDF and email gated), then Admin › Automation › Approvals, the Approvals page, the navbar button and the record banner. See system design §8.43.
- [x] AUT-04 SLA policies and escalation — XL, Should, P10 (done 2026-12-12, CRM-437: Admin › Service setup › SLA
      Policies, ticket SLA timer, 75% / breach notices, escalation, SLA report; system-design §8.46)
- [ ] AUT-05 Lead scoring v2 — M, Later, P14

**Sales configuration (SAL)**
- [x] SAL-01 Quotation settings — M, Must, P4. Jira CRM-297. **PR A** (2026-12-08): Admin › Sales setup › Quotation
      Settings with the Defaults (default Round Off on new opportunities; per issuing company the PDF template and the
      starting Validation Period, Terms & Condition and Payment Terms), applied on the new quotation form and when
      printing (system-design §8.34, api-plan §2.22). **PR B** (2026-12-08): Terms library tab (Terms & Condition and
      Payment Terms with their text, editable by Sales setup admins). Removed on 2026-12-08 (CRM-305) and brought back
      unchanged at the owner's request on 2026-12-09 (CRM-335). Cut down on 2026-12-09 (CRM-355): the page is gone (the
      Terms library duplicated Form Builder › Dropdowns; Round Off and per-company terms defaults dropped); only each
      company's Quotation PDF Template stays, picked per template in Admin › PDF Templates' Companies column (CRM-358; many to many since CRM-359). Tax rates were never built.
- [x] SAL-02 Quotation revisions — L, Must, P4. Done 2026-12-03 (Jira CRM-235 / 236 / 237 / 206 / 250): "Revise
      Quotation" beside Edit (drawer and page, for anyone with Create on Quotations) makes `<original>-R1`, `-R2`…;
      only the latest version can be revised (not Confirmed / Closed Lost), older versions stay read-only; Product
      Category editable on the revise form. Older versions stay deletable with Delete permission. Changed 2026-12-07
      (Jira CRM-289): the opportunity drawer no longer offers "Revise Quote" (CRM-250, removed with its
      `opportunitySyncedAt` column); once a quotation exists its button is "View Quote", opening the latest version. Changed 2026-12-09 (Jira
      CRM-349): the revise form takes the organization's and contact's current name, GST, address, number and email.
- [x] SAL-03 Discount policy (uses the product's MSP) — M, Should, P9. Jira CRM-424. **Done 2026-12-11.** Company setting `sales.discountPolicy` (limits per role on line and lump sum discount, below MSP), refused or sent for approval through AUT-03; Admin › Sales setup › Discount policy and a hint on the forms. Replaced by the combined policy (Phase 34).
- [ ] SAL-04 Targets and forecast — L, Should, P9
- [x] SAL-05 Web-to-lead forms — L, Should, P3. Jira CRM-287 (2026-12-07): Admin › Web Forms (`/admin/web-forms`)
      builds forms from lead fields (Form Builder labels, custom fields included, plus Message), each with a hosted page
      `/web-forms/<slug>` and an embed code (auto-height iframe that passes on the embedding page's UTM tags);
      honeypot, signed load time (under 3 s is dropped, over 24 h reloads) and per-IP / per-form rate limits on the
      booking pages' public set-up; consent tick box; `web_form_thank_you` email; leads through `intakeRecord` (a note
      on a matching record), owned by auto-assignment or the form's person, a Call 30 business minutes on; submissions
      log with Retry. Shared with IndiaMART: `leads/lead.channel.ts`, `middlewares/publicRateLimit.ts`,
      `utils/publicSlug.ts`.
- [ ] SAL-06 Proforma and invoices — M, Later, P14
- [ ] SAL-07 Product catalogue settings — M, Later, P14

**Service configuration (SVC)**
- [x] SVC-01 Helpdesk teams and queues — M, Should, P10. Jira CRM-435. **Done 2026-12-11.** A Security Group marked as a helpdesk team (Team Lead, Team Email; Admin › Service setup › Helpdesk Teams), `Ticket.teamId` with an empty Assigned to while the ticket waits in the team's queue, members see the queue and the lead the whole team, Tickets tab "Unassigned in my teams" (system design §8.45).
- [x] SVC-02 Email-to-ticket — L, Should, P10. Jira CRM-439. **Done 2026-12-12.** A helpdesk team's support mailbox (Google Workspace / Microsoft 365 mail connection) read every 2 minutes: new mail opens a ticket in the team's queue (contact matched by email, Source Email), replies with the ticket number or in the same conversation thread in (Resolved reopens, Closed opens a follow-up), attachments virus scanned and kept, acknowledgement with the ticket number, auto-reply / bounce / loop protection (system design §8.47).
- [ ] SVC-03 Customer satisfaction — M, Later, P14

**Communication channels (COM)**
- [x] COM-01 Customer email templates and sending — L, Must, P8 (moved from P4 at the owner's request, 2026-12-09).
  Jira CRM-339 (2026-12-09): Email Templates page (`/email-templates`, personal or shared, folders, merge fields), an
  email signature on My Profile, and Send email on leads, opportunities, quotations, contacts and tickets (quotation PDF
  attached, files, sent through the mail queue, kept on the record's Emails tab). Admin › Email › Outbound Email ›
  Customer emails: send from the person's own Gmail mailbox. See system-design §8.36.
- [x] COM-02 Notification centre — M, Should, P8. Jira CRM-338 (2026-12-09): Admin › Notifications
  (`/admin/notifications`, setting `notifications.center`) lists every notification type with Email, Browser
  notification, "People may turn it off" and Also notify (manager, roles); My Profile › Notifications shows the types
  people may change with Bell / Email / Browser switches (`UserPreference.notificationsJson` replaced the four bell
  columns) and a Browser notifications card (Web Push, `PushSubscription`, service worker `push-sw.js`). Watchers are
  not built (the CRM has no watchers). See system-design §8.35.
- [ ] COM-03 WhatsApp Business — XL, Should, P12
- [ ] COM-04 SMS — M, Later, P12
- [ ] COM-05 Telephony — XL, Later, P13
- [ ] COM-06 BCC logging address — S, Later, P14

**Integrations and developer (INT)**
- [x] INT-01 IndiaMART — M, Must, P3. Jira CRM-282 (2026-12-07): sealed Pull API key on the IndiaMART card, pulls every
      5–60 minutes within IndiaMART's limits with catch-up after downtime, de-duplicated by query id (`ConnectorItem`),
      mapped to a lead (Lead Source IndiaMART, Product Category rules, City master, the message in the Description)
      through DAT-01's `intakeRecord` (new lead, or a note on the matching record), owner by auto-assignment or the
      card's person, Pull now, key test and run log with retries (system-design §8.25, api-plan §2.16, database §4.46).
- [ ] INT-02 More lead sources — M each, Later, P14
- [ ] INT-03 API keys and public API — L, Later, P14. Record creates go through DAT-01's `intakeRecord`.
- [ ] INT-04 Outgoing webhooks — M, Later, P14
- [ ] INT-05 Tally — L, Later, P14
- [ ] INT-06 GST Number lookup — M, Later, P14
- [x] INT-07 Integrations hub — M, Should, P3. Jira CRM-274: **PR A** (2026-12-07) the connector catalog and
      the connector health read (on / off, health, last run, last error, usage), the `Connector` / `ConnectorUsage`
      store and the QuickEmailVerification key as a sealed setting (api-plan §2.16, system-design §8.25); **PR B**
      (2026-12-07) a card per connector and the key dialog. **CRM-275** (2026-12-07): API Integrations and the hub
      became one Admin › Integrations page (`/admin/integrations`, tabs All integrations, Calendar & email, People;
      the hub's API at `GET /api/admin/integrations/overview` and its code in `modules/integrations/`).

**Data management (DAT)**
- [x] DAT-01 Duplicate rules — L, Must, P2 (2026-12-04, Jira CRM-258): Admin › Data ›
      Duplicate Rules (`/admin/duplicate-rules`) sets, per module (leads, contacts, organizations, partner companies,
      referrals, products), what counts as a duplicate (field, method: exact / phone (E.164) / email / GST Number / PAN /
      company name / similar name, compared with which modules and columns) and whether a match blocks, warns (save
      anyway, audited) or only shows while typing; one server-side engine enforces it in every create, update,
      restore, lead conversion (plus a preview of what Convert links), undo, mass update and import; 409
      `DUPLICATE_RECORD` / `DUPLICATE_WARNING` with the matches and an acknowledgement token (`X-Duplicate-Ack`);
      contact / referral mobiles and GST Number / PAN now warn instead of refusing (system-design §3.11 / §8.17, api-plan
      §2.9, database-design §5; setting `data.duplicateRules`; migration `20270122090000_duplicate_rule_indexes`).
      **PR B** (2026-12-04): imports skip a row that looks like an existing record (default) or create it anyway,
      audited (`duplicates.onWarn`, skipped rows in the result and a "Skipped" sheet); the organization / contact /
      product bulk saves apply the rules themselves (`findDuplicatesBatch`, `duplicateParity.test.ts`); operator
      phone backfill `npm run phones:normalize` (`--dry-run` default, `--apply`; one audit entry per table).
- [x] DAT-02 Duplicate finder and merge — L, Must, P2 (2026-12-04, CRM-260). Builds on DAT-01's `scanDuplicateGroups` (groups by a rule's
      key in SQL) and `matchKeysFor` (a record's keys for one rule). **Admin panel only** (owner decision 2026-12-04):
      the finder and merge live in Admin › Data › Duplicates; nothing on forms, record drawers, list views or module
      pages. Three PRs:
      **PR 1, Finder** (2026-12-04, CRM-260): Admin › Data › Duplicates (Groups, Dismissed) for leads, contacts and
      organizations, behind the Data admin area; the scan hardened (take + 1 paging, every same-module phone column,
      open leads, GST Number gate, distinct counts, admin view counting what the admin can open) with member hydration;
      "Not duplicates" pair and value marks (`DuplicateDismissal`); `Organization.nameKey` / `tradeNameKey` +
      `npm run orgs:namekeys`; merged-row columns (`mergedIntoId`, `mergedAt`, `mergedBy`) and their guards (scope
      `all` candidate lookups skip merged rows; restore answers 409 `RECORD_MERGED_USE_UNDO`); migration
      `20270123090000_duplicate_finder` (system-design §3.11, api-plan §2.9, database-design §4.2-4.4, §4.38).
      PR 2: merge, undo and audit backend (job path included). PR 3: merge UI in the admin page, merge history and
      Undo merge in the Audit Log, the merged-record redirect.
      **PR 2, Merge backend** (2026-12-04): `/api/record-merge` (preview, merge, history, details, retry, undo plan,
      undo; Data admin area plus module Edit and edit access to both records) for pairs of leads, contacts or
      organizations: field / group picks, phone slots, email merge (max 20), every relation repointed with a
      `RecordMergeMove` manifest row (`OUTPUT … INTO`), partner / lead name-link renames, follow-up keep / cancel /
      relink, locks, inline up to 1,500 rows or a `crm-record-merge` job with heartbeat resume, two straggler sweeps,
      the loser soft-deleted with `mergedIntoId` (getById answers 404 `RECORD_MERGED` with a `merged` pointer), audit
      MERGE / MERGED_INTO / REVERT / RESTORE, and undo with no time limit (drift conflicts, name check, converted-lead
      refusal); migration `20270124090000_record_merge` (system-design §3.12 / §5.9, api-plan §2.10, database-design
      §4.39).
      **PR 3 UI** (built with PR 2, 2026-12-04): Compare & merge on the finder's group cards (`RecordMergeDialog`:
      keep-this-record choice, per-field / group picks, phone slots, emails, what moves, blockers and warnings,
      `MERGE_STALE` re-preview, background-run progress), the **Merge history** tab with Details, Retry and Undo merge
      (`MergeUndoDialog`), Merge details with the labelled counts and every changed row (the manifest, paged), Undo
      merge / View merge in the Audit Log (Data admin area only), and `useMergedRecordRedirect` on the record pages
      and list drawers so old links open the survivor (system-design §8.17). Open: time a 1,500-row inline merge on
      a real database and tune `MERGE_INLINE_LIMIT` (system-design §5.9). Follow-ups: n-way merges, other modules
      (opportunities, products), similar-name grouping, merging unlinked name-only rows.
- [x] DAT-03 Mass transfer, update and delete — M, Must, P1 (2026-12-02, CRM-221): Admin › Data › Mass Update picks
      a module's records with its Filter dialog, previews them, then changes their owner, sets one field or
      soft-deletes them in a background run (`crm-mass-action`) that writes each record through its module's service
      as the admin, with live progress, cancel, resume after a restart, per-record failures and a run history; no
      notification per record (system-design §5.7, api-plan *Mass update*, database-design §4.35 `MassAction`).
- [x] DAT-04 Import upgrades — M, Should, P2 (CRM-261, done 2026-12-05). Duplicate handling builds on DAT-01 PR B's batched matching (`findDuplicatesBatch`).
      Five PRs in the order A → D → B → C, E any time after A (undo ships before update mode, so no write path ships
      without its revert). Owner defaults: quotations and activities stay create-only; a blank cell keeps the current
      value (no clear marker); **user import is SEC-11b's Bulk add**, only listed read-only in Import history (no
      update or undo of users); saved mappings are not added to the Users / Holidays import dialogs.
      **PR A, Import runs + read-only history** (2026-12-05, CRM-261): one `ImportRun` per import (migration
      `20270125090000_import_runs`, undo columns included for PR D), written by `importService.start` (queued and inline
      paths), `processImport` (running, progress + heartbeat every 2 s, outcome with the first 500 failed / skipped
      rows) and the worker (`ensureRun`, `fail`); the job status answers from it once the BullMQ job is gone; an
      interrupted sweep (60 s, API and worker) marks dead runs `interrupted`; Bulk add batches add up on an `users`
      run; `/api/admin/imports` list + details (Data area; user imports also need the Users area); the wizard sends
      `headers` / `mapping`; Admin › Data › Import history page with details and Audit log links, "Open in Import
      history" from the import results (system-design §5 *Import flow*, §5.10, §8.18; api-plan §2.6, §2.11;
      database-design §4.40).
      **PR D, Undo this import** (2026-12-05, CRM-261): `GET|POST /api/admin/imports/:id/undo` and `/undo/cancel` (Data
      area + module Delete for created rows / Edit for updated rows, 30 days from the finish); items read back from the
      audit log by the import's request id (updates put back newest first, then created records deleted), frozen on the
      `ImportRun`, run by `crm-import-undo` (concurrency 1, in process without Redis) with claim + heartbeat and resumed
      by the import run sweep; every item re-checked just before it acts: updates through the Audit Log's Undo
      (`revertEntry`, extracted from `auditActionsService.undo`; fields changed since never overwritten), records linked
      since / merged / converted always kept, records changed since kept unless "Also delete" is ticked; `IMPORT_UNDO`
      audit entry and `actions.undoImport` on IMPORT entries. Frontend: Undo… / Undo the rest… on Import history rows,
      cards and details, `ImportUndoDialog` (plan in plain counts with the records named, "Also delete" choice, red
      confirm, progress + Stop undo, result) and `ImportUndoWatcher` (refreshes the touched lists when it ends), and
      Undo this import… on the import's Audit Log entry (system-design §5.11, §8.18, api-plan §2.11, database-design
      §4.40).
      **PR B, Update existing records** (2026-12-05, CRM-261): `POST /api/import/:entity` takes `match: { by, addUnmatched }`
      (`by` = number | email | mobile | name per module, `IMPORT_MATCH_KEYS`; quotations and activities stay create-only:
      400 `IMPORT_MATCH_UNSUPPORTED`; `duplicates.onWarn: 'create'` with a match is 400 `IMPORT_MATCH_MODE`); needs
      Import + Edit (+ Create with "Also add rows that match no record"). `imports/importMatch.ts` finds each row's one
      live record a chunk (25 rows) at a time, just before it is written: record numbers in any case (a deleted or
      merged record is named in the reason, never followed), emails through `EntityEmail`, mobiles in every stored form;
      converted leads, several matches, records the importer can't open or edit, and a key or record an earlier row of
      the file used fail the row; no match is skipped (`skipped[].kind = 'unmatched'`) or added. `imports/updateRow.ts`
      sends only the filled cells (no defaults, the match field left out, custom fields laid over the record's own,
      lead status kept, Customer Response and Converted refused) through the module's service with notifications quiet
      and the duplicate rules on changed match fields only; "unchanged" is read from the record before and after the
      save. `withLeadStatus` and the custom field merge moved to `mass-actions/massUpdatePatch.ts` (shared with Mass
      Update, no behaviour change there). Frontend: `ImportModePanel` (Add new records / Update existing records, Find
      each record by, "Also add rows that match no record"; Edit / Create rights from the role), `importMode.ts`
      (`updateModeConfig`: a record number column, only the key required, "Blank keeps the current value"), Updated /
      No change counts in the results, the toast and the tracker (system-design §5 *Import flow*, api-plan §2.6).
      **PR C, server preview** (2026-12-05): `POST /api/import/:entity/preview` (update imports only, 30 per user per
      10 minutes) runs the same matching as the import without writing (`imports/import.preview.ts`): each row's
      action (create / update / unchanged / skip / fail) with its reasons, and for the first 200 update rows the
      changes from → to, read through the module's service as the importer sees the record (labels from the Form
      Builder). Duplicate rules are left to the import. Frontend: `ImportUpdatePreview` (Add / Update / No change /
      Skip / Can't import tiles, All / New / Updates / Skipped / Problems pills, Action column, expandable changes),
      fetched on Next and dropped on Back; the button names the effect ("Add 12 and update 340 leads"); when the
      preview fails, the wizard's own checks show and starting the import asks to confirm first.
      **PR E, saved column mappings** (2026-12-05): `ImportMapping` table (migration
      `20270126090000_import_mappings`, database-design §4.41) and `/api/import/mappings` (list with the caller's recent
      runs per header set, create, rename / share / update with current columns under an `updatedAt` lock, delete;
      personal ones private to their owner, shared ones by Data admins and audited as CONFIG `ImportMapping`); an import
      sent with `mappingId` bumps its `lastUsedAt` and keeps its name on the run and the IMPORT entry. Frontend:
      `importMapping.ts` (`chooseMapping`: a saved mapping made from the same headers, else the user's last import of
      them, else a saved one the file has every column of, else automatic matching; laid over the automatic matching,
      fields gone from the form dropped, missing columns named), `SavedMappingBar` ("Column mapping" picker, Save
      mapping…, Rename / Update with current columns / Delete for the owner), `SaveMappingDialog` (Share with everyone
      for Data admins); the saved mode, key, "Also add" and duplicate choices come back with the mapping. Not added to
      the Users / Holidays dialogs.
- [x] DAT-05 Export governance — M, Should, P2 (CRM-262). Three PRs: A export limit per role + Export history, B
      server-side CSV / Excel files for large lists, C admin export field sets per module.
      **PR A** (2026-12-05): `Roles.exportRowLimit` (migration `20270127090000_role_export_limit`, Admin › Roles
      "Export limit") caps every list export of the role's users (`exportLimitFor` in the list engine; answer and audit
      entry say `limitedBy`; one shared toast note, `exportCutNote`, in the 12 lists); Admin › Data › **Export history**
      (`/api/admin/exports`, read from the `EXPORT` audit entries; system-design §8.19, api-plan §2.12).
      **PR B** (2026-12-05, PR C folded in after the owner chose form fields with admin-picked sets): the Export dialog
      on every list with a form builds a CSV or Excel file on the server (`POST /<module>/export/file`, up to 100,000
      rows or the role's limit) from the module's Form Builder fields; Admin › Data › **Export fields** keeps named
      field sets per module (`ExportFieldSet`, migration `20270128090000_export_field_sets`, one default per module).
- [x] DAT-06 Recycle bin — S, Should, P2 (2026-12-05, CRM-263). Admin › Data › **Recycle bin**: the deleted records
      of the 11 modules with records (`isDeleted = 1 AND mergedIntoId IS NULL` only: a record merged away comes back
      only through the merge's undo), search, Restore one or many through each module's own restore; "How long to
      keep" (`data.recycleBin`, Never by default, or 7 to 3,650 days) drives a purge job every 6 hours that deletes
      for good with a `PURGE` audit entry (api-plan §2.13, system-design §8.20).
- [x] DAT-07 Storage watch (SQL Server Express cap) — S, Must, P2 (2026-12-04, CRM-255): Admin › Storage &
      Backups (`/admin/system-health`, Monitoring area), Storage tab: data in use against the Express cap (the log
      doesn't count), files, the 15 biggest tables, the audit log's size and growth per month, a 90-day size history
      (`DbSizeSnapshot`, one reading a day) with "months until full"; an hourly check warns the Monitoring admins at 70%
      and 85% (bell `system_health`, email template `system_health`, at most once a week per level, at once when it
      rises) (`SystemHealthWarning`; setting `system.healthWarnings`; migration `20270121090000_system_health`;
      `GET /api/admin/system-health/storage`; system-design §3.6a). Needs VIEW DATABASE STATE for the tables section.
      2026-12-04 (CRM-259): the cap follows the SQL Server version: 50 GB on SQL Server 2025 Express (ProductVersion
      17.x, as on the live server, `17.0.1000.7`), 10 GB on 2008 R2 to 2022 or when the version can't be read; before
      this every Express server was measured against 10 GB, so the percentage and the 70% / 85% warnings were 5× too
      high there. Admins can set an own size limit in Warning settings (`storage.limitGb`, whole GB, any edition; null =
      automatic; old stored values read as automatic). `GET /storage` says where the limit comes from (`limitSource`:
      `express_2025` | `express` | `override` | `none`, plus the edition's `automaticLimit`), and the page, banners,
      warning titles and texts name it ("SQL Server 2025 Express limit (50 GB)", "Set by an admin (40 GB)", "No size cap
      on Standard Edition") instead of a fixed 10 GB; the hourly check uses the same `effectiveStorageLimit()`.
- [x] DAT-08 Backup status — S, Must, P2 (2026-12-04, CRM-256): the Backups tab reads the last full, differential and
      log backup, the 30 most recent and the 10 newest full ones from msdb's backup history (server-local times turned
      into UTC; rows a RESTORE wrote there are left out) and warns when the last full backup is older than 26 hours
      (setting, 6–168) or there is none (at most once a day); a restore drill checklist and a log of drills
      (`RestoreDrill`, overdue after 90 days; `GET /api/admin/system-health/backups`, `POST …/restore-drills`). Backups themselves stay at SQL Server level (runbook: Phase 6). Needs a msdb user with
      SELECT on `backupset` / `backupmediafamily` / `restorehistory`; the page shows the GRANT.
- [ ] DAT-09 SuiteCRM migration — Dropped 2026-12-08 at the owner's request (Jira CRM-325, with P6 Cutover)
- [ ] DAT-10 Privacy tools — M, Later, P14

**Monitoring and system (SYS)**
- [x] SYS-01 Job schedule settings — S, Should, P8. Done 2026-12-09 (Jira CRM-334): Admin › Jobs Monitor › Schedules
      (setting `system.jobSchedules`): morning summary on / off, time and days; reminder check hours and interval;
      calendar and email sync hours and interval; the night jobs' start (00:00–05:00). A save re-schedules the BullMQ
      schedulers at once; env vars are only defaults (system-design §3.6d). Settings registry gained `afterChange`.
- [x] SYS-02 Jobs monitor — M, Must, P3. Jira CRM-288 (2026-12-07): Admin › Jobs Monitor (`/admin/jobs`, Monitoring
  area): every BullMQ queue with waiting / running / scheduled / failed / finished counts, its job schedulers and last
  run, Pause / Resume; each list's jobs (no job data) with the error and stack head of a failed one, Retry and Remove;
  worker processes from a Redis heartbeat (`jobs:workers`), a "no worker running" banner, and a `workers_down` bell
  alert to Monitoring admins after 3 minutes without a beat (once per outage). Backend `modules/jobs`, API §2.18,
  system design §3.6c. In-process timers (security alert sweep, storage check, IndiaMART pulls) are not queues and
  aren't listed.
- [x] SYS-03 Health and diagnostics — M, Should, P8. Jira CRM-337 (2026-12-09): a Diagnostics tab, now the first, on
  Admin › System Health (renamed from Storage & Backups): status of the API, database, Redis, PDF browser, mail and
  workers; versions; applied / pending / failed migrations; a readiness check per production setting with links;
  Clear caches; a JSON diagnostic bundle with secrets shown only as set / not set. System design §3.6e.

**Reports and dashboards (RPT)**
- [x] RPT-01 Dashboards — L, Must, P5. Jira CRM-322. **Part 1** (2026-12-08): `Dashboard` table, `/api/dashboards`
      (personal and role dashboards, home dashboard, the starter dashboard of standard reports, widget runs cached
      120 s per user; system-design §8.33, api-plan §2.21). **Part 2** (2026-12-08): the Dashboard page (`/dashboard`,
      `?id=`; `components/dashboards`) replaces the static welcome card: widget grid (number / chart / list, a third,
      half or whole row), dashboard picker, New / Save a copy / Details / Delete / "Open on this dashboard", and the
      widget editor (drag to reorder, or Position in the widget dialog). Role dashboards for Users & roles admins.
      **Redesign** (epic CRM-593, from 2026-12-17; system-design §8.33). Phase 1 done (CRM-594): the widget library
      (built-in widgets beside report widgets), the My Day strip and its five "My work" widgets, customizing on the grid
      itself (drag, resize, two-thirds width), motion with a Reduce motion switch, and a refresh every two minutes.
      Phase 2 done (CRM-595): the people picker (Everyone / Me / My team by Reports to / one person), the period
      picker (per-widget date field, financial-year quarters) and a number widget's change against the period before.
      Phase 3 (CRM-596): role dashboards are the role's default, with locked widgets; everyone else arranges their
      own copy of it (`DashboardPersonalLayout`) and can "Reset to my role's default"; a default period per dashboard.
      CRM-598: the Team leaderboard and Team workload widgets, the admins' System health and Signed in now widgets,
      and Recently opened. Phase 4 (CRM-599): the Pipeline widget (open deals stage by stage as CSS 3D blocks, what
      was won, the latest wins) and the celebration of a newly won deal. Phase 5 (CRM-606): monthly goals (won value,
      new leads, activities done; table `UserGoal`), set by managers and admins, shown as rings by the Monthly goals
      widget. Phase 6 (CRM-609): TV mode, the dashboard alone on an office screen (`&tv=1`: drawn larger, a screenful at
      a time, kept awake and fresh). Redesign complete.
      **Improvements** (epic CRM-670, from 2026-12-22): CRM-671 done, a deal's won date (`closedWonAt`, Closed Won On)
      behind every won figure instead of the day it was last changed; CRM-672, CRM-673 and CRM-674 done, the widgets
      Needs attention, Won and billed and Contract renewals (system-design §8.33); CRM-675 done, the user's monthly
      goals in the morning summary email (§5.2). Epic complete.
      **Second redesign** (2026-12-22; system-design §8.33, api-plan §2.21): five fixed screens, each answering one
      question, take the place of the greeting, the My Day strip and the starter dashboard. Problems are flagged on the
      data with their action on the row; every number opens the records it counts (`POST /api/dashboards/records`). The
      library's widgets are panels of those screens now, saved dashboards and report widgets are drawn in the same style, and
      TV mode has a wall version of Sales, Support and Team. The 3D pipeline, the won-deal confetti, the goal rings and
      the count-up numbers are gone.
      **Dashlets** (2026-12-23): every saved dashboard has a tab of its own, with "Saved" always the last; the built-in
      tabs are boards like any other, which each person changes for themselves; each dashlet has its own name, refresh,
      time (days ahead too), people, conditions, columns and rows; new ones from the records of any module; one change is
      kept at once, with undo. No migration. Reviewed on 2026-12-24: two windows or two admins no longer write over each
      other, a time takes the place of a list's own days, lists take up to 50 rows, the editor always leaves its card in
      sight. Known limits: SQL Server gives up on about 35 "is any of" conditions in one dashlet or report; a condition that
      most of tens of thousands of records meet makes a tab slow, because their ids go with every question.
- [x] RPT-02 Report builder — XL, Must, P5. Jira CRM-314. **Part 1** (2026-12-08): saved reports (`Report` table) and
      `/api/reports` (catalog, run, export, save / share with roles), table and summary reports on the list engine
      (`fullPage`, `aggregate`; system-design §8.32, api-plan §2.20). **Part 2** (2026-12-08): the Reports page
      (`/reports`, Home menu): saved reports list, builder (module, table columns and sort, summary groups / totals /
      chart, the module's Filter dialog), live results with record links, subtotals for two groups, bar / column / line
      / pie charts, CSV / Excel export, save, save a copy, share, delete. Not built: related-module columns.
      **PDF export** (Jira CRM-336, 2026-12-09, owner's request ahead of RPT-04): Export › PDF (system-design §8.32).
- [x] RPT-03 Standard reports — M, Must, P5. Jira CRM-321, done 2026-12-08: eight ready-made reports on the Reports
      page (read only, Save a copy; system-design §8.32), a `due` date grouping, and Sign-ins by user for Monitoring
      admins.
- [x] RPT-04 Scheduled reports — M, Should, P8. Jira CRM-343, done 2026-12-09: reports (PDF, Excel, CSV) and
      dashboards (PDF) emailed daily, on working days, weekly or monthly to people and roles, each person's file run
      with their own access (`ReportSchedule`, the `crm-scheduled-reports` sweep, `/api/report-schedules`, email
      template `scheduled_report`); Reports › Scheduled with a run log, and Schedule on reports and dashboards
      (system-design §8.38).
- [x] RPT-05 Condition groups — M, Should, P8b. Jira CRM-398, done 2026-12-10: report filters are AND / OR groups
      nested up to 3 levels (Match all / Match any, 50 conditions, the same field more than once), with the extra
      operators (is none of, does not contain, is / is not, empty, not empty, more / less than, between, within the
      next / last N days, more than N days ago), compiled to SQL (`shared/listQuery/conditionSql.ts`; system-design
      §3.9, §8.32, api-plan §2.20). The Conditions dialog uses the shared `ConditionBuilder` (`maxDepth` 3); reports
      saved with the Filter dialog's criteria read as one Match all group. `gt` / `lt` joined the condition engine, so
      Workflows and Auto-assignment offer "is more than" / "is less than" too. Plan: Claude Doc "Reports: AND/OR
      conditions, related fields and chart views (plan)" (Jira CRM-396).
- [x] RPT-06 Fields from related modules — L, Should, P8b. Jira CRM-399, done 2026-12-10: columns, the sort,
      conditions and groupings from records one link away (e.g. an opportunity's Organization › Billing City), named
      `rel.<link>.<key>`. The links are the form's record link fields (built-in and admin-created "Record link"
      fields); a role needs View on the linked module and reads only the linked records it may view; no totals of
      related numbers. In SQL through the linked module's own list engine (`shared/listQuery/relatedSql.ts`,
      `reports/report.related.ts`; system-design §8.32, api-plan §2.20).
- [x] RPT-09 Nested related modules — L, Should, P8b. Jira CRM-406, done 2026-12-10 at the owner's request: a module
      tree in the builder (the report's module, the modules it links to and the modules that link to it, and again
      under each, up to 4 links), fields of any of them as columns, the sort, groupings, totals and conditions
      (`rel.<path token>.<key>`), one row per related record a report shows. Links with no form field are followed
      too (quotation → opportunity, lead → converted records, organization → parent). `reports/report.paths.ts`,
      `shared/listQuery/relatedSql.ts` `linkPlan`; system-design §8.32, api-plan §2.20.
- [x] RPT-07 Chart views — M, Should, P8b. Jira CRM-400, done 2026-12-10: Table / Chart / Both on every report
      (`view`, saved with it); Bar, Column, Stacked column, Line, Area, Pie, Donut, Funnel and Number, the types the
      data doesn't fit greyed out with the reason; "Chart By" (and a total) for table reports; click a bar or slice to
      see its records (`drill` on `POST /api/reports/run`); the PDF, dashboard chart widgets and scheduled emails draw
      the report's chart type and follow its view (`reports/report.chart.ts`, `report.chartSvg.ts`; system-design
      §8.32, api-plan §2.20).
- [x] RPT-08 Child-record totals — M, Later, P8b. Jira CRM-401, done 2026-12-10 at the owner's request: a report's
      "Related Totals" count the records of another module linked to each record, or sum / average / lowest / highest a
      number field of theirs, optionally only those a condition tree keeps (an organization's open opportunities and
      their value; no activity in 30 days). A total (`childTotals`, `child.<id>`) is a column, the sort, a summary
      total and a number field in Conditions; View on the child module is needed and only viewable child records count
      (`reports/report.children.ts`, `shared/listQuery/childSql.ts`; system-design §8.32, api-plan §2.20).

**Mobile and field work (MOB)**
- [ ] MOB-01 Installable app and push — M, Later, P13
- [ ] MOB-02 Field check-in and check-out — L, Later, P13

**Deliberately skipped** (SuiteCRM's own problems, not ours): Upgrade Wizard, Repair, Languages, Themes, Activity
Stream Settings, AOD / Elasticsearch, AOP customer portal, Campaign Email Settings, Releases, License Configuration
pages. Any of them comes back if asked.

Exit (M1): P0–P5 done. P6 Cutover (old-data import) and P7 Customization depth were removed from the plan on
2026-12-08 at the owner's request (Jira CRM-325); phase numbers P8 onwards are kept.

### Phase 20 — Development Projects (P2, started 2026-12-08)

Support › Development Projects (epic CRM-306): Support opens a Tally customization project, the developer sends
versions, Support tests them until it passes, and the creator closes it with the final files. Plan: Claude Doc
"Development Projects module: what it is and how we build it" (questions Q1–Q20 and the owner's answers).

- [x] Step 1 — backend foundation (CRM-307, 2026-12-08): tables, roles, project API with requirements and files,
      list engine, audit, recycle bin, merge, document series `DP`, Form Builder fields (system design §8.31).
- [x] Owner's answers (2026-12-08): all as suggested except Q2 (the opportunity button shows at Sales Stage PO,
      Advance Received or Closed Won), Q6 B (everyone who opens a project sees the amounts), Q13 A (files in the
      database, 25 MB). CRM-312: Send versions / Test & close rights in Admin › Roles; Developer picker by role (Q3).
- [x] Step 2 — list, New / Edit form and project view (CRM-308, 2026-12-08): cards and pills, requirement checklist
      with drag, several files per attachment field, project drawer (system design §8.31).
- [x] Step 3 — version loop: questions, versions with TCP, Passed / Issues found, automatic status (CRM-309,
      2026-12-08): Start development, Mark deployed, On Hold / Resume / Cancel with a reason, Versions and Discussion
      tabs (system design §8.31).
- [x] Step 4 — emails, bell alerts and reminders (CRM-310, 2026-12-08): `dev_project_update` bell + email to the
      people of Q14, testing (2 working days) and overdue (daily) reminders in the reminder sweep, switched in Admin ›
      Development Projects (system design §8.31).
- [x] Step 5a — Close Project with mandatory files and Reopen with a reason (CRM-311, 2026-12-08; system design §8.31).
- [x] Step 5b — Timeline tab: every step with who, when, reason and files (CRM-311, 2026-12-08; system design §8.31).
- [x] Step 6 — "Create Development Project" on an opportunity at Sales Stage PO, Advance Received or Closed Won (Q2;
      CRM-315, 2026-12-08): opens the New form filled in from the opportunity (system design §8.31).

### Phase 21 — PDF template builder, industrial grade (P2, started 2026-12-09)

Epic CRM-364. Plan: Claude Doc "PDF template builder: industrial-grade plan" (audit, phases 0–7, risks, open
questions). The owner chose Phase 0, then 1 and 2, on the plan's default answers (Publish step; every product field
plus per-line GST that adds up to the totals; old blocks kept with "Turn into table"; English, fixed fonts).

- [x] PR 1 — golden render tests and the template export script (CRM-365, 2026-12-09; system design §6).
- [x] PR 2 — Draft and Publish (CRM-366, 2026-12-09; system design §6, database design §4.15).
- [x] PR 3 — version history: restore and side-by-side compare (CRM-367, 2026-12-09; system design §6).
- [x] PR 4 — line-item data: product code, HSN/SAC, category, manufacturer, product custom fields, discount and GST
      amounts per line, and the Add column picker (CRM-368, 2026-12-09; system design §6).
- [x] PR 5 — cell parts in line-item columns and document v2 with its upgrade chain, with the "Fields in this cell"
      editor in the column settings (CRM-369, 2026-12-09; system design §6).
- [x] PR 6 — on the page: click a column to select it, drag headings to move columns, drag fields (from the panel's
      Fields chips or out of a cell) next to a heading or onto a column's cells, fold a column into another's cells;
      part separators and "when empty" text; Move menu as the non-drag way (CRM-370, 2026-12-09; system design §6).
- [x] PR 7 — Table block model and renderer: heading / body / footer rows, merged cells, a row repeating over a list
      (line items, GST by rate, bank accounts, custom fields) with sort, limit and row numbers, sums / counts /
      lowest / highest / average, borders and colours; lists in the field registry (CRM-371, 2026-12-09; system
      design §6).
- [x] PR 8 — Table editing on the page: select a cell, its toolbar (rows, columns, merge, split, clear, type text),
      resize columns, drag rows and columns by their grips, arrow keys / Alt + arrows / Enter / Delete; the cell's
      parts and look in the panel; Table joins the block palette (CRM-372, 2026-12-09; system design §6).
- [x] PR 9 — Table settings: Cell / Row / Column / Table views in the panel; a row's part of the table and its repeat
      over a list (only entries with a value, sort, most rows, empty text); column width and look; six ready-made
      table styles (CRM-373, 2026-12-09; system design §6).
- [x] PR 10 — Turn Details list, Bank details and Totals into a Table block printing the same; table rows can hide
      when their fields are empty or zero; labels with their own colour and weight; the totals' GST lines as a list
      (CRM-374, 2026-12-09; system design §6). Phase 2 done.

The owner approved **Phases 3 to 7** on 2026-12-10 (epic CRM-402), on the plan's default answers (Contracts as the
next module, English with a fixed set of fonts, footer variants in Phase 6, everyone with the permission edits and
locks come in Phase 7, phones get preview, settings and the Layers panel while full drag and drop starts at tablets).

Phase 3, builder experience:

- [x] Layers panel: the page as an outline in the left panel (select, drag to move sections and blocks, rename,
      duplicate, delete, hidden-when-empty marks); names for sections and blocks; the drag label follows the pointer
      (CRM-403, 2026-12-10; system design §6).
- [x] Columns inside columns: a Columns block (one to four columns, each with its own blocks, style and width) that
      nests 3 levels deep, with the same drag, resize and drop rules at every level, a "select what it sits in" button,
      the full path in the breadcrumb and Layers, and Hide when empty for the whole group
      (CRM-404, 2026-12-10; system design §6).
- [x] Drag to reorder the columns of a section or Columns block (toolbar handle on the page, grip in Layers);
      Alt + arrow keys move the selected section, column or block; on touch screens a grip drags at once and anything
      else after a short press, so a swipe still scrolls (CRM-405, 2026-12-10; system design §6).
- [x] Multi-select (Shift / Ctrl + click on the page or in Layers) to drag, style, duplicate or delete several sections
      or blocks together; Ctrl + C / X / V copy, cut and paste them, also into another template
      (CRM-411, 2026-12-10; system design §6).
- [x] Padding / margin handles on the selected section, column or block (Shift = all four sides), image resize by its
      corners, column widths snapping to 5% (Alt = any width), each with its number shown while dragging
      (CRM-412, 2026-12-10; system design §6).
- [x] Live PDF pane beside the canvas: the real PDF of the document being edited, with an out-of-date mark, Refresh and
      "Refresh as I edit"; a full-screen sheet below `lg` (CRM-413, 2026-12-10; system design §6). Phase 3 complete.

Phase 4, design system:

- [x] Fonts: a body font and a heading font per template from a set of eight that ships with the server (Noto Sans,
      Inter, Roboto, Open Sans, Poppins, Montserrat, Noto Serif, Merriweather), embedded in the PDF (header and footer
      too) and shown on the canvas (CRM-414, 2026-12-10; system design §6).
- [x] Brand palette: up to 12 named colours per template (Document settings › Brand colours) offered by every colour
      setting and the text colour swatches; a place that uses one follows the palette, and removing a colour, saving
      to the library or pasting into another template keeps the colour as a plain value
      (CRM-415, 2026-12-10; system design §6).
- [x] Named text styles: Heading 1 to 3, Small, Label and Table heading, each with font, size, weight, slant,
      colour, line height, letter spacing and case (Document settings › Text styles). Titles follow their level's
      heading style, any section, column or block can take a style by name, and labels and table headings follow
      theirs once changed (CRM-416, 2026-12-11; system design §6).
- [x] The issuing company's branding: each company (Admin › Company Details) can have a logo, a seal and a brand
      colour; a quotation PDF prints with those of the company it is issued from in place of the template's, unless
      the template keeps its own (Document settings › Company). An Image block can show the seal
      (CRM-417, 2026-12-11; system design §6). Phase 4 complete.

Phase 5, data:

- [x] **Field formats**: every printed record field (Field block, Details list row, Table cell field) can take a date
      pattern, decimals, currency display, letter case, text before / after and a "when empty" text
      (CRM-418, 2026-12-11; system design §6). Fields inside rich text come later.
- [x] **Show / hide rules**: a section, block, table row or table column prints only for the records that match its
      conditions (shared condition builder, AND / OR groups), checked on save and applied by the server when it prints
      (CRM-420, 2026-12-11; system design §6).
- [x] **Preview samples and preflight**: five sample quotations for the page and the PDF pane (standard, long,
      foreign currency, no bank details, almost empty) and a Check button listing errors and warnings, each selecting
      its part (CRM-421, 2026-12-11; system design §6). Phase 5 complete (fields inside rich text don't take a format).

Phase 6, pages and media:

- [x] **Page flow**: a section or block can start a new page, push what follows to a new page or keep with what
      follows; Document settings sets the fewest lines left at a page edge (CRM-422, 2026-12-11; system design §6).
- [x] **Letterhead and watermark**: an uploaded letterhead image behind every page (or the first), drawn into the
      PDF after printing, and a text watermark (colour, strength, size, angle, optional show / hide rule) across every
      page (CRM-423, 2026-12-11; system design §6).
- [x] **QR code and barcode**: a block drawing a QR code or Code 128 barcode of text and the record's fields (a UPI
      payment link, the quotation number), drawn as SVG for the PDF and the canvas (CRM-425, 2026-12-11; system
      design §6).
- [x] **First / last page footers**: a footer section can print on the first page only, the last page only, or
      every page but the first / last (CRM-426, 2026-12-11; system design §6).
- [x] **Signature from profiles**: users upload a signature on My Profile and a Signature block can print the
      record's sales person's (CRM-428, 2026-12-11; system design §6); the company seal prints from Company Details
      since CRM-417. Phase 6 complete.

Phase 7, lifecycle:

- [x] **Template files**: export a template with its images as one file and import it as a new inactive template
      (CRM-429, 2026-12-11; system design §6).

- [x] **Locked parts**: lock a section or block so it can't be changed, moved or deleted until unlocked (CRM-430,
      2026-12-11; system design §6).

- [x] **Synced saved items**: a library item saved as synced keeps its copies linked; Update everywhere changes every
      template that uses it (CRM-431, 2026-12-11; system design §6).

- [x] **Starter gallery**: New template is a gallery with a picture of each design; five quotation starters (tax
      invoice style, proforma, export in USD, service, AMC) beside the built-in templates (CRM-432, 2026-12-11;
      system design §6).

- [x] **PDFs for Contracts**: Print / PDF on the contract page and drawer, a built-in Contract template, contract and
      contract manager fields in the builder; line items, totals and terms blocks are quotation-only (CRM-433,
      2026-12-11; system design §6).

- [x] **PDFs for six more modules**: Opportunity (with its products), Lead, Organization, Contact, Ticket (Service
      Report) and Development Project templates, each with a built-in template and Print / PDF on the record page and
      drawer (CRM-442, 2026-12-12; system design §6).

- [x] **Print / PDF button per module**: admins set each module's button text and tooltip (Admin › PDF Templates ›
      Print buttons); no template is a default any more (users pick in the menu), and a module with no active
      template shows no button (CRM-451, 2026-12-12; system design §8.34).

- [x] **PDF properties and bookmarks**: title, author and subject in every PDF (template texts with fields, else
      the module default), and Title blocks can be PDF bookmarks (CRM-434, 2026-12-11; system design §6).

Phase 7 is complete (2026-12-11).

### Phase 22 — Opportunity follow-ups from the sales team (CRM-376 to CRM-380, started 2026-12-09)

Tickets under the Opportunities epic (CRM-25), raised by the sales team.

- [x] Record page Details entry and back button in the related-module table (CRM-376, 2026-12-09; system design §8.26).
- [x] Latest Remarks column removed from the Leads and Opportunities lists; the CSV export keeps it (CRM-377, 2026-12-09).
- [x] Create Quote / View Quote on the opportunity record page, shared with the drawer (CRM-378, 2026-12-09).
- [x] No Create Quote, Create Development Project or Create Sub-opportunity on a Closed Won / Closed Lost opportunity;
      the API refuses the quotation and the sub-opportunity too (CRM-585, 2026-12-17).
- [x] Convert Lead / Lead Converted on the lead record page, shared with the drawer (`useLeadConvertAction`; CRM-438,
      2026-12-12).
- [x] An opportunity's quotations follow its new owner (CRM-379, 2026-12-09; API plan `/opportunities`).
- [x] Form Builder switch: linked-record fields open the record in a new tab, in lists, drawers and record pages
      (CRM-380, 2026-12-09; system design §8.40, database design `FormFieldDefinition`, API plan `PATCH /fields/:fieldId`).
- [x] Record Link custom field type: admins add fields that link to an organization, contact, opportunity or referral,
      with the New tab switch (CRM-395, 2026-12-09; system design §8.40, API plan `POST /fields`).
- [x] Record Link fields can link to every module with a record page, Documents included, through one picker
      (CRM-397, 2026-12-09; API plan `GET /lookups/record-targets`).

### Phase 23 — Lead and organisation submodules (CRM-299, CRM-303, 2026-12-12)

Tickets on the lead and organisation record pages
([system design §8.26](system-design.md#826-detail-view-submodules-form-builder--submodules-crm-280)).

- [x] A module is never its own submodule, on every form (no Leads on a lead, no Organizations on an organization);
      the Submodules setting refuses it too (CRM-299, CRM-303).
- [x] History is Email History (the record's sent and logged emails) and the change log is its own Changes submodule;
      settings saved earlier keep their place and switch (CRM-299).
- [x] Security Groups and Conversion Audit are no longer submodules (CRM-299, CRM-303).
- [x] Organisation: Member Organizations lists the organizations whose Member Of is this one; Products / Line Items is
      Products; default order Activities, Tickets, Contacts, Contracts, Changes, Leads, Opportunities, Member
      Organizations, Documents, Products, Quotations (CRM-303; API plan `/related`).
- [x] Organisation and Referral: Customers lists the organizations a partner organization or a referral gave us, from
      converted leads whose Partner Company / Referred By is that record; on by default. Referral record pages get the
      submodules sidebar (Customers, Changes) and a Form Builder Submodules tab (CRM-659; API plan `/related`).
- [x] Referral: Email History (on by default, between Customers and Changes) with the Send email button on the referral
      drawer, Referrals email templates and email logging matched on the referral's addresses (CRM-666).
- [x] Sub-opportunity record pages get the submodules sidebar: Activities, Quotations, Contracts, Contacts,
      Organizations, Leads, Products (the parent opportunity's activities, quotations, contracts and leads); set on
      Form Builder › Opportunities › Submodules › Submodules of Sub-opportunities (CRM-660; API plan `/related`).
      Email History joins them (the parent opportunity's emails, on by default; CRM-667).
- [x] Products submodule is called "Products" on every record and lists catalogue products only (one per product, no
      line item columns); organization and opportunity views show a "Tally Serial No" card; Product Catalog gets
      Multiple Tally Serials; a line's Tally Serial No shows only for products that need it and is then required at
      every save, beside the Description with a half-height Note; its list offers every serial linked to the
      organization (CRM-443 to CRM-448; system design §8.41). Description, Serial and Note aligned in one row, the
      serial hint moved to a tooltip (CRM-450).
- [x] The module itself is called "Product Catalog" wherever it is named as a module (breadcrumbs, global search,
      Admin module lists: Form Builder, Roles permissions, duplicate rules, Document Series, Record Link targets);
      "Products" is only the submodule on other records (CRM-454).
- [x] Organisation: Create Contact and Create Opportunity on its Contacts and Opportunities submodules, with the
      organisation filled in (CRM-303).

### Phase 24 — Contract form changes from the support team (CRM-458 to CRM-464, 2026-12-14)

Vishal's subtasks under Contract (CRM-5).

- [x] Opportunity Search (the contract's opportunity picker) shows Opp Number, Product Category, Sales Stage, Opp Type,
      Assigned User and Date Created; while opportunity numbers are hidden, the Opportunity name takes the number's
      place (CRM-460).
- [x] Contract Title offers the Product Catalog's Active products with Contract Create = Yes, not the Contract Title
      dropdown (`GET /lookups/products?contractCreate=true`); a title saved before stays offered on its record (CRM-458).
      The old `contract_title` dropdown is retired: start-up unlinks the field and tombstones the dropdown, keeping its
      options. To add a title, set a product's Contract Create to Yes in the Product Catalog.
- [x] Contract Title lists the **Contract Title saved on each product** (a new product field, shown and required while
      Contract Create is Yes), not the product names: each title once, A to Z. Several products may share a title; the
      Tally Serial No then comes from the first line item holding any of them. Existing Contract Create products got
      their product name as title (migration `20270314090000_product_contract_title`) (CRM-466, Shivansh 2026-12-14).
- [x] That copied product name made the list look like product names, so titles still equal to their product's name are
      emptied (migration `20270319090000_clear_copied_product_contract_titles`): the list shows only titles typed on the
      product form, and the field says to add one on a product when there are none (CRM-530, Shivansh 2026-12-15).
- [x] Contract Manager is the same user field as Assigned To on the other forms (CRM-459).
- [x] Picking the Opportunity fills the Tally Serial No from the full record: the line item whose product is the
      Contract Title, else the first line with a serial; a new Contract Title picks its line's serial again while the
      field still holds the filled value (CRM-461).
- [x] A contract links only a Closed Won opportunity: the picker and its suggestions are locked to Sales Stage = Closed
      Won (`GET /lookups/opportunities?salesStage=`), and the API refuses a newly linked opportunity at any other stage;
      a contract already linked to one keeps it (CRM-461, Shivansh 2026-12-14).
- [x] Picking the Opportunity fills Bill Number and Bill Date from its Invoice No and Invoice Date, while blank or still
      holding what was filled; Bill Date takes past dates (an invoice is usually in the past) (CRM-464).
- [x] Clearing the Opportunity (its x, typing over it, or clearing the organization), or picking one without the
      value, empties the Tally Serial No, Invoice No and Invoice Date it filled in; a value the user typed or edited
      stays (CRM-567, Shivansh 2026-12-16).
- [x] Invoice No / Invoice Date are one field on Opportunities and Contracts (CRM-470): the contract's Bill Number /
      Bill Date took the opportunity's key and label (`invoiceNo`, `invoiceDate`; migration
      `20270311090000_contract_invoice_fields` rewrites the columns, form fields and saved settings), so the Form
      Builder can link them with Make Shared. Invoice Date takes past dates on both forms (the opportunity's no
      longer refuses one).
- [x] Renewal Reminder Date can't be typed: the API works it out (create, End Date change, import) as the
      admin's days before the End Date at 11:00 (`contracts.renewalReminder` `{ daysBefore }`, default 15), blank when
      that moment has passed. Form Builder › Contracts › Renewal Rules sets the days (Automation area). A change applies
      to new contracts only: a saved contract keeps its stored reminder until its End Date changes (CRM-463, Shivansh
      2026-12-14).

### Phase 25 — Sub-opportunities (CRM-472 to CRM-474, started 2026-12-14)

Invoices raised against part of an opportunity's line items (e.g. billing the finished half of a product). Plan agreed
with Shivansh on 2026-12-14 (Jira CRM-389, Claude Doc "Sub-opportunities plan"); system design §8.51.

- [x] Phase 1, server (CRM-472): `SubOpportunity` / `SubOpportunityLineItem` tables, stable opportunity line ids,
      billing math (what is left per line, Lump Sum Discount share, serials, never over the parent), the API
      (`/sub-opportunities`, `/opportunities/:id/billing`, `/opportunities/:id/sub-opportunities`), one way of billing
      per opportunity and the parent's guards.
- [x] Phase 2, screens (CRM-473): Create Sub-opportunity on the parent (record page and drawer), the create / edit
      page with trimmed lines and live totals (preview endpoint), the record page (Mark as Invoiced, Cancel, Delete,
      Changes), the parent's Billing card with its sub-opportunities, the Sub-opportunities list page. A drawer of its
      own comes with its Form Builder drawer layout in phase 3.
- [x] Phase 3, connections (CRM-474): printing with the opportunity PDF templates, global search (sub-opportunity
      numbers and Invoice Nos), the parent's Invoice No / Date locked while billed in parts, Record Link target and
      Audit Log links, CSV export of the list. Not in the Recycle Bin on purpose (restoring a Draft could double-bill).
- [x] Report builder module (CRM-476): reports, dashboard widgets and schedules on Sub-opportunities, with their
      fixed fields (`virtualForms.ts`), the path to the parent opportunity and the opportunity's Sub-opportunities
      totals.
- [x] Invoice No unique across opportunities and sub-opportunities through the duplicate rules (CRM-477). Removed
      again in CRM-664 (2026-12-21): invoices will be pushed in by API, which the rule can't block.
- [x] A drawer (CRM-478), drawn from the Opportunities drawer layout in the Form Builder, opened from the list and
      the parent's Billing card.
- [x] Rework (epic CRM-611, CRM-612..622, 2026-12-18): statuses In Process / Mark as Closed Won / Cancelled in code and
      data (CRM-619, migration `20270405090000_sub_opportunity_status_bill_by`); service lines (Product Type Service)
      split by amount, others by quantity (CRM-614); no Delete and no printing, Cancel works on In Process too
      (CRM-618); no Commission / Documentation (CRM-617) and no Changes tab (CRM-620); serial laid out as on the
      opportunity's lines (CRM-613); the parent's Billing Details show the parts' Invoice Nos and Dates (CRM-616);
      Sub-opportunities submodule on the Opportunity form (CRM-621); its own drawer layout (CRM-622).
- [x] Opportunity drawer layout offers the sub-opportunities (CRM-633, 2026-12-18): Sub-opportunity Nos, Billing Status,
      Closed Won / In Process / Left to Bill amounts and a Sub-opportunities block; the Sub-opportunities drawer layout
      previews real sub-opportunities, not only the sample (CRM-634).
- [x] Own Sub-opportunities row in Admin › Roles (CRM-639, 2026-12-18): View, Create, Edit (also Mark as Closed Won)
      and Export at All / Group / Own / None, apart from Opportunities, enforced on every sub-opportunity route, the
      list, reports, related list, record links, duplicates and audit trail; migration
      `20270410090000_sub_opportunity_permissions` keeps each role's access as it was.
- [x] An opportunity with a sub-opportunity is edited only by the roles an admin allows (CRM-694, 2026-12-24): Edit after
      sub-opportunity on the Opportunities row of Admin › Roles, Yes for admin and manager roles to start with.
- [x] Every right for Sub-opportunities and Documents in Admin › Roles (CRM-693, 2026-12-24): sub-opportunities can be
      deleted (reversing CRM-618; to the Recycle Bin, freeing what they billed), restored, bulk-deleted and imported;
      documents can be added, edited, deleted, bulk-deleted and imported from Activities › Documents (system-design
      §8.51a); migration `20270425090000_sub_opportunity_document_rights` fills the new rights for existing roles.

### Phase 26 — Shared fields in the Form Builder (CRM-471, 2026-12-14)

- [x] Admins define a field once and place it on several forms (Form Builder › Shared Fields, Add Shared Field, the
      field editor's Shared field switch). Label, key, type, options, texts, default and validations are the same
      everywhere; placement, width, Required and visibility are each form's. Same-key fields become one with Make
      Shared; removing from a form keeps the shared field; deleting it lists its forms (system-design §8.52,
      migration `20270313090000_shared_fields`, Shivansh 2026-12-14).
- [x] No separate Shared Fields tab (CRM-531, 2026-12-15): new shared field, its forms, Add to More Forms,
      Remove from a form and Delete Shared Field all live in the field editor (system-design §8.52).
      No "use an existing shared field" in Add Field (CRM-534); removing its last form deletes it.
- [x] Built-in fields can be shared across the forms that have them (label, placeholder, hint, default; CRM-535), and
      any shared field can be Unshared, keeping it on or removing it from the other forms (CRM-536), 2026-12-15.
- [x] Make Shared lists every form (forms without the field get a tab / section; built-in fields go there as custom
      fields of the same kind), and rows say "Shared with" vs "Same field on" (CRM-539), 2026-12-15.
- [x] Only fields that are really shared show where they are (CRM-543, 2026-12-15): no "Same field on" chips and no
      "On N forms" list for fields that merely share a name; their Edit keeps a quiet Share with Other Forms. Validations no longer offers "Apply to the same field in other
      forms" (CRM-544).
- [x] "Also on" is back for the same field on other forms, matched strictly (CRM-546, 2026-12-15): same key, kind,
      type, dropdown list, link, default value, validations and Field Rules (system-design §8.52 "Same field"). Rows
      show "Also on" chips, Edit lists the forms with Make Shared, Validations offers "Apply to the same field in
      other forms" again, and Make Shared lets only the same field join. Same-name fields that differ show nothing.
- [x] Make Shared opens with the "Also on" forms already ticked (CRM-548, 2026-12-16): they are the same field, so
      leaving them unticked looked like a bug; the admin can still untick them.
- [x] Unshare a shared field from particular forms (CRM-549, 2026-12-16): each form in a shared field's Edit list has
      Unshare (that form keeps it as its own; the rest stay shared; under two forms left ends it), and a form unshared
      this way can Link to Shared Field again. API `POST /shared-fields/:id/detach`; make-shared joins an existing
      shared field under the key.
- [x] The Share dialog no longer says "isn't shared yet, nothing to unshare" for a field that is "Also on" other forms
      (CRM-556, 2026-12-16): it says it is the same field there but not linked yet, each form keeping its own copy.
- [x] Description no longer shows "Also on" other forms (CRM-558, 2026-12-16): each form's Description is its own
      field (`OWN_FIELD_PER_FORM` in `sameField.ts`).

### Phase 27 — Bulk action right in Admin › Roles (CRM-490, 2026-12-14)

- [x] A separate Bulk action column (Yes / No) per module in the role editor. No hides the list's Bulk action menu
      and the API refuses bulk delete, bulk status, Bulk update and undo of one's own bulk run; Yes still needs Edit /
      Delete per action and per record. Existing roles got Yes where they had Edit or Delete (migration
      `20270315090000_role_bulk_action`); Admin › Data › Mass Update keeps the Data area (Shivansh 2026-12-14).

### Phase 28 — Picker fills go away with the pick (CRM-568, 2026-12-16)

- [x] Clearing a picker (its ×, typing over it, the form emptying it) or picking another record takes back every value
      the pick filled in other fields, where the user hasn't changed it, on every form: contracts, tickets, development
      projects, activities, quotations, opportunities, contacts, Referred By, line item products and City → State. One
      shared tracker (`usePickerAutofill`, `utils/pickerAutofill.ts`), a rule (`.claude/rules/picker-autofill.md`) and a
      guard test (system design §8.57; Shivansh 2026-12-16).

### Phase 29 — Document file names (CRM-572, 2026-12-16)

- [x] Admin › Document Series › Numbering patterns (CRM-600 / CRM-601): each series is a pattern of fixed text and blocks
      (date in any format, financial year, quarter, week, day of year, company code, running number) with a reset period
      (never / FY / year / quarter / month / day), live preview and repeat-proof checks (system design §8.63).
- [x] Document numbering, companies and scheduling (CRM-602): a Number code per company in Company Details (`{company}`
      writes a quotation's issuing company's, else the principal's), quotations can count per issuing company, and a
      saved series can schedule a change for an "Applies from" day (system design §8.63). Later, on request: owner, team
      and dropdown-option codes.
- [x] Admin › Document Series › File names: the admin sets the name each record PDF (quotations, opportunities,
      sub-opportunities, leads, organizations, contacts, tickets, contracts, development projects) is saved under,
      from fields (number, revision, customer, contact, title, owner, template, date, financial year…) and fixed text,
      with a live preview and Reset to default. Used for downloads, prints and email attachments alike; defaults are
      the old names (system design §8.58; Shivansh 2026-12-16).

### Phase 30 — Global Search settings (CRM-574, 2026-12-16)

- [x] Admin › Customization › Global Search: which modules the search box searches and in what order, which fields of
      each module (built-in, plus up to 10 custom Form Builder fields), the order a result names its match, how many
      suggestions each module shows and what a result shows as its title and subtitle. Built-in setting = the search
      as it was; the search index covers every field an admin can switch on (migration
      `20270324090000_search_grams_more_fields`; system design §8.60; Shivansh 2026-12-16).
- [x] The page lists the **fields users can search by**: per module, every searchable field of its form under its form
      label (custom fields too, off until switched on, at most 10 on), each on or off. Opportunity Name and the
      organization's import-only Email Address (no form shows them) are gone (CRM-583, CRM-584; Shivansh 2026-12-16).

### Phase 31 — PDF Preview in the browser's own viewer (CRM-578, 2026-12-16)

- [x] Preview opens the record's PDF straight in the browser's PDF viewer (no CRM viewer page); the viewer's title and
      its Download name are the admin's File names format, for every record PDF. Template choice stays in the Print /
      PDF menu (system design §8.61; Shivansh 2026-12-16).

### Phase 32 — Opportunity approval flow (epic CRM-677, 2026-12-23)

- [x] Records go for approval only from **Send for approval**, never by saving; only a sent record is locked (CRM-678).
- [x] A dialog after a save over a limit: send it for approval, or go back and change it (CRM-679).
- [x] A quotation can always be created; it leaves the stage of a deal waiting for approval alone (CRM-680).
- [x] A recall by an admin notifies the requester; approval outcomes open the record's drawer (CRM-681).
- [x] A won deal sent for approval waits at **Approval Pending**, closes when approved and goes back when rejected or
      recalled, as built-in workflow rules (CRM-682; system design §8.43).
- [x] An opportunity is asked about only when it is changed to **Closed Won**, set by a built-in workflow rule; the
      dialog opens on the form it was saved from (CRM-683).
- [x] That dialog is the only way to send an opportunity: no banner, button or Needs Approval status before it, and its
      PDF and customer emails are never held (CRM-684).

### Phase 33 — Pulse: who is using what (epic CRM-685, 2026-12-24)

Shivansh saw a Pulse screen in BizDarpan and asked for one here. Off until an admin switches it on (system design §8.65).

- [x] What people have open is recorded, with active and idle time: tables of its own, one row a stretch, kept 90 days and
      as daily totals a year (CRM-686).
- [x] Pulse › Settings: recording, what counts as needing attention, who sees whom
      anything is recorded, how long it is kept (CRM-687).
- [x] Right now: everyone at a glance, who needs attention first, with a reminder button (CRM-688).
- [x] One person's day: what they opened, their calls, meetings, emails and changes on one timeline (CRM-689).
- [x] Team: work done on time, person by person and day by day, with an export (CRM-690).
- [x] Everybody's own day in My Profile, and a daily summary email to each manager (CRM-691).

**Round 2** (epic CRM-709, 2026-12-26; the owner's order: speed and security, then features):

- [x] Speed: Right now five times faster, one reading shared by everybody who looks at the same people (CRM-710).
- [x] Security: a log of who viewed whose activity, separate rights to see, export and change settings, request limits, a
      notice that stays on (CRM-711).
- [x] Alerts for unusual use: far more records opened than usual, sign-in from a new device (which the person is told about
      too) (CRM-712).
- [x] Daily goals for calls, meetings and follow-ups, on Right now, Team, a person's day and My day (CRM-713).
- [x] CRM usage: who hardly signs in, which modules nobody uses (CRM-714).
- [x] Neglected records: open leads and opportunities nobody has touched (CRM-715).
- [x] Recording is silently auto-on for everyone while Pulse is on, with no staff notice and no accept step (CRM-721,
      2026-12-28, the owner's decision; superseded CRM-720, which had only kept the old pop-up away at a first sign-in,
      and CRM-721's earlier "notice moves to My day" reading). The `PulseNoticeAcceptance` table was dropped.
- [x] One entry named Pulse in the admin panel; Settings and View log are its tabs (CRM-723, 2026-12-28), and no search
      results of their own (CRM-743).
- [x] Nobody sees the activity of people above them: an admin never sees a Super Admin, nor anybody their own managers
      (CRM-724, 2026-12-28).
- [x] A person's page covers one day or a range of days, picked in one calendar (CRM-725, 2026-12-28).
- [x] The graph of a day says what was going on where it is pointed at, and names its gaps (CRM-726, 2026-12-28).
- [x] Plain headings, descriptions, tooltips and legends on every Pulse screen (CRM-727, 2026-12-28).
- [x] Location: after a message and the browser's own question, where people are while the CRM is open, on a map; a ping by
      whoever's role allows it; how often it updates is a setting (CRM-728, 2026-12-28). Works only once the CRM is opened
      over https://, so on the live server it waits for a domain.
- [x] The question for the location is put once per person and browser, and never by the browser on its own (CRM-739,
      2026-12-28; CRM-751, 2026-12-30: no longer at every sign-in).
- [x] One person's Pulse opens inside the Pulse page, and an address without a page says so with a 404 instead of the
      "Module Ready for Production" placeholder (CRM-733, 2026-12-28).
- [x] Today and Yesterday in the period dropdowns of Team and CRM usage (CRM-732, 2026-12-28).
- [x] CRM usage says high, medium, low or inactive by the time active on an average working day; the limits are settings
      (CRM-729, 2026-12-28).
- [x] Overview, the first tab: everybody on one page (CRM-730, 2026-12-28); Admin › Pulse opens it too (CRM-741).
- [x] Exports and prints: who took what out of the CRM; the browser's Print command is recorded from now on (CRM-731,
      2026-12-28).
- [x] Signed in as: who was in whose account, from when to when, and what they changed there, field by field; also on the
      pages of both people (CRM-742, 2026-12-28).

### Phase 34 — Combined discount policy (epic CRM-696, 2026-12-24)

One strict rule for everyone in place of limits per role (system design §8.44).

- [x] The two checks on an opportunity, each product's discount and the combined benefit (product discounts + Commission +
      Lump Sum Discount), with the default permissible discount and what counts set by an admin (CRM-697).
- [x] Products: Follow the policy, Own limit or Exempted (CRM-698).
- [x] An approval process can leave out an admin with no manager (CRM-699).
- [x] A deal billed in parts is approved as a whole before its first sub-opportunity is Closed Won (CRM-700).
- [x] The opportunity form shows the permissible limit and the actual benefit while it is filled in (CRM-701).

### Phase 35 — Response Rules at Closed Lost (CRM-708, 2026-12-25)

- [x] A Closed Lost column in Customer Response by Sales Stage: which responses a deal can be lost on.

### Phase 36 — Customer 360 (epic CRM-716, from 2026-12-26)

The owner's manager asked for a 360 of customers and of employees; customers first, as designed and approved on 2026-12-26
(system design §8.67).

- [x] The 360 tab of an organization: numbers, what is pending on both sides, timeline, contracts with their visits, Tally
      serials and people (CRM-717).
- [x] Customer health (Good, Watch, At risk) with its reasons on the 360 tab, the Customer health page with its Excel export,
      and what it was last month (CRM-718).
- [x] Business and support by financial year, and the products similar customers bought and this one didn't (CRM-719).

Later: outstanding payments and satisfaction need Tally invoices (INT-05) and ratings (SVC-03).

### Phase 37 — Employee 360 (epic CRM-744, from 2026-12-28)

The second half of what the owner's manager asked for: one page per employee, as designed and approved on 2026-12-28 (system
design §8.69).

- [x] The page of one employee, and everybody's own as My 360: workload, open work, customers, goals, deals or tickets, what was
      done (CRM-745).
- [x] The Employees list: who needs help and why, who has room, who is away soon, with its Excel export (CRM-746).
- [x] Hand work over while somebody is away, with a person suggested for each thing, and give it back by itself (CRM-747).

## Part 3 — Keeping these documents current

These four documents are part of the codebase. Rules (also in the root `CLAUDE.md`):

| You change… | Update… |
| --- | --- |
| `schema.prisma` or add a migration | [database-design.md](database-design.md) (table reference, indexes, ERD) |
| A route, query param, response shape or error code | [api-plan.md](api-plan.md) and the route file's header comment |
| Redis keys/TTLs, queues, workers, auth, env vars, deployment, a new external service | [system-design.md](system-design.md) |
| Finish or start a roadmap item | [build-plan.md](build-plan.md) — tick it, add the phase row to Part 1 when a phase completes |

Update the "as of" line at the top of a document whenever you change it.
