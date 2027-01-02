# Nandini CRM — System Design

> **Status:** living document. Describes the system as built (code as of 2027-01-02: the PDF browser is closed when it sits unused and the PDF, image and ZIP libraries are loaded by the first request that needs them, CRM-769 (§3.3 “What is loaded at start-up”, §3.4); the browser's configuration copy is written only when configuration changes and never holds a save waiting for the network, CRM-768 and CRM-770 (§8.2 “Configuration kept across reloads”); a cleanup pass removed the code, index files and three API endpoints nothing used, and the copies of the quick create dialog, the run log, the history pages and the setting editors share one set of pieces, CRM-763 (§8.70), and so do the load error alerts of every admin screen, CRM-772; what everybody has to do is counted by the database, and read thing by thing only for the person whose page it is, CRM-762 (§8.69 “Open work”); the ticket number's sort value is stored and indexed, so the Tickets list no longer works it out per row, CRM-761 (§8.2); drawers, dialogs, forms and the text editor are fetched when first opened, not with every page, CRM-760 (§8.1a); a GET reads the reference tables once however many lists it builds, CRM-759 (§3.1 “Reference reads”); every text value goes to SQL Server as one type, so a statement keeps one plan, CRM-757 (§3.1 “Text parameters”); lists ask for their rows once and draw a page in two steps, CRM-756 (§5 “List page size”), with light body rows that are drawn again only when they change, CRM-767 (same paragraph), and a middle-click on a row of a wide list opens the record in a new tab while a middle-button drag still moves the table, CRM-771 (same paragraph); an organization’s product opens its opportunities, CRM-764 (§8.41); work handed over while somebody is away, which goes back by itself, CRM-747 (§8.69, §5.12); Employee 360, one page per employee, everybody's own and the list of employees, CRM-745 and CRM-746 (§8.69); links in PDF QR codes encode the values fields fill in, CRM-748 (QR code / barcode block); Pulse is one result in the admin search, CRM-743 (§8.65); who signed in as whom and what they changed, in Pulse, CRM-742 (§8.65); the question for the location is put once per person and browser, CRM-739, CRM-751 (§8.65); usage levels by time, the Overview tab and the Exports and prints tab of Pulse, CRM-729 to CRM-731 (§8.65); one person's Pulse opens inside the Pulse page, an address without a page answers 404, and Today / Yesterday in the Pulse periods, CRM-732 and CRM-733 (§8.65); where people are while the CRM is open, and a ping for it, CRM-728 (§8.65); several days of a person in Pulse, a graph that says what was going on where it is pointed at, and plain words on every Pulse screen, CRM-725 to CRM-727 (§8.65); nobody sees the Pulse activity of somebody above them, CRM-724 (§8.65); one Pulse entry in the admin panel, CRM-723 (§8.65); Pulse recording is silently auto-on for everyone and the staff notice / accept step was removed, CRM-721 (§8.65); as of 2026-12-26: business and support by year and products not bought yet, on the 360 tab, CRM-719 (§8.67); customer health, who needs us and why, CRM-718 (§8.67); Customer 360, everything about a customer on the 360 tab of the organization, CRM-717 (§8.67); neglected records in Pulse, open leads and opportunities nothing has happened on, CRM-715 (§8.65); CRM usage in Pulse, who hardly uses the CRM and which modules nobody opens, CRM-714 (§8.65); daily goals for calls, meetings and follow-ups in Pulse, CRM-713 (§8.65); security alerts for unusual use, many records opened and a sign-in from a new device, CRM-712 (§3.6); Pulse has rights per role, a log of who looked and request limits, CRM-711 (§8.65); the Pulse screens read faster and share their readings, CRM-710 (§8.65); as of 2026-12-25: a sub-opportunity is marked Closed Won without its invoice details, CRM-707 (§8.51); as of 2026-12-24: a clear (×) button in every dropdown, CRM-704 (§8.66); the combined discount policy, one rule for everyone (§8.44); real numbers in Excel exports, CRM-695 (§8.19); Pulse, who is using what in the CRM (§8.65); how a change to a dashboard is kept when it is open twice, and what a dashlet's own time means (§8.33); as of 2026-12-23: dashlets that everybody sets up for themselves, and a tab for each saved dashboard (§8.33); as of 2026-12-22: the redesigned Dashboard page (§8.33); as of 2026-12-16: record PDF Preview in the browser's own viewer, titled by the file name, CRM-578 (§8.61); Admin › Global Search settings, CRM-574, fields users can search by, CRM-583 / CRM-584 (§8.60); document file names, CRM-572 (§8.58); picker fills taken back with the pick, CRM-568 (§8.57); as of 2026-12-08: Development Projects from a won opportunity, CRM-315; Close Project, Reopen and Timeline, CRM-311; emails, bell alerts and reminders, CRM-310; version loop, CRM-309, screens, CRM-308, and backend foundation, CRM-307 (§8.31); company profile, logo, financial year start and time zone, ORG-01 (§8.30); currencies and exchange rates on quotations, ORG-04 (§8.29); as of 2026-12-07: jobs monitor and worker heartbeat, SYS-02 (§3.6c); web-to-lead forms, SAL-05 (§8.28); IndiaMART enquiries into leads, INT-01 (§8.25); one Admin › Integrations page with All integrations, Calendar & email and People tabs, INT-07 + CRM-275 (§8.25, §8.5); as of 2026-12-05: auto-assignment engine and rule run log, AUT-02 + F-05: engine, admin page, "Why was this assigned?" and the blank Assigned To on the lead form (§8.22); business hours and the business time core, ORG-02 (§8.21); recycle bin and purge after N days, DAT-06 (§8.20); server-built CSV / Excel list exports and export field sets, DAT-05 PR B (§8.19); export limit per role and Export history, DAT-05 PR A (§8.19); saved column mappings, DAT-04 PR E (§8.18); import preview, DAT-04 PR C (§5 Import flow); update existing records by import, DAT-04 PR B / CRM-261 (§5 Import flow); "Undo this import", DAT-04 PR D / CRM-261 (§5.11, the `crm-import-undo` queue, resume in the §5.10 sweep); import runs and read-only Import history, DAT-04 PR A / CRM-261 (§5 Import flow, §5.10 interrupted import sweep, §8.18); as of 2026-12-04: record merge and undo backend, DAT-02 PR 2 (§3.12, §5.6, §5.9); duplicate finder, DAT-02 PR 1, Admin › Data › Duplicates only (§3.11, §8.17); duplicate rules, DAT-01 PR A (§3.11, §8.17) and PR B: import skip / create-anyway outcomes, bulk saves on the rules, phone backfill (§3.11, §5, §8.17); as of 2026-12-02: mass update, `crm-mass-action` worker and quiet notifications (§5.7); as of 2026-12-01: admin home sections and search (§8.16), company settings registry (§3.8), condition engine (§3.9), merge fields (§3.10), record events outbox and `crm-events` worker (§5.6); earlier, as of 2026-11-27: audit context + ledger audit table, admin audit query API and screen, Users tab; Contracts module; Referrals module; Documents module; Activities data model and API, Calendar Phase 1 PR1; Activities screens and Calendar, PR2; notifications, reminders and mail workers, navbar bell and the morning summary email, PR3, with its review fixes; guarded cache reads for lookups, form configs and search, with its review fixes; Calendar Phase 2 P2-1, Admin › Integrations foundation: encrypted provider credentials, connection tests, calendar sync settings, company emails, with its review fixes; My Profile (Profile Phase 1): profile, photo, change password, signed-in sessions; Admin › Users (Profile Phase 2, 2026-11-26): user management, sessions revoked on deactivation / role change; Admin › Roles (2026-11-27): roles with per-module View / Create / Edit / Delete / Export / Import at All, Own or None and an admin panel switch, enforced on every module route and record; emailed set-password links for new users and admin-sent resets, replacing temporary passwords (2026-11-27); Calendar Phase 2 P2-2, employees connect / disconnect Google or Microsoft 365 calendars (replaced by P2-2b); Calendar Phase 2 P2-2b, admin-managed calendar connections: a Google service account with domain-wide delegation and a Microsoft Entra app with application permissions, automatic enrolment of everyone with a company email, in-memory tokens only, admin problem notifications; My Profile › Notifications (Profile Phase 3): bell kinds a user can turn off, the morning summary opt-out, a personal default reminder and out-of-office dates; Calendar Phase 2 P2-3a: one activity write path (system writes, write hook, lock seam, shared post-commit step), no behaviour change; Admin › Company formats (Profile Phase 5, PR5a): one company-wide date / time / number display setting, a shared formatter core, legacy styles kept until an admin saves; PR5b: the remaining ad-hoc format sites and the audit log's Before / After values follow it too; Calendar Phase 2 P2-4: lead / opportunity follow-ups create activities, locked follow-up fields, the nightly follow-up backfill; Calendar Phase 2 P2-3b: the CRM → calendar push engine (outbox, `crm-calendar-sync` queue and worker, Google / Graph event writes for enrolled people); Calendar Phase 2 P2-6: colleagues' busy times when picking a time, `GET /api/activities/busy`; Calendar Phase 2 P2-3c: the first-sync backfill, Send invitations / Retry / Add again and the sync status in the activity drawer; Calendar Phase 4: booking links, public scheduling pages `/book/<slug>` on free/busy; Calendar Phase 2 P2-5: calendar → CRM pull (Google sync tokens, Graph delta), office-hours polling, Sync now; Calendar Phase 2 P2-7: calendar webhooks (Google push channels, Graph subscriptions, `/api/webhooks/*`), the slower safety-net poll and the HTTPS go-live checklist; Calendar Phase 3 P3-1: Google Meet and Microsoft Teams links on activities from the owner's company calendar; Calendar Phase 4: recurring activities, CRM-authored series stored as one row per occurrence over a rolling 90-day horizon; Calendar Phase 2 P2-8: customer meetings imported from the calendar, two colleagues on one meeting, outside-organizer locks (the video meeting included; the organizer's join link shown read only), replies both ways (`rsvp` job), nightly auto-complete; Calendar Phase 4: email logging from Gmail / Outlook on contacts, leads and opportunities (§5.5, §8.10), with its review fixes (2026-11-27: no catch-up after switching off and on, purge vs running runs, Bcc never shown, sender-bound dedupe, capped times, snippets cleared when off, job ids / priority); booking links' default video meeting and on-demand pulls never absorbed by a finished job; as of 2026-11-27).
> Update it in the same change that alters architecture, infrastructure, Redis usage, queues or security.
> Related: [Database design](database-design.md) · [API plan](api-plan.md) · [Build plan](build-plan.md)

---

## 1. What the system is

An internal sales and support CRM for Nandini Infosystems. Sales staff move work through
**Leads → Opportunities → Quotations**, keep **Organizations** and **Contacts** as the customer master, log support
**Tickets** and **Contracts**, browse the **Documents** added on opportunities, and manage **Products** and **Referrals**. Admins customise forms and dropdowns, number
documents, maintain the city list and design printable PDF templates.

## 2. High-level architecture

```mermaid
flowchart LR
    subgraph Browser
        UI["Next.js 16 app<br/>(React 19, MUI 9, React Query)"]
    end

    subgraph Node["Node.js API process (backend-crm)"]
        EX["Express 5<br/>routes → controllers → services"]
        WK["BullMQ workers<br/>(import, audit, lead rating,<br/>audit export, audit ledger,<br/>reminders, mail)<br/>RUN_WORKERS=true"]
        PDF["PDF renderer<br/>Puppeteer + semaphore"]
    end

    CH["Headless Chromium<br/>(child processes)"]
    SQL[("SQL Server<br/>source of truth")]
    RD[("Redis<br/>cache · sessions · rate limits · queues")]
    SMTP["SMTP<br/>(Google Workspace relay)"]

    UI -- "fetch, JSON, httpOnly cookie" --> EX
    EX -- "Prisma 7 + mssql adapter" --> SQL
    EX -- "ioredis" --> RD
    WK -- "blocking job fetch" --> RD
    WK --> SQL
    WK -- "nodemailer, 587, STARTTLS required" --> SMTP
    EX --> PDF --> CH
```

| Tier | Tech | Runs where |
| --- | --- | --- |
| Frontend | Next.js 16 (App Router), React 19, MUI v9 (CSS variables), Tailwind v4, TanStack Query 5, react-hook-form + Zod | `frontend-crm`, port **8007** |
| API | Express 5, Zod 4, Prisma 7 (`@prisma/adapter-mssql`), pino logging, helmet, cors | `backend-crm`, port **8008** |
| Database | Microsoft SQL Server (company server) | external |
| Cache / queue broker | Redis (ioredis 6, BullMQ 6) | external, **optional** in dev |
| PDF | Puppeteer 25 → headless Chromium | spawned by the API |
| Background jobs | BullMQ workers | inside the API (`RUN_WORKERS=true`) or a separate `npm run worker` process |
| Outgoing email | nodemailer 10 (MIT-0) → Google Workspace SMTP relay (or a mailbox with an app password) | the mail worker (morning summary); the API for an admin's test send. Off until `MAIL_ENABLED=true` (§5.2) |

The two apps are deployed independently (no Next.js API routes / BFF).

**How the browser reaches the API (CRM-154).** By default every call is **same-origin**: the browser requests
`/api/...` on the app's own address and the Next.js server forwards it unchanged to the backend (a `beforeFiles`
rewrite in `frontend-crm/next.config.ts`; `frontend-crm/src/config/env.ts` resolves the API base to `''`). Same-origin
requests need no CORS preflight, so the custom `X-CRM-Client` / `X-CRM-Page` headers no longer cost an `OPTIONS`
round trip per call, and one build still works on localhost, LAN IPs and the server IP.

| Variable (frontend) | When read | Effect |
| --- | --- | --- |
| `BACKEND_URL` | `next build` / `npm run dev` (baked into the rewrites) | Where `/api/*` is forwarded. Unset: `http://localhost:NEXT_PUBLIC_API_PORT` |
| `API_PROXY_TIMEOUT_MS` | build | Longest wait for a forwarded response (default 300 000; Next's own 30 s is too short for big exports) |
| `NEXT_PUBLIC_API_URL` | build (inlined) | A separate API address the browser calls **directly** (cross-origin, CORS applies). Existing deployments that set it keep working unchanged |
| `NEXT_PUBLIC_API_MODE=direct` | build (inlined) | The old direct calls to `<page protocol>//<page hostname>:NEXT_PUBLIC_API_PORT` |
| `NEXT_PUBLIC_API_PORT` | build | The API port for the two defaults above (default 8008) |

Details of the forwarding:

- Forwarded bodies are capped at 26 MB (`experimental.proxyClientMaxBodySize`): the largest body the API takes is a
  25 MB development project file, sent as a multipart form (code review P3). Next keeps only that much of a longer body
  and forwards the cut-off part without an error, so the cap must stay above the API's largest upload. The wait is
  capped at `API_PROXY_TIMEOUT_MS`.
- **Client IP.** Next.js adds no `X-Forwarded-For` to a rewritten request by itself, so `frontend-crm/src/proxy.ts`
  (for `/api/...`) passes the visitor's address on. The app runs through its own small server,
  `frontend-crm/server.mjs` (`npm run dev` = `node server.mjs --dev -p 8007`, `npm run start` = `node server.mjs -p 8007`;
  `-H` sets the listening address), which **replaces** any `X-Forwarded-For` the browser sent with the connection's real
  address before Next.js sees the request (code review S7): Next.js on its own keeps a client-sent header, so anyone
  could fake their IP past the per-IP rate limits and into the audit log. Behind nginx or a load balancer set
  `TRUSTED_PROXY_HOPS` (frontend, default 0) to the number of proxies in front, and the address they appended is used
  instead. The API reads the header only from proxies it trusts (`TRUST_PROXY`, §9); otherwise every visitor would
  share the Next.js server's IP in rate limits and audit entries.
- **Compression.** The API compresses its own responses (§3.2); the Next.js server passes a compressed body on as
  is and gzips any other compressible response itself, unless it carries `Cache-Control: no-transform`.
- **Streaming.** Responses are piped, not buffered. A `text/event-stream` response must not be compressed on the way
  or each event waits in the gzip buffer: the API's compression filter skips it and marks it
  `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`, which keeps the Next.js proxy and an nginx in
  front from buffering it. (The list "streaming" in `useList`, TanStack `streamedQuery`, is a sequence of ordinary
  paged JSON requests and needs nothing special.)
- **Cookies.** The `token` cookie has no `Domain` (host-only) and `Path=/`; through the proxy the browser stores it
  for the app's own host, and cookies ignore ports, so a session started under the old direct calls carries over.
  It is `SameSite=Lax` in every environment (`COOKIE_SAME_SITE`, code review S2): through the proxy the cookie is
  never needed cross-site, and Lax keeps other websites from acting as the signed-in user. A cross-origin
  `NEXT_PUBLIC_API_URL` on the same site (same host, another port) still works; one on another domain needs
  `COOKIE_SAME_SITE=none`, which is always `Secure` (https).

## 3. Backend design

### 3.1 Layering

Every business module under `backend-crm/src/modules/<name>/` follows the same shape:

```
<name>.routes.ts      Express Router: auth, role checks, validateRequest(Zod), rate limiters
<name>.controller.ts  Thin: reads req, calls the service, sends the envelope (often generated by shared/crud.ts)
<name>.service.ts     Business rules, transactions, audit, cache invalidation
<name>.validator.ts   Zod schemas (ported from the frontend's schemas so both sides enforce the same rules)
<name>.mapper.ts      DB row  <->  API DTO (the DTO matches frontend-crm/src/types/*.types.ts)
```

Cross-cutting code:

| Folder | Responsibility |
| --- | --- |
| `src/config` | `env.ts` (Zod-validated environment), `prisma.ts` (single client, connect-with-retry, keep-alive), `sqlParameterTypes.ts` (one type for text parameters, below), `redis.ts` (shared client), `logger.ts` (pino with secret redaction), `fieldLimits.ts` |
| `src/middlewares` | `authenticate` / `requireRole`, `validateRequest`, Redis rate limiter, global `errorHandler` |
| `src/services` | `audit.service` (diffs + write paths), `auditContext` (per-request who / where), `auditCatalog` + `auditLabels` (entry columns), `cache.service` (fail-open Redis cache), `requestMemo` (what one GET has read already, below), `recentViews.service` |
| `src/modules/shared` | Generic CRUD controller/routes, row-level access control, transactions + application locks, email child rows, name write-through (`nameSync`), tax-ID uniqueness, search term parsing, bulk prefetch |
| `src/jobs` | BullMQ queues, workers, standalone worker entry point |
| `src/utils` | Response envelopes, pagination, `HttpError`, Prisma error helpers, code generator, name formatting |

**Text parameters (CRM-757, performance audit G3).** The Prisma adapter hands every value to the `mssql` driver
without a type, and the driver then declares text as `NVARCHAR(<length of the value>)` (and no value as `NVARCHAR(1)`).
SQL Server keeps a plan per statement text *and* parameter declaration, so the same statement was compiled again for
every new length of the text in it: a search for a 5-letter word and one for a 6-letter word shared nothing.
`config/sqlParameterTypes.ts` (`sendTextParametersAsOneType`, run once by `config/prisma.ts` before the client is
made) wraps the driver's `Request.input` so that a value bound without a type is declared **`NVARCHAR(4000)`** when it
is text of up to 4,000 characters or no value. Longer text stays `NVARCHAR(MAX)` as before (4,000 is the most a
non-MAX parameter takes, and MAX for everything is far worse: SQL Server then scans where it would seek), and numbers,
booleans, bytes and parameters bound with their own type are left alone. Measured on the audit's test database
(50,000 leads, 40,000 contacts): the first search for a word went from 4.0 to 4.4 s to about 2.0 s, and the same
round of searches and lists left 120 plans (36 MB) in the plan cache instead of 230 (60 MB). The price is the usual
one of a shared plan: it is built for the first value it sees. 1,000 searches run on plans built for another word
(rare and common, short and long) stayed under 2.4 s. `mssql` is a direct dependency for this, at the adapter's own
version range, so both load the same copy; `sqlParameterTypes.test.ts` checks the declarations.

**Reference reads once per GET (CRM-759, performance audit E4).** A record page's Related panel
(`GET /api/related/:module/:id`) builds up to eight lists in one request, and every list read the same reference
tables again: every user's name and every country's name (the list engine's `loadListQueryContext`) and the modules
with a Document Series (`shownNumberModules`), 20 of the organization panel's 70 statements.
`services/requestMemo.ts` keeps such a read for the length of the request: `requestMemo(key, loader)` runs the loader
once per request and gives later callers the same result. It keeps something only in a **GET or HEAD**, which changes
nothing and so can't read its own change late; every other request, and code outside a request (jobs, imports,
scripts), loads every time as before. Nothing outlives the request, so no write has to drop anything. A read on a
transaction's client is never kept, and callers must not change the shared result. Measured on the audit's test
database: the organization panel 70 → 50 statements, opportunity 51 → 38, lead 24 → 18, ticket 24 → 21. One panel
alone answers as fast as before (the reads ran side by side), but twelve opened at once took 0.60 to 0.66 s a round
instead of 0.74 to 0.80 s, because they no longer wait for each other's pool connections.

### 3.2 Request lifecycle

```mermaid
sequenceDiagram
    participant B as Browser
    participant E as Express
    participant A as authenticate
    participant R as Redis
    participant S as Service
    participant D as SQL Server

    B->>E: PUT /api/leads/:id (cookie: token)
    E->>E: helmet, cors, pino-http, cookie-parser, express.json(1 MB)
    E->>A: authenticate
    A->>A: verify JWT (HS256, expiry, claims)
    A->>R: EXISTS session:{userId}:{jti}
    R-->>A: 1 (or Redis down → trust JWT)
    A->>S: validateRequest(Zod) → controller → service
    S->>D: BEGIN TRAN (READ COMMITTED)
    S->>D: sp_getapplock crm:lead:id:{id}
    S->>D: read row → assertRecordAccess → validate → UPDATE → INSERT AuditLog
    S->>D: COMMIT
    S->>R: MSET cache:gen:lookups:leads, cache:gen:search, cache:gen:dashboard (new generations)
    S-->>B: 200 { success: true, data, message }
```

Order of global middleware (`src/app.ts`): `helmet` → `cors` (credentials, only the CRM's own origins: `config/origins.ts`, preflights cached
for 2 h with `Access-Control-Max-Age: 7200`) → `pino-http` → `compression` (CRM-154: gzip / brotli for responses of
1 KB and more; never `text/event-stream`, PDFs, Office files, zips, images, audio or video;
`middlewares/compression.ts`) → `/api/webhooks` → `cookie-parser` → CSRF guard → routers that need bigger bodies (`/api/import` 10 MB, `/api/pdf-*` 2 MB, `/api/files`;
each runs `authenticate` before its parser) → bigger parsers for `/api/company-settings/logo`, `…/companies/images`,
`/api/me/signature` (2 MB) and `/api/record-emails` (15 MB), each behind `requireSessionToken` (a valid signed token
or 401 before the body is read; code review S5) → `express.json` (1 MB)
→ `/api/health` → module routers → `notFoundHandler` → `errorHandler`.

### 3.3 Startup and shutdown

`start()` in `src/app.ts`:

1. Start connecting to Redis **in the background** (never blocks startup).
2. Check the generated Prisma client matches `prisma/schema.prisma` (every model and column; `prismaClientCheck.ts`).
   A client older than the schema (code updated without `npm install` / `npm run prisma:generate`) = exit 1 naming
   the fix. Then connect to SQL Server, `SELECT 1`, up to 3 attempts 5 s apart (SQL Server may be starting or briefly
   unreachable). Failure = exit 1.
3. Start the optional DB keep-alive ping (`DB_KEEPALIVE_INTERVAL_MS`).
4. Seed missing form-field / dropdown defaults (`seedFormConfigsSafely`), never overwriting admin edits.
   It also removes retired fields (`RETIRED_FIELD_LABELS`, e.g. "Zz Rename Check", CRM-108) in every module: a custom
   field with that label is deleted, a built-in one gets its default label back.
5. Load the Product Catalog sheet once (`loadProductCatalogSheetSafely`, `products/productCatalog.data.ts`, 55 products,
   Jira CRM-15): products whose name no live product has are created as `system`, in one transaction; the
   `ModuleSetting` row `system` / `productCatalogSheetLoaded` then stops later start-ups from loading it again (so
   products deleted afterwards stay deleted). A failure is logged and retried on the next start-up.
   Then, once, recompute every opportunity's and quotation's line item totals with the Summary Breakdown math
   (`recalculateLineItemTotalsOnceSafely`, `shared/lineItemTotals.recalculate.ts`, Jira CRM-111): Actual (Before Tax),
   GST per rate (IGST / CGST + SGST by the Company State), Round Off. Pages of 100, each record in its own transaction
   guarded by its `updatedAt` (a record saved meanwhile is skipped, its save already used the new math), `updatedAt`
   kept. The `ModuleSetting` row `system` / `lineItemSummaryTotals` marks it done; a failure is logged and retried on
   the next start-up.
6. Seed built-in PDF templates (Classic, Modern, Compact).
7. Resume bulk email checks a restart interrupted (`resumeEmailValidationRuns`) and start the workers watch (§3.6c).
8. If `RUN_WORKERS=true` (the default): `startBackgroundJobs()` (`jobs/backgroundJobs.ts`, code review P4) starts the
   BullMQ workers and the recurring sweeps: mass update resume (§5.7), record merge resume, the interrupted-import
   sweep, the security alert sweep (§5.8), the hourly storage / backup check (§3.6a, first run 2 minutes after
   start-up), the recycle bin purge and the IndiaMART pull check. The standalone worker (`jobs/worker.ts`) starts the
   same set, so with `RUN_WORKERS=false` the API only answers requests (§9.1).
9. `listen(PORT)`.

On `SIGINT`/`SIGTERM`: stop accepting connections → stop keep-alive → let workers finish in-flight jobs → close the
SMTP transport → close queues, Chromium, Prisma and Redis in parallel → exit. A 10 s hard timeout guarantees the process ends.

**What is loaded at start-up (CRM-769).** Every file `app.ts` (or `jobs/worker.ts`) reaches through plain
`import … from` statements is loaded, with its packages, before the first request and stays in memory for good. Large
packages that only some requests need are therefore imported inside the async function that uses them
(`const { PDFDocument } = await import('pdf-lib')`, with `import type` for their types): `puppeteer`
(`puppeteerRenderer.ts`), `pdf-lib` (`finishPdf.ts`, `letterhead.ts`, `pageFooters.ts`), `sharp` (`letterhead.ts`,
`profile.photo.ts`), `@zip.js/zip.js` (`fileExport.service.ts`) and `exceljs` (only the seed and scripts use it).
Node keeps a loaded module, so only the first PDF or export pays for the load (30 to 150 ms each). Measured on the
built API at rest: 9 MB less heap and 13 MB less memory in all (of about 300).
`validators/startupImports.test.ts` walks the plain imports from both entry files and fails, with the chain of
imports, when one of these packages is loaded at start-up again. With `verbatimModuleSyntax`,
`import { type X } from 'pkg'` still loads the package: use `import type { X }`.

### 3.4 Concurrency model ("threads")

Node.js runs JavaScript on **one thread** with an event loop. Nothing in the app uses `worker_threads`. Parallelism
comes from these places instead:

| Where | How it runs concurrently | Bound |
| --- | --- | --- |
| HTTP requests | Interleaved on the event loop while each awaits I/O (SQL, Redis) | Node / OS |
| SQL Server | Connection pool inside the mssql driver adapter; each interactive transaction holds one connection | `DB_POOL_SIZE` connections per process (default 20, code review N3; added to `DATABASE_URL` as `connectionLimit` unless the URL already sets it, `withConnectionLimit` in `config/databaseUrl.ts`); tx `maxWait` 5 s, `timeout` 15 s |
| List pages (`list()` in the module services, the list engine) | The COUNT and the page query run side by side with `Promise.all`, each on its own pool connection; a read-only page needs no shared snapshot, so they are not wrapped in an array `$transaction` (which would run them one after the other on one connection; CRM-162). The list engine keeps each COUNT in Redis for 60 s (`cache:counts:{module}:{sha256}`), so turning pages of the same list runs only the page query (code review N3) | `DB_POOL_SIZE` |
| bcrypt (login) | Runs on libuv's thread pool (4 threads by default), so hashing doesn't block the loop | 12 rounds |
| BullMQ import worker | Async job loop on the same event loop (or the separate worker process) | **concurrency 1** |
| BullMQ audit worker | Same | **concurrency 5** |
| BullMQ lead rating worker | Same; one run a night (plus a catch-up at start-up) | **concurrency 1** |
| BullMQ audit export / audit ledger workers | Same; an export streams entries 1,000 at a time to a file, a ledger check holds one long SQL call on its own connection | **concurrency 1** each |
| BullMQ reminders worker | Same; one job at a time (reminder, sweep, nightly) | **concurrency 1** |
| BullMQ calendar sync worker (P2-3b) | Same; pushes to Google / Outlook. Jobs of one connection never overlap: a per-connection lease in SQL (`CalendarConnection.leaseId`, 120 s) makes a second job move itself back | **concurrency 4**, limiter 10 jobs / s |
| BullMQ mail worker | Same; the morning summary, on its own queue so slow SMTP never delays a reminder. It builds and sends 3 users' emails at a time | **concurrency 1**; 3 SMTP sends in flight |
| PDF rendering | Separate **Chromium processes**; one shared browser, a fresh incognito context + page per job. The browser (7 to 9 processes, about 280 MB) is launched by the first PDF, closed after `PDF_BROWSER_IDLE_SECONDS` (default 300) without one and launched again by the next (CRM-769, `renderer/idleClose.ts`; 0 keeps it open) | `PDF_MAX_CONCURRENCY` (default 3) via an in-process FIFO `Semaphore` |

Because the workers and sweeps share the event loop with HTTP handling when `RUN_WORKERS=true`, production should run
`npm run worker:prod` as its own process and set `RUN_WORKERS=false` on the API (§9.1).

### 3.5 Data consistency and race-condition handling

SQL Server is the only source of truth; Redis only ever holds derived or disposable data.

| Mechanism | Where | What it protects |
| --- | --- | --- |
| `runInTransaction` (READ COMMITTED) | All writes | Record + its child rows + its `AuditLog` row commit or roll back together |
| `runSerializable` (SERIALIZABLE) | Lead conversion | Creating Organization + Contact + Opportunity and marking the lead converted sees a stable snapshot |
| Retry with jittered backoff (4 attempts) | Both of the above | Deadlock victims, write conflicts, "transaction couldn't start" |
| `sp_getapplock` application locks (`acquireLocks`, `lockRecords`) | Updates, deletes, duplicate checks | Read-modify-write races; "check duplicate, then insert" races. Keys are sorted to avoid lock-order deadlocks |
| Duplicate rule locks `dup:<space>:<key>` (§3.11) | Creates, updates and restores of leads, contacts, organizations, referrals, products; the import's bulk save | One lock per kind of value and normalised value (`phone`, `email`, `gstNumber`, `pan`, `org`, `exact`), global across modules, so a lead and a contact saved with one number at once queue behind each other. **Lock order:** the code counter (`generateEntityCode`) first, then the duplicate locks in one sorted call, then the record writes; updates and restores take the record lock first. A lead create generates its code before the duplicate check (it used to check the GST Number first) |
| `MERGE … WITH (HOLDLOCK)` on `SequenceCounter` | `generateDocumentCode` | Gap-free, unique document numbers even on the first call; a rolled-back insert releases its number |
| Filtered unique index `Organization_organizationName_live_key` | DB | Two live organizations can't share a name; soft-deleted ones don't block reuse |
| `version` column on `PdfTemplate` | PDF template updates | Optimistic concurrency → `409 VERSION_CONFLICT` |
| `updatedAt` compared through `unchangedSince` (`modules/shared/unchangedSince.ts`, CRM-676) | Approval processes, workflow rules, SLA policies, auto-assignment rules, reports, report schedules, dashboards, export field sets, import mappings; the line totals recalculation | Optimistic concurrency → `409 STALE_WRITE`. The columns are DATETIME2(7) and a JS date holds milliseconds, so the row is matched on the whole millisecond read; an exact `updatedAt = …` never matches a time written by SQL (`CURRENT_TIMESTAMP`) |

### 3.6 Security model

**Authentication**

- `POST /api/auth/login` checks the bcrypt hash (12 rounds). Unknown usernames are compared against a dummy hash so
  timing doesn't reveal valid usernames. Only bcrypt hashes are ever matched: plain-text passwords left from before
  bcrypt are replaced at every API start-up by the bcrypt hash of that text (`auth/legacyPasswords.ts`, code review
  S10; users and `PasswordHistory`), so the same password keeps working and none stays readable. After the Redis session is recorded the user row is read again:
  if an admin deactivated the user while the password was being checked (their `revokeAll`
  ran before this session existed), the new session is deleted and the sign-in refused (403 `ACCOUNT_INACTIVE` / 401
  `INVALID_CREDENTIALS`). A user still **Invited** (`Users.invitePending`: never set a password from their link) gets
  403 `INVITE_PENDING` after a correct password (only a user who still had a temporary password when those were
  retired can have one).
- **Account lockout** (2026-11-28, `modules/auth/accountLockout.ts`): besides the per-address limit
  (`ratelimit:login:{ip}`), the account itself is locked after too many wrong passwords in a row, from any address.
  The numbers come from the company's password policy (Admin › Password & Sign-in, below) through
  `getLockoutPolicy()`; until an admin saves one they are `DEFAULT_LOCKOUT_POLICY`: **5** wrong passwords within
  **15 minutes** lock it for **15 minutes** (3–20 tries, 1–1440 minutes each). State lives on `Users` (`failedLoginCount`, `lastFailedLoginAt`, `lockedUntil`),
  not Redis, so it survives restarts and admins can see it. A wrong password is counted under the `user:id:<id>` lock
  (simultaneous guesses all count); the one that reaches the limit sets `lockedUntil`, starts the count again from 0
  and audits `ACCOUNT_LOCKED` once (WARNING). While locked, sign-in answers `423 ACCOUNT_LOCKED` ("… locked for N more
  minutes. Try again later, use “Forgot password?” …, or ask your administrator to unlock it.") **without checking the
  password** (a dummy bcrypt compare keeps the timing), audited as `LOGIN_FAILED` (`reason: Account locked`). A
  successful sign-in, a password set from an emailed link, and an admin's **Unlock account** (Admin › Users row menu,
  `POST /api/admin/users/:id/unlock`, audited `ACCOUNT_UNLOCKED`, NOTICE) clear all three columns. A database failure
  while counting is logged and the sign-in still answers `401` (the per-address limit still applies). **Unknown
  usernames lock too** (code review S9, `auth/unknownUserLockout.ts`): wrong passwords for a name that doesn't exist
  are counted by the same policy and rules in Redis (`auth:lockout:unknown:<sha256 of the lower-cased name>`, kept
  until the window or the lock ends), and answer `423 ACCOUNT_LOCKED` at the same point, so "locked" no longer tells
  an outsider that a username is real. Without Redis they are not counted (always `401`). Anyone can still lock a real
  account for the lock time by typing wrong passwords for it; the per-address limit and the lock time bound that.
- On success the API signs a **JWT** (HS256, `JWT_SECRET`, expiry = `SESSION_TTL_SECONDS`, default 8 h) with
  `{ id, username, role, tracked, jti }` (plus `imp` on a "Sign in as" session, below) and sets it as an **httpOnly cookie** named `token`
  (`secure` in production, `SameSite=Lax` unless `COOKIE_SAME_SITE` says otherwise). A `Bearer` header is accepted as a fallback.
- **The browser's own cookie** (`token_device`, httpOnly, 400 days, CRM-712): a random value given at the first sign-in and
  kept after signing out. It signs nobody in; it only tells one browser from another (**New devices**, below).
- **Cross-site request guard** (CSRF, code review S2; `middlewares/requestOrigin.ts`, mounted right after the cookie
  parser): a POST, PUT, PATCH or DELETE that carries the sign-in cookie must come from the CRM's own pages:
  `Sec-Fetch-Site: same-origin`, or an `Origin` (else the `Referer`'s origin) that is CLIENT_ORIGIN, an address CORS
  allows, or the request's own host (`Host` / `X-Forwarded-Host`). Otherwise `403 CROSS_SITE_REQUEST`. Origin `null` is
  refused; a request with no origin at all (scripts, server-side calls) passes unless `Sec-Fetch-Site` says cross-site
  or same-site. Reads, requests without the cookie (sign-in, Bearer tokens) and `/api/public/*` / `/api/webhooks/*`
  are not checked.
- The session is also written to Redis as `session:{userId}:{jti}` with the same TTL. A *tracked* token whose key
  is missing is treated as revoked (logout, a password change, "Sign out" on My Profile). If Redis is unreachable at
  login the token is issued *untracked*. When Redis can't answer at request time, and for every untracked token, the
  account itself is checked instead (code review S11, `auth/accountStatus.ts`): the user must still exist, be active
  and not be Invited, read from `Users` and kept in memory 30 s per user (a deactivation in the same process clears it
  at once). So an outage doesn't log everyone out, but a deactivated user's kept cookie stops working within 30 s.
  Single sign-outs and "sign out everywhere" without a deactivation can't be enforced while Redis is down.
- **Session rules** (SEC-02; Admin › Sessions › Session rules, company setting `security.sessionPolicy`,
  `modules/auth/sessionPolicy.ts`, pure core `auth/core/sessionRules.ts` copied to the frontend with the password
  rules): rules for everyone and, optionally, per role (keyed by `Roles.id`; a role without its own follows
  everyone's): **sessions at once** (0 = no limit, up to 20), **at the limit** (`signOutOldest`: the new sign-in wins
  and the oldest sessions are signed out, or `refuse`: `409 SESSION_LIMIT`, audited `LOGIN_FAILED` with reason
  `Session limit reached`), **idle timeout** (0 = none, up to 24 h) and **longest session** (1–168 h; the JWT, the
  cookie's `maxAge` and the Redis key all end then). Until an admin saves, the built-in rules are the CRM's earlier
  behaviour (no limit, no idle timeout, `SESSION_TTL_SECONDS`). The user's role is matched by name
  (`normalizeRole`); a failed read of the setting or the roles uses the built-in / everyone's rules rather than
  failing a sign-in. Sign-in and a password set from a link both open sessions through `auth/sessionStart.ts`:
  `assertSessionAllowed` (refuse mode, after the password checks, before anything is written) then `openSession`
  (records the session, then, in sign-out-oldest mode, lists the user's sessions and revokes the ones beyond the
  limit, newest sign-in first, so two sign-ins at the same moment still end at the limit; the LOGIN audit says how many
  were signed out). Rules are stored in each session record (`endsAt`, `idleMinutes`), so a change applies from the
  next sign-in.
  - **Idle timeout as a sliding TTL**: the key's TTL is `min(endsAt − now, idleMinutes)`. `authenticate` →
    `sessionService.isActive` reads the record and its PTTL in one pipeline and, at most once a minute (or every
    quarter of a short idle timeout, `sessionTouchIntervalMs`), rewrites it with a new `lastSeenAt` and TTL using
    `SET … PX … XX`, so a revoked (deleted) key is never brought back. A session past `endsAt` is deleted. Records
    from before SEC-02 keep their remaining TTL.
  - **Only the person's own activity counts**: requests the web app sends while nobody has used the page for a minute
    (no pointer, key, wheel, touch or scroll input, and no iframe such as the PDF viewer has focus; `lib/user-activity`,
    set in apiClient `setAuditHeaders`) carry
    `X-CRM-Idle: 1`, and `authenticate` then only checks the session (`isActive(…, { touch: false })`), so the bell's
    poll and other refetches don't keep an unattended tab signed in. Trusting the header is safe: it can only shorten
    the sender's own session.
  - **Built-in length**: until an admin saves rules, a session lasts exactly `SESSION_TTL_SECONDS`
    (`sessionLengthSeconds`); the rules screen shows it rounded to whole hours (1–168), and saving applies that.
  - **Redis down**: sessions opened then are untracked, so the limit and the idle timeout don't apply to them (the
    token still ends at the longest session).
- `GET /api/auth/me` reads the user from the database on every call (name, first / last name, photo URL), so the JWT
  stays `{ id, username, role }` and a profile edit shows at once; a token whose user row is gone gets 401. If the
  database can't answer (an outage, SQL Server restarting), it answers from the JWT with no name or photo and
  logs a warning, so a database blip never signs anyone out. The login response's `user` has the same shape. The
  frontend's `refreshUser()` treats only a 401 as the session ending (handled as below).
- **Frontend sign-in redirects** (`hooks/useRequireAuth.ts`, `context/AuthContext.tsx`, `utils/safeNextPath.ts`): every
  signed-in page calls `useRequireAuth()`. Signed out, it `replace`s the page with `/login?next=<path+query+hash>`
  (`loginPathWithNext()`; `safeNextPath` still validates it: CRM paths only, no open redirect). Signing in always goes
  to the **dashboard** (as of 2026-11-27, at the owner's request; `?next=` is no longer followed). Any API 401 other than a wrong
  password at sign-in (`INVALID_CREDENTIALS`), including a background poll's, means the session ended on its own
  (expired after the 8 h TTL, revoked, signed out in another tab). What happens depends on whether unsaved edits are on
  screen (`utils/unsavedWork.ts`: `useFormDraftGuard`, `useLeaveGuard` and Document Series hold a claim while dirty):
  - **Unsaved edits**: `AuthContext` keeps the user and sets `sessionExpired`, so the page and its draft stay mounted,
    and `components/auth/SessionExpiredDialog` (blocking; mounted on demand by `SessionExpiredGate` in the root layout) asks for the password of the same account and
    signs in again in place (`reauthenticate`, which also checks the returned user id); the user then saves. Signing in
    from another tab also clears it (checked on tab focus, same user id only). Either way every active React Query is
    refetched (`invalidateQueries`). While the dialog is up, `apiClient` holds the session (`setSessionOnHold`): every
    request except `POST /api/auth/login` and `GET /api/auth/me` is refused locally with a 401 (`SESSION_ON_HOLD`)
    before it reaches the network, so a cookie from another account signed in elsewhere in the browser can neither
    load data into this tab's cache nor save this draft (e.g. Ctrl+S behind the dialog). File and PDF fetches
    (`fetchWithSession`, `pdfTemplate.service` `fetchBinary`) are held the same way and report their errors to the
    same listeners (`notifyApiError`), so their 401s end the session too. If the unsaved work goes away while the dialog is up (the browser's Back button), it falls
    through to the next case (`subscribeUnsavedWork`). **Discard changes** (`endExpiredSession`) does too. The same hold
    applies when another tab switches this browser to another user ("Sign in as" or back, SEC-11c, §3.6); Discard and
    the work going away then reload the page as that user instead of going to `/login`.
  - **Nothing unsaved**: `AuthContext` drops the user and sets the "session expired" note, and the guard sends the
    user to `/login?next=<this page>`; signing in again opens the dashboard.

  A 401 while nobody is signed in (the initial check, the login page, a late answer after Sign out) is ignored. An
  explicit **Sign out** sets `signedOutByUser` in the same render as clearing the user, so guards go to plain `/login`
  (never `?next=`), matching the navbar's own navigation. `utils/safeNextPath.ts` has no imports (its login path
  mirrors `ROUTES.LOGIN`) because the backend contract test loads it with tsx, which can't resolve the `@/` alias.
- **Password and sign-in policy** (2026-12-02, admin plan SEC-01, Admin › Password & Sign-in at
  `/admin/password-policy`): one company setting of the settings registry, `security.passwordPolicy`
  (`modules/auth/passwordPolicy.ts`; versioned saves, 409 on a stale screen, audited as Configuration). It holds the
  rules a new password must pass (minimum length 6–64; a letter, a capital, a small letter, a number, a symbol, each
  optional; not the username), `historyCount` (0–12 old passwords a new one can't repeat; the current one is always
  refused), `expiryDays` (0 = never, up to 365) and the lockout numbers above. Before an admin saves it the built-in
  rules apply, exactly the CRM's earlier ones (8+, a letter and a number, not the username, no history, no expiry,
  5 / 15 / 15). `loadPasswordPolicy()` never throws (a failed read uses the built-in rules).
  - **One rules core**: `modules/auth/core/passwordRules.ts` (pure: `passwordRulesFor(policy, audience)`,
    `passwordPolicyIssue`, expiry helpers, the limits) is copied to `frontend-crm/src/lib/auth-rules` by
    `npm run sync:auth-rules`; `contractSync.test.ts` fails while the copies differ. Character classes work in any
    script (`\p{Lu}`, `\p{Ll}`, a symbol is anything not a letter, number or space).
  - **Public rules**: `GET /api/auth/password-policy` (no sign-in) returns the policy without the lockout numbers, so
    the set-password page and My Profile show the same checklist the API enforces (`usePasswordPolicy`, the built-in
    rules until it loads).
  - **History** (`PasswordHistory`, database design §4.1e): changing a password, or setting one from a reset or expired
    link, stores the replaced bcrypt hash in the same transaction (newest 12 kept). A new password is compared with the
    remembered hashes in parallel (bcrypt runs on the libuv pool); a match answers `400 WEAK_PASSWORD` "Choose a password
    you haven’t used recently: it can’t be your current password or any of your last N." Invites skip it.
  - **Expiry**: a password set more than `expiryDays` ago (`passwordChangedAt`, else `createdAt`) still signs in only
    after a correct password and every other check; then, instead of a session, sign-in clears the lockout count, issues
    a 15-minute `expired` set-password link (`UserInvites.purpose = 'expired'`, `createdBy` NULL; inserted under
    `user:id:<id>` only while the hash is still the one just checked, else `401 INVALID_CREDENTIALS`, so a reset that
    commits during the check can't be undone by a link issued after it), audits `LOGIN_FAILED`
    (`reason: Password expired: asked to choose a new one`) and answers `{ passwordExpired: true, setPasswordToken }`
    with no cookie. The sign-in page opens `/set-password?token=…` ("Your password has expired"), where choosing a new
    password signs the user in as for any link.
- **Change password** (`POST /api/auth/change-password`, My Profile › Security): the current password is checked like a
  sign-in (bcrypt; always required), the new one against the company's password policy (above: its rules, not the current password, not a
  remembered one; 128 characters at most; the frontend's live checklist uses the same rules core). The replaced hash goes
  into `PasswordHistory` and the user's outstanding set-password links are revoked in the same transaction. The bcrypt hash and `passwordChangedAt` are written in one transaction with a
  `PASSWORD_CHANGE` audit entry (no password in it; `currentPassword`, `newPassword` and `confirmPassword` are
  redacted from any audit entry anyway), under the per-user lock `user:id:<id>` with the stored hash re-checked inside
  it, so two concurrent changes can't both succeed. After the commit `sessionService.revokeAllExcept(userId, jti)` deletes every
  other `session:{userId}:*` key, so a stolen session can't outlive the password; the request's own session stays
  signed in. If Redis is down or fails partway the response says `signedOutSessions: null` and the UI tells the user
  to sign out other sessions again from My Profile. Rate limited per user (10 requests / 15 min, every request counts). An untracked session (Redis was down
  at its sign-in) can't be revoked early and keeps working until its JWT expires.
- **Set-password links** (invites and admin-sent resets; replaced temporary passwords and the must-change-password
  gate on 2026-11-27): `modules/auth/invite.token.ts`, `invite.service.ts`, `inviteEmail.render.ts`.
  - *Token*: 32 random bytes as 43 base64url characters, emailed as `${APP_PUBLIC_URL}/set-password?token=…`. Only its
    SHA-256 (hex) is stored, in `UserInvites` (`purpose` invite | reset, `expiresAt` = 72 h, `usedAt`, `revokedAt`,
    `createdBy`); a lookup by hash is followed by a constant-time compare (`timingSafeEqual`). Anything that isn't
    43 base64url characters is refused before any lookup. The token is never logged or audited (`token`,
    `newPassword` and `currentPassword` are redacted by the logger).
  - *Sending* (`inviteService.send`, from Admin › Users create and `send-invite`): writes the row, renders the email
    (the morning email's layout: a button, the username, the expiry in `BUSINESS_TIMEZONE`, a plain-link fallback),
    sends it through the mail service (`EmailLog` kinds `user_invite` / `password_reset_link`), and only when it was
    sent revokes the user's older links. A failed send deletes the new row (the older link keeps working) and the
    admin sees the mail server's reason; with email off (`MAIL_ENABLED`) no link is created. Audited `INVITE_SENT`.
  - *Using it* (public `POST /api/auth/invite/verify` and `/invite/accept`, 30 requests / 15 min per IP across both,
    in-process fallback while Redis can't count): every bad link gets the same `400 INVALID_INVITE`, except a link that
    has done its job (`usedAt` set, or the user's `passwordChangedAt` is after the link's `createdAt`, `isInviteSpent`),
    which gets `400 INVITE_USED`: the page says the password is set and offers only Sign in, no "Request a new link"
    (CRM-485). An expired or replaced link whose password was never set keeps the Request a new link button (it opens
    Forgot password). Accept checks the
    password rules (a reset link also refuses the current password), then under `user:id:<id>` burns the link with a
    conditional update (single use even with two tabs), revokes the user's other links, stores the hash, clears
    `invitePending`, audits `PASSWORD_SET`; after commit it revokes every session of the user, opens a new one (cookie,
    `LOGIN` audited `via: set_password_link`), and the page opens the dashboard.
  - *Forgot password* (2026-11-28, public `POST /api/auth/forgot-password { identifier }`, the login page's
    "Forgot password?" link; one click since 2026-11-28, CRM-147): with a username typed, the sign-in page sends it
    straight away and shows the answer inline; with the username empty, the link opens `app/forgot-password`, which asks
    for the username only and sends it. `inviteService.requestPasswordReset` finds the account by username, or
    by work email when the text has an `@` (the address must belong to exactly one active non-group user), and sends
    the same link through `inviteService.send(…, { selfService: true })`: purpose `reset` (an Invited user gets their
    invite again), the email says the user asked for it instead of naming an admin, and `INVITE_SENT` carries
    `requestedBy: 'self'` and the IP. Sent only to an active account with a work email. The answer is always 200 "If this account exists, we’ve emailed a reset link to
    a***@company.com": `inviteService.resetRecipientHint` masks the account's work email (first character + domain),
    and for an unknown / deactivated / email-less account shows a stand-in built the same way (first letter typed +
    the company mail domain of the CRM's sender address, `currentSenderEmail()`), so the words don't reveal whether an
    account exists. The answer goes out after that one indexed lookup in every case; the link is created and emailed
    afterwards. Limits: 5 requests / 15 min per IP (`ratelimit:forgot-password:ip:{ip}`, `429 RATE_LIMITED`, in-process
    fallback), and at most 3 self-service links per account per hour (counted from `UserInvites` rows the user created,
    so it holds without Redis; more are dropped quietly). Using the link also clears an account lockout.
  - *Revoked* also by an email change (Admin › Users, People) and a deactivation. A reset link doesn't touch the
    current password until it is used. Sessions still carrying the retired `mcp` claim are refused by `verifyToken`.
  - *Page*: `app/set-password` (public, `noindex`, `Referrer-Policy: no-referrer`) reads the token once and drops it
    from the address bar (`history.replaceState`).
- **Admin › Users** (`/api/admin/users`, roles with the admin panel): deactivating a user and changing their
  role delete every `session:{userId}:*` key after the commit (`sessionService.revokeAll`), so a tracked session ends
  on its next request (`authenticate` finds the key gone → 401). A role change still signs the user out (the acting admin's own sessions are left alone; their new role applies at next sign-in).
  Login already refuses an inactive user (403 `ACCOUNT_INACTIVE`). **Gap:** an *untracked* token (Redis was down at its
  sign-in), or any token while Redis is down, isn't checked against the database, so a deactivated or demoted user
  keeps that session until its JWT expires (8 h by default). Nothing records a revocation that failed: if Redis can't
  be reached at the moment of the deactivation / role change (`signedOutSessions: null`) but keeps its data,
  the user's tracked sessions are **still valid after Redis comes back**, until their JWTs expire. The admin is warned
  and can retry: Reset password again, or **Sign out all sessions** in an inactive user's row menu (it calls
  `/deactivate`, which re-runs `revokeAll` for a user who is already inactive). A role change that couldn't sign the
  user out has no retry short of a password reset. Guards: an admin can't remove their own admin access or
  deactivate themselves (`400 SELF_LOCKOUT`), and the last active admin-role user can't lose it (`400 LAST_ADMIN`;
  those writes serialise on an application lock). Admin password resets are rate limited (20 / 10 min per admin) and
  audited as `PASSWORD_RESET` without the password.
- **Signed-in sessions** (`/api/me/sessions`): the list is a `SCAN` of `session:{userId}:*` with `GET` + `PTTL` per key
  in one pipeline (`sessionService.list`), shown with a device name parsed from the stored User-Agent
  (`describeUserAgent`), IP, last active (SEC-02 `lastSeenAt`), sign-in and expiry times. A user can sign out one other session (deletes its key) or all
  others (`revokeAllExcept`), both audited as `SESSION_REVOKE`; the current session can only end with Sign out. With
  Redis down the list is empty (`tracked: false`) and nothing can be revoked (both sign-out routes answer
  `503 SESSIONS_UNAVAILABLE`).
- **Who's signed in** (SEC-02, Admin › Sessions, `/api/admin/sessions`, `modules/sessions-admin`, admins only):
  `sessionService.listAll` scans every `session:*` key (at most 2,000 listed, `more: true` beyond) with the person's
  name, role and profile photo from SQL, device, IP, sign-in, last active and end times, newest activity first. An admin can sign
  out one session (not their own current one: `400 CURRENT_SESSION`) or all of a person's sessions (for themselves,
  every other one; a Super Admin's only by a Super Admin, `403 SUPER_ADMIN_ONLY`; a person whose user row is gone can
  still be signed out), audited `SESSION_REVOKE` on that person (scope `admin_one` / `admin_all`). Redis down: the list
  says it can't be read (`available: false`) and sign-outs answer `503 SESSIONS_UNAVAILABLE`.
  Screen: `app/admin/sessions`, `components/settings/sessions/` (`SessionsAdminView`: tabs Who's signed in, grouped
  by person with a search and a 30-second refresh, and Session rules, `?tab=rules`; hooks `useSessionsAdmin`).
  A "Sign in as" session is listed under the person it signs in as, labelled with the admin (`impersonatedBy`), and can
  be signed out like any other (that ends the admin's Sign in as).
- **Sign in as** (SEC-11c, Jira CRM-222; Admin › Users row menu, `POST /api/admin/users/:id/impersonate`,
  `modules/auth/impersonation.service.ts`): an admin holding the Users area sees the CRM as another user does, to
  answer "what does Asha see?" without asking for her password. Rules: not their own account, not a deactivated user or
  one still Invited, the manage rule of Admin › Users (`assertMayManageUser`: a Super Admin only by a Super Admin, no
  user holding admin areas the admin lacks), not from a Sign in as session (`403 IMPERSONATION_FORBIDDEN`), 10 / 10 min
  per admin, and Redis must be up (the admin's own session has to be checked on every request: `503
  SERVICE_UNAVAILABLE` otherwise).
  - **The session**: a new tracked session **of the user** (`session:{userId}:{jti}` with `impersonatorId`,
    `impersonatorUsername`, `impersonatorJti` in its JSON) opened without `openSession`, so it takes no part in the
    user's session limit (`countsTowardSessionLimit`: never counted, never signed out to make room, never blocks the
    user's own sign-in). It ends after an hour (`IMPERSONATION_MAX_SECONDS`) or with the admin's own session, whichever
    comes first; its idle timeout is the admin's own (else the user's role's). The user's `lastLoginAt` and
    wrong-password count, and the admin's own session, are left alone. The JWT carries `imp: { id, username, jti }`
    (`tokenService.verifyToken` refuses a malformed `imp`, or one on an untracked token).
  - **Every request** (`authenticate`): besides the session itself, the admin's own session `session:{imp.id}:{imp.jti}`
    must still be signed in (checked, and kept from idling out, with the same touch rule), the admin's current
    role (role registry) must still hold the Users area, and the manage rule must still hold for both current roles
    (`superAdminOnly` and `adminAreasNotHeldIssue`, as `assertMayManageUser` at the start: a role edited in Admin › Roles
    revokes no session, so the user's role gaining an admin area the admin lacks, or becoming Super Admin, must end it
    here). Otherwise the Sign in as session is deleted and the request gets the usual `401` (an admin who signs out, is
    deactivated, has their sessions signed out or loses the area ends it at once). While Redis can't be asked the token is trusted, as for every session; it lasts at most an hour.
    `req.auth.impersonator` carries the admin; `req.user` is the user, so every permission, record rule and admin page
    is the user's.
  - **What it can't do** (`forbidWhileImpersonating`, `403 IMPERSONATION_FORBIDDEN` "Not available while you’re signed
    in as someone else."): change the password, edit the profile, photo or preferences, sign sessions out
    (My Profile), write booking links, read logged email (`GET /api/email-logs`, private mail), or Sign in as again.
    Everything else works as the user; meetings created send real invitations from the user's calendar.
  - **Audit**: `IMPERSONATE_START` (SECURITY, WARNING) and `IMPERSONATE_END` (NOTICE) on `User:<id>` with `changedBy`
    = the admin. Every other entry the session writes is the user's (`changedBy`, `actorId`, `sessionId`) with the
    admin in `AuditLog.impersonatorId` / `impersonatedBy` (`currentAuditOrigin` reads `req.auth.impersonator`; imports,
    mass actions and other jobs started from the session spread that origin, so they keep it). The Audit Log list shows
    "<user> (via <admin>)", the entry drawer the admin, and the export an "Impersonated By" column (last). Pulse › Signed in
    as lists the sessions with what was changed in each (§8.65). A session that ends any other way than by going back writes no
    `IMPERSONATE_END`.
  - **Return to your account** (`POST /api/auth/impersonation/return`, or Sign out while signed in as): first checks the
    Sign in as session itself is still signed in (`/auth/logout` runs without `authenticate`, so a token whose session
    was signed out from My Profile or Who's signed in, or already returned, must not be swapped for the admin's session;
    such a session, or one that can't be checked while Redis is down, just has its cookie cleared, with no audit entry).
    Then it deletes the Sign in as session and, when the admin's own session is still signed in and they are still active, signs it back in
    with a new token for the **same** `jti` (their role read from the database, the rest of that session's life as the
    token's); otherwise the cookie is cleared (`401` on the return route).
  - **Web app**: `/me` answers `impersonator: { id, username, name }`. AuthContext `startImpersonation` /
    `stopImpersonation` drop every cached query, module store and the stored cache copy (`switchQueryCacheOwner`),
    tell the other tabs on the `crmSync` BroadcastChannel (an `identitySwitch` message, which data-update subscribers
    skip), then load `/dashboard` or `/admin/users` with a full page load,
    so no draft or in-memory store of one identity is shown to or saved as the other (both refuse while the page holds
    unsaved edits, `hasUnsavedWork`, so a leave prompt can't keep the old page open on the new cookie). A tab that hears
    of a switch to another user drops its cache (`switchQueryCacheOwner`) and reloads; with unsaved edits of its own
    (`hasUnsavedWork` counts one tab) it is held instead, as for an ended session (`SessionExpiredDialog`, which resumes
    only for that tab's own user; Discard reloads as the new identity), so a draft is never saved as the other identity.
    The held tab of an admin signed in as someone is never asked for the user's password: it resumes when they sign in as
    that user again elsewhere. Signing in again from the dialog tells the other tabs too (it replaced the shared cookie).
    While signed in as someone,
    `ImpersonationBanner` (root layout) floats a warning-tone pill at the bottom with "Return to your account" (also the
    first item of the navbar user menu, replacing Sign Out there and in the phone menu); My Profile hides the
    change-password card and the session sign-out buttons; and a `401` never opens the session-expired dialog (it would
    ask for the user's password): the cache is cleared and the browser goes to plain `/login`.

**Authorization** (Admin › Roles; `modules/roles`, `modules/shared/accessControl.ts`)

A user's role is the name in `Users.role`; what it allows is the matching row of the `Roles` table
([database design §4.1c](database-design.md)), matched by `normalizeRole` (case, spacing and dash style ignored):

- **Admin areas** (SEC-10, CRM-220; `Roles.adminPanel` + `Roles.adminAreasJson`, `roles/adminAreas.ts`): a role holds
  no admin access, **full admin** (every area, including areas added later; every role that had the admin panel before
  SEC-10 reads this way, and Super Admin always does) or **some areas** of the admin home (§8.16: users, company,
  customization, automation, sales, service, channels, data, monitoring, pulse), so HR can hold Users and security alone.
  Each admin route checks its area with `requireAdminArea(area)` (`403` "You don't have access to this part of
  Admin."): users = Users, Roles, Security Groups, Sessions; company = company details, company formats, document
  series, holidays; customization = form configs, drawer layouts, scorecards, PDF templates / assets / saved items,
  cities; channels = email, Integrations (company emails included), email logging, booking-link settings; data =
  email validation; monitoring = the audit log page (undo / restore included). Company settings of the registry
  (`/api/admin/settings`) are checked per key by the setting's own `area`, and a list returns only the caller's areas.
  Form configs mix areas: an option `PATCH` that changes nothing but the Rating / Response rules' meta keys is
  allowed to automation too (`formConfig.access.ts`), and module settings map by key (`leads:ratingNewLead` →
  automation, `*:convertSections` and `*:submodules` → customization, the activities calendar sync / booking links / email logging
  keys → channels). Merge fields and the morning summary test send need any area (`requireAdmin`). Areas also stand
  in for "admin" inside other screens: users = never limited by the assignment rules; sales = change a product's
  status; data = edit an inactive organization; customization = list inactive PDF templates and read the PDF
  template / scorecard / Form Customization trails; users = read the User / Role / Security Group trails;
  monitoring = read every record's trail; channels = manage everyone's booking links and get calendar sync problem
  notifications. `isAdminUser` = holds any area (opens the admin panel), `isFullAdmin`, `hasAdminArea(user, area)`
  (`accessControl.ts`); the snapshot resolves them with the role. **Granting:** a non-full admin can only give, and
  only manage, admin access they hold: they can't give a role an area they lack (or full admin), edit or delete a
  role that holds one, or add, edit, deactivate, activate, unlock or invite a user whose role holds one
  (`403 ADMIN_AREA_NOT_HELD`). The same guard (`user-admin/manageGuard.ts`, read on the write's transaction) covers
  every other place an admin acts on a person: signing out their sessions, setting their company email in API
  Integrations, and re-sending their set-password link from the Email Queue. Changing how or as whom mail is sent
  (Email provider, sender and reply-to addresses, SMTP server and login) and the wording of the emails that carry a
  set-password link (invite, reset) is full admin only, since either could send a password link elsewhere; the
  Channels area keeps the rest of the Email page. **Keeping someone in charge:** a role, role change, deletion or deactivation that would
  leave no active full admin is `400 LAST_ADMIN`; one that takes any area away from the person making it is
  `400 SELF_LOCKOUT`. Both are counted from the write's own transaction, under the `user-admin:admins` lock.
- **Module permissions** (`Roles.permissionsJson`, `roles/permissions.ts`): for each of 13 modules (leads, contacts,
  organizations, opportunities, sub-opportunities, quotations, contracts, tickets, development projects, referrals,
  activities, documents, products) the levels of View, Create, Edit, Delete, Export and Import: **All** (every record), **Group** (records
  assigned to or created by anyone who shares a security group with the user, see *Security groups* below), **Own**
  (records the user is assigned to, `assignedTo`, or created, `createdBy`) or **None**, and **Bulk action** (CRM-490,
  every module): Yes shows the list's Bulk action menu (§8.50), No hides it and the API refuses bulk
  runs. Create, Export, Import and Bulk action are Yes / No;
  products have no owner, so All or None. **Sub-opportunities** (CRM-639) have their own row, separate from
  Opportunities, and since CRM-693 (2026-12-24) every right in it: View, Create, Edit (which also marks Closed Won),
  Delete, Export, Import and Bulk action (Delete Selected); a sub-opportunity has no owner of its own, so Group / Own look
  at its opportunity's `assignedTo` / `createdBy`, and Create and Import bill an opportunity the role's Sub-opportunities
  Edit reaches. **Documents** (CRM-693, View and Export only before) have every right too, on the same rule: the
  opportunity's owner decides Group / Own, and Create and Import add to an opportunity the role's Documents Edit reaches
  (§8.51a). Migration `20270425090000_sub_opportunity_document_rights` gave every role the new rights as far as its
  Opportunities rights already let it do the same (a document's Create / Edit / Delete = Opportunities Edit), never past
  the module's own View. Migration
  `20270410090000_sub_opportunity_permissions` gave every role the access it had through Opportunities (View: None
  while Opportunities View was None, else the most generous of its View / Edit / Delete; Create, Edit and Export
  copied). **View is the list only** (CRM-480): View None takes the module off the menu
  and its list page shows a notice with the New / Import buttons the role still has; Create, Edit, Delete, Import and
  module rights don't depend on View, and Export (the list's) is No while View is None. Access checks ask `list` for
  the list (table, list routes, reports and dashboards, calendar, morning summary: View alone) or `view` for opening a
  record (record page, drawer, search, pickers, related lists, duplicate matches with their View link): `openLevel`.
  With View All / Group / Own that is the most generous of View, Edit and Delete (All > Group > Own > None); with View
  None and any other right on the module (Create, Edit, Delete, Import, a module right; not Bulk action) it is **All** (CRM-486), so any
  single record reached by search, a link or a duplicate check opens while the list stays hidden; a module with every
  right None is off (its duplicate matches read "a record you can't open"). **Pickers without the list** (CRM-494): a
  form's record pickers (lookup popups, type-ahead suggestions, the record a field holds, a typed name resolved) read
  the records the user may open (`POST /<module>/lookup`, `/lookup/summary`, `/rows`, `/resolve`, all `view`), never
  the list routes, so a role with View None still picks an organization, contact, product… in a form; a module with
  every right None stays off there too. **No list, no drawer** (CRM-492): the drawer
  belongs to the list, so a list-less user always gets a record's own page. After a save or Cancel the record forms go
  through `useRecordReturn(module)` (`hooks/useRecordReturn.ts`): with the list, back to it (the saved record's drawer
  opens there); without it, on to the saved record's page, whose toast `RecordPageSaveFlash` (root layout) shows from a
  `recordPage` save flash, and Cancel goes to the record's page (an edit) or back (a new record). A form opened from
  a dashboard's row (`?from=/dashboard…`) goes back to that dashboard either way (§8.33). A related-list row,
  an activity's Related To or a calendar link of such a module opens its page (`RelatedSecondaryDrawer`), and record
  pages hide "Back to List" / "Close & return to list" when that list is hidden (`useListPathVisible`). A converted
  lead's opportunity opens when the role may open opportunities.
  **A record the user can't edit is view-only** (CRM-489): when the role's Edit doesn't reach it (Edit None, or Own /
  Group and it is someone else's), the record opens and shows everything it holds (fields, Changes, Emails history,
  related lists, files already on it) but offers no action on it, in the UI and the API: no Edit, Send email (customer
  email, ticket replies), Print / PDF (the module's print button shows only while it has an active template **and** the
  user may edit the record), Send for approval, Create Quote (View Quote stays), Create
  Development Project, Create Contact / Opportunity from an organization's related list, or activity linked to it (the
  activity form's Related To picker lists only records the user may edit). Bulk actions skip such records and list them
  with the reason. Server: `shared/recordEditAccess.ts` (`canEditRecord` / `assertRecordEditable`: the role's Edit at its
  scope, tickets through their helpdesk team, activities without invitees, products by module) on `record-emails`
  draft / send, `approvals/records/:module/:id/submit`, mass actions; record PDFs ask the adapter's `loadRecordMeta(…,
  'edit')`; Create Quote asks Edit on the opportunity (Create Sub-opportunity asks the role's own Sub-opportunities
  Create and Edit on it instead, CRM-639); activity / booking-link links ask Edit on the linked record. Frontend: `RecordEditableProvider` (`components/common/RecordEditAccess.tsx`) set by
  `EntityDetailDrawer`, `CommonFormLayout`'s view and `RecordWorkspace`; `PdfActionsButton`, `SendEmailButton`,
  `CreateDevProjectButton`, the quote action and related-list Create read it. Not changed:
  **Revise Quotation** stays Create on Quotations + open access (a revision is a new quotation, CRM-235), the Development
  Project version loop keeps its own Send versions / Test & close rights, tel: / mailto: links on visible phone numbers
  and emails stay, and an Edit-locked record pending approval stays locked for everyone as before.
  **Edit after sub-opportunity** (`editParent`, CRM-694): Opportunities' own right (Yes / No, "Other rights"; No while
  Edit is None). Once an opportunity has a sub-opportunity, a role edits it only with this right on top of its Edit at
  its scope; what locks and what stays open is in §8.51.
- **Super Admin** (`isSystem`): always full access and the admin panel; it can't be edited or deleted, and only a
  Super Admin can add, edit, deactivate, activate or reset the password of a Super Admin user, give / take the role,
  or move users to it (`403 SUPER_ADMIN_ONLY`).

| Where | Rule |
| --- | --- |
| Routes | `requirePermission(module, action)`: 403 unless the role allows the action at some level. `registerCrudRoutes(router, controller, module)` maps GET → view, POST → create, PUT / PATCH → edit, DELETE / bulk-delete → delete; custom routes name their action (lead convert: leads edit + opportunities create; imports: import + create) |
| Lists | `buildAccessScopeWhere(user, 'assignedTo', module, 'list')` (`view` for a record's own reads): nothing at All, owner or creator in the user's teammates at Group (`assignedTo IN (…) OR createdBy IN (…)`), owner or creator at Own, a filter nobody matches at None (`#no-access#`, which no username can be). Exports, scorecards, the calendar, product usage counts (`product.usage.ts`, raw SQL with the same rule), documents and the morning summary all read the same scope |
| Records | `assertRecordAccess(user, row, module, action)` (403) on reads, edits and deletes; `canAccessRecord` / `hasGlobalAccess` for checks that don't throw |
| Activities (`modules/activities/activity.access.ts`) | The same rule **plus attendees**: a colleague invited to an activity (`ActivityAttendee.username`) can see it (lists, calendar, record, its audit trail) and reply to it (`POST /api/activities/:id/response`), but changing or deleting needs the role's Activities Edit / Delete. Linking an activity to a record (Related To, and the `link-targets` picker) needs access to that record under its own module's rule (403 otherwise); an unchanged link is kept even if the editor can't see the record. The calendar's lead / opportunity follow-ups and contract renewals follow their modules' rules. Activities are not in global search |
| Global search | Results are cached unscoped as before; the categories the role can't view are emptied per request (`hideUnviewable`, which also drops them from the response's `modules`). Not row-scoped at Own or Group (unchanged); opening a result still checks the record |
| Referrals | Follow the role like every module. Roles seeded from the old names keep Referrals View **All** (they were never scoped; the Referred By pickers read the lookups anyway) |
| Export | Every CRM list (leads, contacts, organizations, opportunities, quotations, contracts, tickets, referrals, activities, documents, products; as of 2026-11-28) has a CSV export built in the browser: the list declares its file name, rows and columns as `exportConfig` (`MasterExportConfig`, passed through `CommonMasterView` to `MasterHeaderActions`, written by `runMasterExport` / `utils/csvExport.ts`; cells in one fixed format via `utils/exportCells.ts`); it writes the selected rows, else every row matching the filters and search (all pages). The Export button shows only with the module's Export permission; there is no export API except Leads' `POST /api/leads/export` (2026-11-28: the server returns the matching rows, or the selected ones, and the browser still writes the CSV), so the rows are the ones the role may already view |
| Inactive organizations | Only roles with the admin panel (`isAdminUser`) can open an Inactive organization for editing; others get the view page. Enforced in the app only (`OrganizationForm`, `OrganizationsMasterView`); the API doesn't check it |

**Role registry** (`roles/roleRegistry.ts`): an in-process snapshot of every role and of each user's current role,
refreshed every 15 s (`ensureFresh` in `authenticate`) and at once after a role or user write in this process
(`refresh`, called by `invalidateUserCaches`). `authenticate` replaces the JWT's role with the user's current one, so
a renamed, changed or deleted role (whose users moved) applies on the next request without signing anyone out; other
API instances catch up within 15 s. Until the first load succeeds, roles get the access their names gave before
(`legacyRole`); a role missing from a loaded snapshot gets own-records access and no admin panel.

**Security groups** (Admin › Security Groups; `modules/security-groups`, tables `SecurityGroups` /
`SecurityGroupMembers`, [database design §4.1d](database-design.md)): teams and branches, the equivalent of SuiteCRM's
Security Suite groups. A user can be in several groups; a group can sit under a parent group (any depth, never a loop:
`400 GROUP_CYCLE`). A user's **teammates** are the members of every active group they are in, plus the members of
those groups' active sub-groups (a regional group sees its branches, a branch doesn't see its region), plus
themselves (`securityGroup.tree.ts teammatesByUser`). An archived group grants nothing and cuts off its sub-groups.
A role's **Group** level (offered wherever Own is) covers records whose `assignedTo` or `createdBy` is a teammate; a
user in no group gets Own. Groups only widen what a role allows: nobody sees anything new until an admin both sets a
module to Group in Admin › Roles and adds people to groups, so existing roles and data are unchanged on deploy.

- **Where it is read:** the role registry snapshot holds every user's teammates (`teammatesOf(username)`), so the
  checks stay synchronous; `ownersFor(user, level)` in `accessControl.ts` turns a level into the owners it covers
  (null = anyone) and both `buildAccessScopeWhere` and `canAccessRecord` use it. `GET /api/auth/me` returns
  `access.teammates` so the app hides Edit / Delete on records outside the group (`usePermissions().canRecord`).
- **Performance:** one extra in-memory map, rebuilt with the role snapshot (two small queries). A Group list query is
  `assignedTo IN (teammates) OR createdBy IN (teammates)` on indexed owner columns, the same plan shape as Own; a
  single teammate stays a plain equality. SQL Server allows about 2,100 parameters per query, so one person's
  teammates must stay well under 1,000 (the query uses the list twice); a company-wide group should be All instead.
- **Writes** (`securityGroup.service.ts`) run one at a time (lock `security-groups`), are audited (entity
  `SecurityGroup`, module `security-groups`, CONFIG, admin-only; member changes as `membersAdded` /
  `membersRemoved`), and refresh the snapshot at once (other API instances within 15 s). Adding or removing a member
  follows the Admin › Users rule of who may manage whom (`assertMayManageUser`: `SUPER_ADMIN_ONLY` /
  `ADMIN_AREA_NOT_HELD`), on the Security Groups page and from the user drawer alike (SEC-11, §8.7b).

**Assignment rules** (SEC-07, Admin › Assignment rules, company setting `security.assignmentRules`,
`modules/assignment`): who a person may pick as a record's Assigned To (Contract Manager on contracts) and who the
user pickers list. `assignTo`: `anyone` (built in), `myGroups` (themselves and their teammates, sub-groups included,
as the Group level reads them) or `myReports` (themselves and everyone below them in Users.reportsToId, at any depth;
the role snapshot holds each user's reports, `reportsOf`, rebuilt when a user is saved). `pickersMyGroupsOnly`: pickers
list only teammates. Roles with the admin panel are never limited.
- **Enforced** in `assertAssigneeValid` (`accessControl.ts`), the one check every Assigned To goes through: with an
  `actor` (every create and update of leads, contacts, organizations, opportunities, quotations, tickets, contracts,
  referrals and activities, and their imports), a changed assignee outside the actor's scope is
  `400 ASSIGNEE_NOT_ALLOWED` on the field. Always allowed: the actor themselves, an unchanged assignee (`previous`),
  and an inherited one (`inherited`: Convert Lead keeps the lead's assignee; a quotation its opportunity's, only for an
  opportunity the actor may view). System writes (calendar sync, follow-up activities, booking links, series
  occurrences) pass no actor; a "This and following events" split that hands the clicked occurrence's own owner to the
  new series checks that owner against the editor's scope first (keeping the series owner always passes). Inside a
  write the scope is read on its own transaction (`loadAssignScope(actor, { db: tx })`: a settings cache miss takes no
  second pool connection, and the snapshot `authenticate` refreshed is used as is). Imports work the scope out once,
  before their transactions (`loadAssignScope`, which refreshes the snapshot first, so the worker answers like the
  API). The check **fails closed**: if the setting can't be read the write fails (and can be retried) rather than
  committing an unchecked assignee.
- **Pickers**: `GET /api/lookups/users` stays the whole directory (every stored username keeps its name), cached once
  for everyone; each row then gets the caller's `assignable` / `listed`. The app's Assigned to pickers
  (`getAssignableUserNames`, `UserLookupModal`) offer `assignable` and `listed` users; other user pickers (Lead Given
  By, Prepared For, filters, attendees, calendars, lookup filters) offer `listed` ones (`isListedUser`). A change
  reaches other people's pickers when their user list next loads (10 minutes at most); the server check applies at
  once. A name typed into a user field resolves only to someone that picker offers (`findPickerUser`), or to the user
  the field already held (a record's current assignee), never to someone the API would refuse. Filter chips label a
  chosen user from the whole directory (`labelOf`), so a filter on someone no longer listed still reads by name. If
  the setting can't be read the pickers list everyone (`loadAssignScope(…, { lenient: true })`); the server check
  doesn't.

**Seeding** (`roles/roleSeed.ts`, at start-up): an empty table is filled with the old role names and every role a
user holds, each with the access its name gave before (`legacyRole`: `Super Admin` and `Admin` open the admin panel
and see every record, `Administrator` opens the admin panel with own records, the other every-record roles see every
record without the admin panel, any other name gets own records), so nobody's access changes on deploy. Afterwards only Super Admin and roles
users hold with no row are added; deleted roles are not brought back.

The frontend reads the same rules from `user.access` (`/api/auth/me`): `usePermissions()` hides New, Import, Edit,
Export, Convert and Quick Create items, `navGroupsFor(user)` drops modules without View, and `isAdminUser(user)` shows
the Admin Panel link. `frontend-crm/src/utils/permissions.ts` and `utils/roleAccess.ts` mirror the backend and are
contract-tested. An open tab re-reads the role's rights every minute and when it comes back into view (`AppFreshness` →
`refreshAccess`), so a change saved in Admin › Roles, Users or Security Groups reaches people already signed in without
a reload (CRM-706). Every option that creates a record asks the module's Create right: Quick Create, New buttons and
empty states, Create Contact / Create Referral Contact in the pickers, New Activity in the calendar (with selecting or
tapping empty time) and Create Quote.

**Other protections**

- `helmet` headers on API responses. The web app's pages get their own (`headers()` in `frontend-crm/next.config.ts`,
  code review S4): `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `Strict-Transport-Security` (used by browsers once the site is on https), a `Permissions-Policy` that allows only
  the camera (profile photo) and the location (Pulse, §8.65), and no microphone, payment or USB, and `X-Frame-Options: DENY` +
  `frame-ancestors 'none'` so no other website can show the CRM inside a frame (clickjacking). Public web forms
  (`/web-forms/:slug`) are the one exception: their embed code puts them in an iframe on the customer's site, so they
  send `frame-ancestors *` instead.
- CORS (code review S3, `config/origins.ts` `isAppOrigin`, the same list the cross-site request guard uses) allows
  only `CLIENT_ORIGIN`, `localhost` / `127.0.0.1` on any port, and the exact origins listed in `CORS_ALLOWED_ORIGINS`
  (comma separated, e.g. the server's LAN address when the browser calls the API directly), in every environment.
  Other origins, private LAN addresses included, get no CORS headers. Same-origin calls through the Next.js `/api`
  proxy (§2) don't use CORS at all; direct calls cache their preflight for 2 h.
- Zod validation on every body/query/param; sort fields are whitelisted so arbitrary column names never reach Prisma.
- Admin form configuration (required fields, option lists, formats) is re-enforced server-side by
  `customFieldValidator.ts`, so API clients and stale tabs can't bypass it.
- Rate limits in Redis (fail-open, except failed logins, which count in memory without Redis): failed logins per IP, PDF renders per user, PDF previews per user, password changes
  per user, session sign-outs per user.
- Profile photos (`/api/user-photos/:id`, any signed-in user) are served only after their bytes were recognised as
  PNG, JPEG or WebP at upload, with `nosniff` and the detected `Content-Type` (no SVG, so no script in an image).
- Logger redacts passwords, auth headers and cookies, and (P2-1) every token / secret / verifier / `secretsEnc` /
  `syncCursor` field and the `x-goog-channel-token` header (`LOG_REDACT_PATHS` in `config/logger.ts`). Request URLs
  are logged through `utils/redactUrl.ts` (pino-http `req` serializer `serializeRequestForLog`, error-handler log
  lines, the 404 message): the values of `code`, `state`, `id_token`, `session_state`, `validationToken`, `token`,
  `syncToken`, `pageToken`, `$deltatoken` and `$skiptoken` (names case-insensitive) become `[REDACTED]` both in the
  logged URL and in the parsed `req.query` object the standard serializer adds, and a URL fragment carrying one of
  them is dropped (redactUrl.test.ts sends a real request through pino-http). 5xx
  responses hide internals in production.
- **Integration secrets (secret box, `services/secretBox.ts`, P2-1).** Client secrets and webhook secrets of
  Google / Microsoft / Zoom (`IntegrationProvider.secretsEnc`) are sealed with **AES-256-GCM**: format
  `enc:v1:<keyId>:<iv>:<tag>:<ciphertext>` (base64url), a fresh 12-byte IV per seal, AAD
  `IntegrationProvider:<provider>:secrets` so a value copied to another row doesn't open. The key ring comes from
  `INTEGRATIONS_ENCRYPTION_KEY` (`k2:<base64 32 bytes>,k1:<…>`; the first key seals, every key opens; a bare base64
  key means `k1`), validated at start-up (a malformed value stops the process); it is not exposed through `ENV`.
  Secrets are **write-only**: no API response, log line or audit entry carries one (the DTO shows `set`, `last4`,
  who / when; audit entries say `secretChanged: true`). Without a key the API runs normally and Integrations
  shows the setup steps; saving a secret answers 503 `INTEGRATIONS_NOT_READY`. A stored secret the ring can't open
  (key replaced without keeping the old one) shows as "Needs attention" and is kept until a new one is entered.
  Rotation: put the new key first (`k2:…,k1:…`) on the API and the worker, restart, run
  `npm run integrations:reencrypt` (compare-and-set per row; `--dry-run` reports; since P2-2b it covers only
  `IntegrationProvider.secretsEnc`, which also holds the Google service account key: no token is stored anywhere), then
  drop the old key. HKDF
  subkeys (`subkey(purpose)`) are reserved for webhook channel tokens (P2-7).
- **Calendar connections (admin-managed, P2-2b, as of 2026-11-26; `modules/calendar-sync`; replaces P2-2's
  per-user OAuth).** Admins connect the company once on Admin › Integrations; employees connect nothing.
  - **Google Workspace**: one service account with **domain-wide delegation**. The admin uploads (or pastes) the key
    JSON; it is checked (`type` service_account, `client_email`, numeric `client_id`, an RSA `private_key`, ≤ 10 KB),
    sealed with the secret box (AAD `IntegrationProvider:google:secrets`) and never returned, logged or audited (the
    audit says `serviceAccountKeyChanged: true` plus the client email / client id / key id). The CRM signs a JWT
    itself (`providers/googleServiceAccount.ts`, `node:crypto` RS256, no SDK): header `{ alg: RS256, typ: JWT, kid }`,
    claims `iss` = client email, `sub` = the employee's company email (left out for the app-level test), `scope`,
    `aud` = `https://oauth2.googleapis.com/token` (a constant: the key file's own `token_uri` is ignored), `iat` =
    now − 30 s, `exp` = `iat` + 3,000 s; exchanged with the `jwt-bearer` grant. Scopes, exactly what the Admin
    console entry must list: `calendar.events.owned` and `calendar.events.freebusy`.
  - **Microsoft 365**: one single-tenant Entra app with **application** permission `Calendars.ReadWrite` (scoped with
    Exchange RBAC for Applications, or tenant-wide admin consent). Client credentials (`providers/microsoftAppToken.ts`,
    scope `https://graph.microsoft.com/.default`), calls to `/users/{mailbox}/…`. The client secret is sealed the same way.
  - **Tokens are never stored** (`tokenSource.ts`): an in-memory LRU per process (5,000 entries) keyed by
    `provider:clientVersion:subject:scopeHash` (Microsoft: one tenant token), reused until 5 minutes before expiry,
    one in-flight call per key; failures are remembered for 10 minutes per user (user-level) and 5 minutes per
    provider (app-level). Any credentials change bumps `clientVersion`, so every process drops old grants within the
    60 s credentials cache.
  - **Errors** (`syncErrors.ts`): every token / API answer maps to a fixed code at one of three levels: **user**
    (`user_not_found`, `user_unavailable`, `calendar_unavailable`, `mailbox_out_of_scope`, `no_mailbox`: that person's
    row turns `error`, rechecked with backoff 15 min → 1 h → 6 h → 24 h; a Microsoft `mailbox_out_of_scope` counts as
    the app's `no_application_permission` only when no other live Microsoft row is `ok` and the provider's last 3–10
    other checked live rows all failed the same way, so people left outside an RBAC scope never read as the whole
    app), **app** (`delegation_missing`,
    `delegation_wrong_id`, `scopes_not_authorised`, `admin_policy`, `key_invalid`, `clock_skew`, `invalid_client`,
    `secret_expired`, `app_not_in_tenant`, `tenant_not_found`, `no_application_permission`, `provider_error`: the
    provider's health turns `error`, rows are left alone and employees see "paused") or **transient** (`rate_limited`,
    `provider_unavailable`, `network`: retried). Each code has one admin sentence; provider text is kept to 300
    characters for admins only and never shown to the employee.
  - **Use** (`calendarAccess.ts` `withCalendarAccess(connectionId, fn)`): re-checks the row is live, the provider on
    and the health not blocked, mints, runs `fn`, and on a provider 401 drops the cached grant and retries once.
  - **Busy times / free-busy visibility** (P2-6, as of 2026-11-26; `busy.service.ts`, `GET /api/activities/busy`):
    any signed-in user may ask for up to 20 colleagues' busy blocks, and the answer carries **times only** (start,
    end, `busy` / `tentative` / `away`): never a subject, location, attendee or record link, whether the block comes
    from a CRM activity (Phase 1 D11 still limits who sees activity details) or a company calendar. Google: one
    `POST /freeBusy` **impersonating the requester** (scope `calendar.events.freebusy`, already in the DWD entry), so
    Workspace's own free/busy sharing applies; a colleague whose calendar comes back with an error is then read
    impersonating that colleague (owner's decision: busy blocks come from colleagues' calendars). Microsoft:
    `POST /users/{mailbox}/calendar/getSchedule` with the **app token** (`Calendars.ReadWrite` covers it; under
    Exchange RBAC the scope must include the mailboxes asked about), on the requester's mailbox or, without one, the
    first colleague's; Graph returns subjects / locations, which are dropped on read and never stored or logged.
    Calls: one try, 5 s, ≤ 14-day windows, ≤ 5 at once per request, none started after the request's 8 s deadline
    (people still unread then are `unavailable`), and at most 120 provider calls / min / user
    (`ratelimit:activity-busy-calls`). Per-colleague calls happen only for calendars that come back with an error,
    when the requester has no usable row, or when the requester's own token / mailbox is refused; a call that fails as
    a whole otherwise (timeout, 5xx, 429, provider off or unhealthy) leaves that batch `unavailable` / `error` with no
    more calls. Reads go through `withCalendarAccess(…, { readOnly: true })` (review fix, as of 2026-11-26): a refused
    calendar call (e.g. Graph 403 `ErrorAccessDenied`) marks **no** row, no provider health and sends no admin
    notification (`ConnectionUnavailableError('call_refused')`; that person shows `error`, CRM only); only checks and
    sync jobs change connection state. Token failures and successes are recorded as for any call. The asked window is
    widened to the 15-minute grid for the SQL read, the provider calls and both cache keys, then clipped back, so a
    window moved by milliseconds still hits the caches. `exclude` drops only a calendar block with exactly the
    activity's start and end (its copy); a longer meeting around it stays. A person whose row is in `error` is not
    called (CRM only). Rate limit 60 / min / user. Nothing new is stored in SQL.
  - **Enrolment** (`enrolment.ts`): pure `resolveTarget` / `planEnrolment` decide per person (active, non-group, a
    company email, a provider serving the domain or the admin's override in `CalendarSyncUser`, not excluded) and
    `reconcileUser` applies it under the per-user lock `calendar-connection:user:<username>` (create `pending`, keep,
    or stop with `excluded`, `user_inactive`, `email_changed`, `provider_changed`, `provider_removed`, `no_email`; a
    `oauth_retired` row is never reactivated). Triggers: provider save / removal and settings save (everyone,
    `reconcileAll`), People email and calendar changes, Admin › Users create / update / activate / deactivate, and the
    nightly job. A new row gets an immediate health check: a `check` job on `crm-calendar-sync` (§5.4), or in-process
    when Redis is down (as of 2026-11-26, P2-3b). Stopping a row sets its links `detached` (the calendar events stay);
    re-activating it re-attaches the organizer links of the person's activities that end after yesterday (dirty, so
    they push again) and, since P2-8 (as of 2026-11-27), its invitation copies of live activities ending after
    yesterday (`synced` with no etag: the row's first pull reads each back once; a read that fails is tried again by the
    next pull, and while a link is still unread a replacement copy of that meeting is not ignored: the pull keeps its
    cursor so the replay moves the link to it, bounded by `PULL_HOLD_CURSOR_RUNS`, as of 2026-11-27 review fix; no extra
    database wakes, it rides the pull's own). Unique-index races surface outside the transaction (D45).
  - **Problems go to admins**, never to employees: `calendar_sync_issue` notifications (§5.1), the provider card's
    health and the People table. The employee's My Profile card and the Calendar page notice show a calm status only.
  - Provider calls go through `providerFetch` (timeouts, Retry-After, full-jitter backoff, a per-process pause after a
    long 429, typed errors whose message is only `"<provider> <operation> failed: <status> <code>"`, never a URL,
    body, token or assertion). The `fake` provider (`CALENDAR_FAKE_PROVIDER=true`, ignored in production) is an
    admin-mode test calendar: it serves every company domain no real provider claims (and anyone put on it by
    override), needs no key and talks to nothing, so enrolment and checks run end to end on a laptop.
  - **Security** (tell the owner): a leaked Google key or Microsoft secret can read and change every calendar it
    covers without anyone's password, so it is the master password of the company calendar. Damage is limited by the
    two narrow Google scopes, `Calendars.ReadWrite` (with RBAC: people's mailboxes only), sealed storage, write-only
    API, no logging and tokens in memory for under an hour. Rotate yearly and when someone with access leaves; on a
    suspected leak delete the Google key (and the delegation entry) or the Microsoft secret / role assignment, then
    rotate `INTEGRATIONS_ENCRYPTION_KEY`. Invitations still go out only on the meeting owner's own action (D41); an
    admin can exclude anyone on the People table.
  - **Push** (as of 2026-11-26, P2-3b; §5.4): an enrolled person's activities are written to their calendar through
    `withCalendarAccess` (Graph: `/users/{mailbox}/events`, never `/me`), as private events (D42, unless the
    `eventVisibility` setting is `default`), marked with the activity id (Google private extended properties, a Graph
    single-value extended property). Invitations are sent (`sendUpdates`) only when the person saving is the owner;
    guests a colleague adds are held on the link until the owner sends them (D41, `calendar_invites_held`). The
    description carries activity details only while every attendee is internal (D15); otherwise only the CRM link.
- **Audit redaction** (`services/auditCatalog.ts` `isSensitiveKey`): an exact, case-insensitive list (password,
  token, secret, clientSecret, refreshToken, accessToken, …) plus a case-sensitive camelCase suffix rule
  `(Secret|Secrets|Token|Password)(Enc)?$`, applied to **every** entity's before / after values.
- **Connection tests** (`POST /api/admin/integrations/providers/:provider/test`, P2-2b: two steps) call Google /
  Microsoft with the saved credentials: step `app` (Google: a token for the service account itself; Microsoft: a
  client-credentials token and its `roles`), then, when the admin names a person, step `user` (a token as that person
  and a read of their primary calendar, which proves delegation / the app's mailbox scope). The person must be someone
  the provider would sync (active, non-group, not excluded, a company email not on the other provider; else 409
  `CALENDAR_TEST_NOT_ALLOWED`), and each such run is audited `IntegrationProvider TEST_AS_USER` with the acting admin
  (as of 2026-11-26, P2-2b review fixes). A test clears the provider's health `error` only when it proves that problem
  fixed (a passing user step; the app step alone only for key / client codes). A provider can be switched
  on only after a passing app step since its credentials last changed. Tests and People "Check now" share the limit: 6 per minute per admin in Redis, with an in-memory per-process limit whenever
  Redis can't count a test (down, or a command failing while it reports ready: `createRateLimiter`'s `fallback`
  option), so the probe can't be used to hammer the providers. A result is stored as `lastTest` only if the client
  id, sealed secret and `clientVersion` are unchanged since the probe started (conditional `updateMany`); otherwise
  the admin gets `credentials_changed` and tests again.
- **Public booking pages** (Calendar Phase 4, as of 2026-11-26; `modules/booking-links`): the only API routes open to
  the internet without a session, `/api/public/booking/:slug[/slots|/book]`, on their **own router** mounted before the
  global JSON parser (16 KB limit), no `authenticate`. Design rules:
  - **No enumeration**: slugs end in 8 random characters (32-letter alphabet, 40 bits, `crypto.randomInt`) and are
    never reused (links are never deleted; "New address" retires a slug for good). A malformed slug, a missing or
    turned-off link, the company switch off and an owner who is inactive or a group login all answer the same 404
    with the same message; the rate limit runs before the lookup and misses are cached (60 s), so guessing costs the
    database nothing.
  - **Least data out**: the page gets the link's own public fields (title, owner's display name, type, durations,
    location, note, which questions) and free **start times**. Never busy blocks, activity subjects, usernames,
    emails or the owner's calendar status (an unreadable calendar is a generic "times can't be shown").
  - **Signed slot tokens** (`bookingLink.token.ts`): each offered start carries
    `v1.<start>.<minutes>.<expiry>.<mac>`, mac = HMAC-SHA256 truncated to 128 bits over `v1|linkId|link updatedAt|start|
    minutes|expiry`, checked in constant time, valid 30 min. Key: `BOOKING_SIGNING_KEY` (≥ 32 chars) or HKDF-SHA256 of
    `JWT_SECRET` (salt `nandini-crm/booking/v1`), so the session key never signs slots and production (which refuses
    a missing / short `JWT_SECRET`) never uses a development key. Editing a link changes `updatedAt` and voids every
    token it handed out. A token proves only that the server offered that start; the booking re-checks everything.
  - **No double booking** (D45): the booking re-reads the company calendar outside the transaction (network never
    inside one), then inside one transaction takes the per-owner application lock `booking:owner:<username>`,
    re-reads the owner's CRM activities through the transaction (the busy-times rules, buffers included), re-counts
    the day's bookings, inserts the activity (system write path) and the `BookingLinkBooking` row whose `tokenHash` is
    unique (one booking per token). A token that already booked is looked up first (review fix, as of 2026-11-26),
    right after its signature checks and before its expiry, the rules and the busy check (which would find the
    visitor's own new meeting): the same email gets that booking's confirmation again (a resubmit after a lost
    response, even past the 30 minutes), another email 409; two requests racing each other meet the same pre-read
    inside the transaction. No unique error is caught inside the transaction: a P2002 aborts it and the booking is
    retried once from the start. **Fail closed**: an
    owner calendar in `error` / `unavailable` offers no times and books nothing (503 `CALENDAR_UNAVAILABLE`), so a
    Google / Outlook meeting the CRM can't see is never double-booked.
  - **Abuse limits**: per IP and per link (Redis fixed windows; an in-process counter whenever Redis can't count, never
    open; API plan §3). The per-IP limits are route middleware and count every request; the per-link limits
    (`chargeLink`, keyed by link id) are charged by the service only for real attempts (review fix, as of 2026-11-26):
    slots once the link is live and the query valid, a booking once its token is a valid, unused one this server
    signed. So junk (bad slug, empty body, honeypot, forged or expired token) uses up only its own IP's quota and a few
    addresses can't lock a link's visitors out. A honeypot field (`website`, hidden from people and screen readers; filled = 400
    `BOOKING_REJECTED` without detail), strict zod bodies (unknown keys refused, every text bounded by its column),
    `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`; the page itself has `robots: noindex` and
    `referrer: no-referrer`. **Provider budget** (review fix, as of 2026-11-26): slot pages read the owner's busy times
    in fixed 14-day blocks aligned to Mondays (`busyBlocks`, `BOOKING_BUSY_BLOCK_DAYS`), never the visitor's own
    `from` / `days` window, so every visitor of a link hits the same few cache keys (60 s provider cache): a link with a
    60-day horizon has at most 6 blocks, so at most about 6 provider calls a minute however many windows are asked.
    They share one budget (`booking:<linkId>`, 120 / min); the booking's own re-read uses a separate budget
    (`booking-book:<linkId>`), so slot browsing can never block a confirmation.
  - **Who and what**: the activity is written as actor `system` with the owner as owner and `createdBy`; its audit
    entry carries route `public:booking`, the visitor's IP and user agent. Visitors are never emailed (the mail layer
    is parked): an on-page confirmation with an `.ics` file. Once calendar sync pushes activities (P2-3b), D41 holds
    the invitation for the owner to send (actor ≠ owner), so an anonymous form never makes an employee's mailbox
    email an address a stranger typed. CORS, helmet and CSP are unchanged.
  - **Video meeting** (as of 2026-11-27; `BookingLink.videoMeeting`): a link may give booked meetings a Google Meet or
    Microsoft Teams link, whichever the **owner's** admin-managed calendar creates (checked on save: the type offers
    video, `409 VIDEO_PROVIDER_NOT_CONNECTED` otherwise; Zoom never). A booking re-checks both (one connection read
    outside the transaction) and inserts the activity with `videoMeeting`, so the P3-1 push creates the link with the
    event; if either no longer holds, the meeting is booked without one and its remarks say why. Nothing leaks: the
    page names the provider from the link and type only ("Google Meet link: sent by <owner>"), never the owner's
    calendar status; the confirmation shows a join URL only when it is already `ready` (allow-list re-checked, in
    practice a resubmit after the push ran), else that the organiser sends it, and the page never polls (no extra
    requests, no DB wakes). The `.ics` carries the same line (`DESCRIPTION`, and `URL` when ready).
  - **Who may create links**: company switch (default off) and `whoCanCreate` (everyone / managers and admins / admins)
    in `ModuleSetting activities/bookingLinks`; owner or admin manage a link; existing links of an owner whose role
    is no longer allowed keep answering until turned off (admins can make links for anyone).
- **Audit log** (`AuditLog`, an append-only SQL Server ledger table — see §5 "Audit write paths"): every change,
  sign-in, failed sign-in (wrong password or deactivated account) and refused request (403, at most one per user +
  route per minute) is recorded with who / where / how. Record history (`GET /api/audit-logs/...`) follows the
  record's own access rule; sign-in history, PDF template and Form Customization trails are admin-only. The
  CRM-wide log (`GET /api/admin/audit-logs`, list / entry / facets / stats / users) is admin-only. Since SEC-12
  (2026-12-04) every list screen's **Export** is in it too: `POST /api/<module>/export` writes one EXPORT entry on
  entity `ListExport` (id and module = the list's Audit Log module key, the same as its permission key) with `{ module, rows, total,
  truncated, selection: 'ids' | 'view' }` (queued, best effort: it never fails the export).
- PDF rendering: Chromium runs with JavaScript disabled and every network request except `data:` / `about:blank`
  aborted; images are embedded as data URIs.

**Security alerts** (admin plan SEC-12, Jira CRM-223, as of 2026-12-04; `modules/security-alerts`, table
`SecurityAlert` ([database design](database-design.md)), Admin › Audit Log › Alerts)

Rules watch the audit trail and the sign-in path and tell the Monitoring admins when something looks wrong. The rules
are the company setting `security.alertRules` (§3.8, area Monitoring; `alertRules.setting.ts`, read with
`loadAlertRules()`, which never throws and falls back to the built-in rules):

| Rule (`rule`) | Fires when (built-in) | Subject (`subjectKey`) | Where it is detected |
| --- | --- | --- | --- |
| `failed_sign_ins` | **5** failed sign-ins from one IP in **10** minutes (threshold 2 … `LOGIN_RATE_LIMIT_MAX`, past which the sign-in limiter answers 429 and nothing counts, checked on save; a stored threshold above a since-lowered `LOGIN_RATE_LIMIT_MAX` reads clamped to it, so the rest of the setting is kept; window 1–1440 min) | the IP (`normalizeIp`) | at once, from the Redis counter `secalert:login-failed:{ip}` that every failure the sign-in limiter counts adds to (unknown usernames too, which the audit log leaves out); and by the sweep from LOGIN_FAILED entries whose `reason` is `Wrong password` or `Account locked` (deactivated, invited, expired and session-limit refusals are no attacks) |
| `mass_deletes` | **50** or more CRM records deleted by one person in **10** minutes (5–10,000) | the username | the sweep, from DELETE entries of category DATA (bulk deletes and Mass Update write one per record). The occurrences a recurring series' delete or edit removes are left out (they share the request id of the series' own `ActivitySeries` DELETE / UPDATE entry, which counts one): "Delete all" on a daily series removes ~91 occurrences in one click |
| `large_export` | one export of **1,000** rows or more (100–1,000,000) | `<username>:<module>` (`audit-log` for the Audit Log's own export) | after a list export (`listEngine.ts` `/export`) and after an Audit Log export finished (`auditExport.service.ts` `runExport`) |
| `many_records` (CRM-712) | one person opened **100** or more records in a day (20–100,000) **and 3 times** (2–50) what they open on a usual day | the username | the sweep, from the day's `RecordOpen` rows (below) |
| `new_device` (CRM-712) | a sign-in from a browser **and** an IP address the person hasn't used before | the username | after the sign-in (`signInDevice.ts`, below) |
| `admin_granted` | someone gains admin areas (or full admin) they didn't hold | the person (or `<via>:<event id>` for several) | after the commit of Admin › Users (role change of an active user, Add user, Bulk add: one alert per request listing the new users, re-activation) and Admin › Roles (a role edit that gives its active people more areas, a deleted role whose people move to a role with more) |

- **One alert per rule, subject and cooldown** (`cooldownMinutes`, built-in 60, 5–1440): a raise is skipped while
  the rule and subject have an alert younger than the cooldown, or than the rule's window when that is longer
  (`rules.ts` `alertQuietMinutes`; a sliding check on `SecurityAlert (rule, subjectKey, createdAt)`), so the events one
  alert counted, still inside the sweep's sliding window or the sign-in counter, never alert twice (a window of 60 with
  a cooldown of 5 alerts once an hour, not every 5 minutes). The unique `dedupeKey` `<rule>:<subject
  lower-cased>:<floor(now / cooldown)>` (`alertDedupeKey`) only absorbs two raises at the same moment (the sweep and
  the sign-in counter, or several processes sweeping without Redis): the second hits the unique index (P2002) and does
  nothing. `admin_granted` has no cooldown and uses its own event id (`admin_granted:<uuid>`): every grant alerts.
  Neither have `virus_found` and `new_device` (its event is the device). `many_records` counts a whole day, so it alerts
  once a person and day (`onceSince`: no alert since midnight). Severity: `admin_granted` and `virus_found` CRITICAL, the
  others WARNING.
- **Alerts about one person's doings** (CRM-724; `PERSONAL_RULES`: `many_records`, `new_device`) neither ring, email nor
  show (list, counts, detail: 404) to an admin that person is above (`roles/hierarchy.ts`, §8.65): one about a Super Admin
  is for Super Admins. The other rules are about the CRM's data and accounts and reach every Monitoring admin.
- **Many records opened** (`recordOpens.ts`, CRM-712): copying out customers one by one leaves no export and no delete.
  Wherever a record is opened (`GET /api/<module>/:id` of the modules of `OPENED_RECORD_MODULES`, through
  `recentViewsService.record`) one `RecordOpen` row a person, record and day is written, without holding the answer up; a
  record only picked in a form doesn't count. While an admin is signed in as somebody else, the admin opened it. A usual
  day = the average of the days with something opened among the 14 before, from 3 such days on; until then the rule's own
  number stands for it (so a newcomer alerts at 3 × 100). Kept 30 days. The alert says how many of which module; who sees
  everyone in Pulse can open the person's day from it.
- **New devices** (`signInDevice.ts`, CRM-712): `UserDevice` keeps, per person, the hash of each browser's cookie
  (`token_device`, above) with its last address. A sign-in from one that isn't there tells the **person** at once, bell and
  email (`new_sign_in`, essential, whatever the rules say): only they know whether it was them. The Monitoring admins get
  the `new_device` alert only when the address is new too (no device or sign-in of theirs had it in 90 days; a loopback
  address tells nothing and counts as new), so a new PC in the office is no alert. Silent: the first sign-in ever, and, for
  somebody without any device yet, a browser, system and address found in their sign-ins of the last 90 days. A cleared
  cookie makes the browser a new one. Devices unused for 180 days are forgotten.
- **Raise** (`securityAlertService.raise`, best effort, never throws): skips a rule that is off, inserts the row, then,
  **outside any transaction** (`runInTransaction` retries a deadlocked transaction, and a bell must never go out for a
  rolled-back change): audits SECURITY_ALERT (entity `SecurityAlert`, category Security, `changedBy` the person whose
  action raised it or `system`, `{ rule, title, subjectKey, eventCount }`); rings the bell (`security_alert`, §5.1) of
  every active, non-group user whose role holds the Monitoring area (`adminRoleNames('monitoring')` after
  `ensureFresh()`); and when `emailAdmins` is on (built-in) queues the `security_alert` email (§5.2a) to each of them
  with an address (essential: past the daily limit; dedupe `security_alert:<alertId>:<username>`). Call sites never
  wait for it (`void`), so a sign-in, an export or a save answers as before.
- **Sweep** (`securityAlert.sweep.ts`, §5.8): every 60 s in the API and the worker process recounts a sliding
  `createdAt` window per rule (no id watermark: import entries are back-dated) with parameterised `GROUP BY … HAVING
  COUNT(*) >= threshold` queries on the `[action, createdAt]` index, then reads up to 20 sample entry ids (and, for
  deletes, the count per module) of each subject over the threshold, with the same filters as the count (the attack
  reasons for sign-ins, the series exclusion for deletes). Queued audit entries carry the time they were queued as
  their `createdAt` (§5 "Audit write paths"), so a backlog flushed after an audit worker outage lands at the real times
  instead of looking like one burst; an entry that lands after its window has passed is no longer counted, which is
  fine because a queue backlog can only build while Redis is up, when the sign-in counter already counted those
  failures as they happened. The sweep is the fallback for when Redis is down.
- **Details** (`detailsJson`, frontend `SecurityAlertDetails`): failed sign-ins `{ ip, windowMinutes, threshold,
  usernames }` (only accounts that exist: what an attacker typed as a username is never stored), deletes `{ username,
  windowMinutes, threshold, modules: [{ module, label, count }] }`, exports `{ username, module, moduleLabel, rows,
  total, truncated, threshold, source: list | audit-log }`, grants `{ actor, role, users: [{ username, name, role,
  areas }] (at most 20), userCount, via }`, records opened `{ username, day, threshold, timesUsual, usual, modules }`, new
  devices `{ username, device, ip }`; plus `sampleAuditIds` for the counted rules. The drawer's "Show matching
  entries" applies the Audit Log filters for that IP / user / action and the window.
- **Handling** (`/api/admin/audit-logs/alerts…`, Monitoring area only): open → acknowledged → resolved (open →
  resolved too), each a conditional update (`WHERE status = …`) with its audit entry in one transaction
  (SECURITY_ALERT_ACK / SECURITY_ALERT_RESOLVE, NOTICE); acknowledging twice changes nothing; acting on a resolved
  alert is 409 `ALERT_STATE_CHANGED`. The resolution note is long text (no limit).
- **Screen** (`frontend-crm/src/components/settings/audit-log/`): the Audit Log's last tab, Alerts
  (`SecurityAlertsPanel.tsx`), has status pills Open (default) / Acknowledged / Resolved / All and 25 alerts a page
  (one line each on desktop, cards on phones). A sixth summary tile, Open alerts (`GET /alerts/summary`, refetched
  every minute, amber above 0), opens the tab. `SecurityAlertDrawer.tsx` shows the rule's facts, the window, the
  sample entries (each opens the entry drawer) and "Show matching entries", then Acknowledge and Resolve with an
  optional note (`LongTextInput`). The Alert rules button opens `AlertRulesDialog.tsx`, which edits the
  `security.alertRules` setting with the registry's version check (409 → Reload, §3.8). `?tab=alerts&alert=<id>` opens
  the tab and that alert, then is taken off the address.

### 3.6a Storage watch and backup status (admin plan DAT-07 / DAT-08, Jira CRM-255 / CRM-256)

As of 2026-12-04; `backend-crm/src/modules/system-health`, tables `DbSizeSnapshot`, `SystemHealthWarning`,
`RestoreDrill` ([database design §4.37](database-design.md)), API `/api/admin/system-health`
([API plan](api-plan.md)), Admin › System Health (`/admin/system-health`, Monitoring area). Backups themselves stay at
SQL Server / server level (the backup and restore runbook is roadmap Phase 6, not written yet): the CRM only reads what
SQL Server records and warns.

- **Storage (DAT-07).** SQL Server Express caps a database's **data**: **10 GB** from SQL Server 2008 R2 to 2022 and
  **50 GB** from SQL Server 2025 (Q27; CRM-259, Microsoft "Editions and components of SQL Server 2025").
  `expressDataLimitBytes(productVersion)` reads the major version of `SERVERPROPERTY('ProductVersion')`: 17 or later
  (2025: `17.0.1000.7`) → 50 × 1024³, anything else → 10 × 1024³, and a version that can't be read also gets 10 GB (the
  lower value, so warnings come early rather than late). The cap applies when `SERVERPROPERTY('EngineEdition') = 4`
  (Express). An admin may set an own limit (`storage.limitGb` of the setting below, whole GB): it beats the edition's on
  **any** edition (e.g. a disk budget for a Standard edition database). `effectiveStorageLimit()` is the one rule the page
  and the hourly check share; `limitSource` says where the limit comes from (`express_2025` | `express` | `override` |
  `none`) and `automaticLimit` is the edition's own (shown in the Warning settings dialog as what "Automatic" means, and
  on the page when an admin's limit is above the Express cap, which still stops the database). No limit at all →
  `level: no_limit` ("No size cap on Standard Edition"). The percentage is the data **in use** (`FILEPROPERTY(name, 'SpaceUsed')` of the ROWS files,
  8 KB pages, BIGINT) over the limit; the allocated file size and the log file don't count (the page says so). Levels:
  `warning` at 70%, `critical` at 85% (`systemHealth.rules.ts`). The page also lists the files
  (`sys.database_files`: size, used, max size, growth), the 15 biggest tables (`sys.dm_db_partition_stats` joined to
  `sys.tables`, reserved pages including LOB data, so attachments in `RecordFile.data` show), the audit log's size,
  rows and growth (entries per UTC month for 12 months and in the last 30 days through the `AuditLog (createdAt)`
  index; bytes per month = reserved / rows × last 30 days' entries) and a 90-day history from `DbSizeSnapshot` with a
  projection: growth per day between the first and last snapshot of the last 30 days (at least 7 days apart, else
  "not enough history"), days until full at that rate (none when not growing).
- **Backups (DAT-08).** `msdb.dbo.backupset` (+ the first `backupmediafamily` file of each media set) for
  `database_name = DB_NAME()`: the newest full (`D`, copy-only included), differential (`I`) and log (`L`) backup, the
  30 most recent of any of those types, and the 10 newest full backups on their own (`recentFull`, the restore drill's
  backup picker: with log backups every 15 minutes the 30 most recent are all log backups). Only backups this server
  took count: a RESTORE also writes the restored backup into `backupset` (source database name, source server's local
  finish time; `restorehistory.backup_set_id` points at it), so rows named by `msdb.dbo.restorehistory` are left out
  (`NOT EXISTS`). Otherwise a staging server restored from production's nightly backup would report production's
  backup as its own, and the restore drill's test copy on the same server would list the same full backup twice. A restored row this server took (`server_name = @@SERVERNAME`) still counts when it is the first row of its `backup_set_uuid`, so a restore drill can never hide the live database's last full backup. msdb keeps **server-local** `datetime`s; the driver reads them as if UTC, so each is shifted by the
  server's current offset (`DATEPART(TZOFFSET, SYSDATETIMEOFFSET())`, read once with the server facts) to real UTC
  instants (`serverLocalToUtc`). That uses today's offset for old rows too, so on a server whose zone has daylight
  saving, backups from across a clock change show an hour off (India has none). `level` is `stale` when the last full
  backup finished more than `maxAgeHours` ago (setting, built-in 26 h: a nightly job plus slack) or there is none, `ok`
  otherwise, and `unknown` when msdb can't be read. Log backups are expected only in the FULL / BULK_LOGGED recovery
  models (`sys.databases.recovery_model_desc`).
- **Permissions an operator may need.** Sizes and files need nothing beyond `public`. The biggest tables and the audit
  log's size need `GRANT VIEW DATABASE STATE TO [<CRM database user>];` (without it that section shows the reason and
  the GRANT, the audit log falls back to `COUNT_BIG(*)`, and the rest of the page works). The backup history needs a user
  in msdb: `USE msdb; CREATE USER [<login>] FOR LOGIN [<login>]; GRANT SELECT ON dbo.backupset TO [<login>]; GRANT SELECT
  ON dbo.backupmediafamily TO [<login>]; GRANT SELECT ON dbo.restorehistory TO [<login>];`. A permission error (SQL Server 229 / 230 / 262 / 297 / 300 / 916, or a
  message about permission / security context) gives `available: false, reason: 'permission', hint` with the login or
  user filled in; any other error gives `reason: 'error'` (logged). Neither is ever a 500 for the page.
- **Reads.** `GET /storage` and `GET /backups` read SQL Server live (not the snapshot); the SQL Server part of each is
  cached 60 s in the API process (one shared load for concurrent callers), so refreshing can't hammer the server. The
  history, warnings and restore drills come from this database on every call (a drill just logged shows at once).
- **Hourly check** (`systemHealth.check.ts`, in process like §5.8): started in the API and the standalone worker,
  first run 2 minutes after start-up (a restart loop doesn't hammer msdb), then every 60 minutes. `SET
  syshealth:check <token> NX EX 3300` (55 min) lets one process check per hour; without Redis every process checks
  and the unique dedupe key keeps one warning. Each run: read the sizes → upsert today's `DbSizeSnapshot` (UTC day,
  the last reading of the day wins) and delete snapshots older than 400 days → with storage warnings on and the level
  `warning` / `critical`, raise a storage warning → with backup warnings on, read msdb and, when it is readable and
  `stale`, raise a backup warning (an unreadable history raises nothing). Storage and backups run on their own (one
  failing doesn't stop the other); a run never throws.
- **Raise** (`systemHealth.warnings.ts`, never throws): skipped while a warning of the same kind at the same or a
  higher level is younger than the quiet period (storage 7 days, backup 24 hours; sliding check on
  `SystemHealthWarning (kind, createdAt)`), so a level that **rises** (warning → critical) goes out at once inside the
  warning's week, and one that drops back says nothing new. Then INSERT with the unique `dedupeKey`
  (`storage:<level>:<floor(now / 7 days)>` / `backup:stale:<floor(now / 1 day)>`; P2002 = another process raised it,
  stop), outside any transaction: audit `SystemHealthWarning` CREATE (queued, `changedBy` `system`, Configuration,
  WARNING or CRITICAL at 85%), ring the bell of every active, non-group Monitoring admin (`monitoringAdmins()`, shared
  with §3.6; kind `system_health`, §5.1) and, when `emailAdmins` is on, queue the `system_health` email (§5.2a,
  essential, dedupe `system_health:<warningId>:<username>`) with what it means and what to do (storage: remove
  attachments no longer needed, plan an archive of old audit log entries, or move to a paid edition, or with an admin's
  limit add disk space and raise it; the text names the limit and its source, e.g. "the SQL Server Express limit of 50 GB
  of data" / "the 40 GB size limit an admin set"; backup: check the backup job on the server, then take a full backup).
  Storage warnings are measured against the same limit as the page (`summarizeStorage` with the setting's `limitGb`;
  `detailsJson` keeps `limitBytes` and `limitSource`). Titles: "Database is 72% full (36 GB of 50 GB)" (percent
  rounded down), "No full backup for 31 hours" (days from 72 hours), "No full backup on record".
- **Setting** `system.healthWarnings` (§3.8, area Monitoring): `{ storage: { enabled, limitGb (1–100000 whole GB, or
  null = automatic) }, backups: { enabled, maxAgeHours (6–168) }, emailAdmins }`, built-in on / automatic / 26 h / on;
  edited from the page's Warning settings dialog with the registry's version check (Size limit: "Automatic (from the SQL
  Server edition)" saves null, "Set it myself" takes the GB). `limitGb` defaults to null in the schema, so a value
  stored before CRM-259 still reads (as automatic) instead of falling back to the whole default. A save refreshes both
  tabs (`systemHealthKeys.all`), since `GET /storage` answers with the limit and `GET /backups` with the max age and the
  level they give (the setting is read on every call, outside the 60 s SQL Server read cache). The tabs' "admins are warned …" lines read the setting too: with a warning turned
  off they say so instead (nobody is told if backups stop / as the database fills).
- **Restore drills.** A fixed seven-step checklist (`RESTORE_DRILL_STEPS`: pick the latest full backup and the log
  backups after it; RESTORE VERIFYONLY; restore to a separate test database, never over the live one; check record
  counts; point a test copy of the CRM at it and sign in; time it; delete the test database). `POST /restore-drills`
  logs one (date, passed / failed, which backup, minutes, steps done, note: long text) with its audit entry
  (`RestoreDrill` CREATE) in one transaction. A drill is overdue when there is none or the last is more than 90 days
  old.
- **Screen** (`frontend-crm/src/components/settings/system-health/`): `SystemHealthView.tsx` with Diagnostics (§3.6e) / Storage / Backups tabs
  synced to `?tab=` (Diagnostics when none is named), Refresh and Warning settings (`HealthWarningSettingsDialog.tsx`); `StoragePanel.tsx` (level
  banner, usage bar, tiles, 90-day history line, biggest tables, files, audit log by month, recent warnings; an
  unavailable section shows its reason and the GRANT to copy); `BackupsPanel.tsx` (status, last full / differential /
  log, recent backups, restore drill checklist, past drills, "Log a restore drill" → `RestoreDrillDialog.tsx`).

### 3.6c Jobs monitor and worker heartbeat (admin plan SYS-02, Jira CRM-288)

As of 2026-12-07; `backend-crm/src/modules/jobs`, API `/api/admin/jobs` ([API plan §2.18](api-plan.md)), Admin › Jobs
Monitor (`/admin/jobs`, Monitoring area). No tables: everything lives in Redis (BullMQ's own keys and the two below).

- **Queues** (`jobs.queues.ts`): `JOB_QUEUES` gives every queue of `src/jobs/queues.ts` a label, a description and its
  getter, typed by `QUEUE_NAMES` so a new queue doesn't compile without an entry. The overview reads, per queue and
  with a 5 s timeout each, `getJobCounts` (waiting = `wait` + `prioritized`; a paused queue keeps its jobs in `wait`,
  pausing is a flag in BullMQ 6), `isPaused`, `getJobSchedulers` (repeat in words by `scheduleText`: `Every 10
  seconds`, `Daily at 00:15 (Asia/Kolkata)`, else the cron) and the newest kept completed / failed job as the last run.
  How long finished jobs stay is each queue's `removeOnComplete` / `removeOnFail`, so "last run" can be empty
  (the audit ledger removes its jobs at once).
- **Jobs**: one list at a time, 20 a page (`pageRanges` pages across `prioritized` then `wait`). Job `data` is never
  sent (it can hold people's details): name, id, times, attempts, the failed reason and the first 8 lines of the last
  attempt's stack. Retry only a failed job (`job.retry('failed')`), Remove anything not running. Pause / Resume is
  BullMQ's global pause: running jobs finish, waiting ones stay. Each change is audited (`JobQueue`, CONFIG) by a
  direct write, not the audit queue (whose worker may be the thing that is down).
- **Worker heartbeat** (`jobs.heartbeat.ts`): `startWorkers()` (the API with `RUN_WORKERS=true`, or `npm run worker`)
  writes `{ id, host, pid, startedAt, lastBeatAt, queues }` to the hash `jobs:workers` every 30 s, one field per
  process; `stopWorkers()` removes it. A beat older than 90 s is a stopped process (shown as Stopped for a day, then
  dropped by the next read).
- **"Workers not running" watch** (`jobs.watch.ts`): in the API process every minute from 2 minutes after start-up,
  with Redis up. A live beat deletes `jobs:workers:down-since` and `jobs:workers:alerted`. No live beat sets
  `down-since` (`SET NX`, the last beat seen or now, 30-day TTL); once that is 3 minutes old, `SET NX` of `alerted`
  picks one API process to ring the bell of every Monitoring admin (`workers_down`, a system kind: always delivered;
  opens Admin › Jobs Monitor; dedupe key per outage and admin). Bell only, no email: queued email itself waits for a
  worker. Without Redis there are no queues or workers at all, and the page says so instead.
- **Screen** (`frontend-crm/src/components/settings/jobs/`): `JobsMonitorView.tsx` (refreshes every 10 s; banners for
  Redis down, no live worker and failed jobs; a Workers card; a Queues card with count tiles that open the list,
  schedules, last run and Pause / Resume) and `QueueJobsDialog.tsx` (state tabs, Details with the stack, Retry, Remove
  with a confirm).

### 3.6d Job schedules (admin plan SYS-01, Jira CRM-334)

Admin › Jobs Monitor › **Schedules** (`/admin/jobs?tab=schedules`, `components/settings/jobs/JobSchedulesPanel.tsx`)
saves the setting `system.jobSchedules` (Monitoring area, `modules/jobs/jobSchedules.setting.ts`), in the business
timezone:

| Part | Value (default) | Jobs it times |
| --- | --- | --- |
| `morningSummary` | `{ enabled, time, days (0 = Sun … 6 = Sat) }` (from `MORNING_SUMMARY_ENABLED` / `_CRON`, else on, 09:00 Mon–Sat) | `morning-summary` scheduler (`crm-mail`), removed while off; the catch-up after a missed run; the "switched off by the admin" note on My Profile › Notifications |
| `reminderSweep` | `{ start, end, everyMinutes ∈ 5, 10, 15, 20, 30, 60 }` (07:00–22:00 every 15) | `reminder-sweep` (`crm-reminders`) |
| `calendarSync` | `{ start, end, pollMinutes ∈ 1 … 60, dividing 60 }` (from `CALENDAR_SYNC_HOURS` / `CALENDAR_POLL_MINUTES`, else 07:00–22:00 every 5) | `calendar-poll`, the calendar fallback tick, webhooks' quiet hours, email logging (all through `syncHours()` / `pollMinutes()`) |
| `nightly` | `{ time }`, 00:00–05:00 (00:05) | `lead-rating-ageing` +0, `audit-ledger-digest` +10, `reminder-nightly` +15, `calendar-nightly` +20 minutes (`NIGHTLY_OFFSETS`) |

- **Snapshot.** Every process (API and worker) keeps the value in force in memory (`jobSchedules()`), refreshed every
  minute (`startJobSchedulesRefresh`, `jobSchedules.apply.ts`), so "is it inside the hours?" checks cost no read.
- **Applying.** A save or reset upserts every scheduler at once from the API (`afterChange` → `applyJobSchedules`;
  BullMQ schedulers live in Redis, so one upsert moves them for every process). Each worker also re-reads the setting
  and upserts its own schedulers on every Redis `ready` (`scheduleQueue(<queue>)`), so a restart never brings back an
  old time. Patterns cover whole hours (`*/15 7-21 * * *`; hourly runs at the start minute); a sweep or poll tick
  before a start minute or after an end minute does nothing.
- The env vars above are only the defaults until an admin saves. Other timers (mail queue every minute, record events
  purge 03:30, recycle bin purge, hourly storage check, IndiaMART pulls) are not on the page.

### 3.6e Health and diagnostics (admin plan SYS-03, Jira CRM-337)

As of 2026-12-09; Admin › System Health › **Diagnostics** (`/admin/system-health?tab=diagnostics`, the page's first
tab, Monitoring area), `backend-crm/src/modules/system-health/systemHealth.diagnostics.ts` (I/O) and
`systemHealth.diagnosticRules.ts` (pure, tested), API `GET /diagnostics`, `POST /clear-caches`,
`GET /diagnostics/bundle` under `/api/admin/system-health` ([API plan](api-plan.md)). No tables, no setting.

- **Services.** Checked in parallel, each with a timeout (8 s; the PDF browser 20 s), and never a 5xx: a dead service
  is a red line. API (uptime, memory), database (`SELECT` round trip, edition and version from the storage readers),
  Redis (`PING` and `INFO`: version, memory), PDF browser (`PdfRenderer.check()` starts Chrome / Chromium and reads its
  version, so the first check after a restart can take a few seconds), mail (`readinessOf(getMailConfig())` plus emails
  that failed in the last 24 h) and workers (the heartbeat of §3.6c).
- **Versions.** App (`package.json`), Node.js, Prisma client, SQL Server, Redis, PDF browser, `NODE_ENV`, time zone.
- **Migrations.** `_prisma_migrations` against the `prisma/migrations` folder shipped with the API: applied, latest,
  pending (folders with no finished row) and failed (started and never finished, or rolled back). Without the folder only the applied
  side is shown.
- **Readiness.** One line per thing production needs, ok / warning / info with an Open link: migrations, Redis,
  workers, outgoing email (and the morning summary when it is on but mail isn't), `APP_PUBLIC_URL` and
  `PUBLIC_API_URL` on https, `INTEGRATIONS_ENCRYPTION_KEY`, `FILES_ENCRYPTION_KEY` with no file left unencrypted, virus
  scanning (`CLAMAV_HOST`, scanner reachable, no unscanned or infected files), an
  encrypted database connection (`CONNECTIONPROPERTY('encrypt_option')`), `JWT_SECRET` not the development one, `AUDIT_DIGEST_DIR`,
  a recent full backup (§3.6a), the PDF browser.
- **Clear caches.** Deletes every Redis `cache:*` key (`invalidatePattern`), drops the in-process mail config and
  re-reads the job schedules (§3.6d). Rate limits, sessions, queues and heartbeats are not touched. Audited
  `SystemMaintenance` UPDATE (Configuration) with the number of keys; without Redis it clears nothing and says so.
- **Diagnostic bundle.** A JSON download (`nandini-crm-diagnostics-<YYYYMMDDHHMMSS>.json`) to send to support:
  the diagnostics above, the Jobs Monitor overview (queues, workers; never job data), the job schedules and the server
  configuration through `redactConfig`: values under secret-looking keys (secret, password, key, token, the database and
  Redis URLs…) are only "set (hidden)" / "not set", and user names and passwords inside any other URL become `***`.
  Audited `SystemMaintenance` EXPORT.
- **Screen** (`components/settings/system-health/DiagnosticsPanel.tsx`): a banner naming what is wrong, then Services,
  Readiness, Versions, Database migrations and Maintenance (Clear caches behind a confirm, Download diagnostic bundle)
  section cards. The page's Refresh re-runs the checks.

### 3.7 Error contract

All errors use one envelope, produced by `middlewares/errorHandler.ts`:

```json
{ "status": "error", "code": "VALIDATION_ERROR", "message": "…", "errors": [{ "message": "…", "path": ["gstNumber"] }] }
```

`errors[].path` matches react-hook-form field paths, so the frontend highlights the exact field. See the
[API plan](api-plan.md#4-error-codes) for the full code list.

A duplicate refusal (§3.11) is `409 DUPLICATE_RECORD` (block) or `409 DUPLICATE_WARNING` (warn) and adds a
`duplicates` object (`{ ackToken, expiresAt, matches, moreCount }`, api-plan §2.9): `HttpError` takes an optional
`duplicates` option and the error handler copies it into the body.

### 3.8 Company settings registry (admin plan F-01, CRM-211)

New admin pages keep their company settings in one registry instead of a table or endpoint each.
`backend-crm/src/modules/settings/settings.registry.ts` `defineSetting({ key, area, label, schema, defaultValue })`
declares a setting next to the feature that reads it. The key is dotted camelCase, such as
`security.passwordPolicy`. The area is one of the admin areas of the admin home (§8.16, the same keys, checked by a
test). The declaring file is imported from `settings.catalog.ts`, so the API knows every setting when it starts.

- **Storage.** Each setting is one `ModuleSetting` row with `module = 'company'` and `key` = the setting key, holding
  JSON and a `version`. With no row, the setting reads as its default. A stored value that no longer passes the schema
  also reads as the default (logged), so a schema change never breaks a reader. A bound that can tighten after a save
  (one that follows an env var) goes in the definition's optional `saveSchema`, checked on save only, while the read
  `schema` clamps the stored value instead of failing it (`security.alertRules`' failed sign-ins threshold), so the
  setting's other fields are not reset.
- **Reads.** `settingsService.read(definition)` goes through `cache:lookups:settings:{key}` (guarded, 1 h), so the
  BullMQ workers see a change on their next job. With Redis down, it reads the database directly.
- **Saves.** `PUT /api/admin/settings/:key` sends `{ value, clientVersion }`. The value is validated by the setting's
  schema, and the save runs in a transaction under an app lock (`setting:<key>`). If the stored version is not the one
  the screen loaded, the save is refused with `409 SETTING_VERSION_CONFLICT`, so one admin never overwrites another's
  change. Saving the value already stored writes nothing. A save or reset is audited as entity `Setting` (category
  Configuration, module `admin-settings`) with the changed fields, and the cache key is dropped after the commit.
- **After a change.** A definition may add `afterChange(value)`: it runs in the saving process after a save or reset
  that wrote (after the commit and the cache drop), with the value now in force, for a setting that must act at once
  (the job schedules re-schedule their BullMQ schedulers, §3.6d). A failure is logged; the save stands.
- **Frontend.** `useAdminSetting<T>(key)` (`hooks/queries/useAdminSetting.ts`) loads one setting and saves or resets it
  with the loaded version.
- **What stays where it is.** Existing settings keep their own tables and routes (Company Formats, Document Series,
  Email). Form Builder module settings keep `formConfigService.updateModuleSetting`, which now also bumps `version`.
- **Storage and backup warnings** (`system.healthWarnings`, area Monitoring, DAT-07 / DAT-08, §3.6a): `{ storage: {
  enabled, limitGb (1–100000 or null = automatic, CRM-259) }, backups: { enabled, maxAgeHours (6–168) }, emailAdmins }`;
  edited from Admin › System Health › Warning settings; read by the hourly check and the Storage tab (falls back to
  the built-in values when it can't be read).
- **Security alert rules** (`security.alertRules`, area Monitoring, SEC-12, §3.6): `{ failedSignIns: { enabled,
  threshold, windowMinutes }, deletes: { enabled, threshold, windowMinutes }, largeExport: { enabled, rows },
  recordsOpened: { enabled, records, timesUsual }, newDevice: { enabled }, adminGranted: { enabled }, virusFound: { enabled },
  cooldownMinutes, emailAdmins }`; edited from the Alerts tab of Admin › Audit Log. Its
  `saveSchema` caps the failed sign-ins threshold at `LOGIN_RATE_LIMIT_MAX`; the read schema clamps a stored one above
  it.
- **Duplicate rules** (`data.duplicateRules`, area Data, DAT-01, §3.11): `{ version: 1, modules: { <module>:
  DuplicateRule[] } }`; edited from Admin › Data › Duplicate Rules. Its read schema is lenient (any list per module) and
  the engine compiles it, falling back to a module's defaults when that module's list no longer validates, so one bad
  module never resets the others; its `saveSchema` runs the shared core's `validateRulesDoc`.

### 3.9 Condition engine (admin plan F-02, CRM-212)

Every rule an admin builds uses one condition language. That covers layout and validation rules, assignment,
workflows, SLAs, approvals, duplicate rules and report filters. The core is
`backend-crm/src/modules/conditions/core/conditions.ts`. It is pure and dependency-free, and is copied exactly to
`frontend-crm/src/lib/conditions` by `npm run sync:conditions`. `contractSync.test.ts` fails while the copies differ,
so a rule gives the same answer in the app as on the server.

- **Model.** A tree of `{ match: 'all' | 'any', conditions: [...] }` groups, nested up to 3 levels, with at most 50
  rules. Each rule is `{ field, op, values? | value?, value2? }`, the Filter dialog's condition with a field key. The
  first 17 operators are the Filter dialog's (`FILTER_OPERATORS`, same order, checked by a test). Rules add negations
  (`not_in`, `not_contains`, `not_equals`), `empty` / `not_empty`, `gt` / `lt` for numbers and day counts (more / less
  than; `gte` / `lte` include the value), day counts (`within_next_days`, `within_last_days`,
  `older_than_days`), and the update-only `changed`, `changed_to` and `changed_from`, which compare with the previous
  version of the record. `OPERATORS_BY_KIND` lists which operators each field kind (options, text, number, days, date,
  boolean) takes.
- **Fields.** `conditionFieldsFromForm(fields, dropdowns, users?)` builds a module's field list from Form Builder,
  custom fields included, with the same type mapping as the Filter dialog. It then adds Date Created, Date Modified,
  Created By, Age (Days) and Unmodified Since (Days). Related-record fields come with the first engine that needs
  them. Fields that share a label carry their section (`distinctFieldLabels`): "Country (Billing Address)" and
  "Country (Shipping Address)"; Mass Update / workflow "Set a field" (`massSettableFields`) does the same. Pickers
  key their rows by field key or id (`keyedOption` in `components/common`), never by label, so options that read
  alike (users with the same name) don't clash.
- **Number units** (CRM-668). A `number` field may carry a `unit` (`conditionUnitOf`): Amount fields `amount` (money
  in the record's own currency), Percentage fields `percent`, and fields an engine adds say theirs (approvals' Grand
  Total (₹) is `rupees`, the discount % figures `percent`; PDF show rules' currency fields `amount`). The Filter
  dialog's field list carries it too, for reports. `ConditionBuilder`'s value box shows what to type ("Amount, e.g.
  5000", "Percent, e.g. 10" with a % sign, "Amount in rupees" with ₹, "Number, e.g. 10", "Days, e.g. 7").
- **Evaluate.** `evaluateConditions(tree, record, fields, context)` returns `{ matched, rules }`. Every rule is
  evaluated, with no short circuit, so `rules` explains the result (the "why" of the rule run log, F-05). Dates are
  read on the business calendar: `context.today` and `context.timeZone`, from `businessConditionContext` on the
  server. Numbers may be numeric strings, options match case-insensitively, and phones match on digits.
- **Validate.** `validateConditions` lists the problems with their tree paths. On the server,
  `assertValidConditions` turns them into a 400 `VALIDATION_ERROR` with a path per condition, and
  `conditionGroupSchema` is the stored shape. An unknown field or an incomplete rule never matches. An empty group
  matches every record. A date must be a day the calendar has, in the years 1900 to 2999 (a date field makes the year 26 of
  a typed "26"), and an age at most 100,000 days: nothing can be counted from further away.
- **In SQL** (RPT-05, CRM-398). Report condition groups run in the database:
  `shared/listQuery/conditionSql.ts` compiles a tree over the list engine's filter fields (`SqlFilterField`, whose
  `match` tests every operator but the `changed` ones) into one predicate, AND / OR by group, each node bracketed. It
  keeps the engine's answers: a rule that can't be tested is `1 = 0`, an empty group holds for every record, and a
  negation holds for a record without a value (`notSql`: `CASE WHEN … THEN 1 ELSE 0 END = 0`, never a bare `NOT`,
  which SQL leaves undecided on NULL). `conditionTreeProblems` lists what can't run, for a save to refuse.
- **Not yet.** "N business days" waits for Business hours (ORG-02). Each rule engine stores its tree as JSON next to
  its own rule row.

### 3.10 Merge fields (admin plan F-04, CRM-214)

One merge field language and one renderer for every text an admin writes: email templates, and later WhatsApp, SMS,
notification and workflow texts. The core is `backend-crm/src/modules/merge-fields/core/mergeFields.ts`, copied exactly
to `frontend-crm/src/lib/merge-fields` by `npm run sync:merge-fields` (its import of the Company Formats core becomes
`lib/display-formats`); `contractSync.test.ts` fails while the copies differ.

- **Tags.** `{{path}}`, a dotted path into the merge data (`{{lead.name}}`, `{{owner.firstName}}`), with an optional
  fallback after a bar: `{{contact.firstName | there}}`. Spaces inside the braces are allowed. A known field with no
  value becomes the fallback (or nothing). A tag the catalog doesn't know stays in the text exactly as typed, so a
  typo shows in the message instead of disappearing. `fillMergeTags` is the low-level fill every renderer shares; the
  system email templates (§5.2a) use it with their own flat tags (`{{firstName}}`).
- **Catalog.** `buildMergeCatalog` lists a module's fields in groups: the record (its active Form Builder fields,
  custom fields included, by field key and label, then Record No., Date Created, Date Modified, Created By and Link to
  the Record), its related records (`MERGE_RELATIONS`: organization, contact, opportunity, one level, by id), the
  Assigned User (`owner.*`), the Sender (`sender.*`), the principal company from Admin › Company Details
  (`company.*`) and System (`system.today`, `system.now`, `system.appName`). Texts without a record (`general`) get
  Sender, Company and System only. Sub-opportunities (CRM-640, workflow texts) are a merge module too:
  `{{subOpportunity.…}}` from their fixed field list (`VIRTUAL_FORM_FIELDS`), with the parent opportunity and its
  organization and contact as related records (`subOpportunityService.getForRules` puts those ids on the record).
- **Values.** `formatMergeValue` writes each kind in Company Formats: dates, date-times (stored instants shown in
  the business timezone), numbers, money (₹), percentages. Dropdown values show their option label (archived
  options too), usernames the person's name, checkboxes Yes / No, lists joined with commas (e-mail rows by address).
- **Server.** `mergeFieldsService.render(text, { module, recordId, sender })` is the call every channel makes. It
  loads the record and its related records through each module's `getById` with the sender's access, so a text never
  shows a record the sender can't open (a related record they can't open stays empty). Custom field values sit at
  the record level (`{{lead.po_number}}`); `link` is `<APP_PUBLIC_URL>/<module>/<id>`. The result is plain text with
  `unknown` and `empty` paths listed; HTML channels escape it afterwards.
- **Admin API.** `GET /api/admin/merge-fields/:module` (the "Insert field" picker) and `POST …/:module/preview`
  (fill from a record or from sample values); the frontend reads them through `useMergeFieldCatalog` /
  `useMergeFieldPreview`. The picker UI comes with the first text editor that uses it (P4 templates).

### 3.11 Duplicate rules (admin plan DAT-01, Jira CRM-258)

One engine decides what counts as a duplicate of a lead, contact, organization, referral or product,
and whether a match **blocks** the save, **warns** (the user sees the match and may save anyway, audited) or is only
**shown** while typing (allow). It replaced the per-module checks (`assertUniqueMobile`, `assertUnique`,
`assertUniqueName`, `assertTaxIdsUnique`). Code: `backend-crm/src/modules/duplicates/`. API: [api-plan §2.9](api-plan.md).

- **Files.** `core/rules.ts`, `core/catalog.ts` (pure: rule model, field catalog, defaults, validation, compile,
  labels; copied to `frontend-crm/src/lib/duplicates` by `npm run sync:duplicates`, guarded by `contractSync.test.ts`),
  `match/normalise.ts` (keys, phone variants, lock keys, `matchKeysFor`), `match/decide.ts`, `duplicate.candidates.ts`
  (the Prisma queries), `duplicate.engine.ts` (`findDuplicates`, `enforceDuplicateRules`, `scanRuleGroups`),
  `duplicate.errors.ts` / `duplicate.messages.ts` (the 409), `duplicateAck.ts`, `duplicatePolicy.ts`,
  `duplicateRules.setting.ts`, `duplicate.intake.ts`, `duplicate.adapters.ts` (the deprecated endpoints),
  `duplicate.routes.ts` / `duplicateRules.admin.routes.ts`.
- **Rules.** One company setting, `data.duplicateRules` (§3.8; `{ version: 2, modules: Record<module, DuplicateRule[]> }`;
  a stored version 1 is upgraded when read by `upgradeRulesDoc`, a save must send version 2, CRM-357),
  no table. A rule is on one field of the saved record: a field of the fixed catalog (`FIELD_CATALOG`, with its own
  comparisons below) or, since CRM-462, **any other live field of the module's form, built-in or custom** (method
  `value`, "Same value": compared with the same field of the same module only; `buildRuleFieldCatalog` over the form
  config, the server's `loadRuleFieldCatalog` and the admin page's `useRuleFields` alike). A "Same value" field's kind
  comes from its Form Builder type: text (trimmed, any case; select, lookup, uppercase, PIN, email and long text too),
  number (`number` / `amount` / `percentage`, as `FORMAT(…, 'G29')` writes it), date (its day), Yes / No box (only a
  ticked box is a value), multi-select (the same set of options, any order), Record Link (the same record id) and phone
  (E.164, any stored form). File uploads can't have a rule (listed greyed out with the reason). The value is read from
  its column, a built-in multi-select's JSON list column (`LIST_COLUMNS`) or the custom data (`customDataJson`), with
  the SQL key built in `match/valueSql.ts`; these reads aren't indexed (custom data can't be), so each such rule scans
  the module's live rows on a save. Compiling sets each `value` rule's `fieldSpec` (kind, custom, label); a rule whose
  field has left the form (deleted, archived or hidden) is left out (`dropped`, logged) instead of resetting the
  module. A save of the setting checks the rules against the forms as they are (`validateSave`, a settings registry
  hook for checks that need the database). Forms ask `GET /api/duplicates/rule-fields` which fields have enabled rules
  and check them as typed (`useDuplicateFieldCheck`); every shared field shows its note through
  `DuplicateNoticesProvider` (custom fields under `customFields.<key>`, the 409's `errors[].path` too). The import's
  bulk save and the duplicate finder treat "Same value" rules like similar names (row by row) and like exact rules
  (grouped on the SQL key) respectively. The rule's other parts are
  a method (`exact`, `phone` (E.164), `email`, `gstNumber`, `pan`, `companyName` (the "Pvt Ltd" canonical name and
  the trade name), `fuzzyName` (similar names, warn / allow only, never locked)), targets (modules and their columns,
  `TARGET_FIELDS`; leads and contacts may compare with each other and organizations, other modules with themselves;
  scope `live`, `open` = not Converted (lead targets only), `all` = deleted too (the partner name floor only)), an
  action and `onUpdate` (`whenChanged`: only values the edit adds, compared normalised; `always`; `never`).
- **Defaults** (`DEFAULT_RULES`, today's checks plus the Q24 warnings): leads mobile / email / GST Number warn (mobile and
  email also against contacts and organization emails, GST Number also against organizations' GST Number since CRM-357: a lead
  for a business already in the CRM used to pass unnoticed; version 1's "Same GST Number" still on its old targets gets the
  organization target on read, targets an admin changed are kept; lead targets open leads only; a lead's GST Number counts
  only under a GST registration type, as an organization's, matching what the lead stores); contacts mobile / email warn (also
  against open leads); organizations `legalName` (exact legal name, block, **locked floor** mirroring the live filtered
  unique index), `name` (canonical name + trade name, block, may be lowered), GST Number / PAN / emails warn; partner
  companies `name` (exact, scope `all`, block, **locked floor** mirroring the `@unique`), GST Number / PAN warn; referrals
  mobile / email warn; products `name` block, `whenChanged` (CRM-453: product names are unique, a rename is checked;
  version 2's "Same product name" still on `never` gets `whenChanged` on read, doc version 3). Doc version 4 (CRM-573):
  the GST Number rules are `leads.gstNumber` / `organizations.gstNumber` with method `gstNumber` (were `*.gstin` /
  `gstin`, label "Same GSTIN"); older docs are renamed on read and the finder's Not duplicates marks by migration. Product rules may be on
  Product name (exact or similar name), HSN code or Manufacturer (exact text, CRM-456), and since CRM-462 on any other
  product form field ("Same value"); the product form shows their live notes. Opportunities and sub-opportunities have
  no duplicate rules: their built-in "Same Invoice No" (CRM-477) was removed in CRM-664, since invoices are pushed in
  by API where a rule can't block them. Doc version 5 drops a stored `opportunities` / `sub-opportunities` list on
  read; the next save writes the document without it. Floors can't be disabled, lowered or
  re-targeted; built-ins can't be deleted. Two **enabled** rules on the same field and method that both compare with
  one column of one module contradict each other and can't be saved (`validateModuleRules` strict, the admin page and
  the `PUT` alike, CRM-357); compiling the stored rules skips that check (`{ strict: false }`), so a list saved before
  keeps working until it is saved again. A stored module list that no longer validates falls back to that module's
  defaults (`compileRulesDoc`, logged, shown as a banner on the admin page).
- **Reads.** `loadDuplicateRules(db)` reads the setting (Redis cache, §3.8) through `importMemo` (once per import),
  compiles it memoised by the stored JSON, and inside a write is called with the transaction and **fails closed**: a
  read error rolls the write back.
- **Enforcement.** `enforceDuplicateRules(tx, { module, trigger, recordId?, values?, previous? }, user)` in every
  create, update and restore (restore reads the stored values; a Converted lead's own contact and organization are
  never its duplicates): load rules → plan (create: every rule; update: by `onUpdate`; restore: every block / warn
  rule) → one sorted `acquireLocks` for the planned block / warn values (§3.5) → find (≤ 6 matches per rule, targets in
  rule order, `createdAt, id` order; one match per record and field, the stronger rule's) → decide → throw
  `DuplicateError` (409) or return the acknowledged warn matches, which the service merges into **its own** audit entry
  as `_duplicatesAcknowledged` (a conversion creates two records in one transaction). An acknowledged match the saver
  couldn't open is stored without its id and number (`visible: false`), and a record's trail
  (`GET /api/audit-logs/:entityType/:entityId`) drops every item's id and number unless the reader is an audit admin.
- **Visibility.** A match the user may not view (`canAccessRecord`; a plain View permission for
  products) carries no id, code, name, organization or owner, in the 409, the check endpoint and the old endpoints.
- **Policy** (`duplicatePolicy.ts`, its own AsyncLocalStorage, so an undo's `runAsRevertOf`, which rebuilds the audit
  store, doesn't drop it): `onWarn` `refuse` (default: a warn passes only with a valid token), `accept` (seed, an
  import set to "Create it anyway"); `exclude` (records never reported, concatenated when nested); `updateMode:
  'changedOnly'` (mass update: `always` behaves as `whenChanged`); `onAcknowledged` (a listener told about each save's
  acknowledged matches through `reportAcknowledged`: the import counts its rows created with a warning). Scopes: lead
  conversion excludes the lead (it is still open while its contact is created) and, for the contact, the organization
  it links or creates; mass update runs `changedOnly`; import `refuse` ("Skip the row", the default) or `accept`;
  seed `accept`; jobs, the Product Catalog loader and anything without a request `refuse`.
- **Acknowledgement.** The tokens come from the request header `X-Duplicate-Ack`, read lazily through
  `currentRequest()` (`services/auditContext.ts`; kept on undo, absent in imports and jobs). Key:
  `hkdfSync('sha256', JWT_SECRET, 'nandini-crm/duplicates/v1', 'duplicate-ack', 32)`, no new env var. Each match has an
  opaque 22-character `ref` (HMAC of rule, module, id and key); a token `v1.<payload>.<hmac>` binds user, module, record
  id (null on create), expiry (15 min) and the refs of every warn match found. A warn passes when some valid token
  covers its ref, so a new match warns again.
- **Lead conversion.** `resolveConversionLinks` (`lead.conversion.ts`) decides the links for both the save and
  `POST /api/leads/:id/convert/preview`: explicit ids must be viewable (403); the organization by name through
  `findConversionOrganization` (an exact legal name always; a trade name or canonical twin only while
  `organizations.name` blocks and its targets include the column that matched; even one the user can't view); the
  contact by its exact mobile (`findLinkableContact`): while a block rule on the mobile targets contacts' Mobile, the
  oldest such contact, even one the user can't view; otherwise only when exactly one visible contact has it. A linked
  record the user can't view is redacted in the preview (`{ visible: false }`) and in the convert response
  (`{ visible: false, id }`). Everything stays inside `runSerializable` + `retryOnceOnUniqueViolation` (the engine's
  app locks are safe there; a `DuplicateError` isn't retried).
- **Mass update** (§5.7): rules run only for match fields the patch changed; a warn hit fails the item.
- **Import (PR B, as of 2026-12-04).** `POST /api/import/:entity` takes `duplicates: { onWarn: 'skip' | 'create' }`
  (default `skip`, carried in `ImportJobData`; a job queued before has none and skips). `importRows` runs under
  `refuse` (skip) or `accept` (create). A row only Warn rules refused (`DuplicateError` without a block hit:
  `failedRowOutcome`) is **skipped**, listed in `result.skipped: [{ rowNumber, matches }]` (the 409's match list,
  redacted the same way) and counted live in the job's `skippedCount`; with `create` the warn matches are accepted and
  kept as `_duplicatesAcknowledged` on the row's CREATE entry (source IMPORT), and `result.warnedCreated` counts those
  rows. A Block rule always fails the row; its errors end with "Duplicate of CON-12 (Mobile)" per refusing match ("a
  record you can't open" for a hidden one, the name in quotes when numbers aren't shown). Row outcomes:
  `created`, `created_with_warning`, `skipped_duplicate`, `failed`. The IMPORT summary entry adds `skipped`,
  `warnedCreated` and `duplicates` (the choice).
- **Bulk save on the rules** (`duplicate.batch.ts`). The organization, contact and product bulk writers call
  `findDuplicatesBatch(tx, module, rows, user, { alsoLock })` after their counter: it plans every row as a create,
  takes all the planned lock keys (`lockKeysFor`, the same as a form save's) plus the writer's own in one
  `acquireLocks`, then reads the matches among stored records with one `CandidateSource.findAll` per (method, target):
  every matching record, column and value of the chunk's values (phone, email, GST Number, PAN, exact), split per row as
  that row's own read would return it (`rowsFor`). A read cut at its limit (6 × the rows asking), and the company-name
  rule, are read row by row. `enforce(i, earlier)` then runs the engine's own steps (`enforceWith`, without locking
  again) on a source that answers stored matches first, then the chunk's earlier kept rows compared in memory with the
  source's own comparisons (`chunkMatches`). The company-name rule on organizations, once the chunk has earlier rows,
  rebuilds the row path's own lookup over stored records and those rows together (`sameNamedWithChunk`): an exact
  legal name, then an exact trade name (stored first, the older record), else one candidate list (the stored ≤ 300
  with the chunk's candidates placed by legal name, cut at 300 again, `mergeNameCandidates`) and its one best match;
  only that winner is then held against the rule's target columns (an admin may narrow them), as
  `findSameNamedOrganization` + `findCompanyNames` do. So a bulk row gets the same 409, skip, acknowledged matches and
  audit entry as the row path; `src/modules/imports/duplicateParity.test.ts` checks it (bulk save on vs off, default
  and admin rule sets, skip and create, the real Prisma candidate source on an in-memory database, the writers' own
  `chunkRecord` and organizations' `ruleValues`, 300+ name candidates, a narrowed company-name rule, and a guard that
  every column a rule can target is in each writer's `ChunkRecord`; the writers' inserts, audit plumbing and
  `processImport` itself are not run there). The writers' hard-coded checks
  (`readMobiles`, the organization name / GST Number / PAN read, the product namesake read) and the old lock-key helpers
  are gone; `bulkMatchesRules` is replaced by `bulkSaveAllowed`: only an enabled similar-name (`fuzzyName`) rule,
  which isn't batched, sends that entity row by row. `findDuplicatesBatch` checks it again per chunk (the rules can be
  reloaded mid-import after a failed chunk): it throws `BulkFallback` before any lock or read, so that chunk is written
  row by row.
- **Seed** runs its demo records with warnings accepted (block rules still apply).
- **Future channels.** `intakeRecord({ module, source, user, onWarn: link|create|skip, onBlock: link|skip|fail, create })`
  (`duplicate.intake.ts`) is the entry point for IndiaMART (INT-01), web-to-lead (SAL-05) and the public API (INT-03);
  no caller yet. It needs a channel service user (visibility and owner defaults depend on it).
- **Duplicate finder (DAT-02 PR 1, Jira CRM-260; api-plan §2.9).** Admin › Data › Duplicates **only** (owner decision
  2026-12-04): every finder route (`finder-rules`, `groups`, `dismissals`) is `requireAdminArea('data')`, checked again
  in `duplicate.finder.ts`; nothing on forms, record drawers, list views or module pages, and the DAT-01 warning dialog
  is unchanged. Modules: `MERGE_MODULES` (`leads`, `contacts`, `organizations`, `record-merge/recordMerge.modules.ts`).
  A Data admin needs no module permission and sees every group; members outside their row access are redacted like a
  DAT-01 `visible: false` match and counted in `hiddenCount`.
  - **Scan** (`scanRuleGroups` in `duplicate.engine.ts`; the SQL is built by the pure
    `scanPlan` + `buildScanQuery`, every identifier from fixed maps). One page = `TOP (limit + 1)` keys, so
    `nextCursor` is null on the last page; `limit` must be a whole number 1–200 (400 `VALIDATION_ERROR`, closing the
    old `TOP (NaN)` hole; the route allows 1–50). Live records only (`isDeleted = 0` whatever the target scope, so a
    merged record never groups); leads under an `open` lead target leave out Converted ones; organization GST Numbers
    only under a GST registration type (`gstinRegistrationSql()`, built from the same lists as
    `isGstRegistrationType`, so the scan and `subjectValues` can't drift). The key columns are the rule's
    **same-module** target columns (`leads.mobile`: Mobile + Other Phone; `contacts.mobile`: Mobile + Office Phone;
    `UNION ALL` of trimmed values), always `COUNT(DISTINCT id)`. Email groups on the stored `EntityEmail.email` (no
    `LOWER()`: the collation ignores case and writes are lower-cased) over the new `IX_EntityEmail_email_owner`, with
    no opt-out filter (no DAT-01 code has one). "Same company name" groups on the stored
    `Organization.nameKey` / `tradeNameKey` (`UNION`). Similar names (`fuzzyName`) and the unique legal name are
    `NOT_SUPPORTED`. Values an admin ignored are left out in SQL (`NOT IN` the rule's `DuplicateDismissal` value
    keys, stored as the group's own key, trimmed and lower-cased, so they compare like the scan; "Ignore this value" on
    a phone group whose key isn't E.164 yet is refused with 400 until the phone backfill runs, since the backfill would
    rewrite the column and the mark would stop matching). The admin view also counts, per group, the members the admin can open (`v`, `assignedTo` OR
    `createdBy` in their View owners); an owner-filtered mode (`ScanOptions.owners`: HAVING ≥ 2 accessible members)
    stays in the engine but no route uses it since the finder became admin-only.
  - **Members** (`hydrateRuleMembers`): one query per page, per key the first 51 distinct records oldest first
    (`ROW_NUMBER() OVER (PARTITION BY key ORDER BY createdAt, id)`); a group over 50 is `oversized` (50 listed, no
    merge, "Ignore this value"). The service reads code, name, organization, owner, status, created and mobile with
    one `findMany` per 900 ids and redacts what the admin can't open.
  - **Not duplicates** (`DuplicateDismissal`, database-design §4.38): a pair mark writes every pair of up to 25 live
    ids (one row per pair, ids sorted); a value mark stores the group's key (`groupKeyOf`, what the scan compares). Pair marks are applied in the app:
    a group whose every pair of members is marked is dropped and counted in `hiddenByDismissal`, and a short page is
    refilled from the next scan page up to `MAX_SCAN_ROUNDS = 3`, then returned short **with** its cursor (the page
    keeps Load more while `nextCursor` is set). The page drops a group from its loaded pages at once only when the server is sure to hide it (an
    ignored value, or a mark covering every member: not oversized, no hidden members); a mark on the members the admin
    can open of a group with hidden ones refetches the rule's pages, and the group stays. A member that no longer loads
    when clicked (deleted or merged since the page loaded, or a failed request) closes with a toast and, when gone,
    refreshes the groups. Writes take the app lock `duplicate-dismissal:<module>`; audited as
    `DuplicateDismissal` DUPLICATE_DISMISS / DUPLICATE_UNDISMISS (NOTICE, DATA, filed under `changes.module`), an
    ignored value only as `valueHash` (sha256, 12 hex characters), never the phone or email.
  - **Backfill hints.** `finder-rules` returns `phoneBackfillPending`: live rows of the module with a phone value not
    starting with `+` (`TOP 1000`); the page then points at `npm run phones:normalize -- --apply`. For organizations
    it also returns `nameKeyBackfillPending`: live rows with a name or trade name but no stored key (`TOP 1000`); the
    page then points at `npm run orgs:namekeys -- --apply`. Each rule carries its `targets`, so the page can describe it.
  - **Merged rows** (PR 2 sets them; PR 1 guards them): `Lead` / `Contact` / `Organization.mergedIntoId` (+
    `mergedAt`, `mergedBy`), always with `isDeleted = 1`. Candidate lookups with scope `all` add `mergedIntoId: null`
    for those three modules only (`baseWhere`; referrals and products have no such column); the
    scan and the import batch read live rows, so they never see one. `restore()` of the three modules reads
    `mergedIntoId` and refuses a merged row with 409 `RECORD_MERGED_USE_UNDO` (`shared/mergedRecords.ts`), so Admin ›
    Audit Log Restore and the future recycle bin can't bring a merged record back beside its survivor.
  - **Organization name keys** (`organizationNameKey.ts`): `toOrganizationData` writes `nameKey` =
    `companyNameKey(organizationName)` and `tradeNameKey` = `companyNameKey(tradeName)` (null when blank) on every
    create, update, import and lead conversion (`createOrganizationRecord` builds through it);
    `organizationNameKey.test.ts` statically checks that every `organization.create` / `createMany` / `update` /
    `updateMany` / `upsert` that can change a name builds its data there, and that only the helper and the backfill
    write the keys. **Backfill:** `npm run orgs:namekeys` (`scripts/backfillOrgNameKeys.ts` over
    `organizations/orgNameKeyBackfill.ts`, modelled on the phone backfill): `--dry-run` by default, `--apply` writes,
    500 rows per read by id (deleted rows too), each row only while it still holds the names and `updatedAt` read,
    keeping its `updatedAt`; one audit entry per run (`MassAction` / `MASS_ACTION`, source JOB, route
    `job:orgs-namekeys`). Run it once after deploying DAT-02 PR 1 and **again whenever `canonicalizeOrgName`
    (`utils/organizationName.ts`) changes**: stored keys go stale, and "Same company name" groups miss until it runs.
  - `matchKeysFor(rule, record)` gives a record's keys (used for value marks).
- **Phone backfill** (`npm run phones:normalize`, `scripts/normalizePhones.ts` over `duplicates/phoneBackfill.ts`; an
  operator CLI, never a start-up job). Rewrites `Lead.mobile` / `otherPhone`, `Contact.mobile` / `officePhone` /
  `phone3`-`phone5` and `Referral.mobile` values that `normalizePhone` reads as a valid E.164 number in another form
  (`9811234567` → `+919811234567`); unparseable values are listed and never touched. `--dry-run` (the default) counts
  and lists; `--apply` writes, 500 rows per read (by id), each row only while it still holds the phone values and the
  `updatedAt` read (any save in between wins; the row is counted as changed meanwhile and the next run picks it up),
  keeping its `updatedAt`. A row whose update fails (lock or request timeout, deadlock) is counted as failed and the
  run goes on. Each `--apply` run writes one audit entry per table (`MassAction` / `MASS_ACTION`, source JOB, route
  `job:phones-normalize`, by `system`: rows checked / rewritten / changed meanwhile / failed, `values` actually written
  and `valuesPlanned`, up to 50 changed ids), also when a run stops partway (outcome `failed` with the error and what
  was rewritten until then; the CLI prints the run id); no per-record entries. Running it again changes nothing.
- **Older check endpoint** (shape kept, answered by the engine): `GET /api/organizations/check-unique` (verdict from
  the rules, `warning` for a warn match; its `suggestions` list is unchanged and may still name organizations the
  user can't open). The two other older checks, `GET /api/leads/check-duplicates` and `GET
  /api/lookups/tax-id-holders`, which nothing called any more, were removed (CRM-763): forms use
  `POST /api/duplicates/check`.
- **Not on the engine (yet).** Places that match but never create keep their own matching: organization linking by
  exact name in `shared/prefetch.ts`, booking links' contact by email (`bookingLink.public.ts`), email-log matching
  (`emailLog.match.ts`).

### 3.12 Record merge (admin plan DAT-02 PR 2, Jira CRM-260)

Merges two leads, contacts or organizations into one (api-plan §2.10, database-design §4.39). Code:
`modules/record-merge/` (`recordMerge.fields.ts`, `.emails.ts`, `.relations.ts` pure; `adapters/` per module;
`recordMerge.runner.ts` the merge, its job phases, sweeps and resume ticker; `recordMerge.undo.ts`;
`recordMerge.service.ts`, `.routes.ts`, `.store.ts`, `.validator.ts`), `shared/mergedRedirect.ts`,
`jobs/workers/recordMerge.worker.ts`.

- **Who.** Admin › Data › Duplicates only (owner decision): every route needs the Data admin area; a merge also needs the
  module's Edit permission and edit access to **both** records (no admin bypass of row access, as in Mass Update;
  Delete is not needed, since a merge is undoable, D4), and for organizations the Inactive lock
  (`assertOrganizationEditable`) on both. Pair merges only (D1). A converted lead can only be kept; two converted leads
  are refused (`MERGE_NOT_ALLOWED`, D2). Either owner may be kept: the loser's owner is passed as `inherited` to
  `assertAssigneeValid`, like a conversion (Q-owner).
- **Survivor values.** `buildMergedInput` takes the survivor's DTO and the picked keys / groups from the loser (a missing
  pick keeps the survivor's value); addresses and value groups are picked whole; phone slots take numbers either record
  holds (`resolvePhones`, E.164-keyed); never-picked keys (codes, status, rating, follow-up block, conversion links,
  `isPrimaryContact`, the parent link) follow rules. The module's own input schema, custom field checks, Referred By /
  verification / parent resolution and owner check then run as on an edit, and only the **changed columns** are written
  (one `field` manifest row each, old value kept).
- **One transaction** (`runInTransaction`, inside `runWithQuietNotifications`, `runWithDuplicatePolicy({ exclude: loser
  })`, `retryOnceOnUniqueViolation`; in the request's own audit store so its session, IP and `X-Duplicate-Ack` tokens
  apply): locks (both records sorted, then the primary-contact keys; activity locks by the follow-up helpers) → reload,
  `versions` check (`MERGE_STALE`), access, blockers, running check (`RECORD_MERGE_RUNNING`) → `RecordMerge` row → the
  loser soft-deleted and marked **first** (so the survivor may take its name under the filtered unique name index) →
  colliding attendances / logged-email links deleted (the more definite RSVP kept) → the lead follow-up (below) → the
  survivor update with the DAT-01 rules against **third** records (`trigger: 'update'`, the final email list) → emails
  (`planEmailMerge`: collisions deleted with their opt-out flag OR'd onto the survivor's row, the rest moved
  **by id**, never `replaceEmails`, so verification results and ids survive; at most 20, else `TOO_MANY_EMAILS`) → the
  organization parent-cycle fix → every relation (§4.5 of the build spec: contacts, child organizations, opportunities,
  quotations, tickets, contracts, activities by link and by `relatedModule/relatedId`, attendees, conversion links,
  logged-email links, bookings, booking links) as `UPDATE … OUTPUT … INTO RecordMergeMove`, soft-deleted children
  included, the denormalised label / code set in the same statement → moved primary contacts demoted when the survivor
  has one → series templates (`json`) → name-only links (`text`: Partner Company names when both are Customer-Type
  Partners and `renameNameLinks`; live leads' Organization Name; for leads, moved activities' organization label, owner
  decision Q-lead-activity-labels) → name sync of the survivor's own children when its name changed and
  `syncRelatedLabel` (relatedTo / relatedCode, deleted rows too; the merge's only caller) → organization follow-up
  subjects / lead follow-up reconcile → audit `MERGED_INTO` (loser) and `MERGE` (survivor, diff + counts) → `done`.
- **Lead follow-ups.** The open follow-ups are read directly (`openFollowUpWhere`), since the helpers do nothing while
  follow-up activities are off. Loser has one and the survivor has one or is closed: cancelled (switch on) or left on the
  hidden loser and excluded from the repoint (switch off, Q-switch-off). Loser has one, survivor open without one: the
  survivor takes the loser's follow-up block and the activity is relinked (`relinkFollowUpActivity`, no calendar
  churn), or with the switch off moved by the plain repoint.
- **Not done by a merge** (stated limits): moved children get no per-row audit entry and no calendar push (D11, D12);
  rows with no id link that only name the loser (Related fallbacks), files, documents, notifications, config tables,
  and audit / events stay (the merged-away record's recent views are removed, CRM-496); codes held outside the database stop resolving except
  through `getById`.
- **Background job** above `MERGE_INLINE_LIMIT = 1500` estimated rows (relation counts + emails + name links): phase A
  (everything up to the emails and `MERGED_INTO`) in the request → 202; phase B moves each relation `TOP (500)` per
  transaction until none is left (idempotent: moved rows no longer match), heartbeat every 15 s; phase C is the rest
  from the series templates on, then `MERGE` and `done`. Phases B and C run under `runWithAuditOrigin` with the
  stored origin and source `JOB`. Failure → `failed` + `error`; `POST /:id/retry` resumes. While a merge or undo runs,
  another one touching either record gets `RECORD_MERGE_RUNNING` (plus the filtered unique `UX_RecordMerge_active_loser`);
  while one is left `failed` / `undo_failed` (half moved), `RECORD_MERGE_UNFINISHED` until it is retried or undone. Phase
  B (at its start) and phase C (under the record locks) carry on only while the survivor is live and unmerged and the
  loser still merged into it, else the run fails with `MERGE_RETRY_STALE`; a retry re-checks the same under the locks
  before it flips the status, so no row is moved onto, and no MERGE entry written on, a hidden survivor.
  The inline limit was not measured against a real database in PR 2 (no database in the build environment): measure a
  1,500-row organization and adjust.
- **Straggler sweeps.** The database has no RCSI and a writer that read the loser before the merge can link to it after
  commit (`assertReference` accepts an unchanged deleted link). Sweep 1 re-runs every `fk` / `poly` move right after
  commit (end of phase C for a job); sweep 2 runs from the resume ticker once `finishedAt` is ≥ 20 s old (transactions
  time out at 15 s), then sets `sweptAt`. Rows found are logged to the same merge; each sweep's count is logged at info
  level. No nightly sweep (owner decision Q-sweep). A sweep takes the two record locks an undo takes, then re-reads the
  run (`done`) and the loser (still merged into the survivor) under them, so a sweep that waited behind an undo moves
  nothing back to the survivor. The ticker handles each due merge on its own: a sweep that fails is logged and the run
  still gets `sweptAt` (sweep 2 is best effort), so one failing run can't hold back the others.
- **Resume ticker** `startRecordMergeResume()` (API and standalone worker, with or without Redis, every 30 s): job runs
  whose heartbeat is older than 2 minutes are re-dispatched (`crm-record-merge`, or in process without Redis), and due
  second sweeps run.
- **Merged-record redirect.** `getById` of leads, contacts and organizations follows `mergedIntoId` (≤ 5 hops, loops and
  deleted ends give the plain 404) and, when the caller may view the live survivor, throws 404 `RECORD_MERGED` with
  `HttpError.merged` → the error body's `merged` (the status stays 404, so the mass runner's "Already deleted" and every
  other caller are unchanged). Only `getById` follows a merge (Q-codes).
- **Audit and events.** `MERGE` (survivor, `DIFF_ACTIONS`, NOTICE, `_merge` meta) maps to record event `updated`;
  `MERGED_INTO` (loser, NOTICE) to the new `merged`, so a loser never emits `deleted`. The audit entry's actions carry
  `undoMerge` (`entryActions` reads the merge's status). `MERGED_INTO` offers View merge, never Restore.
- **Undo** (`GET` / `POST /record-merge/:id/undo`). Refused with `MERGE_UNDO_STATUS`, `ALREADY_REVERSED`,
  `MERGE_UNDO_ORDER` (last in, first out), `MERGE_UNDO_LOSER_CHANGED`, `MERGE_UNDO_NAME_TAKEN`, `MERGE_UNDO_CONVERTED`,
  `MERGE_UNDO_SURVIVOR_DELETED`, `MERGE_UNDO_INCOMPLETE`. The plan lists the survivor's changed columns (`ready`,
  `conflict`, `already`, `blocked`; name keys, city ids and street lines go back with their source column, the custom
  field bag is one row) and per table the rows still on the survivor (`back`) and moved elsewhere since (`drifted`).
  An undo needs edit access to both records (as a merge) and no other merge or undo running or left failed on either
  (`RECORD_MERGE_RUNNING` / `RECORD_MERGE_UNFINISHED`, checked under the record locks). With Organization Name ticked,
  another live organization holding the survivor's old name refuses it (`MERGE_UNDO_NAME_TAKEN`; the plan marks the field
  `blocked`). A job undo's `undo_move` runs like phase B: each move-back statement in `TOP (500)` chunks and the per-row
  steps (emails, re-inserted rows, flags) in pages of 200 manifest rows, one transaction each under the record locks,
  the running counts saved with each chunk, so a resumed or retried undo carries on from the last chunk. A demoted
  primary contact gets its flag back only while it is still a live contact of the organization it was primary of
  (stored on the move) and that organization has no other primary. A reverted organization name also renames its
  opportunities' open follow-up subjects back.
  Executing (inline up to 1,500 manifest rows, else job phases `undo_move` / `undo_finish`): ticked columns back from
  the manifest → the loser restored (DAT-01 `restore` with warns accepted, blocks refusing) → series / text links, then
  poly, then fk moved back where they still point at the survivor (labels back only where still the merged label) →
  emails by id, else by address, else re-created from the loser snapshot → deleted rows re-inserted where their key is
  free → flags, demotions and the parent fix back where unchanged → a relinked follow-up goes back when the survivor's
  follow-up block went back, then both leads reconcile (a cancelled follow-up comes back as a new activity) → labels →
  `REVERT` on the survivor (always, `revertsId` = MERGE) and `RESTORE` on the loser → `undone`. No time limit (D5);
  records created on the survivor since stay there; edits to moved rows are kept; an undo can't be undone.

## 4. Redis: what it does and what happens without it

Redis is **optional**. Every use is fail-open: when Redis is unreachable the API keeps working against SQL Server.
The shared client (`config/redis.ts`) is created with `enableOfflineQueue: false` and `maxRetriesPerRequest: 1`, so
commands fail immediately instead of hanging, and reconnects in the background (backoff up to 30 s). BullMQ uses
**separate connections** with `maxRetriesPerRequest: null` (a BullMQ requirement).

### 4.1 Key map

| Key pattern | Type | TTL | Written by | Purpose |
| --- | --- | --- | --- | --- |
| `session:{userId}:{jti}` | string (JSON: ip, userAgent, createdAt, lastSeenAt, endsAt, idleMinutes; a "Sign in as" session also impersonatorId, impersonatorUsername, impersonatorJti, SEC-11c) | the longest session (built in `SESSION_TTL_SECONDS`, 8 h), or the idle timeout when sooner, slid forward by requests (SEC-02); a "Sign in as" session at most 1 h and never past the admin's own | login, Sign in as | Revocable sessions; logout deletes the key; a password change deletes every other key of the user, a set-password link deletes all of them; My Profile lists them (`SCAN` + `GET` + `PTTL`) and signs out one or all others; Admin › Sessions lists everyone's (`SCAN session:*`) and signs any out; a sign-in beyond the session limit deletes the oldest; Admin › Users deletes all of a user's keys on deactivation or a role change |
| `ratelimit:admin-send-invite:user:{id}` | counter | 10 min | `POST /api/admin/users/:id/send-invite` | 20 invite / reset-link emails / 10 min / admin |
| `ratelimit:admin-user-import:user:{id}` | counter | 10 min | `POST /api/admin/users/import` with `dryRun: false` (Bulk add, SEC-11b) | 60 adding requests (≤ 10 users each: ≤ 600 users and invite emails) / 10 min / admin; dry runs aren't counted |
| `ratelimit:admin-impersonate:user:{id}` | counter | 10 min | `POST /api/admin/users/:id/impersonate` (Sign in as, SEC-11c) | 10 / 10 min / admin |
| `ratelimit:set-password-link:ip:{ip}` | counter | 15 min | `POST /api/auth/invite/verify`, `/invite/accept` | 30 requests / 15 min / IP (every request counts; in-process counter while Redis can't count) |
| `ratelimit:change-password:user:{id}` | counter | 15 min | `POST /api/auth/change-password` | 10 password changes (right or wrong) / 15 min / user |
| `ratelimit:session-revoke:user:{id}` | counter | 10 min | `DELETE /api/me/sessions[/:id]` | 30 session sign-outs / 10 min / user |
| `ratelimit:forgot-password:ip:{ip}` | counter | 15 min | `POST /api/auth/forgot-password` | 5 requests / 15 min / IP (every request counts; in-process counter while Redis can't count) |
| `ratelimit:login:{ip}` | counter | `LOGIN_RATE_LIMIT_WINDOW_SECONDS` (15 min) | failed logins only | Brute-force protection (default 10 failures / window); reset on success (in-memory per process whenever Redis can't count; never fails open, code review S12) |
| `auth:lockout:unknown:{sha256}` | string (JSON lockout state) | the lockout window or lock, whichever is longer, + 60 s | wrong passwords for a username that doesn't exist (code review S9) | Locks a made-up name like a real account so the answers match (§3.6) |
| `secalert:login-failed:{ip}` | counter (fixed window) | the failed sign-ins rule's window (built-in 10 min) | failed logins (unknown username, locked account, wrong password; SEC-12) | Security alert `failed_sign_ins` raised at once when it reaches the rule's threshold; never reset by a success (§3.6) |
| `secalert:login-names:{ip}` | set (usernames) | the same window, refreshed on each add | failed logins of accounts that exist (SEC-12) | The accounts tried from that IP, for the alert's details (never what was typed for an unknown username) |
| `secalert:sweep` | string (random token) | 55 s | the security alert sweep, `SET NX` each minute (SEC-12) | Only one API / worker process sweeps per minute (§5.8) |
| `hand-over:sweep` | string (random token) | 5 min | giving back work that was handed over, `SET NX` every 10 minutes (CRM-747) | Only one API / worker process does it at a time (§5.12) |
| `syshealth:check` | string (random token) | 55 min | the hourly storage / backup check, `SET NX` each hour (DAT-07 / DAT-08) | Only one API / worker process checks per hour (§3.6a) |
| `jobs:workers` | hash (field per worker process → JSON beat) | none (stale fields dropped after a day) | `startWorkers()` every 30 s (SYS-02) | Which processes run the workers, for Admin › Jobs Monitor (§3.6c) |
| `jobs:workers:down-since` / `jobs:workers:alerted` | string (ISO instant) | 30 days | the workers watch, `SET NX` each minute while no worker beats (SYS-02) | Start of the outage, and the one bell alert per outage (§3.6c) |
| `ratelimit:pdf:{module}:user:{id}` | counter | 60 s | `GET /:id/pdf` | 30 PDF renders / min / user |
| `ratelimit:pdf-preview:user:{id}` | counter | 60 s | `POST /api/pdf-templates/preview` | 20 previews / min / user |
| `ratelimit:pulse-beat:{id}` / `-read` / `-print` / `-export` / `-goals` / `-remind` / `-locationCheck` / `-place` / `-ping` | counter | 60 s / 60 s / 60 s / 10 min / 10 min / 10 min / 60 s / 60 s / 10 min | `/api/pulse/*` (CRM-711, CRM-728, CRM-731, §8.65) | 120 beats / min, 120 screens read / min, 30 prints / min, 10 exports / 10 min, 60 saves of goals / 10 min, 60 reminders / 10 min, 120 location checks / min, 30 places / min, 60 pings / 10 min, each per user (in-memory per process whenever Redis can't count; never fails open) |
| `pulse:view:[viewer id, signed in by, screen, …]` | string `1` | 30 min, longer at each reading | `noteView` (CRM-711, §8.65) | An open visit to a Pulse screen: only its first reading is written to the audit log (in-memory per process while Redis is down) |
| `ratelimit:activity-busy:user:{id}` | counter | 60 s | `GET /api/activities/busy` | 60 busy-time checks / min / user (in-memory per process whenever Redis can't count; never fails open) |
| `ratelimit:activity-busy-calls:user:{id}` | counter | 60 s | `GET /api/activities/busy` (P2-6) | 120 Google / Microsoft free/busy calls / min / user, whatever the number of requests; past it the calendar part is `unavailable` (in-memory per process whenever Redis can't count; never fails open) |
| `ratelimit:booking-view:ip:{ip}` | counter | 60 s | `GET /api/public/booking/:slug` | 60 page views / min / IP (in-memory per process whenever Redis can't count; never fails open) |
| `ratelimit:booking-slots-ip:ip:{ip}` / `ratelimit:booking-slots-link:link:{linkId}` | counter | 60 s | `GET /api/public/booking/:slug/slots` | 60 / min / IP (every request) and 3000 / min / link (only a live link with a valid query) (same fallback) |
| `ratelimit:booking-book-ip:ip:{ip}` / `ratelimit:booking-book-link:link:{linkId}` | counter | 1 h | `POST /api/public/booking/:slug/book` | 10 / hour / IP (every request) and 30 / hour / link (only valid, unused slot tokens) (same fallback) |
| `ratelimit:activity-busy-calls:booking:{linkId}` / `…:booking-book:{linkId}` | counter | 60 s | booking page slots / book | 120 provider calls / min shared by all visitors of one link's slot pages; a separate 120 for its bookings' re-reads |
| `ratelimit:integration-test:user:{id}` | counter | 60 s | `POST /api/admin/integrations/providers/:provider/test` | 6 connection tests / min / admin (in-memory per process whenever Redis can't count) |
| `cache:gen:{area}` | string (random generation token) | none | `getOrSet` / `getOrSetGuarded` of a key in a versioned area (`SET NX` when missing); `invalidateAreas` / `invalidateEntityCaches` (`MSET`) | Current generation of a versioned cache area: `search`, `dashboard`, `lookups:{entity}`, `lookups:form-configs`, `counts:{entity}` (code review N2 / N3, §4.2) |
| `cache:counts:{module}:{sha256}` | JSON number, guarded ¹ | 60 s | list engine (`listEngine.query`, the generated list pages of the cached modules) | Total of a list query. The hash covers the COUNT statement and its values, so it differs for every filter, search and access scope. Turning pages, re-sorting and coming back to a list reuse it. Dropped by every write to that module (`invalidateEntityCaches(entity)`, the `counts:{entity}` area); modules outside the cached set (documents) count every time (code review N3) |
| `cache:lookups:users:{all\|active}` | JSON, guarded ¹ | 5 min | lookups | User picker list; dropped by a company email change (`invalidateUserCaches`, Admin › Integrations › People), by every Admin › Users write (`invalidateUserCaches`) and by My Profile name / photo changes (`invalidateUserLookupCaches`) |
| `cache:lookups:organizations:{limit}` / `contacts:{limit}` / `products:{limit}` | JSON, guarded ¹ | 5 min | lookups (no search term only) | Lookup dialogs' default lists |
| `cache:lookups:nature-of-calls` | JSON | 1 h | lookups (plain read) | Seeded master list; TTL only |
| `cache:lookups:form-configs:{all\|active}` | JSON, guarded ¹ | 1 h | `formConfig.service` | Whole form/dropdown configuration |
| `cache:lookups:company-settings` | JSON (the `CompanySettings` row, or `null` = not set), guarded ¹ | 1 h | `companySettings.service` (opportunity / quotation saves, Admin › Company Details) | Company State for the GST split of line items; dropped after a save commits |
| `cache:lookups:companies` | JSON (every `Company` row), guarded ¹ | 1 h | `company.service` (Admin › Company Details, quotation PDFs, the quotation form's Company field) | Principal and branch companies (CRM-195); dropped after a company write commits, together with the form configuration (the Issuing Company options). The quotation form's Company field offers the active companies read afresh each time the form opens (`useIssuingCompanyOptions`, CRM-381), in the Issuing Company dropdown's order, so a new branch shows at once for every user |
| `cache:lookups:company-formats` | JSON (the `CompanyFormatSettings` row, or `null` = not customized), guarded ¹ | 1 h | `companyFormats.service` (API, PDF render, BullMQ workers) | Company display formats; dropped after a save or reset commits. Read through Redis rather than memoised in process, so a worker in another process sees a change on its next job |
| `cache:lookups:settings:{key}` | JSON (the `ModuleSetting (company, key)` row with its version, or `null` = default), guarded ¹ | 1 h | `settings.service` (API and workers) | One company setting of the settings registry (§3.8); dropped after a save or reset commits |
| `cache:address-master:cities:{state}:{limit}` | JSON, guarded ¹ | 24 h | lookups | A state's biggest cities; dropped by city admin writes |
| `cache:search:{category\|all}:{page}:{limit\|s}:{t\|-}:{i\|-}:d{minDigits}:{sha256}` | JSON, guarded ¹ (180 s placeholder) | 30 s | global search | Search results; everyone sees the same results, so one entry per query (hashed, so user text never reaches a key or SCAN pattern). `s`: each module's own number of suggestions. Saving Admin › Global Search drops the whole area |
| `cache:calendar:busy:{username}:{fromMs}:{toMs}` | JSON (`[[startMs, endMs, kind], …]`) | 60 s | `GET /api/activities/busy` (P2-6) | One person's company-calendar busy blocks for a window (times only; `fromMs` / `toMs` on the 15-minute grid); only successful reads are kept; TTL only. Read with one `MGET`, written with one `MULTI` |
| `cache:lookups:activities:busy:{sha256(people)[:24]}:{fromMs}:{toMs}` | JSON, guarded ¹ | 30 s | `GET /api/activities/busy` (P2-6) | The CRM part (people's Planned activity blocks) for a people set and window (on the 15-minute grid); dropped by every activity write (`invalidateEntityCaches('activities')`, the `lookups:activities` area) |
| `cache:booking-link:{slug}` | JSON (`{ row, ownerName }` or `null` = 404), guarded ¹ | 60 s | public booking page | A live link with its owner's name, or a miss; dropped by every link write and (pattern) by a booking-settings save |
| `cache:booking-holidays:{from}:{to}` | JSON (days) | 10 min | public booking page | Company holidays in the asked days; TTL only (a holiday added meanwhile is caught by the booking's own re-check within 10 min) |
| `cache:email-domain:{domain}` | JSON string (`mx`, `a_only`, `null_mx`, `not_found`) | 24 h | email checks (plain read) | DNS answer for a domain; TTL only (an `unknown` answer is dropped at once) |
| `cache:notifications:unread:{username}` | number (briefly a `pending:<uuid>` placeholder while it is read) | 24 h (a safety net: it is dropped long before) | `GET /api/notifications/unread-count`; the list reads SQL and re-caches it | The bell's unread count (username lowercased), so a minute's polling from every open tab doesn't wake SQL Server; dropped by every write to that user's notifications, by the 00:20 nightly job and on every Redis reconnect (§4.2) |
| `pdf:{MODULE}:{sha256}` | binary (PDF) | `PDF_CACHE_TTL_SECONDS` (600 s) | PDF render | Rendered PDFs; key (`pdfCacheKey`) covers template id + version, record id + `updatedAt`, custom-field definitions + company formats |
| `bull:crm-import:*` | BullMQ internals | 1 day (completed) / 7 days (failed) | import queue | Import jobs, progress, results |
| `bull:crm-audit:*` | BullMQ internals | 1 h (completed) / 7 days (failed) | audit queue | Async audit events |
| `bull:crm-lead-rating:*` | BullMQ internals (job scheduler + runs) | 7 days (completed) / 30 days (failed) | lead rating worker | Nightly Rating ageing |
| `bull:crm-audit-export:*` | BullMQ internals | 1 day (completed) / 7 days (failed) | audit export queue | Audit log exports over 5,000 entries |
| `bull:crm-audit-ledger:*` | BullMQ internals (job scheduler + runs) | removed when done | audit ledger worker | Nightly ledger digest; "Verify integrity" (job id `ledger-verify`: present = running) |
| `bull:crm-reminders:*` | BullMQ internals (2 job schedulers, delayed jobs, runs) | 1 day / 1000 jobs (completed) / 7 days (failed) | activity saves, reminders worker | Delayed job per activity reminder (job id `reminder-<activityId>-<remindAtMs>`), schedulers `reminder-sweep`, `reminder-nightly` (§5.1) |
| `bull:crm-mail:*` | BullMQ internals (job scheduler + runs) | 7 days / 100 jobs (completed) / 30 days (failed) | mail worker | Scheduler `morning-summary`, catch-up jobs `morning-catchup-<day>` (§5.2) |
| `bull:crm-calendar-sync:*` | BullMQ internals (2 job schedulers, delayed jobs, runs) | 1 h / 2000 jobs (completed) / 7 days (failed) | activity saves, enrolment, calendar sync worker | Jobs `push-<linkId>-<dirtyAtMs>` (sweep: `…-s<minute>`), `enrolled-<connectionId>-<enrolledAtMs>-r<readyAtMs>` (one per time a row reaches `ok`), `check-<connectionId>-<minute>`, `pull-<connectionId>-<10 s bucket>` (P2-5; Sync now / page / admin pulls `…-<bucket>-<ms>` when the bucket's job already started or finished, as of 2026-11-27; webhook pulls `pull-<connectionId>-w<10 s bucket>`, or `…-w<bucket>-<ms>` when the bucket's job already ran; the D26 follow-up `pull-<connectionId>-n<stamp ms>`), `watch-<connectionId>-<op>-<minute>` (P2-7), `conference-<linkId>-<request>-<attempt>` (P3-1), `rsvp-<activityId>-<username>-<respondedAtMs>` (P2-8); schedulers `calendar-poll`, `calendar-nightly` (§5.4; as of 2026-11-27, P2-3b / P2-5 / P2-7 / P3-1 / P2-8) |
| `bull:crm-import-undo:*` | BullMQ internals (one job per undo) | 1 day / 200 jobs (completed) / 7 days (failed) | `POST /api/admin/imports/:id/undo`, import undo worker | Job id `<importId>-undo-<ms>` (a resumed undo: `<importId>-undo-resume-<window>`, one per 2-minute stale window); the frozen items, cursor and counts live on the `ImportRun` (§5.11) |
| `bull:crm-mass-action:*` | BullMQ internals (one job per run) | 1 day / 200 jobs (completed) / 7 days (failed) | `POST /api/admin/mass-actions`, mass update worker | Job id = the run id (a resumed run: `<runId>-resume-<window>`, one per 2-minute stale window); the run's ids, progress and outcome live in the `MassAction` table (§5.7) |
| `bull:crm-events:*` | BullMQ internals (2 job schedulers, runs) | 1 h / 200 jobs (completed) / 7 days (failed) | record events worker | Schedulers `record-events-drain` (every 10 s) and `record-events-purge` (nightly); the events themselves live in SQL Server (§5.6) |
| `bull:crm-scheduled-reports:*` | BullMQ internals (1 job scheduler, runs) | 1 day / 200 jobs (completed) / 7 days (failed) | scheduled reports worker | Scheduler `scheduled-reports-sweep` (every 15 min); the schedules and their next send times live in `ReportSchedule` (§8.38) |
| `calsync:notified:{connectionId}` | string (ms time of the last verified ping) | 600 s | calendar webhooks (P2-7) | D26: a `pull` job that finishes `done` after a ping arrived while it ran queues one follow-up pull (`pull-<connectionId>-n<stamp ms>`, so a follow-up of a follow-up gets its own id). Without Redis no stamp: the in-process pull runs once more instead (as of 2026-11-26) |
| `ratelimit:calendar-webhooks:ip:{ip}` | counter | 60 s | `/api/webhooks/*` (P2-7) | 600 notifications / min / IP (in-memory per process whenever Redis can't count; never fails open) |
| `calendar:worker:heartbeat` | string (ISO time) | 120 s | calendar sync worker, every 60 s and on each Redis `ready` | Admin › Integrations shows whether a calendar worker is running (`worker` in `GET /api/admin/integrations`) |
| `ratelimit:email-log-run:user:{id}` | counter | 60 s | `POST /api/admin/email-logging/people/:username/run` (Calendar Phase 4) | 6 "Log now" runs / min / admin (in-memory per process whenever Redis can't count; never fails open) |

¹ Read with `cacheService.getOrSetGuarded`, so the key briefly holds a `pending:<uuid>` placeholder while it is read
(§4.2). `cache:dashboard:widget:<username>:<role>:<sha1>` holds one user's dashboard widget result (RPT-01, §8.33) for 120 s
and `cache:dashboard:screen:<screen>:<username>:<role>:<sha1>` what a built-in tab or a dashlet of it counted for them, for 60 s
(Today, Support) or 120 s; `cache:dashboard:attention:…` is their Needs attention panel (60 s). Every `invalidateEntityCaches`, a saved goal and a
decided approval drop them all. Keys of a versioned area (search, dashboards, entity lookups, form
configs) are stored as `cache:{area}@{generation}…` (§4.2); the table shows their logical names.

### 4.2 Cache invalidation

Caches are read-through. After a write **commits**, the service calls
`cacheService.invalidateEntityCaches(entity)`, which drops that entity's lookups (`cache:lookups:{entity}…`, its
busy times included), its list totals (`cache:counts:{entity}…`, N3), every global search result and every dashboard widget with **one `MSET`** (code review N2).

**Versioned cache areas.** Search, dashboards, each cached entity's lookups and the form configs are *areas*
(`cacheAreaOf` in `services/cache.service.ts`). Each area has a generation token in `cache:gen:{area}` (no TTL), and
its keys are stored under that generation: the logical key `cache:search:all:1:…` lives at
`cache:search@{gen}:all:1:…`, `cache:lookups:users:active` at `cache:lookups:users@{gen}:active`. Callers still pass
the logical key (`CACHE_KEYS…`) to `getOrSet` / `getOrSetGuarded`, which read the generation first (one extra `GET`).
Invalidating an area (`cacheService.invalidateAreas`) writes a fresh token, so its old values are never read again
and expire on their own TTL (30 s for search, 2 min for dashboards, 5 min for entity lookups, 1 h for form configs).
This is the "namespace versioning" pattern of memcached and Rails cache keys: O(1) whatever Redis holds, where the
`SCAN` + `UNLINK` it replaced walked every Redis key three times on every record save. Tokens are random, not
counters, so a token lost from Redis (the start-up `cache:*` flush, an eviction) is replaced by one no earlier value
was stored under, and old values can never come back. A token that can't be read means the source, uncached.
Form-config writes drop the `lookups:form-configs` area (`invalidateFormConfigCaches`), user writes `lookups:users`,
document series saves `search`. Keys outside the areas are still dropped by name (`invalidate`) or, for rare admin
writes, by pattern (`invalidatePattern`, `SCAN` + `UNLINK`, never `KEYS`): city admin writes `cache:address-master:cities:*`. Two form-config writes rewrite
records too, so they also call `invalidateEntityCaches` for the modules they touched: renaming a dropdown option (its
stored value follows, e.g. every organization's Customer Type or product's Product Category; only the modules whose records
held the old value) and renaming a custom field's key. The one-off `npm run align:backend-names -- --apply` drops the
same keys; the shared Redis client connects lazily, so the script connects it first (waiting up to 5 s) and, when
Redis can't be reached, tells the operator to restart the API. PDF cache entries never need invalidation: any change
to the template, the record or the company formats changes the key. A company formats save or reset drops
`cache:lookups:company-formats` after its transaction commits.

Every key a CRM write invalidates is read with **`cacheService.getOrSetGuarded`** (lookups of users,
organizations, contacts, products, cities, form configs, global search, unread counts). A
plain read-through can cache a value it read just before a write *after* that write's invalidation, and serve it until
the TTL (an hour for form configs, a day for cities). The guarded read closes that gap: on a miss it first writes a
`pending:<uuid>` placeholder (`SET NX`), reads the source, then swaps the placeholder for the value only if the
placeholder is still there (Lua compare-and-set). An invalidation in between deletes the placeholder (`SCAN MATCH`
matches key names whatever they hold), so the swap does nothing and the next read goes to the source. A placeholder
written after the scan started belongs to a read that began after the commit, so missing it is harmless. In a
versioned area the read's key belongs to the generation it started in: a write in between starts a new generation,
so the value the read caches sits under a key nothing reads any more. A reader
that finds another's placeholder reads the source and does not cache (it is never handed the placeholder). A read
that outlives its placeholder is not cached either: the swap finds no placeholder or another reader's. Placeholders
live 90 s (a cold connect is up to 30 s, the driver's request timeout 15 s, a busy SQL Server can take up to a
minute to answer); search's live 180 s, because a search runs a document series query and then up to 27
queries on the `DB_POOL_SIZE` pool. A placeholder left behind by a crash only keeps that key uncached, never stale,
until it expires. Cost: one more round trip on a miss; a hit is the same single `GET` (plus the generation's `GET` in a versioned area). Values are JSON (`null` and
empty lists are cached; `undefined` is not). Redis down or a failed Redis call: the source, uncached, no error.
Keys only their TTL expires stay on the plain `cacheService.getOrSet`: nature of calls and countries/states
(no CRM write changes them; the seed drops `cache:*`), and DNS answers. Users moved to the guarded read in P2-1,
when the company email editor became a CRM write path for them (My Profile name / photo edits are another). A key is read one way only: a plain read of a
guarded key would overwrite its placeholder.

Invalidations made while a process cannot reach Redis are lost, so a value cached before an outage can outlive a write
made during it until its TTL: every `cache:*` key is dropped only on the first `ready` after start-up (unread counts
on every reconnect, below).

A user's `cache:notifications:unread:{username}` is deleted whenever notifications are written for
them (producer, also when a later insert chunk fails) and whenever they mark one or all read (even when nothing changed, so a user can always clear a wrong
badge); every `cache:notifications:unread:*` is deleted by the 00:20 nightly job and on every `ready` of the shared
Redis client in each API and worker process (`dropUnreadCountsOnRedisReady`), because an invalidation made while
Redis was unreachable is lost. The count is read with `cacheService.getOrSetGuarded` (above), so a count read just
before a new notification and its invalidation is never cached. The list (`GET /api/notifications`, when the bell
opens) always counts in SQL and re-caches that the same way.

### 4.3 Degraded mode (Redis down)

| Feature | Behaviour |
| --- | --- |
| Caching | Every read goes to SQL Server |
| Sessions | New logins issue untracked tokens (no session limit or idle timeout for them; they end at the longest session); existing tokens are trusted until they expire while the account is still active (checked in SQL, 30 s cache, code review S11); logout, a password change, My Profile's Sign out and Admin › Sessions can't revoke; the My Profile and Admin › Sessions lists are empty |
| Rate limiting | Disabled (requests allowed), except failed sign-ins (code review S12), the integration connection test, busy times (`GET /api/activities/busy`, P2-6) and the public booking page (Phase 4), which count in memory per process instead. Unknown usernames don't lock (§3.6) |
| Public booking page (Phase 4) | Link lookups, holidays and busy times read SQL on every request; rate limits count in process (never open); the booking itself is unchanged (SQL application lock) |
| Busy times (P2-6) | The CRM part reads SQL on every request; the company-calendar part is memoised in process (60 s, at most 1,000 entries) instead of Redis; the provider call budget counts in process |
| Audit events (logins, PDF generated, import summaries) | Written directly to SQL instead of queued |
| Imports | ≤ 500 rows run synchronously inside the request; larger imports return `503 IMPORT_QUEUE_UNAVAILABLE` |
| Import status polling | `503` |
| Audit log export / Verify integrity | Run in the API process instead (the export after its response; one check at a time per process); the nightly digest doesn't run |
| Activity reminders, contract renewals, morning email | Delayed reminder jobs can't be queued and the schedulers don't fire. Each worker process runs one-minute in-process ticks instead: while `isQueueAvailable()` is false the reminders worker runs the reminder sweep (missed reminders + renewals), so **the database is queried every minute while Redis is down**, and the mail worker makes up a missed morning summary (between its time and noon). Duplicates across processes are harmless (claims and unique dedupe keys). The check is made on every tick, not once at start-up |
| Redis comes back | On every `ready` of the shared client (start-up and each reconnect) the reminders worker upserts its two schedulers, re-arms every pending reminder (`armPendingReminders`, batches of 500, same job ids) and runs one sweep; the mail worker upserts `morning-summary` and makes up a missed morning summary; every API and worker process drops all cached unread counts |
| Email logging (Calendar Phase 4) | `email-log` jobs can't be queued: the calendar worker's fallback tick (inside `CALENDAR_SYNC_HOURS`) runs **one** due mailbox in-process per minute, and an admin's "Log now" runs inline (bounded: ≤ 200 messages, ≤ 20 provider pages). Cursors live in SQL, so nothing is lost; the "Log now" limit falls back to an in-memory counter |
| Calendar push (P2-3b) and pull (P2-5) | Push and pull jobs can't be queued. A Sync now / page pull runs the pull in the API process, awaited (still under the lease and the `job:calendar-sync` origin); the fallback tick also pulls up to 5 people not pulled (or tried in-process) for a poll interval, longest-waiting first, so a few people whose pulls keep failing can't take every slot. A committed activity save pushes its dirty links in-process after the response; the calendar worker's one-minute fallback tick, **only inside `CALENDAR_SYNC_HOURS`** (default 07:00–22:00), runs due connection checks, one lost first-sync backfill (P2-3c) and pushes up to 20 due dirty links in-process. Links stay dirty in SQL (the outbox), so nothing is lost: on Redis `ready` the worker upserts its schedulers and runs one outbox sweep. The `enrolled` job is not queued; the fallback tick and the next sweep push those links instead |
| Calendar webhooks (P2-7) | A verified ping runs its pull in the API process (one at a time per person; a ping during it runs it once more, at most 3 rounds); `watch` jobs (lifecycle renew / re-create) run in process; the rate limit counts in process (never open). The poll still slows down only for people with a healthy channel |
| Storage / backup check (DAT-07 / DAT-08) | No `syshealth:check` lock: every API and worker process runs the hourly check; the snapshot upsert is idempotent and the warnings' quiet-period check and unique dedupe key keep one warning; its audit entry is written directly |
| Security alerts (SEC-12) | The failed sign-ins counter can't count, so that rule is detected by the sweep (audited wrong-password and locked-account failures only, within a minute) instead of at once; every process sweeps each minute (no `secalert:sweep` lock): the cooldown check skips a subject already alerted and the alerts' unique dedupe key absorbs two processes raising at the same moment; the alert's audit entry is written directly |
| Notification bell | Unread count read from SQL on every poll (no cache); assignment / invitation notifications are still written after activity saves. Counts cached before the outage are dropped when Redis comes back |
| `/api/health` | Reports `redis: "unavailable"` |

## 5. Background jobs (BullMQ)

```mermaid
flowchart LR
    API["API request"] -->|tryEnqueue, 3 s timeout| Q[("Redis queue")]
    API -->|Redis down / timeout| SYNC["Process inline"]
    Q --> W["Worker"]
    W --> SQL[("SQL Server")]
```

| Queue | Producer | Worker concurrency | Attempts | Job retention | Notes |
| --- | --- | --- | --- | --- | --- |
| `crm-import` | `POST /api/import/:entity` (job id = import id) | 1 | **1** (a retry would duplicate rows already created) | done 1 day / 500 jobs; failed 7 days | Reports `{ processed, total, created, failed, skipped, updated, unchanged, percent }` after each chunk (throttled to 250 ms); checks `import:cancel:<id>` between chunks, at most once a second; result `{ total, processed, created, failed[], skipped[], warnedCreated, updated, unchanged, cancelled }`. The import's `ImportRun` row (DAT-04) outlives the job: history, status fallback, interrupted sweep (§5.10) |
| `crm-audit` | `auditService.enqueue` (login, login failed, logout, access denied, PDF generated, import summary); each job carries the request's audit origin | 5 | 5, exponential backoff from 1 s | done 1 h / 1000 jobs; failed 7 days | Data-change audits do **not** go through the queue (see below) |
| `crm-audit-export` | `POST /api/admin/audit-logs/exports` over 5,000 entries (job id = export id) | 1 | 1 | done 1 day / 200 jobs; failed 7 days | Streams the matching entries newest first, 1,000 per query, to a CSV or a streaming Excel writer (`utils/xlsxWriter.ts`: constant memory; peak heap ~120 MB on a 169 k-entry export; every cell carries its reference so strict readers such as exceljs open it) under `AUDIT_EXPORT_DIR`; writes the `EXPORT` entry with the requesting admin's origin; files deleted after 24 h by the nightly ledger job |
| `crm-audit-ledger` | Job scheduler `audit-ledger-digest`, cron `15 0 * * *` by default (night start + 10, §3.6d) in `BUSINESS_TIMEZONE`; `POST /api/admin/audit-logs/integrity/verify` (job id `ledger-verify`) | 1 | 1 | removed when done | Nightly: saves a ledger digest outside the database (`AUDIT_DIGEST_DIR` + `AuditDigest`) and tidies old exports. Verify: `sys.sp_verify_database_ledger` against every digest file on a separate SQL connection with a long timeout (`AUDIT_VERIFY_TIMEOUT_MS`, default 30 min; ~100 s per million entries) and writes a `LEDGER_VERIFY` entry |
| `crm-lead-rating` | Job scheduler `lead-rating-ageing`, cron `5 0 * * *` by default (night start, §3.6d) in `BUSINESS_TIMEZONE` (upserted when the worker starts and on a save) | 1 | 1 (the next night catches up) | done 7 days / 30 jobs; failed 30 days | `ageLeadRatings`: re-rates leads ageing under a "Days since response" rule, writing only changed rows (history by `system`). The worker also runs it once at start-up, so a night missed while nothing ran (or Redis was down) is made up; runs are idempotent ([lead-rating-rules.md](lead-rating-rules.md)) |
| `crm-reminders` | Activity saves (`remind`, delayed to `remindAt`); job schedulers `reminder-sweep` (`*/15 7-21 * * *` by default) and `reminder-nightly` (`20 0 * * *` by default; both from the job schedules, §3.6d), in `BUSINESS_TIMEZONE`, upserted on every Redis `ready` and on a save | 1 | 3, exponential backoff from 30 s (every job is idempotent) | done 1 day / 1000 jobs; failed 7 days | In-app notifications (activity reminders, assignments, invitations, contract renewals); see §5.1 |
| `crm-calendar-sync` (P2-3b) | Activity saves (`push`, 2 s delay, job id `push-<linkId>-<dirtyAtMs>`), the outbox sweep (`push-<linkId>-<dirtyAtMs>-s<minute>`), a connection row reaching `ok`, first time or after an error (`enrolled-<connectionId>-<enrolledAtMs>-r<readyAtMs>`), enrolment and the poll (`check-<connectionId>-<minute>`), the poll fan-out / Sync now / page / admin / nightly re-baseline / webhook pulls (`pull-<connectionId>-<10 s bucket>`, 1 attempt; P2-5; a webhook's pull waits 2 s, its D26 follow-up is `…-n`), webhook channel work (`watch-<connectionId>-<ensure\|renew\|recreate\|stop>-<minute>`, 3 attempts; P2-7), a pending Meet link (`conference`, 5 s delay, job id `conference-<linkId>-<request>-<attempt>`, up to 5 tries; P3-1), a colleague's CRM reply to a meeting (`rsvp-<activityId>-<username>-<respondedAtMs>`, P2-8, as of 2026-11-27; moved back without an attempt while the lease is taken or the provider rate-limits), email logging (`email-log`, job id `email-log-<sha256(username) 12 hex>-<poll bucket>-<lastRunAt ms, base 36>` from the poll tick, BullMQ `priority: 10` so pushes and pulls (no priority) go first, 2 attempts, so a run that stopped at its limit or a retry is queued again at the next tick while two ticks of one bucket queue it once; or `…-m<minute>` for an admin's "Log now", 1 attempt; Calendar Phase 4, §5.5); schedulers `calendar-poll` (`*/5 7-21 * * *` by default, from the job schedules' calendar sync hours, §3.6d) and `calendar-nightly` (`25 0 * * *` by default), `BUSINESS_TIMEZONE`, upserted on every Redis `ready` | 4 (limiter: 10 jobs / s) | 5, exponential backoff from 30 s (pushes are idempotent: requested ids, compare-and-set on the outbox); a push that finds the connection's lease taken or the provider rate-limiting is moved back without spending an attempt | done 1 h / 2000 jobs; failed 7 days | CRM → Google / Outlook push; see §5.4 |
| `crm-mail` | Job scheduler `morning-summary` (the job schedules' time and days, §3.6d, default `0 9 * * 1-6`, `BUSINESS_TIMEZONE`), upserted on every Redis `ready` and on a save (removed while switched off); a missed run as a one-off `morning` job (`morning-catchup-<day>`) | 1 | 3, exponential backoff from 30 s (sends are deduplicated in `EmailLog`, so a retry re-sends only what failed) | done 7 days / 100 jobs; failed 30 days | The morning summary email (§5.2). Its own queue so a slow or unreachable SMTP server (20 s timeouts per send, retries) never delays a reminder; later mail jobs (quotation emails) belong here too |
| `crm-events` (admin plan F-03) | Job schedulers `record-events-drain` (every 10 s) and `record-events-purge` (`30 3 * * *`, `BUSINESS_TIMEZONE`), upserted when the worker starts; the outbox rows are written by every audited CRM record change (§5.6) | 1 | 1 (the outbox row carries the retries) | done 1 h / 200 jobs; failed 7 days | `drain`: up to 20 batches of 100 events; `purge`: done events after 30 days, failed after 90. See §5.6 |
| `crm-mass-action` (DAT-03) | `POST /api/admin/mass-actions` (job id = run id); the resume sweep of the API and the standalone worker (at start-up and every 30 s) and the next start re-queue stale runs (`<runId>-resume-<window>`) | 1 | **1** (the `MassAction` row is the progress; a stalled run is resumed from it, not retried) | done 1 day / 200 jobs; failed 7 days | One run of Admin › Data › Mass Update: every frozen record through its module's service, 25 records (or 5 s) per chunk, progress + heartbeat + cancel check per chunk, heartbeat also every 15 s. Without Redis the run goes on in the API process. See §5.7 |
| `crm-import-undo` (DAT-04 PR D) | `POST /api/admin/imports/:id/undo` (job id `<importId>-undo-<ms>`); the import run sweep of the API and the standalone worker (every 60 s) re-queues stale undos (`<importId>-undo-resume-<window>`) | **1** (one undo at a time) | **1** (the `ImportRun` holds the frozen items and the cursor; a stalled undo is resumed from it) | done 1 day / 200 jobs; failed 7 days | "Undo this import": every frozen item re-checked and done through its module's service, 25 items per chunk, cancel and admin check per chunk, progress + heartbeat after every item, heartbeat also every 15 s. Without Redis the undo goes on in the API process. See §5.11 |
| `crm-scheduled-reports` (RPT-04) | Job scheduler `scheduled-reports-sweep`, cron `*/15 * * * *` in `BUSINESS_TIMEZONE`, upserted when the worker starts | 1 | 1 (the next sweep picks up what is due) | done 1 day / 200 jobs; failed 7 days | Emails the scheduled reports and dashboards whose `nextRunAt` has come, at most 20 a sweep, each claimed by a conditional update of `nextRunAt` (so several workers never send one twice). Without Redis nothing is sent; when it is back each missed schedule is sent once. See §8.38 |
| `crm-record-merge` (DAT-02) | `POST /api/record-merge` above 1,500 related rows and `POST /api/record-merge/:id/undo` above 1,500 manifest rows (job id `<mergeId>-<ms>`); `POST /:id/retry` and the resume ticker (`<mergeId>-resume-<window>`) | 2 (merges of different records run side by side) | **1** (the `RecordMerge` row holds the phase; a stalled run is resumed from it) | done 1 day / 200 jobs; failed 7 days | Phases `move` / `finish` (merge), `undo_move` / `undo_finish` (undo); without Redis the run goes on in the API process. See §3.12, §5.9 |

**Spreadsheet libraries:** exceljs is the only .xlsx library, in both apps (the SheetJS `xlsx` package was removed: frontend PR 188, backend CRM-248). The backend reads .xlsx only in dev tooling, through `utils/xlsxReader.ts` (`readSheets`: the seed's `CRM_Address_Master.xlsx` and `npm run build:city-master`), and writes the audit export with its own streaming `xlsxWriter.ts`.

**Import flow:** the frontend wizard parses the CSV/XLSX in the browser (papaparse / exceljs; .csv and .xlsx, old .xls files must be re-saved as .xlsx), maps columns, validates
rows client-side, then posts up to 5,000 mapped rows. The worker validates each row with the same Zod schema and
form-config rules as the API, prefetches active usernames and organization names in bulk, and creates each row
through the same `create<Entity>Record` function the API uses (so codes, links and audit rows are identical).
**Chunks (CRM-170, as of 2026-11-30):** rows are written in chunks of up to 25 rows in one READ COMMITTED transaction
(a chunk starts no new row after 1.5 s), each row behind its own `SAVE TRANSACTION`, so a refused row rolls back
alone. `services/importScope.ts` (AsyncLocalStorage, active only inside `processImport`) saves round trips without
changing the record helpers' signatures: `importMemo` reads settings and masters rows only read (Document Series
configuration, company state, city lookups, Nature Of Call, calendar connections, the Manufacturer dropdown) once per
import; Document Series numbers come from one counter `MERGE` per chunk and are counted on in memory (a row rolled
back to its savepoint gives its number back, so numbers stay gap-free; existing codes are checked 50 at a time); the
chunk's audit entries are inserted with one label lookup and one insert before commit, each keeping the time of its
change. A chunk holds its counter row and the rows' app locks until it commits (≤ about 1.5 s plus one row), so a UI
create in the same module can wait that long. A chunk whose transaction fails as a whole (deadlock, a SQL error that
dooms it) is rewritten one row per transaction as before, and a row that failed inside a chunk for a reason other
than its data (unique-index race, lock timeout or deadlock) is rewritten on its own after the chunk commits. Creates
skip work that is provably empty for a brand-new record (`isNew`: old emails / line items / document, the open
follow-up activity) and reuse what the import row already read in the same transaction (the linked opportunity /
organization / contact / catalog products of a quotation, contract or activity; the just-created lead / opportunity
as its follow-up's related record; active users from the per-import prefetch, stored in their saved spelling).
Cancel is checked at most once a second. Measured on 55 rows (local SQL Server, round trips per row before → after):
organizations 20 → 10, contacts 19 → 10, products 17 → 7, leads 29 → 12, opportunities 31 → 12, tickets 14 → 5,
quotations 39 → 19, contracts 14 → 6, referrals 15 → 9, activities 15 → 7. Every trip
costs the network latency to SQL Server, so the API / worker should run close to the database.
**Bulk save (CRM-179, as of 2026-11-30):** organizations, contacts and products write a whole chunk at once
(`imports/bulkSave.ts`, `<module>/<module>.import.ts`) instead of one create per row. Behind one `SAVE TRANSACTION
import_bulk`, the chunk takes its counter row first (as every create does), then every row's app locks in one call,
then the duplicate rules' reads (below) and one set-based read (`OPENJSON` of the rows, values compared by SQL Server
with `COLLATE DATABASE_DEFAULT`) that gives each row what its create path would look up (the Member Of parent, a
product's Manufacturer option) plus the earlier rows of the chunk with equal values. Rows are then checked in memory
in file order with the create path's own checks and messages, against that read and the rows kept before them; a
refused row gives its number back (`markChunkCounters` / `restoreChunkCounters`), so numbers stay gap-free. Kept rows
are inserted with `createMany` (ids made in the app; each row its own increasing `createdAt`, so lists keep file
order), with their emails (`insertEmailsOfNewRecords`), new Manufacturer options, primary-contact demotions, then read
back once so the audit snapshot is the stored record; audit entries keep one time per row (`setChunkRowTime`). Anything
the bulk save can't do (a database error, a code longer than allowed) rolls back to its savepoint, clears the import
memo and writes the chunk row by row as above; a lock timeout or deadlock sends the chunk's first row to be written
alone with retries. Import only: the UI and lead conversion keep their create paths. **Duplicate rules (DAT-01,
§3.11, as of 2026-12-04 PR B):** the writers no longer check duplicates themselves: `findDuplicatesBatch` applies the
rules in force (the same locks, 409s, skips and acknowledged matches as each row's create path, against stored
records and the chunk's earlier rows), with one read per rule target per chunk; the company-name rule reads each
organization row's name on its own (2 to 3 small reads per row). Only an enabled similar-name rule turns the bulk save
off for that entity (`bulkSaveAllowed`, and per chunk in `findDuplicatesBatch`). Round trips per chunk of up to 25
rows: about 12 for organizations and contacts, 10 for products (10 rows through a proxy adding 70 ms per round trip:
organizations 145 → 33 trips, contacts 146 → 32, products 111 → 39). A comparison import of tricky files (duplicates
in the file and in the database, trade names, names written differently, GST Number / PAN, parents in the same file,
primary contacts, manufacturers, invalid rows, two chunks) stores the same rows, numbers, messages and audit entries
both ways. Quotations, contracts, referrals and activities (as of 2026-11-28) read their rows in
`imports/builders/<entity>.ts`: each row is resolved to the record the form would send (linked opportunity /
organization / contact found by number or exact name, the form's pre-filled defaults for blank cells; a quotation row
carries one line item or copies the opportunity's) and saved through `createQuotationRecord`, `createContractRecord`,
`createReferralRecord` or the activity create path (`insertActivityRow`); see the API plan's `/import/:entity`. **Import runs (DAT-04 PR A, as of 2026-12-05):** every import has one `ImportRun` row (database-design §4.40,
`imports/importRun.store.ts`), id = the import id = the audit `requestId` of all its entries, so what an import wrote
is read back from the audit log (kept forever) instead of a manifest. `importService.start` inserts it (`queued`,
the upload's audit origin, the wizard's `mapping` snapshot and the sha256 `headersKey` of its `headers`) before the job
is queued or the rows run inline; a worker that picks up a job queued before the table existed makes it from the job
data (`ensureRun`). `processImport` marks it `running`, writes the live counts and a heartbeat at most every 2 s (and
at the last row), then the outcome: `completed` or `cancelled` with the counts and the first 500 failed / skipped rows
(`detailsJson`; duplicate matches and reasons there name no record, since other admins read them without an access
check). The worker's catch, and the inline path's try / catch, mark it `failed` with the error; a run write
that fails is logged and never stops the import. A file over 500 rows whose enqueue timed out is answered 503 and its
run failed; a job that landed late is removed when it can be, and one a worker took anyway reopens its run (`start`
also matches a `failed` run with no `startedAt`), so its history matches what it imported. Cancel of a queued job sets it `cancelled`. Every write after the
insert is a conditional `updateMany` by id, so a late or missing row is harmless. `GET /api/import/jobs/:importId`
answers from the run when the BullMQ job is gone (an inline import, a job past its 1-day retention, Redis down), for
the importer or a Data admin (never a user import), in BullMQ's state names, so the tracker and a reload keep working.
Its `failed` / `skipped` lists hold the run's first 500 rows (`result.listTruncated` when cut); the tracker takes the
totals from the top-level `failedCount` / `skippedCount` and the results panel and errors file say how many more
rows are counted but not listed. The interrupted sweep
(§5.10) settles runs nobody finishes. Admin › Users › Bulk add (SEC-11b) adds each batch's counts to an `ImportRun`
of entity `users` (completed after every batch), listed read-only. Admin › Data › Import history
(`GET /api/admin/imports`, Data area; user imports also need the Users area) lists them (§8.18).
**Update imports (DAT-04 PR B, as of 2026-12-05):** with `match` (api-plan §2.6) `importRows` takes the rows 25 at a
time, matches them just before writing (`imports/importMatch.ts`: one query per key kind, ≤ 1,000 keys, mobiles ≤ 300
with their stored forms, so parameters stay under SQL Server's 2,100; file-wide maps refuse a second row with the same
key or record), and walks them in file order: rows to add join the chunked create path, each update first flushes the
rows to add before it and then runs on its own through the module's service (`imports/updateRow.ts`, outside any chunk
transaction, so the service writes its own UPDATE audit entry under the import's request id), with
`runWithQuietNotifications` and the duplicate policy `{ updateMode: 'changedOnly', onWarn: 'refuse' }`. Cancel is
checked between update rows too. Caches are cleared when rows were created or updated. **Preview (PR C):** before an
update import starts, the wizard posts the same rows to `/api/import/:entity/preview` (`imports/import.preview.ts`):
`resolveMatches` with the same file-wide rules, `buildUpdatePatch` per row, and for the first 200 update rows one
`getById` each (8 at a time) to list the changes and spot rows that change nothing. Nothing is written or locked, the
duplicate rules are not run, and the changes are indicative (the import still counts "unchanged" from the saved
record). If the preview fails the wizard falls back to its own checks and confirms before starting.
The browser polls `GET /api/import/jobs/:importId` every second until the job ends. Polling lives in an app-wide
tracker (`frontend-crm/src/services/importTracker.ts`), not in the wizard, so closing the wizard mid-import moves it
to a background card (`BackgroundImports`, kept across reloads in sessionStorage; its cards and window, `BackgroundImportsPanel`, load only while a background import exists) and the module's lists still refresh
(`notifyCrmUpdate`) when it finishes. Every finished import raises a snackbar, and the module's list
(`CommonMasterView` with `importEntity`) switches to its largest page size on the first page so the new rows are in view.
List page size: every `CommonMasterView` list shows the smallest rows-per-page option that fits all its
(filtered) records (50 products → 50 per page), capped at the largest option offered (100; every list offers 10, 25,
50 and 100 from the shared `DEFAULT_PAGE_SIZE_OPTIONS`), and re-picks it as the count changes (`useAutoPageSize`). A size
the user picks in the selector is saved per list in localStorage (`crm_rows_per_page_<tableId>`) and is never
overridden; the post-import jump is not saved as a choice. A list asks for its rows once (CRM-756): its
rows-per-page state comes from `useListPageSize(tableId)`, which opens at the user's saved size, or at the largest
option while the size is automatic. The largest page holds exactly the rows any automatic size shows (all of them,
or the first page of the largest size), so only the size shown in the selector follows the count. Before, a list
opened at 10 or 25 rows and asked again for 100 once the count was known.
A page's rows are drawn in two steps (CRM-756, `DataTable`): the rows that replace the loading skeleton or the empty
state appear as a first screenful (`FIRST_ROWS`, 25) and the rest right after in a deferred render
(`useDeferredValue`), which a click, a key or a scroll can interrupt. Rows on screen are never taken away: once a
list shows rows, every later page is drawn whole.
Body rows are light (CRM-767, `DataTable`). A page of 100 rows is about 1,300 cells, so what one cell costs is paid
1,300 times:
- **Plain elements, one stylesheet.** Body rows and cells are plain `tr` / `td` / `a` / `div` elements with `crm-dt-*`
  class names, styled by the one set of rules on the table (`RowsTable`, a `styled(Table)`). Only what differs per
  column is an inline style (a frozen cell's `left`, the actions column's width, a column's own `width`). As MUI
  `TableRow` / `TableCell` / `Box` components with an `sx` each, a cell ran the styling engine three times and cost
  13 React nodes. The header (one row) and the loading skeleton keep the MUI components. Rules for what a cell draws
  are written `:where(&) .crm-dt-content …`, so they stay as weak as one class name and a cell's own styles still
  win; the look is the one MUI drew, checked style by style and pixel by pixel when this was changed.
- **A row is drawn again only when it changed.** `BodyRow` is a `React.memo` component that gets its record, its
  selected / active flags, its links (`href`, `editHref`…, worked out by the table, so a row compares the answers
  and not the list's functions) and `rowShared`: one object with everything all rows share (the columns with their
  class names, the checkbox and actions cells, the company formats), built with `useMemo` so it stays the same
  object until one of its parts changes. Ticking a row or opening one in the drawer draws that row, not the page.
  - A list's handlers (`onRowClick`, `onToggleSelectRow`, `onEdit`…) reach the rows through `rowEvents`, functions
    that never change and call the handler the list passed on its latest draw. A list may therefore pass new
    functions on every draw (four lists do) without drawing its rows again.
  - What a list must keep **stable** is its `columns` array (`useMemo`, as every `use<Module>Columns` hook does) and
    a custom `renderActions`.
  - A column's `render` draws **only from its row and from what its `columns` array was built with**. A `render` that
    reads something else that changes (a value kept outside React, the clock) must read it in a component of its
    own with a hook (`NextFollowUpCell` and `useBusinessNow`), or the cell keeps its old text until the row changes.
- Measured on lists of 100 rows (second visit, code and data loaded): script time to open Leads 0.50 s to 0.20 s
  (Contacts 0.40 s to 0.14 s), and 2.2 s to 0.85 s on a CPU four times slower; ticking a row 80 ms to 18 ms; the
  list's share of the tab's memory 36 MB to 20 MB (Contacts 27 MB to 15 MB); React nodes per row 371 to 253.
A table wider than its box is dragged sideways with the mouse (`useTableScroll`): with the left button from any
empty area, with the middle (scroll-wheel) button from anywhere, once the pointer has moved 5 px; the click that ends
a drag is swallowed. A press that doesn't move stays a click, so a middle-click on a row or on a link opens the
record in a new tab as in any browser (CRM-771; before, every middle press was a drag, and on a wide list a
middle-click opened nothing).
The background card has an expand button that reopens the import in the full-size window (live progress or results),
which can be minimized back to the card. Rows that weren't imported download as an .xlsx (exceljs, loaded on click):
exactly the uploaded file's columns plus a red-filled `Errors` column (a CSV can't carry colors); re-uploading that
file drops a trailing `Errors` column so the fixed rows import again.

**Audit write paths** (`services/audit.service.ts`):

1. `record` / `recordMany` — inside the caller's transaction. Used for every data change, so a record and its audit
   entry can never disagree.
2. `enqueue` — fire-and-forget through `crm-audit` for events that have no transaction of their own; falls back to a
   direct write when Redis is down. Never throws. The job carries the time it was queued (`at`), written as the
   entry's `createdAt`, so a backlog the worker writes late keeps the real event times (SEC-12: the security alert
   sweep counts by `createdAt`); jobs without `at` keep the insert time.

**Audit context** (`services/auditContext.ts`): the first middleware gives each request an id (`X-Request-Id`
response header, pino `req.id`) and opens an AsyncLocalStorage context. When an entry is written, `auditService`
fills in the actor id / role and session (from `req.user` / `req.auth`), source (`UI` when the web app sent
`X-CRM-Client: web`, else `API`), route pattern, screen (`X-CRM-Page`), IP and browser, so the individual audit calls
pass nothing extra. `enqueue` snapshots this origin into the job, because the worker runs outside the request.
Imports run under source `IMPORT` with the import id as request id (every imported row + the summary share it, plus
the upload request's IP / browser); the nightly Lead Rating ageing runs under source `JOB`, route
`job:lead-rating-ageing`, one request id per run. `services/auditCatalog.ts` sets category / module / severity /
changed fields and redacts sensitive keys; `services/auditLabels.ts` stores the record's number and name at the time
(one lookup per entity type per write, falling back to the entry's own snapshot).

### 5.1 Reminders and notifications (`crm-reminders`)

Module `backend-crm/src/modules/notifications`, worker `src/jobs/workers/reminders.worker.ts` (Calendar Phase 1, PR3).
Notifications are personal rows in `Notification` ([database design §4.26](database-design.md#426-notification-and-emaillog)),
one per event and recipient, made unique by `dedupeKey`, never audited.

| Kind | When | Recipients | `dedupeKey` |
| --- | --- | --- | --- |
| `activity_reminder` | `remindAt` reached (delayed job, or the sweep) | owner + colleagues invited and not `declined`; active users only, each once | `activity_reminder:<activityId>:<remindAtMs>:<username>` |
| `activity_assigned` | a committed create / update gives the activity to someone other than the person saving | the new owner | `activity_assigned:<activityId>:<updatedAtMs>:<username>` |
| `activity_invited` | a committed create / update adds a colleague (not the person saving or the owner) to a **Planned** activity that isn't a Note | that colleague | `activity_invited:<activityId>:<updatedAtMs>:<username>` |
| `contract_renewal` | the sweep finds `renewalReminderDate` (wall clock, worked out when a contract is created or its End Date changes, as the admin's Renewal Rules days before the End Date at 11:00, default 15, CRM-463) in the last 7 days, contract not Expired | the Contract Manager (`assignedTo`), if active | `contract_renewal:<contractId>:<renewalWallClock>:<username>` |
| `calendar_sync_issue` (P2-2b; replaces P2-2's `calendar_reconnect`) | a provider fails app-level while syncing (delegation, key, secret, tenant …); or, from the nightly job, at least one person's calendar went to `error` that day (one digest) | active admin-role users | `calendar_sync_issue:<provider>:<code>:<business date>:<admin>` / `calendar_sync_issue:users:<business date>:<admin>` |
| `calendar_sync_error` (P2-3b) | the calendar refused an activity's push (a 400, a requested id taken, retries ran out, 412 three times) | the activity's owner | `calendar_sync_error:<activityId>:<business date>:<owner>` |
| `calendar_invites_held` (P2-3b, D41) | a colleague added guests to an activity whose invitations are sent: they are held until the owner sends them | the activity's owner | `calendar_invites_held:<activityId>:<business date>:<owner>` |
| `integration_secret_expiring` (P2-3b) | `calendar-nightly` finds a provider's client secret ending within 30 days | active admin-role users | `integration_secret_expiring:<provider>:<expiresOn>:<ISO week>:<admin>` |
| `booking_created` (Calendar Phase 4) | a visitor books a time on a public booking page | the booking link's owner | `booking_created:<bookingId>` |
| `records_transferred` (SEC-11) | a leaver record transfer run ends (or an interrupted one is cancelled; §5.7) | each new owner who received at least one record | `records_transferred:<runId>:<username lower-cased>` |
| `security_alert` (SEC-12) | a security alert rule fires (§3.6); entityModule `audit-log`, entityId the alert id: opens `/admin/audit-log?tab=alerts&alert=<id>` | every active, non-group user whose role holds the Monitoring admin area | `security_alert:<alertId>:<username lower-cased>` |
| `system_health` (DAT-07 / DAT-08) | the hourly check raises a storage (70% / 85% of the Express cap) or backup (last full backup too old) warning (§3.6a); entityModule `system-health`, entityId `storage` \| `backups`: opens `/admin/system-health?tab=<tab>` | every active, non-group user whose role holds the Monitoring admin area | `system_health:<warningId>:<username lower-cased>` |
| `workflow_alert` (AUT-01) | a workflow rule's "Notify people" action ran on a record (§8.37); entityModule the record's module, entityId the record: opens `/<module>/<id>` | the people the rule names: the record's owner, the owner's manager, picked users, members of picked roles (active, non-group) | `workflow:<ruleId>:<recordId>:<run>:<action>:<username lower-cased>` |
| `approval_request` / `approval_decision` (AUT-03) | a record waits for the person's approval (also each reminder and the escalation); the requester's request was approved, rejected or recalled by someone else (§8.43); a request opens `/approvals?request=<id>` (entityModule `approvals`), a decision the record's drawer, `/<module>?record=<id>` (entityModule the record's, CRM-681) | the people asked on the step; the requester | `approval:<requestId>:s<step>[:r<time> \| :esc]:<username lower-cased>`; `approval:<requestId>:<status>` |
| `workers_down` (SYS-02) | no background worker has beaten for 3 minutes while Redis is up (§3.6c), once per outage; entityModule `jobs`, no entityId: opens `/admin/jobs` | every active, non-group user whose role holds the Monitoring admin area | `workers_down:<outage start ISO>:<username lower-cased>` |
| `pulse_reminder` (CRM-688) | somebody presses Remind on a Pulse screen (§8.65): about the person's work in general (entityModule `dashboard`, no entityId: opens `/dashboard?id=today`) or one open or neglected record of theirs (entityModule its module, entityId the record); or on an organization's 360 tab (§8.67), about a record with something pending there. At most one of each in 2 hours, by whomever | the person reminded | `pulse_reminder:<username lower-cased>:<entityModule>:<entityId>:<ISO minute>` |
| `work_handed_over` (CRM-747) | somebody's work is handed over while they are away, or goes back (§5.12, §8.69); entityModule `my-360`, no entityId: opens `/my-360`. One for each person, however many things it is about | the deputy, when they get it and when it goes back before the day they were told; the owner, when somebody else handed it over and when it is back | `hand-over:<first hand-over id>:<username>` / `hand-over-back:<first hand-over id>:<username>` |
| `new_sign_in` (CRM-712) | somebody signs in to a person's account from a browser it wasn't used with before (§3.6); entityModule `profile`, no entityId: opens `/profile?tab=security`. Also emailed | the owner of the account | `new_sign_in:<device id>` |
| `dev_project_update` (CRM-310) | a committed development project step (`announceDevProject`, devProject.notify.ts): created; question / answer in the Discussion; Customization Requirement Checklist changed; developer changed; version sent; test result; On Hold / Resume / Cancel; Close / Reopen (CRM-311). entityModule `development-projects`: opens `/development-projects/<id>` | created → creator and developer; question → creator; answer → who asked; requirements → developer; developer changed → new and old developer; version sent → creator; test result, hold / resume / cancel / close / reopen → developer; never the person who did it (except on create) | `dev_project:<projectId>:<event>:<comment / version id or time>:<username lower-cased>` |
| `dev_project_reminder` (CRM-310) | the reminder sweep on a business day (`sweepDevProjectReminders`, built-in workflow rules `devProject.testingReminder` / `devProject.overdueReminder`): a version Waiting for its test ≥ 2 working days (the rule's setting), or a running project past its Expected Close Date | creator (testing); creator and developer (overdue) | `dev_project_testing:<versionId>:<username>` / `dev_project_overdue:<projectId>:<business date>:<username>` |

- **After an activity save** (create, update, delete, bulk delete, restore, RSVP, and system writes, P2-3a),
  `runActivityPostCommit(rows, actor, { notify })` (`activity.service.ts`) runs once the transaction has committed: per
  row it schedules the reminder job and, unless `notify` is false, writes assignment / invitation notifications on the
  root client (for a deleted row both steps do nothing). Each step has its own `try/catch` + `logger.warn`, like cache invalidation, so a failure never blocks
  or rolls back the save. Assignment and invitation keys use the save's `updatedAt`, so a B → C → B reassignment
  notifies B twice, as it should.
- **Producer** (`notification.producer.ts`, `notify(rows)`): reads which `dedupeKey`s already exist (500 per query),
  inserts the missing ones with `createMany` in chunks of 150 rows (SQL Server's 2,100-parameter limit; there is no
  `skipDuplicates` on SQL Server), treats a P2002 race as "already sent", and drops the recipients' unread-count cache.
  The chunks are not one transaction, so when one fails the earlier ones stay and a retry skips their keys: on any
  failure every recipient of the rows it tried has their count dropped before the error is thrown.
- **Who gets a row** (COM-02, §8.35): every row, on every path (`notify` and `insertMissingNotifications`, so
  reminders, assignments, invitations and renewals alike), first goes through `bellRows` (`notification.preferences.ts`):
  "Also notify" copies (the recipient's manager, chosen roles) are added from the admin's `notifications.center`
  setting, then the rows of types a recipient turned the bell off for in My Profile › Notifications are dropped (only
  for types whose "People may turn it off" is on). One batched read of `UserPreference.notificationsJson` (500 usernames
  per query, compared lower-cased); a type nobody may change costs no query. Quiet mode (`runWithQuietNotifications`,
  a mass update) never mutes `security_alert`: its producer doesn't check it, and the sweep runs outside the run anyway.
  Inside the reminder claim the read uses the transaction, and a reminder whose recipients all muted it is still
  claimed (`delivered`, nothing inserted), so it is not retried. Out of office never stops bell rows. After the rows
  are written (after the commit), `deliverChannels` sends the email and browser-push copies (§8.35).
- **Delayed job per reminder** (`scheduleActivityReminder`): when `remindAt` is set and `reminderSentAt` is null,
  `tryEnqueue(remindersQueue, 'remind', { activityId }, { delay: remindAt − now, jobId: 'reminder-<activityId>-<remindAtMs>' })`.
  A reschedule enqueues a new id; the old job then finds `remindAt` changed and does nothing.
- **Delivery** (`deliverActivityReminder`): reads the activity with its attendees and returns unless it is live,
  Planned, unsent and due. In **one transaction** it claims the row with
  `updateMany({ id, reminderSentAt: null, remindAt, updatedAt } → { reminderSentAt: now, updatedAt: <unchanged> })`
  (writing `updatedAt` back stops Prisma's `@updatedAt` from marking the activity modified; matching on it lets a
  concurrent user edit win, and the reminder is retried up to 3 times, then left to the sweep) and inserts the
  missing notifications. If anything throws, nothing is claimed and nothing is inserted. **Stale policy:** a reminder
  more than 6 h late for an activity that has already ended is claimed without notifying, so catching up after
  downtime doesn't spam.
- **Sweep** (`reminder-sweep`, every 15 minutes 07:00–21:45): due unsent reminders (index
  `[reminderSentAt, remindAt]`, 200 per batch, at most 10 batches), then contract renewals (at most 1000 per sweep;
  the Contract table is only read, and a changed `renewalReminderDate` re-arms itself through the key). Renewals are
  therefore delivered within 15 minutes in those hours; a reminder time outside them is delivered at 07:00.
- **Nightly** (`reminder-nightly`, 00:20, after the 00:05 Lead Rating ageing and the 00:15 ledger digest): deletes
  read notifications older than `NOTIFICATION_RETENTION_DAYS` (90) and any older than twice that, and `EmailLog`
  rows older than `EMAIL_LOG_RETENTION_DAYS` (180), 1000 at a time, and drops every cached unread count (open tabs
  re-read it within a minute, while the database is awake for these jobs); then re-arms every pending reminder
  (`armPendingReminders`: live, Planned, unsent, `remindAt` in the future, batches of 500, same job ids, so BullMQ
  ignores those it already holds). This recovers jobs lost to a Redis flush or added while Redis was down. The
  calendar connection steps and the follow-up activity backfill that ran here moved to `calendar-nightly` at 00:25
  (§5.4; as of 2026-11-26, P2-3b). Last, the **recurring activities** step (Calendar Phase 4, as of 2026-11-26;
  `activitySeriesService.runNightly`, `activity.series.ts`): it extends the horizon of live, not-ended series whose
  `materializedThrough` is less than 90 days ahead (index `[isDeleted, endedAt, materializedThrough]`, 50 series per
  run, least recently written first, at most 120 new occurrence rows per series per run, one short transaction per
  series under the series lock; idempotent thanks to `UX_Activity_seriesOccurrence`), then marks occurrences that
  entered the 14-day calendar sync window for the push (200 per run, §5.4). New occurrences copy the series template
  as checked when it was saved: a related record, contact or colleague deleted or deactivated since stays on them, so
  the series keeps going. A series that still fails is logged (error) and its `updatedAt` touched, so it goes to the
  back of the queue and never blocks the others. It logs and never fails the job's other steps. Occurrences are written
  by the system writer (audit actor = the series' last writer, no notifications); reminders arm per occurrence. Then Pulse's daily totals and
  retention, locations included (`runPulseNightly`, §8.65), the retention of opened records and sign-in devices (§3.6), and how every customer
  stands this month (`rememberHealth`, §8.67).
- **Start-up and Redis recovery:** `src/jobs/worker.ts` doesn't wait for Redis, so the worker never decides degraded
  mode once at boot. On every `ready` of the shared Redis client it upserts the schedulers, re-arms pending
  reminders and runs one sweep; without Redis the one-minute fallback tick of §4.3 runs the sweep instead.
- **First deploy:** contracts whose renewal reminder fell in the 7 days before the deploy get one notification at the
  first sweep.
- **Worker needed:** nothing is delivered unless a worker runs, `RUN_WORKERS=true` in the API or `npm run worker`
  (§9). Jobs run under audit origin `JOB` / `job:reminders`.

### 5.2 Morning summary email and the mail layer

At 09:00 Monday–Saturday by default (Admin › Jobs Monitor › Schedules, §3.6d; business timezone) every active user with an email address
(`isActive`, not a group user, not `onLeave`, not out of office today, and who hasn't turned it off in My Profile ›
Notifications) gets one email about their day, built with the calendar feed's
where-builders and access rules (`morningSummary.service.ts` / `.sections.ts` / `.render.ts` / `.links.ts`):

| Section | Rows |
| --- | --- |
| Today's schedule | Planned activities (not Notes) the user owns or attends (not declined) that overlap today, all-day first, then by start; each Meeting / Call / other non-Task row has an **Add to Google Calendar** link; "and N more" opens that day's calendar agenda (`/calendar?view=agenda&date=<day>`) |
| Overdue activities | The user's Planned activities (not Notes) that were over by the start of today: started before it and ended at or before it, or without an end. The exact complement of today's overlap rule, so an activity is never in both (one running past midnight stays in today's schedule); count + the 10 oldest + "and N more" |
| Follow-ups due today | Open leads and opportunities assigned to the user with `nextFollowupDate` today, with the time when set; at most 50 per module listed, the full counts in the headline and "and N more leads / opportunities" links to that day's calendar agenda (`/calendar?view=agenda&date=<day>`, which shows the user's own follow-ups of the day; the lead / opportunity lists can't be filtered to them by URL) |
| Overdue follow-ups | The same with `nextFollowupDate` before today; count + the 10 oldest + "and N more" (to `/leads`, `/opportunities`) |
| Contract renewals | The user's contracts (not Expired) whose renewal reminder is today or whose end date is within 30 days, one row each; at most 50 listed (soonest end first), the full count in the headline and "and N more" to the contracts list on its "Expiring in 30 Days" pill (`/contracts?view=expiring_soon`) |
| This month's goals (CRM-675) | The user's own monthly goals, as the Dashboard page counts them (§8.33, `loadOwnGoals`): the share reached, what was brought in of what, what is left and whether it keeps the month's pace. Last in the email; left out without a goal |

- **Email:** a headline with the counts ("3 meetings today · 5 follow-ups due · 2 overdue"), an "Open the CRM" button
  (`${APP_PUBLIC_URL}/calendar`), rows linking to their record pages (activities `/activities/<id>`), and a footer
  saying why the user gets it and that a Google Calendar copy is a one-time copy (real sync is Phase 2). HTML with
  inline styles, table layout, 600 px wide, light background, brand blue `#2563EB` button (the one place hex colours
  are right: mail clients don't see the CRM theme), every value escaped (`escapeHtml`), plus a plain-text part.
- **Google Calendar link:** Google's public template URL (`calendar.google.com/calendar/render?action=TEMPLATE&text&dates&details&location&ctz`),
  no API or sign-in: timed `YYYYMMDDTHHMMSSZ/…` (an event without an end gets 30 minutes), all-day `YYYYMMDD/YYYYMMDD`
  with the exclusive end; details = related record, remarks (≤ 500 characters) and the CRM link.
- **Who gets none:** users with nothing due (`MORNING_SUMMARY_SKIP_EMPTY=true`, the default; goals alone send nothing), users without
  an email address, users on leave (`onLeave`, filtered in the query), users out of office today (their
  `UserPreference` range covers the business day, both ends included) and users who turned it off
  (`emailMorningSummary = 0`), and everyone while `MORNING_SUMMARY_ENABLED=false` or mail is off (the run then reads no
  table). The recipient query reads each user's preference columns with them (no extra query); the pure
  `morningSummarySkipReason` applies them in the order on leave, out of office, opted out. The admin test send
  ignores them. **Preferences are applied where recipients are chosen, not in `sendMail`** (a guard there would cost a
  query per send): an email kind added later must filter its recipients the same way.
- **Run** (`runMorningSummary`, job `morning` on the `crm-mail` queue, worker `src/jobs/workers/mail.worker.ts`, audit
  origin `JOB` / `job:mail`): the business day is computed once; users are built and sent 3 at a time, each in its
  own `try/catch`; the result is `{ users, sent, skipped, failed, empty, optedOut, outOfOffice }` (`users` = users
considered; each lands in exactly one of the others). A run with failed sends throws, so BullMQ retries
  the job (3 attempts); already-sent users are skipped by their dedupe key. With SMTP unreachable a run takes about
  ⌈users / 3⌉ × 20 s per attempt; that only holds the mail queue, never the reminders. Lists that come back full (50)
  are counted (one `COUNT` each), so a user's query count stays about eleven.
- **Missed run:** BullMQ's scheduler doesn't backfill, and the scheduler upsert on mail worker start / Redis `ready`
  removes an occurrence left overdue while no worker ran (checked against a local Redis). So right after that upsert,
  `missedMorningSummaryDay` checks whether today is a cron day, the time is between the scheduled time and 12:00, and
  no `morning_summary:<today>:*` row is in `EmailLog` yet (pure helper `shouldCatchUpMorningSummary`, unit-tested); if
  so the run is queued as a one-off `morning` job with job id `morning-catchup-<day>` (every process adds it once), so
  it gets the scheduled job's retries, stalled-job recovery and graceful shutdown. A catch-up job still waiting after
  midnight is skipped (it would mail the next day's summary). While Redis is down the fallback tick runs it inline
  instead (`catchUpMorningSummary`): no retries, and a shutdown doesn't wait for it.
- **Preview / test** (`/api/notifications/morning-summary/*`, [API plan §2.5](api-plan.md#25-personal-state)): any
  user can preview their own email for today (works while mail is off; `notSentReason` says when they won't get it:
  on leave, out of office or opted out); admin roles can send it to their own address now
  (`kind = 'morning_summary_test'`, no dedupe, ignoring their own preferences).

**Mail layer** (`src/services/mail.service.ts`, reusable for quotation emails): one lazily created nodemailer
transport from the `SMTP_*` settings (`smtpTransportOptions`), with 20 s connection / greeting / socket timeouts so a
blocked port can't hang the worker, and `name: SMTP_EHLO_NAME` (Google's relay refuses a bare `localhost` greeting).
Never plaintext: `SMTP_SECURE=true` is TLS from the first byte (465); otherwise `requireTLS` makes STARTTLS mandatory on
587, so if the server (or someone in between) leaves STARTTLS out of its EHLO reply the send fails instead of sending
AUTH and the message unencrypted (nodemailer's default would carry on in plaintext; unit-tested against a fake SMTP
server).
`sendMail({ to, toUsername, subject, html, text, kind, dedupeKey })` never throws for a failed or disabled send; it
returns `sent`, `failed` (with the SMTP error), `skipped` (mail off) or `duplicate`. Every send is recorded in
`EmailLog`, claimed first: insert the row as `sending` (unique `dedupeKey`, e.g. `morning_summary:2026-11-26:palak`);
on P2002 the send is someone else's unless that row is `failed` with fewer than 3 attempts, or `skipped` (mail was
off), and then it is taken over by a conditional update on the status and attempts read; then the row becomes `sent`
(with `messageId`) or `failed`. Logs name the kind, the recipient's username and domain and the outcome, never
credentials or message bodies. While `MAIL_ENABLED=false` or `SMTP_HOST` is empty nothing is sent and the
skip is logged once.

### 5.2a Outgoing email: Gmail API, the email queue and templates (Admin › Email, CRM-121)

One mail service sends every email of the CRM (`src/services/mail.service.ts`: `sendMail` sends now, `queueMail`
hands it to the queue; `modules/email/email.templateStore.ts` `sendTemplatedMail(key, { to, vars, … })` renders a
template first). Admin › Email has three tabs, modelled on SuiteCRM's Email admin area:

- **Outbound Email** (`OutboundEmailSetting`, one row): how mail is sent, the sender address, display name, reply-to,
  the daily send limit and the company switch; **Check connection** and **Send test email**. Two ways to send:
  - **Gmail API (recommended)**: `POST gmail/v1/users/me/messages/send` as the sender mailbox, with an access token
    minted from the **Google Workspace service account key already uploaded on Admin › Integrations** (the same
    key calendar sync and email logging use; sealed in `IntegrationProvider`, never shown again). The token is for
    `sub = sender` with the one scope `https://www.googleapis.com/auth/gmail.send` and lives only in process memory
    (the shared token source, `calendar-sync/tokenSource.ts`). Google-side set-up: enable the Gmail API in the service
    account's Cloud project; in Admin console › Security › API controls › Domain-wide delegation add `gmail.send` to
    the entry of the service account's client ID (next to the calendar scopes); the sender must be a real licensed
    mailbox (emails appear in its Sent folder). Check connection mints the token without sending; errors are worded
    for the admin (`gmail.sender.ts`: missing delegation / scope, unknown sender mailbox, bad key, API disabled).
  - **SMTP** (CRM-149): the SMTP server entered on the page (SMTP server, port, security STARTTLS / SSL-TLS,
    username, password), with one-click presets **Gmail / Google Workspace** (`smtp.gmail.com`, 587, STARTTLS) and
    **Outlook / Microsoft 365** (`smtp.office365.com`, 587, STARTTLS) (`SMTP_PRESETS`). While no SMTP server is saved
    on the page, the `SMTP_*` environment settings (§9.3) are used, as before (`smtpSourceOf()`: `page` | `server` |
    none). A page server ignores `MAIL_ENABLED` (the page's own switch governs) and, without a sender address, sends as
    the username when it is an address (Gmail and Microsoft 365 only send as the signed-in mailbox), else `MAIL_FROM` when
    set. There is no built-in sender (CRM-484): with none of these, mail is off with "No sender address is set"
    (`MAIL_OFF_REASONS.noSenderSmtp`) instead of going out from a made-up address.
    The password is sealed with secretBox (AAD `OutboundEmailSetting:1:smtpPass`; storing one needs
    `INTEGRATIONS_ENCRYPTION_KEY`), opened only to build the nodemailer transport, never returned (the DTO says
    `passwordSaved`; an empty field on save keeps it, `null` removes it, emptying the server goes back to the
    environment and drops the page's username and password), never written to the audit log (only
    `smtpPasswordSaved`) and masked out of SMTP error texts (`maskSecret`). The transport is rebuilt whenever the
    settings change (no restart). Check connection and Send test email use the saved settings; a sign-in failure
    (535 / EAUTH) adds a hint: Microsoft 365 needs **Authenticated SMTP** turned on for the mailbox by its admin
    (Microsoft is phasing out basic-auth SMTP on Exchange Online; OAuth / Graph sending is a possible follow-up),
    Gmail needs an app password. No row saved yet = SMTP from the environment, so deploying this changes nothing until
    an admin saves the page (the first save keeps SMTP when it was on). Check connection and Send test email on a
    never-saved page create the row the same way (`firstSaveDefaults()`), so a first check never switches working
    SMTP mail off.
  The Google key is never typed into or returned by the page; the SMTP password is typed in but never returned. Every process keeps a 30 s snapshot of the settings
  (`email.settings.ts`), so `isMailConfigured()` stays synchronous.
- **Templates** (`EmailTemplate`, a row only when an admin changed the wording): `user_invite`, `password_reset`
  (sent by an admin), `password_reset_self` (Forgot password), `security_alert` (SEC-12: to the Monitoring admins when
  a security alert rule fires; merge fields `{{title}}`, `{{ruleLabel}}`, `{{details}}`, `{{time}}`, `{{alertUrl}}`;
  no button: the alert's link is plain text in the body, as it is no credential), `new_sign_in` (CRM-712: to a person whose
  account was signed in to from a new browser; `{{device}}`, `{{time}}`, `{{ip}}`, `{{securityUrl}}`), `system_health` (DAT-07 / DAT-08: to
  the Monitoring admins when a storage or backup warning is raised and `emailAdmins` is on; merge fields `{{title}}`,
  `{{meaning}}`, `{{action}}`, `{{time}}`, `{{pageUrl}}`; no button), and reserved for later
  `account_locked` and `morning_summary` (the morning email keeps its built-in layout for now). A template is plain text in parts
  (subject, heading, message, button label, text below the button, footer) with merge fields such as
  `{{firstName}}`, `{{username}}`, `{{link}}`, `{{expiresAt}}`, `{{sentBy}}` (or `{{firstName | there}}` with a
  fallback for an empty value, the shared merge field grammar of §3.10); unknown merge fields are refused on save.
  Never admin HTML: the parts are merged, escaped and laid out in the CRM email layout (`email.templates.ts`); only
  http(s) links become buttons, and link emails always carry the plain link and a fixed "never forward" line. Preview
  (sandboxed iframe, sample values), Send test to me, Reset to default (deletes the row). Rows are cached 60 s per
  process; a read error falls back to the built-in wording.
- **Email Queue** (`EmailLog`): every email, newest first, filter by status / type / search, with **Retry**.

**Queue and retries.** A send claims its `EmailLog` row by dedupe key (as before). The message is kept sealed in
`EmailLog.bodyEnc` (secretBox, AAD `EmailLog:<dedupeKey>:body`) until it is sent, then cleared. A failed send whose
error may pass (network, 429, 5xx, SMTP 4xx) gets `nextAttemptAt` after 1 min, 5 min, 30 min, 2 h (`MAX_SEND_ATTEMPTS`
5); one that won't (missing scope, refused recipient) waits for an admin. The `crm-mail` worker runs `deliver`
every minute (scheduler `mail-queue`, plus a one-off job when an email is queued; inline every minute while Redis is
down): it marks rows a stopped process left `sending` for 15 min as failed (not resent: they may have gone out), then
sends due `queued` / `failed` rows oldest first, claimed by conditional updates. **Set-password links are never
kept** (`retainBody: false`: the link is a credential); Retry on such a row sends the user a fresh link through
`inviteService.send`. Retry on other rows sends the kept message at once, past the attempt cap.

**Daily send limit** (`dailyLimit`, default 1,500, at most Google's 2,000 per mailbox per day): counted from the
`sent` rows since the start of the business day. Past it, non-essential emails are queued for the start of the next
business day; essential ones (`essential: true`: set-password links, test emails, security notices) still go out.

While mail is off (switched off, no sender, no Google key, no `INTEGRATIONS_ENCRYPTION_KEY`, or SMTP off) nothing is
sent and nothing throws: rows are `skipped` with the reason in `error`. Logs name the kind, the recipient's username /
domain and the outcome, never tokens, links or bodies.

### 5.3 When background jobs wake the database

Today every periodic job is at night or in business hours (apart from the hourly storage check and the half-hourly
support mailbox read, below), so SQL Server stays mostly quiet overnight
(`DB_KEEPALIVE_INTERVAL_MS=0` by default).
The same list is next to `DB_KEEPALIVE_INTERVAL_MS` in `.env.example`.

| When (business timezone) | Job |
| --- | --- |
| 00:05 (night start, §3.6d) | Lead Rating ageing |
| 00:15 (+10) | Audit ledger digest |
| 00:20 | Notification / email log purge + reminder re-arm, then recurring activities: series horizon extension (50 series max) and occurrences entering the 14-day calendar sync window (200 max); one indexed read each when nothing is due (as of 2026-11-26, Calendar Phase 4) |
| 00:25 | Calendar nightly: connection reconcile / checks / digest, follow-up backfill, error-link retries, secrets expiring, leases, Outlook delta re-baseline (P2-5: rows whose window is over 30 days old get a full pull), stale video links failed (P3-1: still `requested` an hour after the last save), auto-complete of past imported meetings (P2-8, as of 2026-11-27: one indexed read, then ≤ 200 system writes per batch, only when there are any), logged-email retention (Calendar Phase 4, §5.5) (`crm-calendar-sync`; only reads when nothing is enrolled) |
| 09:00 Mon–Sat by default (§3.6d) | Morning summary email (only while mail is on; `crm-mail`) |
| 19:00 on working days by default (Pulse › Settings) | Pulse's daily summary to each manager (only while Pulse and mail are on; the `deliver` job of `crm-mail`, §8.65) |
| Every 15 min, 07:00–22:00 by default (§3.6d) | Reminder sweep (contract renewals, missed reminders) |
| Every hour, all day (from 2 min after start-up; DAT-07 / DAT-08, §3.6a) | Storage / backup check: `sys.database_files`, an AuditLog row count (partition stats), one `DbSizeSnapshot` upsert + prune, and two small msdb reads (backups); a warning insert only when one is due. In process, one API / worker process per hour (`syshealth:check`) |
| Every `CALENDAR_POLL_MINUTES` (default 5) inside `CALENDAR_SYNC_HOURS` (default 07:00–22:00) | Calendar poll: outbox sweep + due connection checks + backfill recovery (three small indexed reads, P2-3c) + one `pull` job per synced person (P2-5, as of 2026-11-26). A pull with nothing new costs, per person, one lease claim / release, the `lastPulledAt` write and one provider list call; SQL is read per changed event only. The database is awake then anyway for the reminder sweep and users. Outside the hours nothing polls, so SQL Server stays quiet overnight; changes made in a calendar at night come back with the first poll of the morning |
| Every 2 min inside `CALENDAR_SYNC_HOURS`, every 30 min outside them (SVC-02, §8.47) | Support mailboxes (`helpdesk-mail`): one small read of the teams with Email to ticket on per reading tick (nothing more when there are none); per mailbox a lease claim / release and one provider list call; SQL per new message only |
| Calendar webhooks (P2-7, only with an https `PUBLIC_API_URL`) | **Inside `CALENDAR_SYNC_HOURS`**: per verified notification one indexed channel lookup and one `pull` job (debounced: pings within a 10 s bucket share one pending pull). People with a healthy channel are polled only every `CALENDAR_POLL_MINUTES_WITH_WEBHOOKS` (default 30) instead of every 5 minutes, so webhooks lower the daytime pull count. **Outside the hours** change notifications are answered without any database read (a forged one is refused before it too) and nothing is queued; the first poll of the morning pulls everyone. Only Microsoft lifecycle notifications (a subscription removed / needing reauthorization / missed notifications: rare) are handled at once at night, and only after their `clientState` HMAC verified without a read, so a forged lifecycle post can't wake the database either. Channel creation / renewal rides the poll ticks (≤ 20 people per tick) and the 00:25 nightly run (as of 2026-11-26) |
| Every `EMAIL_LOG_POLL_MINUTES` (default 15) per enrolled mailbox, inside `CALENDAR_SYNC_HOURS`, only while email logging is on | Email logging (Calendar Phase 4, §5.5): rides the existing calendar poll tick (no new scheduler). Per tick one read of the company switch (form-config cache) and, while it is on, one indexed read of the due mailboxes; ≤ 25 `email-log` jobs. A run with no new mail costs a lease claim / release and one provider call; SQL per message only for messages to or from a CRM address. Off = no read at all beyond the cached switch. Retention rides the 00:25 nightly run (≤ 20 batches of 500 deletes) |
| On demand | A person's **Sync now** (≥ 30 s apart), the silent pull when they open the calendar page (≥ 3 min apart), the admin's Sync now on People: one `pull` job each (P2-5) |
| After a colleague replies to a meeting in the CRM (P2-8, as of 2026-11-26) | One `rsvp` job (only when both import switches are on for them and their calendar row is `ok`); the database is awake anyway for the reply itself |
| After each activity save | Its calendar push (a `push` job, 2 s later), only for enrolled owners |
| When a person's calendar row first reaches `ok` | The first-sync backfill (P2-3c): keyset pages of their upcoming activities and the pushes, once per row (not periodic) |
| Every 15 s, only while a My Profile page is open on a row still copying | `GET /api/calendar-connections` (a connection read and a link count) for the backfill progress line; stops when the copy is done, when sync is switched off (`backfill.state = 'off'`) and at most 5 minutes after the page was opened (as of 2026-11-26, P2-3c) |
| At each due reminder | Its delayed job |
| Every minute, **only while Redis is down** | The workers' fallback tick (the calendar worker's only inside `CALENDAR_SYNC_HOURS`; since P2-5 it also pulls up to 5 people not pulled or tried for a poll interval) |

The times above are the defaults; Admin › Jobs Monitor › Schedules changes them (SYS-01, §3.6d). The calendar cadence
is its `calendarSync` hours (same-day window) and poll interval (a value that divides 60: 1, 2, 3, 4, 5, 6, 10, 12, 15,
20, 30 or 60, so ticks are evenly spaced), defaulting to `CALENDAR_SYNC_HOURS` / `CALENDAR_POLL_MINUTES` in
`backend-crm/.env` (P2-5); the `calendar-poll` cron covers whole hours (`*/5 7-21 * * *`) and a
tick outside a window that starts or ends mid-hour does nothing at all (no pull, no outbox sweep, no due checks, so no
database read). A wider window or a
shorter interval keeps the database awake longer.

P2-8 (customer meetings from the calendar, replies both ways; as of 2026-11-26) adds **no new wake-up**: imports and
attendee copies ride the existing pulls (poll, webhook, Sync now), with the import lookups batched per page (≤ 500
keys per query) and only for events that aren't linked yet; a CRM reply's `rsvp` job runs right after the reply,
while the database is awake for it; the auto-complete is a step of the existing 00:25 calendar nightly. Turning import
on (the company switch, or an admin's per-person switch) drops the cursor of each affected synced calendar and queues
one full pull (`rebaseline`, with the pending-only job id rule so a poll job of the same 10 s that already started
can't absorb it), once per person per switch-on, while an admin is using the app anyway; without Redis the
next poll does it inside the sync hours. A pull saves its cursor only over the one it started from, so a cursor dropped
while it ran stays dropped (as of 2026-11-27). Without Redis a reply that meets a busy lease, a rate limit or a transient
failure is tried again in-process up to 5 times (15 s × attempt apart, or the provider's wait), no extra wake-up.
Restoring an activity from the audit log (as of 2026-11-27) re-attaches its detached invitation copies (`synced`, no
etag) and queues one prompt pull of each such calendar (an admin pull, pending-only), only on that admin action. Every
pull first reads such copies back (one indexed query per pull, inside the pull's own wake; at most 50 reads per pull),
so no full pull or cursor drop is needed and a copy cancelled or deleted meanwhile is seen. The CRM never writes the
description of an imported meeting, so an adopted Meet / Teams link queues no extra push.

The navbar bell's unread count is served from Redis, so open browser tabs polling it don't keep the database awake:
the key lives 24 h and is dropped only by a change to the user's notifications (which already used the database), by
the 00:20 job (tabs re-read it at about 00:21, while the database is awake for the nightly jobs) and when Redis comes
back. With Redis down every poll reads SQL. Opening the bell reads the count from SQL (user-initiated, not polled).

Busy times (P2-6, as of 2026-11-26) add **no job and no periodic query**: `GET /api/activities/busy` runs only while
someone has an activity form, the reschedule dialog or the calendar's "Show busy times" open (React Query, 60 s stale
time, no polling interval, no refetch on window focus; the strip waits 400 ms after the day or people stop changing
and skips days more than a year away, so typing a date doesn't send a request per keystroke). Each request reads SQL
at most once per 30 s per people set and window (windows on the 15-minute grid) (the CRM part is cached in Redis and dropped by activity writes, which already woke the
database); company-calendar reads go to Google / Microsoft, not SQL. So an idle office leaves the database asleep.

Booking links (Calendar Phase 4, as of 2026-11-26) add **no job and no periodic query** either. SQL is read only
while someone has a public booking page open or books: the link and its owner come from Redis (`cache:booking-link:*`,
60 s, misses too), the company switch from the form-config cache (1 h), holidays from Redis (10 min) and the owner's CRM
busy blocks from the busy-times cache (30 s per fixed 14-day block, the same keys for every visitor); a link with a bookings-a-day limit also counts that link's
bookings per slots request. The page refetches its times every 10 minutes only while its tab is visible (React Query
stops interval refetches in background tabs), so a forgotten tab doesn't keep the database awake overnight. Bots
guessing slugs hit the rate limit and the negative cache, not SQL.

Recurring activities (Calendar Phase 4, as of 2026-11-26) add **no new wake**: their nightly step rides the 00:20
reminders job, while the database is already awake for it. With nothing due it costs two small indexed reads (series
needing more rows, live calendar connections); when some owner has a usable calendar it adds up to four more (the
provider switch, the owners' users, occurrences entering the window, gone events to re-dirty). The window mark runs in
batches of 200 (one short transaction each) inside the same wake until nothing is left, at most 10 batches (2,000
occurrences) a night; past that it logs a warning and the rest go the next night (as of 2026-11-26, review round 2).
Saving a series writes its first 90 days at once (at most
120 rows), inside the save request. Without Redis there is no nightly job, so horizons stop growing; the 90-day
horizon is the slack, and the next nightly run (or any edit of the series) catches up.

### 5.4 Calendar sync (`crm-calendar-sync`)

As of 2026-11-26 (Calendar Phase 2 P2-3b and P2-3c, admin-managed model). Module `backend-crm/src/modules/calendar-sync`
(`sync.*.ts`), worker `src/jobs/workers/calendarSync.worker.ts`, under audit origin `JOB` / `job:calendar-sync`
(pushes: `job:calendar-sync:<provider>`). Nothing is pushed until an admin turns a provider on and a person has a live
`CalendarConnection` row (`pending`, `ok` or `error`); `CALENDAR_SYNC_ENABLED=false` stops pushes, the `enrolled`
job and the sweep (connection checks and the nightly connection steps still run).

- **Outbox** (`sync.outbox.ts` `markActivityForSync`, called by `activityWriteHook.onWrite` inside every activity
  write's transaction): when a pushable field changed, the owner's organizer link on their live connection is
  inserted or marked dirty (`ActivityExternalLink.dirtyAt`, [database design](database-design.md)). A new link
  invites (`invites = 'send'`) only when the person saving is the owner, else it is a private copy (`withhold`);
  guests a non-owner puts on the activity are held in `heldAttendeesJson` on every link that invites, **by identity**
  (as of 2026-11-26, P2-3c: `user:<username>` / `contact:<contactId>`, a plain lower-cased address only for typed
  emails), so a contact who had no email when held, or whose email changes, stays held; the push resolves the
  identities to today's addresses (`heldEmailsOf`). Holds are kept also while the provider is off or the row is stopped
  (`detached` links record holds without becoming dirty). An owner change by anyone but the new owner turns the new
  owner's earlier link into a new copy: guests not already on its event are held, or it becomes `withhold` when its
  event is gone (D41). A link on another connection (owner changed) is dirtied too, so it is cancelled. Reads and
  writes only through the transaction; no configuration is loaded inside it.
- **Wake-up** (`sync.wake.ts` `runCalendarPostCommit`, from `runActivityPostCommit` after commit): one `push` job per
  dirty link (2 s delay, so quick edits collapse); Redis down → pushed in-process after the response. It is only an
  optimisation: the sweep pushes anything it misses.
- **Push** (`sync.push.ts` `pushLink`): gates (row `stopped` → link `detached`, no call; row in `error`, provider off
  or unhealthy, user inactive → retried in 15 min), a per-connection lease (`CalendarConnection.leaseId` /
  `leaseUntil`, 120 s, compare-and-set; checked before every provider call and extended when less than 110 s is left,
  the longest one call can take; a push that lost it stops without storing anything and is moved back), then
  `planPush` → create (requested id `crm` + 40 hex, idempotent; Google 409 adopts our own earlier copy; a restore
  re-writes the event with its full attendee list, none on a private copy), patch (only changed field groups,
  `If-Match`; a 412 re-reads and three-way merges with `ActivityExternalLink.baseJson`, keeping at most 50 attendee
  rows like the pull, the rest on the event only (as of 2026-11-26); a follow-up activity's time is never taken from the calendar), cancel, or detach. Success clears `dirtyAt` only if it didn't change meanwhile
  (compare-and-set), so an edit during a push pushes again; a row stopped during the call leaves the link `detached`
  (the event id and base are kept for a re-attach, which brings back an event the CRM had deleted as `cancelled`). The event
  deleted in the calendar: a Completed or follow-up activity keeps its row (link `removed_remote`), any other activity
  becomes Cancelled (a system write). Failures: rate limit → `nextAttemptAt` = Retry-After; 400 / id taken → link
  `error` + `calendar_sync_error` to the owner; transient / persistent 401 → thrown, the link put back 10 minutes
  (`nextAttemptAt`, so the sweep doesn't start a second retry chain), BullMQ backs off, after the last attempt
  `markPushExhausted` (link `error`, `retries_exhausted`, next try in min(15 min × attempts, 6 h)). A link whose event
  is gone (`cancelled`, `removed_remote`) keeps that state through any error (only the error code is set), so the next
  try restores the event instead of patching a deleted one. Unique-index errors are never caught inside a transaction
  (D45).
- **`enrolled`** (`runEnrolled`): a row reached `ok`, first time or after an error (`withCalendarAccess`'s ready
  listener; a job id per time, `…-r<readyAtMs>`): when the row is `ok` and `backfillCount` is null the **first-sync
  backfill** runs first (as of 2026-11-26, P2-3c, `sync.backfill.ts`; addendum §8.3, D23): the owner's Planned,
  create-eligible activities that aren't over and start within `backfillDays` get an organizer link each, in keyset
  pages of 200 (short transactions under the activities' record locks, re-reading existing links; a unique-index
  race rolls the page back and runs it once more outside the transaction, D45); activities with guests become private
  copies (`invites = 'withhold'`: no attendees, nobody mailed) until the owner presses **Send invitations**. The first
  run claims a run stamp in `backfilledAt` (compare-and-set on `IS NULL`) before inserting; a run started again (a
  crash, the listener's and the poll's jobs at once) reuses that stamp, and every backfilled link gets
  `createdAt` = the stamp, which is how the drawer says "copied when your calendar was connected". No activity
  row, audit entry or notification is written. `backfillCount` (the row's links carrying the stamp, every run's) is
  written last and marks it done, so a crashed run simply runs again with the same stamp. Then the row's dirty links are pushed, 100 at a time (`ENROLLED_PUSH_BATCH`, the spec's
  CONNECT_PUSH_BATCH), one provider call at a time under the lease, stopping at the first gate or rate limit: a large
  backfill is spread over the next jobs and sweeps instead of a burst. Recovery: the poll tick re-queues `ok` rows
  without a backfill whose last success is over 10 minutes old (50 per tick); while Redis is down the fallback tick
  backfills one row per tick in-process.
- **Drawer actions** (P2-3c, `sync.actions.ts`): `POST /api/activities/:id/calendar-sync/retry` (owner / editors:
  dirty again, attempts reset; Add again for a `removed_remote` copy = a new generation and requested id, so whichever
  push runs it creates a new event; pressed by someone other than the owner on an activity with guests, the new copy
  is private (`withhold`) and the owner gets `calendar_invites_held`, D41) and `/send-invites` (owner only, D41:
  `invites = 'send'`, holds released; refused with 409 while the event is gone; audited `Activity SEND_INVITES`). Both write only the link, in one short transaction under the activity's record lock, then
  wake the push.
- **`calendar-poll`** (every `CALENDAR_POLL_MINUTES`, default 5, inside `CALENDAR_SYNC_HOURS`, default 07:00–22:00;
  P2-5 adds one `pull` job per synced person; the backfill recovery and the fallback tick use the same hours): the outbox sweep (links dirty for over 2 minutes and not
  waiting, oldest first, 200 per tick, as `push` jobs) and due connection checks (`pending` rows, `error` rows past
  their backoff, 200 per tick, as `check` jobs), and the backfill recovery above (P2-3c). Three small indexed reads per tick.
- **`calendar-nightly`** (00:25, after the 00:20 reminders nightly): connection reconcile + due checks + the admins'
  problem digest (from P2-2b), the follow-up activity backfill (from P2-4), one more try for `error` links (and
  `cancelled` / `removed_remote` links whose restore was refused) whose activity hasn't ended, `integration_secret_expiring` to admins, expired leases cleared, and Outlook delta windows re-baselined 30 days after their full sync (P2-5), imported meetings with no related
  record that ended before today and are still Planned completed (P2-8, `completedBy = 'calendar-sync'`, batches of
  200, never pushed, nobody notified). Each step logs and never stops the others.
- **Replies CRM → calendar** (P2-8, as of 2026-11-26; `sync.rsvp.ts`, `providers/googleRsvp.ts`,
  `providers/graphRsvp.ts`): after an invited colleague's `POST /api/activities/:id/response` commits, an `rsvp` job
  (`{ activityId, username }`, id `rsvp-<activityId>-<username>-<respondedAtMs>`; in-process without Redis) runs
  only when both import switches are on for them and their row is `ok`. Under the connection's lease and the audit
  origin `job:calendar-sync:<provider>` with the colleague as actor it uses their attendee link, or finds their copy
  by the activity's iCalUID and links it, then sends the reply: Google reads the copy and PATCHes only `attendees`
  (their own entry's `responseStatus`) with `If-Match` and `sendUpdates=all`; Graph POSTs `accept` /
  `tentativelyAccept` / `decline` with `sendResponse: true` on `/users/{mailbox}` (app-only). The calls are
  read-only for health: a refusal (F3: Google's `calendar.events.owned` scope may not allow writing an invitation
  copy) is recorded on the link (`rsvp_refused`) and marks neither the row nor the provider; the CRM keeps the reply
  either way. Busy / rate-limited → moved back without an attempt; other failures retried (5 attempts). Without Redis
  the same reply runs in-process, retried up to 5 times on busy / rate-limited / transient failures (a restart in
  between drops it; the CRM keeps the reply). The owner of a meeting organized outside the CRM replies too: their reply
  is kept on their attendee link (`baseJson.mine`) until the calendar answers differently, Decline cancels the
  activity and Accept / Maybe revive it (as of 2026-11-26). A cancelled copy can't be answered (as of 2026-11-27), and
  the job's final link write runs under the activity lock `respondAsOwner` uses, keeping an owner's newer reply saved
  while the provider call was in flight (the job that reply queued then sends it).
- **Pull** (as of 2026-11-26, P2-5; `sync.pull.ts` `pullConnection`, `sync.classify.ts`, `sync.inbound.ts`,
  `providers/googleChanges.ts`, `providers/graphChanges.ts`): per synced person (row `ok`, user active,
  `CALENDAR_SYNC_ENABLED`), under the same lease as the push and audit origin `job:calendar-sync:<provider>` with the
  employee as actor. Google: `events.list` on `primary` with the stored sync token (`CalendarConnection.syncCursor`);
  without one a full sync from now − 7 days (`singleEvents=false`), 250 per page; 410 / `fullSyncRequired` → a full
  sync in the same run. Outlook: `/users/{mailbox}/calendarView/delta` over now − 7 days … now + 400 days
  (`syncWindowStart` / `syncWindowEnd`), 100 per page, the delta link stored as the cursor (only Graph v1.0 https
  links are ever followed); the nightly step re-baselines a window 30 days after its full sync (its stored start is
  7 days before that, so `syncWindowStart` older than 37 days). Each change is classified:
  our own write coming back (same etag) is skipped; a **linked organizer copy** is applied (below), a linked
  **attendee copy** carries the person's own reply (P2-8); other event types, `detached` / `unsupported` /
  `removed_remote` links and deleted activities are ignored; a lost link is found again by the private marker
  (Google) or the iCalUID (`syncKey`), only for activities the person owns. **Unlinked events** (P2-8, as of
  2026-11-26; `sync.import.ts` `MeetingImporter`): with the company switch `allowMeetingImport` and the person's
  admin-set `importMeetings` on, an event whose iCalUID the CRM already holds gets an `attendee` link on that
  activity (two colleagues, one meeting: one activity, two links; the `syncKey` holder is pre-read, D45, and a
  deleted imported activity's `syncKey` means "never again"); otherwise a customer meeting is imported (D17: timed,
  single, not private, not declined, not too long, starting now − 1 day … now + 180 days, at least one guest is a
  known contact) as an activity with `origin = 'calendar'`, type `importFollowupType`, `createdBy = 'calendar-sync'`.
  Authority (D18): a colleague organizer who imports their own meetings owns it (the copy is left for their pull);
  a colleague organizer who doesn't is made owner but locked like an outside meeting until their own calendar
  links it (the relink clears `externalOrganizer`); an outside organizer → the person owns it with `externalOrganizer = 1` and the organizer columns, and the CRM
  locks subject / times / location / attendees / owner / video meeting (`409 EXTERNAL_EVENT_LOCKED`), so the
  designated attendee link (the oldest live one) mirrors those fields from the calendar. P3-1 merge (as of
  2026-11-27): the CRM never asks for, changes or removes a Meet / Teams link on such a meeting; the organizer's
  `ready` join link is taken over read only on import and mirrored by the designated link (`pulledConferenceColumns`:
  set, changed or cleared with `updatedAt` kept, no audit entry, never pushed). Imported meetings never repeat
  (`assertRepeatable`), and a series edit never rewrites or cancels an `externalOrganizer` row (`isRewritable`). On an attendee link the person's reply is
  merged three-way against `baseJson` `{ self }` (a calendar `needsAction` never replaces a CRM answer) and written
  as an audited `RSVP` by that person; the owner declining / the event cancelled on an outside meeting → Cancelled,
  accepting again → Planned (a gone copy of a CRM-held meeting changes nothing: that is its organizer link's business).
  This person's own organizer copy is never attached as an attendee: when a colleague's pull brought the meeting in
  meanwhile and it is assigned to them, it is relinked (§8.2). An invitation copy of a colleague's CRM meeting whose
  push hasn't stored its identity yet (the organizer link still has no event id) attends that activity, matched by the
  Google event id (= the requested id) or by owner, subject and exact time, instead of importing a duplicate. A push of
  an imported organizer link whose type stopped going to calendars detaches the link instead of deleting the event. Everything else stays counted and unstored, as before. Switches off: nothing new is
  imported or attached; existing links keep working. **Merge**: three-way against `baseJson`
  (`planMerge`, shared with the push's 412 path): the calendar wins for subject / time / location / attendees
  unless the CRM changed the same group since the base (then the later write wins); reminder, description, type,
  related record, remarks and custom fields never come in. Guests added there become colleague / contact / email
  attendees (≤ 50, colleagues first; guests past the cap stay on the event only: the base's CRM side lists just what
  the CRM holds, so neither a later pull nor a push takes them off); guests' replies come in (a colleague's reply stays theirs to give). Deleted
  there → Cancelled (Completed and follow-up activities keep their status, link `removed_remote`); confirmed again
  there → Planned. A series (D19) → link `unsupported`, the CRM keeps its fields; longer than 31 days (D20) →
  every group but the time merges, link note `too_long`. **Follow-up activities** (§11.5): the CRM wins every time
  conflict; a calendar-only move of the record's open (Planned) follow-up activity is applied and written to the
  lead / opportunity (`rescheduleRecordFromCalendar`, record lock first, then the activity's; a Converted lead or a
  Closed Won / Lost opportunity is left alone); timed → all-day writes the date only, the activity keeps its time of
  day and the event is re-timed, with a note on the link shown for 7 days (dropped at once when the CRM moves the
  follow-up itself). An older follow-up activity (Completed when a response was recorded) keeps its time and its
  record is untouched when its event is moved in the calendar (as of 2026-11-26). One transaction per event (re-read under lock);
  a unique-index error rolls it back and it is retried once outside (D45). `Activity.externalUpdatedAt` is stamped
  ("Updated from Google Calendar / Outlook"). A full sync reads back (≤ 50) synced links the listing no longer
  shows; absence alone never cancels. The cursor is stored only when every change applied (else replayed, at most
  3 runs held). After commit: caches dropped, post-commit (no push wake-up for the applied change), dirty links
  pushed. **Triggers**: the `calendar-poll` fan-out (in office hours), `POST /api/calendar-connections/sync` (Sync
  now, the page pull), the admin's `POST /api/admin/integrations/people/:username/calendar/sync`; pull jobs have
  one attempt (the next poll retries) and are moved back without an attempt when the lease is taken or the
  provider asks to wait. On-demand pulls (Sync now, page, admin) follow P2-7's pending-only rule (as of 2026-11-27,
  `enqueuePull` + `pendingOnlyPullJobId`): only a still-pending `pull-<connectionId>-<10 s bucket>` job absorbs them;
  when that job already started, finished or failed (BullMQ keeps it an hour and silently ignores the same id) they
  queue `pull-<connectionId>-<bucket>-<ms>`, which waits for the lease if a pull is running. One extra BullMQ state
  read (Redis, no SQL) per on-demand request; the poll fan-out, re-baseline and missed-webhook pulls keep the bucket
  id (no state read). When that state read times out (3 s) or fails, `enqueuePull` returns null at once without
  trying the add, so the request pulls in-process under the lease after one 3 s wait, not two (as of 2026-11-27).
  Since P2-7 a verified webhook notification also queues a pull (next bullet).
- **Webhooks** (as of 2026-11-26, P2-7; `sync.channels.ts`, `webhook.service.ts`, `webhook.routes.ts`,
  `providers/googleWatch.ts`, `providers/graphWatch.ts`, table `CalendarWatchChannel`): **live** only when
  `PUBLIC_API_URL` starts with `https://`, `CALENDAR_WEBHOOKS_ENABLED` (default true), `CALENDAR_SYNC_ENABLED` and the
  encryption key is set (`ENV.INTEGRATIONS.WEBHOOKS_ACTIVE` / `WEBHOOKS_OFF_REASON`: `no_public_url`, `needs_https`,
  `disabled`, `sync_disabled`, `key_missing`). One channel per synced person (row `ok`): Google `events.watch` on `primary` as the
  person (impersonated token, 7-day ttl, `token` = b64url HMAC-SHA256 of the channel id with the key ring's HKDF
  `webhook` subkey of key `tokenKeyId`), Microsoft an app-only subscription on `users/{mailbox}/events`
  (`created,updated,deleted`, 10,000 minutes of Graph's documented 10,080, `clientState` =
  `<connectionId>.<generation>.<HMAC of connectionId:generation>`, ≤ 105 characters, a `lifecycleNotificationUrl`). Channel ids are `w<8 hex of sha256(PUBLIC_API_URL)>-<uuid>`,
  so changing the public address replaces every channel on the next run. No secret is stored: every ring key verifies
  (rotation keeps working; channels on an old key are replaced). **Created** after a row's `enrolled` job, by the poll
  tick (≤ 20 people per tick, inside the hours) and by the nightly run; **renewed** 3 days before expiry (Google has no
  renew call: a new channel first, then the old one stopped; Graph `PATCH`, 404 → re-create with `generation + 1`).
  A refused create (watch call refused, e.g. Google won't call the address) leaves a `failed` row, retried after 6 h
  by the poll (always by the nightly run); a refused replace / renew backs off the same 6 h while the old channel still
  has over an hour left (it keeps delivering), so the poll tick doesn't retry it every 5 minutes; it marks neither the person's row nor the provider (`withCalendarAccess`
  read-only mode) and the person keeps the normal poll. **Stopped** best effort when the row stops (excluded,
  inactive, provider switched off or changed; `enrolment.ts` marks the channels `stopped` after commit, then calls
  Google `channels.stop` / Graph `DELETE` in the background, 5 s each) and, while webhooks are off, by the nightly
  run. Nightly (while on) also checks every Graph subscription still exists (gone → re-create + a `missed` pull), stops
  strays and deletes `stopped` / `failed` rows 30 days after creation. **Notifications** (`/api/webhooks/*`,
  [API plan](api-plan.md) §1): Google's headers are verified against every ring key before any database read, then the
  channel row (active, Google, same key, same `X-Goog-Resource-ID`); `sync` pings are ignored. Graph: `validationToken`
  echoed as text/plain; each item's `clientState` HMAC is checked against every ring key before any database read
  (the signed `connectionId:generation` travels in it), then its subscription → active Microsoft channel of that
  connection, generation and key, and `tenantId` = the configured tenant when that is a GUID (a tenant configured by
  domain, which P2-2b allows, can't be compared with the GUID Graph sends: the HMAC is the proof then); duplicates in a
  batch collapse to one pull per person. Outside `CALENDAR_SYNC_HOURS` change
  notifications are dropped unread (§5.3); lifecycle ones (`reauthorizationRequired` → renew, `subscriptionRemoved` →
  re-create + pull, `missed` → pull) are handled at any hour. A verified ping of a live `ok` row of an active,
  non-group user stamps `calsync:notified:<connectionId>` and makes sure a pull starts after it: the bucket's job
  `pull-<connectionId>-w<10 s bucket>` (2 s delay) absorbs it while still waiting / delayed; while that job runs the
  stamp makes it queue one more when it finishes `done` (D26, `pull-<connectionId>-n<stamp ms>`); once it has finished
  (BullMQ keeps completed jobs an hour and silently ignores an add with the same id) the ping queues
  `…-w<bucket>-<ms>`. So nothing changed during or just after a pull is left for the slow safety-net poll.
  Replays are harmless (a ping only causes an idempotent pull; a lifecycle event for a channel no longer active is
  ignored). **Safety-net poll**: people with an active channel that has ≥ 1 h left are pulled every
  `CALENDAR_POLL_MINUTES_WITH_WEBHOOKS` (5–120, default 30) instead of every `CALENDAR_POLL_MINUTES`; the poll's
  cron is unchanged and filters per person (`duePullConnections`), still only inside `CALENDAR_SYNC_HOURS`. Admin ›
  Integrations shows the server-wide state and interval (the effective one: the larger of the two settings), a webhook line per calendar provider (live / starting /
  some refused / off / not available, with counts) and per person on People (instant / starting / polling only).
- **Recurring activities** (Calendar Phase 4, as of 2026-11-26): each occurrence is pushed as a single event with its
  own link and `syncKey`; provider series (RRULE masters) are never written or imported. **Invitation-flood
  control:** an occurrence becomes push-eligible only when it starts within 14 days (`SERIES_SYNC_WINDOW_DAYS`;
  `isCreateEligible`), so a daily series with guests sends invitations for about two weeks, not 90 days, and an
  "All events" edit updates only the events already in the calendar. The 00:20 nightly step marks occurrences that
  enter the window, earliest first, in batches of 200 (`SERIES_SYNC_BATCH`, one transaction each, keyset on
  `startAt`) until none is left, at most 10 batches a night (`SERIES_SYNC_MAX_ROUNDS`; more logs a warning and waits
  for the next night). Its query skips what the outbox would skip anyway, so those rows never fill a batch: Task /
  Note and types whose `calendarSync` is off, and owners without a usable connection (the latest live row already
  backfilled, provider switched on, user active and not a group login). The actor (D41) is the series' last writer
  (`updatedBy ?? createdBy` of the series); for an occurrence changed on its own, the person who last changed it in
  the CRM (its latest `Activity` CREATE / UPDATE audit entry not written by `system`). `Activity.updatedBy` is not
  used: organization / contact renames (`shared/nameSync.ts`) and video link retries stamp it without being a
  decision to send. So D41's invitation rules (owner sends, others' copies are held) apply as if that person had saved
  it. An occurrence that existed before its owner's first-sync backfill and wasn't changed in the CRM since (no audit
  entry after the stamp) gets the link the backfill would have made (D23: a private copy when it has guests,
  `createdAt` = the backfill stamp); one changed after it goes through the outbox like any write (as of 2026-11-26,
  review round 2). An occurrence whose event is gone (`cancelled` / `removed_remote`,
  settled while it was still outside the window) is dirtied again, so the push creates or restores it. "Invitations
  held" (`calendar_invites_held`) comes once a day per series (dedupe key on the series), and not at all from the
  nightly while another occurrence of that series still waits for its owner. A calendar change to one occurrence
  (pull or push-time merge through the system writer) makes it an exception, so a later "All events" edit leaves it
  alone (as of 2026-11-26, review fixes). **Video meetings** (P3-1, as of 2026-11-26): the series template stores only
  the Video meeting choice; every occurrence created (series save, rewrite, nightly horizon) gets its own `requested`
  columns (request 1) and asks its owner's calendar for its own Meet / Teams link when it is pushed. A rewrite keeps
  each occurrence's link when the choice is unchanged, asks for a new one (its own request number + 1) or clears it
  when the choice changes, checks the Teams lock and the owner's calendar per occurrence (409 for the whole edit), and
  never touches exceptions.
- **Redis down**: §4.3. **Heartbeat**: `calendar:worker:heartbeat` (§4.1), shown on Admin › Integrations as
  `workerStatus` (running / not running / unknown without Redis; P2-3c).
- **View**: `ActivityView.calendar` ([API plan](api-plan.md)) gives the activity's calendar state (provider, state,
  pending, invites, held count, whether invitations wait for the owner and why, last synced, link, error) to the owner
  and editors; the activity drawer's `ActivitySyncStatus` shows it with Send invitations / Retry / Add again (P2-3c),
  the list has a hidden Calendar column, and calendar items carry `syncState` for an error dot.
- **Video meetings** (as of 2026-11-26, Calendar Phase 3 P3-1; `conference.rules.ts` pure rules, `sync.conference.ts`,
  three small hooks in `sync.push.ts`): the link comes from the **owner's** admin-managed company calendar, through
  `withCalendarAccess` like every other call (no per-user OAuth, no SDK): Google Meet on a Google calendar, Microsoft
  Teams on Microsoft 365. The CRM side is a field group `conference` in the link's base (`{ provider, request }`): a new
  request number makes the next create / patch carry it. Google: `conferenceDataVersion=1` and
  `conferenceData.createRequest { requestId: '<requestedId>-c<n>', conferenceSolutionKey: { type: 'hangoutsMeet' } }`
  (a removed Meet is `conferenceData: null`); later patches leave `conferenceData` alone. Graph: `isOnlineMeeting:
  true`, `onlineMeetingProvider: 'teamsForBusiness'` on the write; a Teams link is never removed (the API refuses it).
  The answer is read (`hangoutLink` / `entryPoints[video]`, `onlineMeeting.joinUrl`; https only, hosts
  `meet.google.com` / `teams.microsoft.com` / `*.zoom.us`, no credentials or port, ≤ 1000 characters) and written to
  the Activity with `updatedAt` kept and compare-and-set on `conferenceProvider` + `conferenceRequest` (an answer to an
  older request never overwrites a newer choice). A Meet still `pending` queues a **`conference` job** on
  `crm-calendar-sync` (job id `conference-<linkId>-<request>-<attempt>`, 5 s delay, up to 5 reads of the event, then
  `failed conference_timeout`; the drawer's Retry asks again with a new request number); Redis down → the same reads
  in-process on an unref'd timer. **Every wait ends** (so Retry always comes back): a read that can't be made (the
  connection paused, a provider error) uses up a try; a gone event → `failed no_event`; a job failing on its last
  BullMQ attempt (or an in-process check whose database call failed on the last try) → `conference_timeout`; a push
  that fails for good → `event_refused`; the nightly run (`calendar-nightly`, 00:25) fails links still `requested` an
  hour after the activity's last save (`failStaleConferences`, index `Activity(conferenceState, updatedAt)`, ≤ 200 rows),
  except recurring occurrences not pushed yet: Calendar Phase 4 pushes an occurrence only once it is inside the 14-day
  window, so its link waits until the occurrence has a calendar copy and starts within 13 days, or until the day
  before it starts when no copy came (as of 2026-11-26, review round 2). Until it has a copy, the view says
  `conference.waitingForCalendar` and the drawer shows a note instead of "Creating…" (no polling).
  A 400 to a write that asked for a link (Google: "Invalid conference type value" when Meet is off for the
  organisation) marks it `failed not_created` and sends the write again without the video part, so the event still
  syncs; Graph answering a Teams request without a Teams meeting (no licence) is `not_created` at once. A new event
  (restore, recreated copy) that asks for a new Meet while an old link shows goes back to `requested`; a Google restore
  without a wanted Meet sends `conferenceData: null`, so the deleted copy's old Meet isn't taken over again. A link
  made in Google / Outlook directly is taken over read only when a push answer carries it, or (merged with P2-5) when
  the pull reads the organizer copy: the same allow-listed reader (`normalizeGoogle` / `normalizeGraph`), `ready` links
  only, so a pull never fails, clears or re-requests the CRM's video meeting (a requested Meet that became ready is
  recorded; a link removed in the calendar stays in the CRM). Join
  details ("Join with Google Meet: <url>" / "Join Microsoft Teams meeting: <url>", also for external guests) go into
  the event description once the link is `ready`: the base keeps what was actually sent and the link is marked dirty
  for one more description-only push (no invitations re-sent). Owner changes: on a Planned activity the new owner's
  calendar gets a new request when it can make that kind of link, else `failed provider_unavailable`
  (`activities/activity.conference.ts`; one connection read, only when a meeting moves to a new owner).
  **Night-time database load:** nothing new scheduled outside the existing 00:25 nightly run (one indexed read);
  at most 5 event reads and 5 small Activity reads per link request, only within ~30 s after a push that asked for a
  Meet, plus one extra push per link that becomes ready; Teams links usually come on the create answer.

### 5.5 Email logging (Calendar Phase 4, spec §17)

As of 2026-11-27 (with the review fixes). Module `backend-crm/src/modules/email-log` (design note EL1–EL16 in the PR). Emails between
**enrolled employees** and CRM **contacts / leads** are logged automatically on those records, and on the matched
contacts' opportunities (≤ 10 most recently updated per contact). Admin-managed only, like calendar sync: there is no
per-user OAuth and no employee switch.

**Who is logged.** All of: `EMAIL_LOG_ENABLED` (server kill switch, default true), the company switch "Log emails with
customers" (`ModuleSetting activities/emailLogging`, default **off**), the person's mode (`LoggedEmailMailbox.mode`
`on` / `off`, else the company "Default for people", default **off**: admins switch people on in People › calendar),
an active, non-group user, and a live calendar connection (`CalendarConnection` `status = ok`) on Google, Microsoft or
the dev fake provider whose provider is enabled. The mailbox is the calendar connection's account (the company email),
so email logging follows the calendar enrolment and needs no extra mapping. Employees see a read-only status on My
Profile › Connected accounts (`GET /api/email-logs/me`).

**Scopes (owner steps).** Mail uses its own access tokens (separate scope set, in memory only, never stored):
- **Google**: add `https://www.googleapis.com/auth/gmail.readonly` to the service account's domain-wide delegation
  entry (Admin console › Security › API controls › Domain-wide delegation; the full comma-delimited list is shown on
  the Email logging card). `gmail.readonly` is needed because `gmail.metadata` can't return the snippet or use the
  `q=after:` search of the bounded first sync; the CRM only ever asks for `format=metadata` (headers) and the snippet,
  never `format=full` / `raw` or attachments.
- **Microsoft**: the Graph application permission `Mail.Read` (admin consent). Recommended: **Exchange RBAC for
  Applications** (`New-ManagementRoleAssignment -App <app> -Role "Application Mail.Read" -CustomResourceScope
  <enrolled-mailboxes scope>`) instead of tenant-wide consent, so the app can read only the enrolled mailboxes. The CRM
  reads only `$select`ed metadata, `bodyPreview` and (lazily) `internetMessageHeaders`, never `body` or attachments.
- A missing scope / permission never crashes sync: the token or provider refusal is classified as an **app-level**
  mail error (`mail_scope_missing`, `mail_permission_missing`), the provider's mail runs pause for 5 minutes in that
  process, admins get one `calendar_sync_issue` notification per provider, code and day, and the Email logging card
  shows the problem until a later run succeeds. Calendar health is untouched. Per-mailbox problems (`mail_unavailable`,
  `no_mailbox`, `mailbox_out_of_scope`) are **user-level**: that mailbox backs off 15 min → 1 h → 6 h → 24 h.

**Ingestion (incremental, bounded).**
- **Logging start (no catch-up).** Mail is logged only from the moment logging is on for the person: the latest of the
  company switch turning on (`enabledAt`, stamped in the setting), the person's own switch turning on
  (`LoggedEmailMailbox.loggingSince`), the company default turning on for people without their own switch
  (`defaultOnAt`) and the last purge (`purgedAt`). Every message dated before it is skipped (`before_logging`), and a
  first sync / resync never reads before it (nor more than 7 days back). Turning logging off (company, default or
  person) clears the cursors, so switching on again starts from a fresh baseline instead of reading the off period
  from an old Gmail history id or Graph delta link. Switching on therefore never backfills.
- **Gmail**: first run = `messages.list q="after:<max(7 days ago, logging start)> -in:chats -in:drafts -in:spam -in:trash"` (≤ 300
  messages) and the profile's `historyId` as cursor; then `history.list(startHistoryId, historyTypes=messageAdded)`;
  a `404` (history too old) falls back to the bounded first sync. Each new message: `messages.get format=metadata`
  with only the headers needed (From, To, Cc, Subject, Date, Message-ID, List-Unsubscribe, List-Id,
  Auto-Submitted, Precedence), 5 at a time. User labels (`labels.list`) give the private markers.
- **Graph**: `/users/{mailbox}/mailFolders/inbox/messages/delta` and `…/sentitems/messages/delta` (`$select`,
  `$filter=receivedDateTime ge <max(7 days ago, logging start)>` on the first round, `Prefer: IdType="ImmutableId"`), one stored
  `@odata.deltaLink` per folder; an expired delta link restarts that folder (bounded). Next / delta links are accepted
  only on `graph.microsoft.com`.
- Per run: ≤ 200 messages and ≤ 20 provider pages; an unfinished page makes the mailbox due again at the next tick.
  Runs ride the existing **calendar poll tick** inside `CALENDAR_SYNC_HOURS` (no new scheduler, no new DB wake-up
  window): ≤ 25 due mailboxes per tick, each due every `EMAIL_LOG_POLL_MINUTES` (default 15), as `email-log` jobs on
  `crm-calendar-sync` (§5). One **DB lease per mailbox** (`leaseId` / `leaseUntil`, 5 min) keeps two runs of one
  mailbox apart; the cursor and health are written in `finally`. Job priority 10 keeps a wave of first syncs behind
  activity pushes and calendar pulls on the shared queue.
- **Admin actions during a run.** A run reads the person's switch again before it stores anything (switched off →
  nothing stored, cursor cleared, status `stopped`), and after storing checks whether a purge happened since it
  started; if so it deletes the copies it stored. The purge takes the mailbox lease, so the overtaken run's final write
  (cursor, counts) is dropped.
- A message hard-deleted between the Graph delta read and the lazy header read (404) is skipped (`deleted`), not a
  mailbox error.
- **Times**: received mail is dated by the provider (Gmail `internalDate`, Graph `receivedDateTime`), sent mail by its
  sent time; every time is capped at now + 5 minutes, so a forged future `Date` header can't pin an email to the top of
  a record or keep it past the retention.

**Matching and filtering.** Only From / To / Cc (Bcc is never read, and Gmail / Graph return no Bcc for received
mail). Addresses are normalised (lower-case, `mailto:`, angle brackets) and matched against **live** `EntityEmail`
rows of non-deleted contacts, leads and referrals (referrals since CRM-666; chunks of 500). Skipped, before any address lookup: drafts, excluded folders
(spam, trash, chats), **private** mail (a label / category named "Private", "Personal" or "No CRM", case-insensitive;
Outlook sensitivity personal / private / confidential), **internal-only** mail (every participant on a company domain,
from Admin › Integrations' company domains) and mail with no participants. **Automated** mail (List-Unsubscribe, List-Id,
Auto-Submitted ≠ no, Precedence bulk / list / junk / auto_reply) is skipped unless the sender is itself a matched contact / lead / referral;
Graph headers are fetched only when that decides it.

**Dedupe and races (D45).** One `LoggedEmail` per RFC Message-ID and sender: `messageIdHash` = sha256 of the trimmed id
plus the lower-cased From address (the header is sender-controlled: a customer reusing the id of an email they received
can't attach their message, and its records, to a colleague's logged email), and a row found by hash is reused only when
the sent times agree within 48 hours (else the message is stored as its own email without a hash). With the
filtered unique index `UX_LoggedEmail_messageIdHash` (`WHERE messageIdHash IS NOT NULL`; mail without a Message-ID is
stored per copy). Two employees on one thread are logged by two concurrent runs: each **inserts outside any
transaction**, the index decides, and the loser catches `P2002` and reads the winner's row. Copies (`LoggedEmailCopy`,
unique per mailbox message) and links (`LoggedEmailLink`, unique per email + record) are inserted the same way, so a
re-run is idempotent. No unique error is ever caught inside a transaction.

**Privacy and security.**
- Stored: subject (≤ 300), from, to / cc (≤ 25 addresses kept, the rest counted, JSON ≤ 4000), sent time, direction,
  a **plain-text snippet** (≤ 500, entities decoded, tags and control characters stripped; off with "Keep a short
  snippet"), has-attachments, provider, the owning mailbox and the provider's message / thread ids and web link.
  **Never** a body, HTML, an attachment, Bcc or a token. The UI renders every field as text (React escaping; no
  `dangerouslySetInnerHTML`).
- **Visibility** (company setting, default `restricted`): the record's owner and global-access roles (managers,
  admins) see every email on a record they can open; others who can open it see only the emails their own mailbox
  holds. `record`: everyone who can open the record sees them all. Record access itself follows the normal rules
  (`assertRecordAccess`). "Open in Gmail / Outlook" is offered only on the caller's own copy. "Logged from" lists only
  employees who are the sender or in To / Cc (`LoggedEmailCopy.addressed`); a Bcc or list copy is shown only to its own
  employee, so a Bcc is never revealed to other viewers.
- **Snippets off**: no snippet is returned from then on, the stored ones are cleared at once (≤ 20 batches of 500) and
  the nightly clears any rest.
- **Off means off**: with the company switch off nothing is logged and the record list returns nothing; switching it
  (or a person) on again never logs mail from the off period (logging start above).
- **Retention**: the 00:25 nightly run deletes emails older than "Keep logged emails for" (6 / 12 / 24 / 36 months,
  default 24; ≤ 20 batches of 500) and emails left without a copy for 24 h (≤ 4 batches); copies and links go by
  cascade. **Purge per person** (admin, People › calendar): takes the mailbox lease and stamps `purgedAt` (clearing the
  cursor), deletes that person's copies and every email left without a copy in bounded batches outside a transaction,
  frees the lease, then audits. Mail from before the purge is never logged again for that person, even after a cursor
  expiry resync.
- **Audit**: the company settings (form-config change), each person's switch (`LoggedEmailMailbox` CREATE / UPDATE)
  and each purge (`LoggedEmailMailbox PURGE`, NOTICE), module `admin-integrations`. Logged emails themselves are not
  audited (like the calendar pull).
- Recommend telling employees before switching it on (works-council / notice duty in some places); the My Profile card
  says what is kept and who sees it.

**Env vars** (`backend-crm/.env`): `EMAIL_LOG_ENABLED` (default `true`; `false` stops all email logging whatever the
admin settings), `EMAIL_LOG_POLL_MINUTES` (5–120, default 15: how often each enrolled mailbox is checked inside
`CALENDAR_SYNC_HOURS`). **Night-time database load:** nothing runs outside `CALENDAR_SYNC_HOURS` except the 00:25 nightly
retention step (the database is awake then anyway); a shorter interval adds a few small reads per mailbox per tick.

### 5.6 Record events (`crm-events`, admin plan F-03, CRM-213)

Engines that react after a save (workflows, SLA timers, approvals, webhooks, notifications) read the **record
events outbox** (`RecordEvents`, database-design §4.34). They never hook into the saves themselves.

- **Written with the audit entry.** `audit.service` `insertRows` writes one event for each audit row that changes a
  CRM record, through the same transaction client. That covers single and bulk saves, buffered import chunks and
  undo. A change, its audit entry and its event commit or roll back together, so no event is lost and none is
  invented. Record entities are Organization, Contact, Lead, Opportunity, SubOpportunity, Quotation, Product,
  Ticket, Contract, DevelopmentProject, Activity and Referral. An event names its audit row's module, except a
  sub-opportunity's: its audit rows sit under `opportunities` (read with the deal's trail), its events name
  `sub-opportunities` (CRM-640), so rules on opportunities never see them. Actions map to event types:
  - CREATE becomes `created`.
  - UPDATE, STATUS_CHANGE, FOLLOW_UP and REVERT become `updated`, carrying `changedFields` and the redacted diff.
  - DELETE becomes `deleted`, RESTORE becomes `restored`, and CONVERT becomes `converted`.
  - Record merge (DAT-02): MERGE (the survivor's field changes) becomes `updated`; MERGED_INTO (the record merged
    away) becomes `merged`, so a merged record never emits `deleted`. Its undo writes REVERT (`updated`) and RESTORE
    (`restored`).
  - Email checks, RSVPs, sent invitations, admin settings, users, imports and sign-ins write no event.
- **Processed by the worker.** `processRecordEvents` claims up to 100 due events in id order. The claim is one
  `UPDATE … OUTPUT` over a `TOP … ORDER BY id` CTE with `ROWLOCK, READPAST, UPDLOCK`, so several worker processes
  never take the same event. Each event goes to every registered handler that accepts it
  (`registerRecordEventHandler({ name, accepts, handle })`), in registration order. A handler error puts the event
  back as `pending` with backoff (30 s, doubling, capped at 1 h). After 5 attempts the event is marked `failed`,
  with `lastError` naming the handler. A claim older than 5 minutes (its worker died) is handed out again, so
  handlers must be idempotent. Events of one record run in id order unless one of them is waiting for a retry.
- **Retention and replay.** Done events are purged after 30 days and failed ones after 90.
  `replayRecordEvents({ fromId, entityType?, entityId? })` hands finished events to the handlers again, for example
  after a workflow is fixed.
- **Without Redis.** Nothing schedules a drain, so events wait in the outbox until Redis is back. The saves
  themselves are never affected.
- **Handlers.** Workflow rules (AUT-01, §8.37) are registered by `startRecordEventsWorker` (name `workflows`: created
  and updated events of the Mass Update modules), then approvals (AUT-03, §8.43; name `approvals`: created and updated
  events of the approval modules). SLA timers (AUT-04, §8.46) are set by the ticket saves themselves. The same queue
  runs the workflow date rules every 15 minutes (job `dates`, scheduler `workflow-dates`), the approval reminders (job
  `approvals`, scheduler `approval-reminders`) and the SLA warnings and breaches (job `sla`, scheduler `sla-timers`).

### 5.7 Mass update (`crm-mass-action`, DAT-03, CRM-221)

Admin › Data › Mass Update (`/admin/mass-update`, admin area `data`) changes the owner of, sets a field on, or
soft-deletes every record of one module that a Filter dialog selection keeps. The same engine runs a list's Bulk action › Bulk update
(`source: 'list'`, §8.50). A finished run can be undone as a whole (§8.50). Code: `modules/mass-actions/`
(service, runner, store, field rules), `jobs/workers/massAction.worker.ts`. API: [api-plan §2.7 Mass update](api-plan.md);
table: [database design `MassAction`](database-design.md).

- **Modules.** Leads, contacts, organizations, opportunities, quotations, contracts, tickets, referrals, activities
  and products. Not documents or sub-opportunities (no owner or form of their own, kept with their opportunity). "Change owner" is not offered for
  products (no Assigned To); its label is the module's form label of `assignedTo` (e.g. "Contract Manager").
- **Selection.** Criteria only (`listCriteriaSchema`, no search box, no pills), compiled by the module's list engine
  (`ListQueries.massSelection`: live + the admin's View scope + criteria, ordered by id). A condition the list would
  silently skip (a field the module no longer has, an incomplete condition: `criteriaProblems` in `criteriaSql.ts`) is
  refused with 400 `VALIDATION_ERROR` on `criteria.conditions.<key>`, since skipping it would widen the selection. A
  delete needs at least one condition.
- **Frozen ids.** Starting a run resolves every matching id once and stores them on the `MassAction` row; relative
  dates ("last 7 days") can't drift while it runs. At most `MAX_MASS_RECORDS` = 10,000 per run (more:
  `MASS_ACTION_TOO_MANY`; none: `MASS_ACTION_NOTHING`). The run's `total` is the number of frozen ids (not the COUNT
  query beside them, which a record saved in between can put one off), and a delete must send `confirmCount` equal to
  it (`MASS_ACTION_CONFIRM`), so a count that changed since the preview is caught and no unconfirmed record is deleted.
- **Checks once at the start.** The module's Edit permission (change owner, set a field) or Delete permission (403);
  the new owner is an active user the admin may assign to (`assertAssigneeValid` with `actor`: SEC-07,
  `ASSIGNEE_NOT_ALLOWED`); the field is one of `massSettableFields` and the value fits it (active option values,
  `YYYY-MM-DD`, numbers; a required field can't be cleared; a custom date can't be in the past, as on the form).
  One run at a time across the app (queued or running; `MASS_ACTION_RUNNING`, checked again in a serializable
  transaction when the row is created).
- **Settable fields.** Active, on-form fields of type select, multiselect, checkbox, date, text, uppercase, textarea,
  number, amount, percentage, email, phone or pincode (custom fields included), minus `MASS_FIELD_DENYLIST`
  (`massAction.fields.ts`): record numbers, Assigned To, names and unique identifiers (mobile, tax ids), linked-record
  copies, address blocks and email lists, and per module the fields with side effects or that the service sets itself
  (lead Status / Customer Response / next follow-up / Lead Source, contact Is Primary Contact (demotes the
  organization's other primary contacts), opportunity Sales Stage / Product Category / commission and payee bank /
  Add Document, Document Date and file, quotation dates / validity / company / stage / terms and the Opportunity name
  and Product Category copied from the linked opportunity, contract amounts and period, activity times / attendees /
  status, product prices and Status (Inactive needs a reason)). Lookups, date-times and files never qualify. A field
  that fails for every record, or that the service ignores, is never offered.
- **Every record through its module's service.** The runner calls `service.update(id, patch, user)` (or
  `bulkRemove([id], user)` for a delete) one record at a time, as the admin who started the run, loaded fresh when it
  starts (current role; an inactive admin, or one who lost the Data area or the module permission, fails the run).
  Before that check the runner loads Admin › Roles (`roleRegistry.ensureFresh`: roles, security groups, Reports to)
  and refreshes it before every chunk, since the standalone worker serves no request that would load it; when no
  snapshot can be loaded the run fails ("Roles could not be loaded") rather than checking the role names' old
  defaults. So row access (Own / Group / All edit or delete scope), the inactive-organization lock, activity locks,
  validation, SEC-07, follow-up moves, caches and audit apply exactly as in the UI. The patch carries only the changed
  key (a custom field: the record's custom fields with that one key changed), plus a lead's own status, so editing a
  New lead doesn't move it to In Process. The run executes inside `runWithChangedCustomFieldsRequired`
  (`customFieldValidator.ts`): a required custom field is checked only when the write changes it, so another required
  custom field the record has always left empty doesn't fail it. A refusal is that record's failure (with the
  service's message), never the run's.
- **Skipped, not written.** Records already at the target ("Already assigned to …", "Already set"), deleted since the
  run started ("Already deleted"), follow-up activities and meetings organized outside the CRM that refuse a new owner
  (409 `FOLLOW_UP_ACTIVITY_LOCKED` / `EXTERNAL_EVENT_LOCKED`, carried by their lead / opportunity / organizer) and
  follow-up activities a delete leaves alone. Counts cover every record; the first 500 failures and skips are kept with
  their record label and reason (`detailsJson`).
- **Duplicate rules (DAT-01, §3.11).** Each `service.update` runs under `runWithDuplicatePolicy({ updateMode:
  'changedOnly' })`: a rule runs only for a match field whose value the patch changed (an `always` rule behaves as
  `whenChanged`). The settable fields exclude every default rule's field, but `otherPhone` (leads), `officePhone`
  (contacts) and `tradeName` (organizations) are settable, and an admin-made rule on them does run. A run has no
  request and so no acknowledgement: a warn match fails that record with the 409 message (a block too). Because "Set a
  field" writes one value to every record, the first record passes and the later ones hit the warning.
- **Quiet notifications.** The run executes inside `runWithQuietNotifications` (`notifications/notification.quiet.ts`,
  AsyncLocalStorage): `notifyActivityParticipants` sends nothing, so moving 500 leads doesn't send 500
  `activity_assigned` bells for their follow-ups. Audit entries, record events (outbox), reminders and the calendar
  push still flow.
- **Audit.** Every record entry carries `source: JOB` and the run id as request id (`runWithAuditOrigin`, with the
  starting request's IP / browser / screen), so Admin › Audit Log groups a run and each UPDATE stays undoable (each
  DELETE restorable). When the run ends one `MASS_ACTION` entry on entity `MassAction` (id = run id, filed under the
  module it changed) records the summary, outcome and counts.
- **Resume and cancel.** A run is claimed atomically (queued → running, or running with a `heartbeatAt` older than
  `STALE_AFTER_MS` = 2 min, wide enough for some clock skew between hosts, which stamp
  and compare heartbeats with their own clocks), walks the ids from `processed`, and writes its counters and heartbeat after every chunk
  (25 records or 5 s) and every 15 s (`HEARTBEAT_MS`, also while one slow record waits on locks or retries). The
  claim stamps the row with the runner's own `claimToken`: progress and finish writes only apply while the row still
  carries it, so a runner whose run was taken over (a paused process, clock skew) or ended elsewhere stops at once and writes no
  outcome, audit entry or cache drop. Applying a record again is harmless (already equal or deleted → skipped). The
  API (`app.ts`) and the standalone worker (`jobs/worker.ts`) both sweep for stale runs at start-up and every 30 s
  (`startMassActionResume`), as does a start refused because a run is active: stale runs are queued again (one job per
  stale window) or run in the API process without Redis; the atomic claim keeps it to one runner. Cancel: a queued
  run ends at once with its `MASS_ACTION` summary entry (outcome `cancelled`, zero counts); a running one gets
  `cancelRequested` (a column, so it works without Redis) and stops before its next chunk, its runner writing the end;
  a running one nobody processes (stale heartbeat, e.g. no worker is up) ends at once as cancelled with its
  `MASS_ACTION` summary entry and, when it changed any record, its module's caches dropped (as of 2026-12-02), so a
  dead run never blocks new ones and open lists refresh. The cancel's conditional update is what ends such a run, so
  a runner believed dead (or the resume sweep) can no longer finish or claim it and nothing is written twice. Records
  already changed stay changed.
- **Caches.** Each service drops its module's caches; the run drops them once more when it ends. The page then calls
  `notifyCrmUpdate('/api/<module>')` so open lists refresh.

**Leaver record transfer (SEC-11, CRM-222).** Admin › Users moves a deactivated user's records with the same engine:
`mass-actions/leaver.selection.ts` (which records), `leaver.service.ts` (checks, start, the `/api/admin/users/:id/records
| transfer | transfer/cancel` routes and the optional `transfer` body of `POST /:id/deactivate`), `leaver.items.ts`.
API: [api-plan › Users](api-plan.md).

- **One run, several modules.** One `MassAction` row with `module = 'leaver'`, `action = 'transfer'`, `subjectUserId` =
  the leaver, `paramsJson` `{ kind: 'leaver', leaverUserId, leaver, leaverName, scope, parts: [{ module, assignTo,
  assignToName }], ownerNames, selectedAt }` (one new owner per module; the names the selection matched; when it ran) and `idsJson` items `"<module>:<id>"` in the order leads,
  opportunities, quotations, contracts, tickets, organizations, contacts, referrals, activities
  (records before their activities), then `"activity-series:<id>"`. At most `MAX_LEAVER_RECORDS` = 50,000 items. It
  shares the one-active-run rule, the queue, resume and cancel with Mass Update and shows in its history ("Move Asha
  Rao's open records (3 modules)"). Products (no owner) and documents (they follow their opportunity) never move.
- **Selection.** Straight SQL per module, not the list engine, so the counts and ids don't depend on the form
  configuration (a hidden Assigned To) or on what the admin may see: live records whose `assignedTo` (trimmed) is the
  leaver's username or full name, an exact case-insensitive match (never `LIKE`). The full name counts only when no
  other user has it as username or full name (a leaver "Ravi" must not take the records of a colleague `ravi`); the
  run stores the names it matched (`ownerNames`) and moves only records still held by one of them. Organizations
  with no owner count for their creator, as their lists show it. **Open records**: leads whose status (blank = New)
  isn't a closing status (`loadRatingConfig().closingStatuses`: Converted and every `closesLead` option), opportunities
  not in `CLOSED_STAGES`, quotations not in `QUOTE_CLOSED_STAGES` (Confirmed, Closed Lost, Revised; all
  automatic stages), contracts not Expired (case-sensitive) and not past their End Date, tickets not in
  `TICKET_CLOSED_STATUSES`, organizations Active, referrals Active (blank = Active), activities Planned (notes
  included); contacts: all.
- **Activities and follow-ups.** Follow-up activities are never items: an open one moves with its lead / opportunity
  (`reconcileRecordFollowUp` in the record's own save), completed ones stay as history. Meetings organised outside the
  CRM (`externalOrganizer`) stay with their organiser. A repeating series the leaver owns that still creates
  occurrences, or has ended (`endedAt`: its last occurrence is created) but still holds a future Planned occurrence, is
  one `activity-series` item. Its Planned, not-changed-alone occurrences starting from the selection time
  (`selectedAt`) are not activity items of their own (a single-occurrence edit would make each one an exception):
  `activitySeriesService.transferOwner(…, since = selectedAt)` re-checks the new owner (active, SEC-07), sets the
  series' owner and template under the series lock and changes the owner, and only the owner, of those occurrences
  still held by the leaver through the system write path (they stay plain occurrences; the ones that started while
  the run went are included, and so are those changed on their own since the selection, an edit of "This event" or a
  calendar pull while the run went: no activity item took them, so they move owner only and stay exceptions,
  `seriesItemOccurrences`; past, completed and occurrences changed alone before the selection untouched; nothing
  created or re-created, `endedAt` kept; one `ActivitySeries` UPDATE entry), so the nightly horizon extension creates
  the next ones for the new owner. Only a deleted series is skipped. When the series item doesn't move the series (deleted, already the new
  owner's, someone else's now, or refused), the runner moves those occurrences one by one as single activities
  (`leaverSeriesLeftovers`, the same occurrences) and says so on the item, so none stays with the leaver unreported.
  The item keeps its own outcome (skipped / failed); the occurrences moved that way count as `moved` under activities
  (below). The leaver's other Planned occurrences (changed alone, or started before the selection) move as single
  activities.
- **Checks.** Before anything changes: the Users admin area (route), the manage rule (`assertMayManageUser`), not the
  admin's own account, an inactive user (except through deactivate, which deactivates first), Edit on each module
  moved (403 on `owners.<module>`), each new owner an active user the admin may assign to (SEC-07) and not the leaver,
  something to move, no other active run. While it runs the runner needs the Users area (not Data); a module the admin
  lost Edit on fails its records ("You no longer have edit rights on contacts.") and the others carry on. A record
  someone else took over since the start is skipped ("Now assigned to …").
- **Deactivate and move.** `POST /:id/deactivate { transfer }` validates the transfer, then deactivates (unchanged
  transaction), then freezes the ids (an inactive user can't be given new records, so nothing is missed) and creates
  the run. A run that can't start then (another run started meanwhile, nothing to move) leaves the user deactivated
  and comes back as `transferError`.
- **Audit and notifications.** Starting writes a `User` `MASS_ACTION` entry (`outcome: 'queued'`) on the leaver's
  trail. When the run ends its `MASS_ACTION` entry (`entity: 'leaver'`, filed under `users`) adds the leaver, scope,
  owners and per-module counts `{ module: { succeeded, skipped, failed, moved? } }` (items, one count each; `moved`:
  occurrences a series item moved one by one, on top of its items), and the same entry goes on the leaver's
  User trail, which Users-area admins can read (MassAction entries are Monitoring's). Per-record bells stay quiet; each
  new owner who received at least one record (items that succeeded plus `moved`) gets one `records_transferred` bell
  ("52 records from Asha Rao were moved to you", body "40 leads, 12 contacts"; a system kind, always delivered), and
  the moved modules' caches are dropped whenever anything changed owner, `moved` included. Per-module counts are stored with the
  progress (`moduleCountsJson`), so they stay exact past the 500 kept details and across a resume. A run cancelled
  while nobody processes it (its process died) writes the same end entries, drops the moved modules' caches and sends
  the same bells (same dedupe key); one cancelled while still queued writes its end entries with zero counts, so the
  leaver's User trail never keeps a transfer "started" without an end.

### 5.8 Security alert sweep (in process, SEC-12, CRM-223)

Not a BullMQ queue: `startSecurityAlertSweep()` (`security-alerts/securityAlert.sweep.ts`) runs in the API (`app.ts`)
and in the standalone worker (`jobs/worker.ts`), next to `startMassActionResume()`: one sweep at start-up, then every
60 s (`setInterval(…).unref()`, stopped at shutdown before the workers). Each tick first takes `SET secalert:sweep
<token> NX EX 55`, so with Redis up one process sweeps per minute; without Redis every process sweeps and the alert's
unique dedupe key keeps one alert. For each counted rule that is on (§3.6) it runs one grouped query over the rule's
window on `AuditLog` (`[action, createdAt]` index): LOGIN_FAILED with `JSON_VALUE(changesJson, '$.reason')` in
(`Wrong password`, `Account locked`) per `ipAddress`, and DELETE of category DATA per `changedBy` (without the Activity
occurrences removed in the same request as an `ActivitySeries` DELETE / UPDATE: an `EXISTS` on the `[requestId]`
index), each `HAVING COUNT(*) >= threshold`; for every subject found it reads up to 20 sample ids (deletes: also the
count per module), with the same filters as the count, and raises the alert. The raise skips a subject alerted within
the cooldown (or the rule's window, when longer), so recounting the same window each minute never alerts twice for
the same events. The records opened rule (CRM-712) reads the day's `RecordOpen` rows by their clustered key, and the two
weeks before only for who is over its number. **Database cost:** three indexed range queries a minute (at most the rules' window, built-in 10 minutes, of
audit entries), plus a few small reads only when a subject is over a threshold; a tick never overlaps the previous
one. Errors are logged and the next tick tries again.

### 5.9 Record merge job and resume ticker (`crm-record-merge`, DAT-02)

`jobs/workers/recordMerge.worker.ts` runs `runRecordMergeJob(mergeId)`: it claims the `RecordMerge` row (status
`running` / `undoing`, heartbeat older than 2 minutes or unset, its own `claimToken`), then carries on from `phase`.
A merge: `move` (each relation in `TOP (500)` chunks, one transaction each, heartbeat and `movedRows` every 15 s) then
`finish` (one transaction: series templates, name links, labels, follow-ups, MERGE, `done`), then straggler sweep 1. An
undo: `undo_move` then `undo_finish` (§3.12). Writes check the claim token, so a run taken over by another process stops
instead of writing twice. A failure sets `failed` / `undo_failed` with `error`; `POST /api/record-merge/:id/retry`
puts it back and dispatches it. `startRecordMergeResume()` (in `app.ts` and `jobs/worker.ts`, next to the mass update
resume, every 30 s, Redis or not) re-dispatches stale runs and runs each due second sweep (`status = 'done' AND
sweptAt IS NULL AND finishedAt < now − 20 s`) under the merge's stored audit origin with source `JOB`;
`stopRecordMergeResume()` at shutdown.

### 5.10 Interrupted import sweep (in process, DAT-04)

`imports/importRun.sweep.ts`: `startImportRunSweep()` (in `app.ts` and `jobs/worker.ts`, beside the mass update and
record merge resume; now and every 60 s, Redis or not; `stopImportRunSweep()` at shutdown) reads the `queued` /
`running` ImportRuns not heard of for 5 minutes in pages of 20, oldest first (keyset on `createdAt`, `id`; at most 10
pages a pass), paging past the runs it leaves so a backlog of waiting jobs never hides a newer dead run (`heartbeatAt`, or `createdAt` for one that never started; a running
import writes its progress at least every few seconds) and settles each against its BullMQ job: a live job (`active`,
`waiting`, `delayed` …) is left alone; a `completed` job whose run wasn't told gets its result copied over; a `failed`
job marks the run `failed` with its reason; no job marks it **`interrupted`** ("The import stopped before it finished
…", `finishedAt` now). Without Redis only runs that had started are marked (a queued one may still be in the queue).
Imports are never resumed (a retry would create the rows already imported twice); rows written before the stop stay,
and "Undo this import" (§5.11) can remove them. Every write is conditional on the run still being active and stale, so
two processes sweeping at once settle a run once, and a job that runs after all (BullMQ moving a stalled job back)
still writes its outcome over `interrupted`. The same timer resumes import undos (`resumeStaleUndos`, §5.11): unlike
imports, undos are resumable.

### 5.11 Undo this import (`crm-import-undo`, DAT-04 PR D)

Admin › Data › Import history's **Undo** (API plan §2.11; spec decisions D12-D14) takes back what one import wrote,
within 30 days of its finish. The importer can undo their own import too (CRM-475): the same plan and runner through
`/api/import/runs/:id/undo` (`assertUndoAccess(run, user, own)`: own route = `requestedById` is the user, never a user
import), and the runner's per-chunk check accepts the user who asked when they hold the Data area **or** ran the import. There is no manifest table: every audit entry an import writes carries the import id as
`requestId`, and audit entries are kept forever, so `imports/importUndo.items.ts` reads them back. CREATE entries of the
import's module are the records to delete; UPDATE / STATUS_CHANGE / FOLLOW_UP entries on records the import did not
create (update rows, a contact import's primary-contact demotion, a quotation import's opportunity stage move) are the
changes to put back. Follow-up activities the import created are not items: the module's delete cancels them with their
lead / opportunity, and they stay with a record that is kept.

- **Plan** (`importUndo.plan.ts`, `GET /:id/undo`): refusals by state (still running, an undo running, already undone,
  over 30 days, user import), a `403` when the admin lacks module Delete (records to delete) or Edit (records to put
  back), then counts and samples: the created records' raw states, merges into them (`RecordMerge` survivors), later
  changes (one grouped `AuditLog` query per 1,000 ids: an entry after the CREATE from another request than the import
  or its undo; EMAIL_CHECK, PDF_GENERATED and the `job:lead-rating` ageing don't count), links made since
  (`importUndo.links.ts` `IMPORT_UNDO_LINKS`: one `UNION ALL` statement per 1,000 ids, ids as one `OPENJSON` parameter,
  live children with no CREATE under the import id; links by name, an organization's leads, only from children newer than the import), and each updated record read through its service and planned
  with `planUndo` (8 at a time). Nothing is reserved.
- **Start** (`importUndo.runner.ts`, `POST /:id/undo`): the plan again, then one conditional write queues the undo on
  the `ImportRun` (`undoStatus = queued`, the items frozen in `undoItemsJson`: reverts newest first (`u:<auditId>`),
  then deletes (`c:<recordId>:<createAuditId>`), options, origin, a request id kept across re-runs of the same import)
  and dispatches a `crm-import-undo` job (in process without Redis, detached from the request). A stale queued /
  running undo is resumed instead; a `partly_undone` / `undo_failed` one is planned and frozen again. Stale means a
  claimed undo with no heartbeat for 2 minutes, or one never claimed and queued over 2 minutes ago **while no other undo
  runs** (`liveUndoRunning`): in the concurrency-1 queue it may just be waiting its turn, so the plan, the start, the
  Audit Log's button and the resume sweep all leave it alone until then.
- **Runner**: claims the undo with `undoClaimToken` (unclaimed, stale after 2 minutes, or its own), heartbeat every 15 s,
  and works through the items from `undoProcessed` in chunks of 25 under the undo's origin (source `JOB`, route
  `job:import-undo`, the admin as actor) with notifications quiet. Before each chunk: the claim, a Cancel
  (`undoOptionsJson.cancel`), the admin still active with the Data area. Each item is checked again just before it
  acts: a revert goes through `revertEntry` (auditActions.service.ts, the Audit Log's own Undo: only fields still holding
  the imported value, as a REVERT, duplicate rules `changedOnly` with warns accepted); a delete re-reads the record
  (deleted, merged, converted, delete access, links since, changed since unless `deleteChanged`) and calls the module's
  `bulkRemove([id])`. A contact's primary-contact demotion goes back only while every live primary of its organization
  now is a record this undo deletes (making it primary again demotes them); otherwise `kept`. Progress (cursor, counts,
  details ≤ 500) is written after **every item**, only by the claim holder, so a resume re-runs at most the one item
  that was mid-write; that item finds its own REVERT / DELETE (this undo's request id, written since it was queued) and
  is counted as what it came to (`reverted` / `partial`, read back with `planUndo`; `deleted`), not `already`.
  The end (`undone` / `partly_undone` / `undo_failed`) drops the items, clears the claim, drops the touched modules'
  caches and writes one `IMPORT_UNDO` summary entry. Every item is idempotent (`findReversal`, a 404 or an already
  deleted record come back `already`), so a resume or a second undo carries on safely.
- **Cancel** (`POST /:id/undo/cancel`): a queued undo or one whose runner is gone ends `partly_undone` at once (with
  its summary entry, written under the Cancel request's own origin and the undo's request id); a running one gets
  `cancel`, `cancelledBy` / `cancelledById` and the canceller's request origin in its options and stops before its next
  chunk, writing the summary entry as the canceller (their IP and session, source `JOB`), never as the admin who
  started it.
- **Admin › Audit Log**: the `Import` / `IMPORT` entry's detail carries `actions.undoImport` from the run's state
  (`importUndoAvailability`); the dialog then reads the plan. Holiday imports write the same entry with no ImportRun and
  get `null` (`isImportHistoryEntry`: wizard modules and user imports only).

### 5.12 Work that goes back to its owner (in process, CRM-747)

`employee-360/employee360.giveBack.ts`: `startHandOverSweep()` (in the background jobs of `app.ts` and `jobs/worker.ts`; the
first run a minute after start-up, then every 10 minutes, one process at a time with Redis; `stopHandOverSweep()` at shutdown)
reads the open `HandOver` rows (database design §4.65) and gives back what is over (`giveBackWhatIsOver`):

- **Over** (`standingOf`, pure) = the first working day after the days has come, or the owner took their days out of office
  back. Rows made for those days (`ownDays`) follow them when they change. While the admin's *On leave* switch is on, nothing
  goes back. Saving the out-of-office days on My Profile runs it for that person at once (`followDaysOf`).
- **Goes back** through the module's own service, so history, calendar and dashboards follow; the change is by `system`. Only
  what is still with the deputy and not done: a finished activity, a closed ticket, and what was given to somebody else
  meanwhile stay where they are (`kept`), as does everything of an owner who no longer signs in.
- **Refused** by the record's own rules (it waits for an approval, say): the row stays open and the next run tries again.
- One notification tells the owner of all of it, and the deputies when it is before the day they were told (§5.1).

## 6. PDF generation

```mermaid
flowchart LR
    REQ["GET /api/quotations/:id/pdf"] --> RL["rate limit 30/min"]
    RL --> RES["resolve template<br/>(explicit, else first active by name)"]
    RES --> KEY["cache key = sha256(template id+published version+schema,<br/>record id+updatedAt, custom fields,<br/>company formats)"]
    KEY -->|hit| OUT["PDF bytes"]
    KEY -->|miss| CTX["module adapter builds plain context<br/>(quotationContext.ts)"]
    CTX --> REN["renderDocument → header/body/footer HTML"]
    REN --> CHR["Chromium page.pdf()<br/>semaphore, timeout"]
    CHR --> STORE["cache in Redis"] --> OUT
    OUT --> AUD["enqueue PDF_GENERATED audit"]
```

- Templates are **JSON documents** (`PdfTemplate.documentJson`): page setup, theme, and header/body/footer sections
  made of columns and blocks. The block model lives in `backend-crm/src/modules/pdf/document/` and is **copied** to
  `frontend-crm/src/lib/pdf-document/` by `npm run sync:pdf-document`, so the builder canvas renders with the exact code
  the server prints with. `validators/contractSync.test.ts` fails while the copies differ.
- Record drawer layouts follow the same pattern: the layout document (`backend-crm/src/modules/drawer-layouts/document/`)
  is copied to `frontend-crm/src/lib/drawer-layout/` by `npm run sync:drawer-layout`, and the same contract test guards
  the copy. Drawers read the saved layouts once (`GET /api/drawer-layouts`, TanStack Query, stale 5 min); a save or reset
  fires `notifyCrmUpdate('drawer-layouts')` so open tabs refetch.
- **Issuing company details (CRM-195):** a quotation's company block (`company.*` fields) prints the details of its
  Issuing Company from Admin › Company Details (`Company` rows, matched by name through `companyService.issuerFor`):
  name, address (street, "City - PIN", State), phone, email, GST Number, website, plus `companyPan` / `companyState`. A
  blank detail, or a quotation whose Issuing Company is none of our companies, falls back to the template theme's
  company details. The builder canvas does the same (`contextWithTheme`, keyed on `company.fromCompanyDetails`).
- **Company bank accounts (CRM-350):** each company keeps any number of bank accounts (`CompanyBankAccount`), one the
  default. The context carries the issuing company's active accounts as `company.bankAccounts[]` and the default as
  `company.bank.*` (the Company Bank group of Insert field: Account Name, Bank Name, Account No, IFSC Code, Type Of
  Account, Bank Address, UPI ID, SWIFT Code). The **Bank details** block (the module's group of the block palette, e.g. Quotation) prints
  the default account or all active accounts one under another, with its own row list (show / rename / drag to
  reorder; rows with no value are left out) and drops out of the PDF when the company has no account. The template
  preview's sample data has two accounts.
- **Terms set name (CRM-354):** the Terms block's Payment Terms and Terms & Conditions sections print the name of the
  set picked on the quotation (`terms.paymentTerms` / `terms.termsAndCondition`, options of the Form Builder's Terms dropdowns)
  per section option `nameDisplay`: `subheading` (bold line under the title, the default, also for older templates),
  `inTitle` ("Terms & Conditions – Export Terms"; with section titles off it falls back to the line) or `hidden`.
  Remarks has no set name. Set in the builder's Terms block settings under "Set name".
- **Section title colours (CRM-361):** the titled blocks (Terms, Bank details, Custom fields) share one heading style
  (`sectionTitle` in `render.ts`) and one settings control (`SectionTitleColorFields`): "Title colour" (`titleColor`,
  omitted = accent) and "Title background" (`titleBackground`, omitted = none, so older templates look unchanged).
  With a background the title becomes a padded band with the rule under it. Bank details / Custom fields show the
  two options only while their heading is filled in.
- **Empty line-item columns (CRM-347):** each Line items column has a "Hide when empty" option (`hideIfEmpty`;
  omitted = on for Description, Note and Discount, off for the rest, so older templates hide them too). A column
  that is blank, `-` or zero on every line item is left out of the table in the PDF and the builder canvas alike
  (`columnHidesWhenEmpty` / `isEmptyCell` in `render.ts`); the table stays 100% wide, so the other columns take the
  space. A table with no line items keeps all its headings. The block's own "Hide when empty" still drops the whole
  table when there are no line items.
- **Line-item product and GST columns (CRM-368):** the registry's line-item columns (`QUOTATION_LINE_ITEM_COLUMNS`,
  each in a `group`: Line item, Product or GST) add Discount Amount; the line's catalog product: Product No. (only
  while product numbers are shown), HSN Code, Product Category, Type, Manufacturer and one `productCustom.<fieldKey>`
  column per active product custom field (labels as in the Product Catalog; Cost / MSP are internal and not offered);
  and the line's GST: GST Amount, CGST Rate, CGST, SGST Rate, SGST, IGST Rate, IGST and Amount with GST (Taxable
  Amount + GST Amount). Per-line GST comes from `lineItemTaxes` (`lineItemMath.ts`): each rate's GST of the Summary
  Breakdown shared over that rate's lines in proportion to their Taxable Amount (so each carries its share of the
  Lump Sum Discount), rounded half up, the paisa left over on the last line of the rate, so the lines add up exactly
  to the totals (IGST holds plain GST while the company state isn't set, as in the totals). The new columns are
  `inNewTables: false`: a new Line items block still gets the usual ten, and the builder's **Add column** picker
  (grouped, searchable) adds any missing one; every column has a remove (×) button, and a column whose product custom
  field was deleted says so (the template can't be saved with it). They hide when empty by default; the GST ones
  drop out of quotations in another currency. Product values are read live from the catalog (deleted products
  included), so the PDF cache key's record time is the later of the quotation's and its products' `updatedAt`.
  Renaming a product custom field's key renames its columns in templates (published, draft and saved versions) and
  saved blocks (`fieldKeyRename.ts` `PDF_REFERENCES`); a quotation field's `custom.<key>` paths now follow into drafts
  and versions too.
- **Cell parts (CRM-369):** a line-item column prints its own value (`key`) and then its `parts`: more line-item
  values (any registry column key, product custom fields included), each `below` (a line of its own, 0.5 mm under)
  or `inline` (same line, after a space), with an optional label ("HSN: "), colour (omitted = the table's), size (% of
  the table's) and bold / italic. Empty parts print nothing; a column hides when empty only when its value and every
  part are empty. Edited in the Line items settings under each column ("Add more fields to this cell": add from the
  grouped picker, drag to reorder, remove). The old "Description under item name" switch is gone: new tables, and
  older ones that had it on with both columns shown, carry the Description as a part of Item Name (muted `#64748b`,
  90%), with the Description column kept in the table, hidden, so they print exactly as before.
  Since CRM-370 an `inline` part has a `separator` (≤ 10 characters, omitted = a space; the panel offers space, comma,
  dot, bar, dash, slash or nothing) and any part a `fallback` (≤ 40 characters) printed after its label when the line
  item has no value (omitted = the part is left out; a fallback doesn't stop the column hiding when empty).
- **Line items on the builder's page (CRM-370):** a click on a heading or cell of a Line items table selects that
  column (`builderState.focusedColumn`, kept only while its block stays selected): it is tinted on the page, and its
  row in the panel comes into view with its "Also in this cell" editor open (one column open at a time). On the
  selected table, a heading drags its column and a field printed in a cell drags that field; the panel's **Fields**
  chips (every registry column, grouped, searchable) drag onto any table through `BuilderDnd` (`line-item-field`
  source). Where it lands comes from the pointer (`canvas/lineItemsDom.ts`): in the heading row, the nearer side of
  the heading under it (a blue line); below it, that column's cells (tinted). `document/lineItemEdits.ts`
  `dropOnLineItems` applies the drop, tried first on a copy for its message: next to a heading a field becomes a
  column there (an existing hidden column of that field moves there and shows), a column moves, a cell's field
  becomes its own column; on a column's cells a field is added, a cell's field moves (keeping its look), and a
  column is folded in (its heading becomes the field's label, its own fields come along, duplicates dropped, at most
  8 per cell). The canvas finds columns by `th[data-col]` and position and a printed part as the cell's n-th
  `div` / `span` child among the parts that print for that line item (`cellPartPrints`), so the renderer's HTML (and
  the golden corpus) is unchanged. Touch drags start only on the selected table's headings and fields
  (`touch-action: none` there), 6 px of travel starts a drag, Esc cancels. Without dragging: the Columns list
  (drag or Alt + arrows), a chip's tap or Enter (into the selected column's cells, else a last column), and each
  part's Move menu (into another column, or a column of its own).
- **Table block (CRM-371):** a block (`type: 'table'`, any band) the admin builds cell by cell. `props.columns`
  (1–20, each an optional `widthPct` and look), rows in three parts, `head` (≤ 10, printed in `<thead>` so they
  repeat on every page when `repeatHead`), `body` (≤ 50) and `foot` (≤ 10, printed once after the body), every row
  one cell per column (`colSpan` covers cells to the right; `rowSpan` only in heading and footer rows; covered cells
  stay in the row, empty, and are left out when printed). A cell holds up to 8 parts, stacked like line-item cell
  parts (first printed part starts the cell, then `below` / `inline` with a separator, label, fallback, colour, size,
  bold / italic): fixed `text`; a record `field` (registry path); an `item` field of the repeating row (list field
  key); an `aggregate` (`sum` / `count` / `min` / `max` / `avg` of an item field, `currency` or `number`; items that
  print no value, such as GST columns of a line without GST, are left out, so an all-blank column sums to nothing).
  One body row may `repeat` over a list (`list`, optional `onlyWith` (only items with a value in that field: not
  blank, "-" or zero; CRM-373), `sortBy` / `sortDir`, `limit` ≤ 500, `emptyText` printed
  across the table when the list is empty; the builder keeps showing the row). Item fields only go in that row and
  aggregates only outside it. Looks merge column < row < cell (`align`, `valign`, `background`, `color`, bold,
  italic, size); table options: `borders` (grid / rows / outer / none) and `borderColor`, heading background and text
  colour (default the accent band), footer background, `zebra`, `fontSize` (0 = the template's), `cellPadding` (mm).
  Fixed table layout: columns keep their widths and long words wrap. Sums are added in whole paisa and printed in
  the record's currency with the company's digit grouping (`meta.numberLocale`: en-IN lakh / crore or en-US). The
  block counts as empty (Hide when empty) when its body prints no row (a repeating row without items, rows left out by
  Hide this row; since CRM-374, so a table with other body rows isn't empty just because its list is). A row that
  doesn't repeat can `hideWhen` `empty` (its record fields and sums all print nothing, "" or "-") or `zero` (nothing
  or a zero amount: a `…Formatted` field is zero when its number is) and is then left out of the PDF (the builder still
  shows it); texts don't count, rows a merged cell runs down over always print. A value part's label can have its
  own `labelColor` / `labelBold` (CRM-374). In the builder, cells carry
  `data-cell` and rows `data-row` (editor mode only). Structure rules are schema refinements (`checkTable`);
  `validateBlockRefs` checks lists, item fields, sort fields and record paths against the registry. Copies get new
  column, row, cell and part ids. Key renames (`custom.<key>`, `productCustom.<key>`) follow into table parts and
  sort fields. In the block palette's Basic group since CRM-372. A cell with nothing to print holds `&nbsp;`, so a
  blank row keeps a line's height.
- **Table editing on the page (CRM-372):** a click on a cell of a Table selects it (`builderState.focusedItem`, the
  cell id; every printed copy of it outlined). Under it a toolbar (a Popper following the cell) has Type text (cells of
  fixed text only), Row, Column and Merge menus and Clear; the panel's Table settings show the same actions as
  buttons, the cell's parts (text, record field, field of the repeating row's item, sum / count / lowest / highest /
  average outside it), reordered by drag and drop, each with label, "when empty" text, placement, separator and look,
  and the cell's own look (align, vertical align, background, text colour, weight, italic, size). On the selected
  table, the lines between columns drag to resize the two columns beside them (every column then gets a width), and
  grips on the selected cell's column and row drag to move them (rows also into the heading or footer). Keys while a
  cell is selected: arrows move between printed cells, Alt + arrows move its column / row, Enter or F2 (or a double
  click) types its text (Shift + Enter for a new line, Esc cancels), Delete clears it, Esc leaves it. Every change goes
  through `document/tableEdits.ts` `editTable` (insert / delete / move rows and columns, merge right / down, split,
  column widths, text, clear), run on a copy by `useTableEdit`: an edit that would leave the grid unsound
  (`tableIssues`) only explains why, e.g. "Split the merged cells in this column before moving it." Inserting a column
  makes room in set widths; merges that reach across an inserted / deleted row or column grow / shrink, and one
  starting on a deleted row or column carries on from the next. The canvas measures columns and rows from the cells'
  `data-cell` / rows' `data-row` as fractions of the table (`canvas/tableDom.ts`), so its overlays hold at any zoom.
- **Table settings (CRM-373):** with a cell selected, the panel's Table settings switch between four views. Cell: its
  parts and look, and merge / split. Row: insert / delete, which part of the table it is in (Heading / Body / Footer,
  through `moveRow`), whether it repeats for each entry of a list (list, "Only entries with", sort field and order,
  most rows, text when the list is empty; the `repeat` edit of `editTable`, refused with a reason when only one row may
  repeat, the row isn't in the body, or its list fields / the table's sums still need it; a repeating row stays in the
  body) and its look. Column: insert / delete, width (% of the table, empty = shares what is left; "Share widths
  evenly" clears them) and its look. Table (also shown with no cell selected): a style from `TABLE_STYLE_PRESETS`
  (`document/defaults.ts`: Accent heading, the new table's, Lines, Striped, Boxed, Plain grid, No lines; each sets
  borders, border colour, heading background / text, footer background and stripes, drawn as small previews;
  `tableStylePresetOf` marks the current one, any other change makes it "your own style"), then each of those
  settings, font size, cell padding, Repeat heading on every page and buttons adding heading / body / footer rows and
  columns. Looks merge column < row < cell, so each view's "default" option names where the value comes from.
- **Turn into table (CRM-374):** Details list, Bank details and Totals blocks have a "Turn into table" button in their
  settings: `document/convert.ts` `blockToTable` replaces the block (same id, style and Hide when empty; undo brings it
  back) with a Table printing the same text, which the admin then changes freely. Details list: label | field rows
  (label width and colour, bold values, borders), rows hidden when empty as before. Bank details: the title as a
  heading row across the table; the default account as label | `company.bank.*` rows hidden when empty; every account
  as one row repeating over `company.bankAccounts`, its details one under another as "Label: value" (labels in the
  label colour) with a line between accounts; the table always hides when empty, as the block printed nothing without
  an account. Totals: label | `totals.<key>Formatted` rows (amounts right, discounts with "- ", zero rows hidden
  where the block hid them, the grand total row in its highlight), the GST lines as a row repeating over
  `totals.taxRows` (only non-zero lines when the block hid zero rows) and the GST total hidden when zero (records
  without GST have none). `convert.test.ts` checks the printed text matches the block for GST split / IGST / unknown /
  another currency, one or no bank account; the golden fixture `synthetic-turned-into-tables` is
  `synthetic-summary-blocks` converted.
- **Layers panel and names (CRM-403):** the builder's left panel has a third tab, **Layers** (`panel/LayersTab.tsx`):
  the page as an outline of Header / Body / Footer → sections → columns → blocks (a section with one column lists its
  blocks directly). A row click selects the item and scrolls the page to it (`canvas/canvasDom.ts`; only the canvas
  scrolls, so a phone stays on the panel), hovering a row outlines the item on the page, and the row of the item
  selected on the page is highlighted and scrolled into view. Selecting never leaves the Layers tab
  (`builderState` `tabAfter`); the row's Settings button opens Styling. Rows are draggables and droppables of the
  builder's one `DndContext` with the same `DragSource` / `DropZone` data as the page, so a row drag moves sections
  (also to another band) and blocks (also to another column or section) under the same band rules, and the insertion
  line shows in the outline and on the page at once; the drag label now follows the pointer. Arrow keys walk the
  rows (← / → close and open), Enter selects, F2 renames; the selected row has Settings, Rename, Duplicate and Delete.
  Sections and blocks take an optional `name` (60 characters; `sectionName` / `blockName` in `document/defaults.ts`),
  typed in a Layers row (double-click, F2 or the pencil) or in the Styling header; it shows in the outline, on the
  page tag, in the breadcrumb and in version compare (a rename is a "name" change), follows copies, and is never
  printed. A pre-built layout or a saved library item placed on the page is called by its own name. Blocks set to
  hide when empty carry an eye mark, amber when the sample record leaves them empty.
- **Columns inside columns (CRM-404):** a **Columns** block (`type: 'columns'`, `props.columns` = one to four columns
  of the section kind: `widthPct`, style, blocks) puts a row of columns inside a column, so one part of a section can
  split again (an address beside a box of details, terms beside the totals) and a one-column block is a box around a
  group of blocks. A section's columns are level 1; Columns blocks nest down to level `COLUMNS_LIMITS.depth` (3), the
  schema refusing deeper ones in documents and saved items ("Columns can sit inside columns 3 levels deep at most").
  It prints as the same table row as a section (`render.ts` `columnsRow`), counts as empty when no block inside it
  prints (so its Hide when empty drops the whole group; `blockPrints`), and band rules, registry checks and widths
  adding up to 100% apply to the blocks inside (`walkBlocks` / `blocksIn` in `schema.ts`; a saved block is checked
  with `validateBlockRefs(…, deep)`). `cloneBlock` gives every nested column and block a new id; version compare
  (`diff.ts`) compares nested blocks one by one ("body section 2 › Columns, column 2"), a Columns block by its widths
  and column styles, and lists a new or deleted section / Columns block once, without its own blocks. In the builder
  the block is drawn as live columns (`Canvas.tsx` `ColumnsRow`, shared with sections: click, drag, resize bars and
  drop zones work the same at every level) and `state/docOps.ts` finds columns and blocks wherever they sit
  (`ColumnLocation.siblings` / `ancestors`; `setColumnWidths`, `resizeColumnPair`, `removeColumn` take a section or a
  Columns block; deleting its only column deletes the block). Drops are checked by `placeProblem` (band, depth) and a
  Columns block can't go into itself: no insertion line shows where a drop isn't allowed, and dropping there says why.
  Its own area is covered by its columns, so the 6 px at its top and bottom edge drop before / after it
  (`BuilderDnd` `collide`; outer block first where edges meet). The selected block's and column's toolbar has a
  "Select column / section / Columns block" button to step outwards, the Styling breadcrumb and the Layers outline
  show the whole path, and the block's settings reuse the section's layout presets and widths
  (`panel/ColumnsLayoutFields.tsx`). A press or key inside a block being typed in never drags a block around it
  (`ownAreaOnly`), and drop targets follow the real pointer, so they stay right after the page or the outline has
  scrolled during a drag. Golden fixture `synthetic-nested-columns`.
- **Column reorder, keyboard moves and touch drags (CRM-405):** a column is dragged along its own row by the handle
  of its toolbar on the page or by its row's grip in Layers (`DragSource` `canvas-column`; only column zones with the
  same `ownerId` take it; `DropTarget` `column` draws a bar at the column's side; `docOps.moveColumn`), and its width
  travels with it. **Alt + arrow keys** (`state/useMoveKeys.ts`, `docOps.moveSelectedByKey`) are the non-drag way:
  ↑ / ↓ move a block one place in document order (past its neighbour, into / out of a Columns block, on to the
  next section of the band), ← / → move it to the neighbouring column, ↑ / ↓ move a section (into the header or
  footer too when its blocks may print there; otherwise a note says why not) and any arrow moves a column along its
  row. They are off while typing and while a table cell or line-items heading is picked (there they move that row or
  column). Sensors (`BuilderDnd.tsx`): mouse and pen drag after 6 px (`MouseDragSensor`); a finger drags at once from
  a grip (`DRAG_GRIP_ATTR`: toolbar handles, Layers grips, which have `touch-action: none`) and after a 250 ms press
  anywhere else (`TouchDragSensor`), so a swipe over the page, the outline or the palette scrolls it. Handles with a
  drag of their own inside a block (resize bars, table grips: `OWN_DRAG_ATTR`) never start the block's drag.
- **Several items at once, copy and paste (CRM-411):** Shift / Ctrl + click (page or Layers row) adds a section or
  block to the selection or takes it out: builder state keeps `selection` (the item clicked last, which carries the
  toolbar) plus `also`, always of the same kind (sections with sections, blocks with blocks; columns never), and a
  Columns block is never selected together with a block inside it (`docOps.toggledSelection`). Dragging one of them
  carries all, landing side by side in document order (`moveBlocks` / `moveSections`, checked together by
  `placeProblemOf` / `blockedIn`); Delete, Ctrl + D and the toolbar / Layers buttons act on each
  (`state/useSelectionActions.ts`, keys in `state/useSelectionKeys.ts`); the Styling tab shows the style groups once
  and writes a change to every selected item (`ManySettings`). Alt + arrow keys stay one item at a time.
  **Ctrl + C / X / V** copy, cut and paste the selected sections or blocks through `state/clipboard.ts`: the browser's
  local storage (`crm.pdfBuilder.clipboard`), so a copy can be pasted into another template, in another tab too.
  What is read back is parsed with the document schema, gets new ids (`cloneBlock` / `cloneSection`), and goes
  through the same band and nesting checks as a drop; a copy from another module's template is refused. Blocks are
  pasted after the selected block (or at the end of the selected column / section's first column / last body
  section), sections after the selected item's section (or at the end of the body). Copying also works on a
  read-only (built-in) template.
- **Handles on the page (CRM-412):** the selected section, column or block carries a strip along each edge that is
  dragged to set the padding of that side, and one outside each edge for the margin (`canvas/SpacingHandles.tsx`;
  columns are table cells and have padding only). Values move in 0.5 mm steps up to the schema's 100 mm, Shift sets
  all four sides, the value shows while dragging and one drag is one undo step (`docOps.setSpacing`). The strips are
  placed in percent of the host element and their thickness in `mm`, and the drag is scaled by a 10 mm ruler measured
  on the page, so they hold at every zoom. An Image block has corner handles (`canvas/ImageResizer.tsx`) that set
  `widthMm` (and `heightMm` with it when a height is set, keeping the shape), never wider than the block's room; a
  centred image grows on both sides. Column resize bars move in steps of 5% (`WIDTH_SNAP`; Alt for any whole
  percent) and show both widths while dragging. All of them are marked `OWN_DRAG_ATTR`, so they never drag the block.
- **PDF pane (CRM-413):** the toolbar's **PDF** button opens `builder/PdfPane.tsx` in place of the old preview dialog:
  the real PDF of the document as it stands (unsaved changes included, sample data or the picked record) from
  `POST /api/pdf-templates/preview`, shown beside the page from `lg` up and as a full-screen sheet below. It marks
  itself **Out of date** as soon as the document or the record changes and keeps the last PDF until **Refresh**; with
  **Refresh as I edit** on it asks again 3 s after the last change (under the endpoint's 20 a minute; a refused or
  failed request shows its reason above the last PDF). A newer request aborts the one before it, and object URLs are
  released when replaced or when the pane closes.
- **Fonts (CRM-414):** `document/fonts.ts` lists the fonts a template can print in (`PDF_FONT_KEYS`: Noto Sans, the
  default, plus Inter, Roboto, Open Sans, Poppins, Montserrat, Noto Serif and Merriweather; each an `@fontsource/*`
  package of the backend, so nothing depends on fonts installed on the server). `theme.fonts` holds an optional `body`
  and `heading` key; a font left on its default isn't stored, so older templates print byte for byte as before.
  `bandBaseCss` puts the body font on each band and `headingFontCss` the heading font on Title blocks, section titles
  and address headings (only when it differs from the body). `document.ts` always embeds Noto Sans and adds the
  chosen fonts (`getChosenFontFaceCss`: regular, bold and italic, latin + latin-ext, base64, cached per font) to the
  page and to the first of header / footer that prints (Chromium lays both out in one frame document, so one copy
  serves both, and the band measuring page gets it the same way). The builder loads the same cuts for the canvas
  (`canvas/canvasFonts.ts`); Document settings › Theme has **Body font** and **Heading font** (Same as body).
  To add a font: add its key to `fonts.ts`, install its `@fontsource` package in both apps, import its CSS in
  `canvasFonts.ts` and run `npm run sync:pdf-document`.
- **Brand palette (CRM-415):** `theme.palette` holds up to 12 named colours (`{ id, name, color }`,
  `document/palette.ts`). Any colour in the document (`colorSchema`) can be `palette:<id>` instead of a hex value;
  `resolveColor` looks it up at render time, so changing the palette colour changes every place that names it. A
  colour whose palette entry is gone resolves to no colour (a border falls back to the default grey). Content that
  leaves its template has palette colours written out as hex by `withPaletteColors`: removing a palette colour
  (the document keeps looking the same), Save to library, and a paste into a template that doesn't have that colour
  (the clipboard carries the source palette). In the builder every `ColorInput` that offers Accent also shows the
  brand colours as swatches, as does the text toolbar; Document settings › **Brand colours** adds, names, recolours
  and removes them. Version compare lists added, renamed, recoloured and removed colours.
- **Text styles (CRM-416):** `document/textStyles.ts` names six styles (`h1`, `h2`, `h3`, `small`, `label`,
  `tableHeading`) with a default each (`defaultTextStyle`); a template's own versions live in `theme.textStyles`
  (`textStyleSchema`: font, size, weight, slant, colour, line height, letter spacing, case) and `textStyleOf` gives the
  one in force. Body text is the theme's base size, line height, text colour and body font. Where they apply
  (`render.ts`): a section, column or block that names one in `style.textStyle` (`styleToCss` writes it before the
  element's own properties, which win); a Title block follows `h<level>` unless it names another (`titleCss`, also
  used while the title is typed); labels (`labelCss`) and the heading cells of line items and tables follow Label /
  Table heading only once the template restyled them, so templates that never touch a style print byte for byte as
  before. A text style's font is embedded with the document (`chosenFonts`). Version compare names a changed or
  reset style.
- **Issuing company branding (CRM-417):** a `Company` can carry `logoAssetKey`, `sealAssetKey` (images in the PDF
  image store, uploaded through `POST /api/company-settings/companies/images`) and `brandColor`. The module adapter's
  `loadRecordMeta` returns them as `branding` (`issuerBranding`), and `withIssuerBranding` (`document/branding.ts`)
  puts them into the printed document's theme: logo, seal, and the brand colour as the accent, each only when the
  company has one. `theme.ownBranding` (Document settings › Company, "Use the issuing company's branding" off) keeps
  the template's own. Order when printing: issuer branding, then the app-wide company logo for a document still
  without one (`withCompanyLogo`). The branding is part of the PDF cache key, and a preview against a picked record
  applies it too. `theme.sealAssetKey` is the template's own seal; an Image block with `source: 'seal'` prints
  whichever seal is in force (nothing when there is none).
- **Field formats (CRM-418):** a printed record field (Field block, Details list row, a Table cell's field part) may
  carry an optional `format` (`document/fieldFormat.ts`): a date pattern, decimals (0 to 4), an amount with its symbol,
  its code or as a bare number, letter case, text before / after the value, and the text to print when the record has
  no value. The record context keeps the unformatted dates and numbers beside its texts (`PdfContext.raw[<path>]`), so
  the renderer can re-format them (`getFieldText`); a field without a format prints exactly as before. The builder edits
  it with the shared `panel/FieldFormatFields.tsx`. Fields placed inside rich text don't take a format yet.
- **Show / hide rules (CRM-420):** a section, a block, a Table block's row or column may carry `showWhen`
  (`{ action: 'show' | 'hide', when: <condition group> }`): it prints only when the record matches, or unless it does.
  The conditions are the shared condition engine's tree (§8 conditions core) on registry field paths
  (`document/showRules.ts` maps field types to the engine's kinds: text, number, date, yes / no). The server checks
  them against the registry on save (`pdf/showRules.ts` `showRuleIssues`, also for saved library items) and evaluates
  them when it prints (`showRuleEvaluator`, handed to the renderer as `RenderOptions.shows`): text is tested as it
  prints, amounts and dates from the context's `raw` values, date tests count from today on the business calendar
  (so the PDF cache key of a template with rules includes the day). A ruled-out table column drops its cells and a
  merged cell shrinks to the columns left; a row a merged cell runs down over always prints. The builder canvas draws
  every part whatever its rule (the PDF pane shows the result); the rule is edited in a dialog with the shared
  `ConditionBuilder` (`panel/ShowRuleField.tsx`) and marked in Layers. A rule without conditions does nothing.
- **Preview samples and preflight (CRM-421):** without a record, the builder draws the page and the PDF pane with
  one of five sample quotations picked in the toolbar (`PDF_SAMPLE_KEYS`: standard, long (40 lines), foreign currency,
  no bank / company details, almost empty; `sampleContext.ts` `sampleQuotationSource`, the same records the golden
  renders print). The toolbar's **Check** button counts the template's issues (`document/preflight.ts` `preflight`):
  errors are what the server refuses on save (`validateDocumentRefs` plus incomplete show / hide rules), warnings
  print but probably not as meant (empty body, section, text, Columns block or table, column widths over 100%, a
  removed brand colour, no line items table). A click on an issue selects its section or block.
- **Page flow (CRM-422):** a section's or block's style may set `breakBefore` (starts a new page), `breakAfter` (what
  follows starts one) and `keepWithNext` (`break-after: avoid`: it moves with what follows, like a heading with its
  table); `theme.minLines` sets `orphans` / `widows` for the bands (Chromium's default 2 when absent). Chromium's
  header and footer templates don't paginate, so these only act in the body. Edited in the Layout group of the style
  panel and under Document settings › Theme.
- **Letterhead and watermark (CRM-423):** `theme.letterhead {assetKey, pages: all | first}` is an uploaded image
  printed edge to edge behind the content. Chromium can't paint into the page margins from the body and its header
  template paints over the content, so `pdf/letterhead.ts` adds it after printing with pdf-lib: a content stream that
  draws the image stretched to the page goes before each page's own (WebP is turned into PNG with sharp). Templates
  set their margins so the content stays clear of its printed parts. `theme.watermark {text, color?, opacityPct,
  sizePt, angle, showWhen?}` is a fixed, centred box at the start of the body, which Chromium repeats on every page
  over the content (inside the margins); its show / hide rule works like a block's, and empty text prints nothing
  (Check warns). The builder canvas shows the letterhead as the page background and the watermark over the first page
  (clicks go through it). Both are edited under Document settings › Letterhead / Watermark.
- **QR code / barcode block (CRM-425):** `type: 'code'`, `kind` `qr` (error correction M, UTF-8, the
  `qrcode-generator` package) or `code128` (encoded in `document/codes.ts`: set B, set C for runs of digits; printable
  ASCII only). `value` is text with `{path}` fields that go in as data (`codeText`: the context's `raw` value when
  there is one, so numbers are plain and dates YYYY-MM-DD; otherwise the printed text). When the value is a link
  (`scheme://…` or `mailto:`), what the fields fill in is percent-encoded, and so are spaces typed in it (CRM-748,
  `fillCodeValue`; `@` stays, as UPI links write it, and a field in the host place keeps its slashes); other text goes
  in unchanged. Drawn as SVG with its white
  quiet zone (4 modules for QR, 10 for barcodes) by the shared render code, so the canvas and the PDF match. A code
  with nothing to encode, or a barcode of text it can't carry, prints nothing (the builder shows why); save checks
  the fields it names and Check warns about fixed text a barcode can't hold.
- **First / last page footers (CRM-426):** a footer section's `pages` (`first`, `last`, `notFirst`, `notLast`; none =
  every page; a one-page PDF's page is first and last) makes it print on those pages only. `renderDocument` then
  gives the footer of the pages in between plus `footerPages {first, last, only}`, and the renderer prints the body
  once more with each other footer it needs and swaps that print's first / last page in (`renderer/pageFooters.ts`,
  pdf-lib). Every print keeps the bottom margin of the tallest footer, so their pages break alike (if they don't,
  the main print is kept and a warning logged). Only footer sections take `pages` (save refuses it elsewhere; the
  builder drops it when a section leaves the footer); the canvas shows every footer section with its pages tag.
- **Sales person's signature (CRM-428):** a Signature block's `source: 'salesPerson'` prints the record's sales
  person's signature (`Users.signatureAssetKey`, uploaded on My Profile › Signature for PDFs into the PdfAsset store)
  instead of its own upload. The quotation context carries `salesPerson.signatureAssetKey`; `collectRecordAssetKeys`
  lists such images once the context is built, and the record meta's `signatureAssetKey` is in the PDF cache key. A
  sales person without one prints blank space (the canvas names what goes there). The issuing company's seal prints
  from Admin › Company Details through an Image block (CRM-417). Deleting a PDF image is refused while a user signs
  with it.
- **Locked parts (CRM-430):** a section or block can be locked (`locked: true`, optional, printing ignores it) from
  its toolbar on the page, its Layers row or the settings header. Everything inside a locked section or Columns block
  is locked with it. The builder reducer applies each edit and drops it when `lockViolation` (document/locks.ts) finds
  a locked part changed or removed, with a "… is locked. Unlock it to change it." note, so no tool gets round a lock;
  moving other parts around it is fine. The UI also holds back: no drag grip, Delete, Rename, spacing / resize handles
  or inline text editing on a locked part, Alt + arrows say it is locked, and its settings show greyed out (`inert`)
  under an Unlock notice. Anyone who can edit the template can unlock (it guards against accidents, it is not a
  permission). Version comparisons list "locked" / "unlocked".
- **Synced library items (CRM-431):** "Save to library" can save a section or block as **synced**: the part it was
  saved from and every copy placed later carry `synced: { itemId, revision }` (a library item never holds links).
  A copy is edited like any part; its settings show a Synced notice comparing it with the item (`sameAsItem`: ids,
  names, lock and link aside; brand colours compared as plain colours): Same / Changed here (Update everywhere, Undo
  my changes) / Newer version in the library (Get latest) / item deleted; Detach always. Update everywhere
  (`PUT /api/pdf-saved-items/:id/sync`) stores the copy as the item's next revision and `applySyncedItem` puts it into
  every other template of the module that uses it, keeping each copy's id and lock: published documents get a new
  version, drafts are updated; the sending builder keeps its own copy and saves it as usual. A copy based on an older
  revision is refused (`409 SYNC_CONFLICT`). The page and Layers mark synced parts. `cloneSection` now keeps a
  section's show / hide rule, footer pages, lock and link on duplicate / paste (it used to keep only name and style).
- **Starter gallery (CRM-432):** New template opens a gallery: Blank, the module's built-in (system) templates and
  the **starters**, each card showing its first page drawn small with the standard sample data (`TemplateThumbnail`:
  `renderDocument` in the browser, `pdf` mode, cut after one page, on a `light` page). Starters are designs kept in
  code (`systemTemplates/starters.ts`: Tax invoice style with a GST-by-rate Table, Proforma invoice with a UPI QR
  shown only for a rupee quotation with a UPI ID, Export (USD) without GST columns, Service quotation with a customer
  acceptance block, AMC quotation with a coverage box), never stored as templates nor seeded; `GET
  /api/pdf-templates/starters?module` builds them fresh. Picking one opens the builder on
  `/admin/pdf-templates/new?module&starter=<key>` with a copy named after it; nothing is stored until the admin saves.
  The golden corpus renders every starter (`starter:<key>`), and a test checks each against the field registry and
  the Check panel (no warnings).
- **Template files (CRM-429):** Admin › PDF Templates exports a template as one JSON file (`<name>.pdf-template.json`,
  `GET /api/pdf-templates/:id/export`): `format: 'nandini-crm/pdf-template'`, `formatVersion` 1, the template's name,
  module and description, the published document (or, from the row's menu when there is one, the saved draft) and
  every uploaded image the design uses (`collectDocumentAssetKeys`) as base64; images the store no longer has are
  left out, and issuing-company links and saved items are not carried. Import (header button, `POST /import`, its
  own 30 MB body limit, at most 20 images) refuses a non-template file and a newer `formatVersion`, checks the design
  against this CRM's fields like any save **before** storing an image, then per image: the same picture under the
  same key is reused, a free key is kept, a key held by another picture (or not valid for uploads) gets a new key
  and `renameDocumentAssetKeys` rewrites the design. The new template is inactive, named as in
  the file (" (Imported)", " (Imported 2)" … on a clash), published as version 1 with note "Imported from a template
  file"; the list opens its preview and says which images it added, reused or lacked (those print blank). Audited
  `EXPORT` / `IMPORT` on the template.
- **Lists (CRM-371):** the field registry's `lists` say what a Table row can repeat over: `lineItems` (Row No. plus
  every line-item column, product custom fields included), `gstRates` (GST by rate, the Summary Breakdown's rates
  lowest first, with the same keys and labels as the line items' GST columns: GST, Taxable Amount, CGST Rate, CGST,
  SGST Rate, SGST, IGST Rate, IGST, GST Amount, Amount with GST; empty in another currency), `company.bankAccounts`
  (the issuing company's active accounts), `totals.taxRows` (the totals' GST lines, "Add: IGST" or "Add: CGST" and
  "Add: SGST" over every rate: GST Line, Amount; none without GST; CRM-374) and `customList` (Field Name / Value of
  filled-in custom fields). Every
  list has the virtual `rowNo` (1, 2, 3… after sorting and the limit). Number / currency fields can be summed.
- **Document versions and upgrades (CRM-369):** `DOCUMENT_VERSION` is 4. `document/upgrades.ts` holds every upgrade:
  block steps (`upgradeBlock`: CRM-111 line-item columns and totals rows, CRM-369 Description under name → part,
  CRM-573 old GST paths `customer.gstNo` / `company.companyGstin` → `customer.gstNumber` / `company.companyGstNumber`,
  CRM-588 `dropRetiredFields`: references to fields whose column is gone, `RETIRED_FIELD_PATHS` =
  `opportunity.opportunityName` (CRM-586) and `quotation.subject` (CRM-588), are taken out: list entries naming one
  (rich-text fields, table cell parts, details rows, show / hide tests) are dropped, `{path}` placeholders lose it, and
  a Field block printing one becomes an empty Text block that keeps its place, look and rule),
  run by `blockSchema` on every block of a document or saved library item, each recognising the old shape so it is
  safe to run twice; and document steps (`DOCUMENT_UPGRADES`, run once each from the stored `version`, 1 when
  missing; 1 → 2 also fills `page.headerOn` for headers saved before CRM-348; 2 → 3 (CRM-573) moves the theme's
  company GST Number key and the GST paths to their GST Number names and relabels the old default "GSTIN" labels; 3 → 4 (CRM-588) runs `dropRetiredFields` on the whole document, theme PDF
  properties included), run by `documentSchema`. Stored JSON is
  upgraded when read and saved in the new shape on the next save; published versions keep their original JSON
  (`schemaVersion`). A document newer than the code is refused. Built-in templates upgrade to exactly their current
  layout, so the seed writes no new version, and all golden renders stayed byte-identical.
- **Admin › PDF Templates list (CRM-324):** clicking a row opens `PdfTemplatePreviewDrawer` (right drawer, full width
  on phones): the saved template printed with sample data through `POST /api/pdf-templates/preview` (the builder's
  PDF pane), cached per template version (`queryKeys.pdfTemplates.preview(id, updatedAt)`), with Open PDF and a link
  to the builder. Only editable (custom) templates show the Edit (pencil) action; system templates are read-only and
  show none (the drawer's "View in builder" opens them read-only). Every template has Delete, system ones included
  (CRM-765): the boot seed (`ensurePdfTemplatesSeeded`) skips a deleted system template instead of restoring it.
  Each row's History (info) action opens `PdfTemplateHistoryDrawer`: the template's audit trail
  (`GET /api/audit-logs/pdf-templates/:id`, admins only) in the shared `AuditTrailTimeline`, newest first (CRM-330;
  this replaced the list's date columns, and migration `20270212090000_drop_pdf_template_active_dates` drops the
  `activatedAt` / `inactivatedAt` columns CRM-326 added).
- **Tall headers and footers (CRM-333):** Chromium prints the header / footer templates inside the top / bottom page
  margin and starts the body at that margin, so a band taller than its margin would cover the top (or bottom) of the
  body, while the builder canvas simply stacks the bands. Before printing, `puppeteerRenderer.ts` lays the wrapped
  header / footer out at the page width (`renderer/bandFit.ts`), measures them and grows the top / bottom margin to
  `content + 5.4 mm Chromium inset + 2 mm gap` when that is larger (`document/bandFit.ts`: `fitMarginsToBands`,
  shared with the canvas). Bands that fit keep the template's margins. The canvas shows a "Taller than the top margin"
  warning on the band when this happens, with the margin the PDF will use.
- **Header on the first page only (CRM-348):** `page.headerOn` is `everyPage` (default; stored templates without the
  key parse to it) or `firstPage`, set in Document settings › Page › "Show header on". A first-page-only header is
  not given to Chromium: `renderDocument` puts it at the top of the body and returns `firstPageTopMm`
  (`header offset + 5.4 mm`, `bandFit.ts` `firstPageTopMm`, the spot a repeating header prints at), which
  `buildHtmlDocument` prints as `@page:first{margin-top:…}`. Later pages keep the template's top margin and reserve
  nothing, and the margin is never grown for it (no amber warning). The canvas draws it inside the body's page-break
  guides from that same top. A page number block can't sit in such a header (validation issue): Chromium only fills
  page numbers in its own header / footer.
- **Draft and Publish (CRM-366):** printing reads only `PdfTemplate.documentJson`, the published document. The builder's
  **Save draft** (Ctrl+S, `PUT /:id` with `document`) writes `draftJson` instead (a document equal to the published one
  clears it), so a half-finished edit never reaches a customer's PDF; name, description and active still apply
  at once. **Publish** (`POST /:id/publish`, with the builder's document so unsaved edits go too, and an optional "What
  changed" note) copies it to `documentJson` as the next `PdfTemplateVersion` row and clears the draft; **Discard draft**
  drops it. Creating or duplicating a template publishes its version 1 (a duplicate copies the published document);
  the seed writes a changed built-in layout as a new version. The builder opens the draft when there is one and shows
  "Published vN", a Draft chip and a banner (who saved it, when, "PDFs print version N until you publish"); the list
  has a Version column (vN + Draft) and its preview drawer switches between the published version and the draft. The
  PDF cache key holds `publishedVersionNo` and the document schema version instead of the row's `version`, so saving a
  draft or renaming doesn't throw cached PDFs away. Version history, restore and compare build on the version rows
  (CRM-367).
- **Version history (CRM-367):** the History drawer (list row action, and History in the builder) has two tabs.
  **Versions** lists the unpublished draft and every `PdfTemplateVersion` (who, when, note, "Printing" on the one that
  prints). **Compare** opens two versions (or a version and the draft) side by side, each printed with sample data
  through the preview endpoint, next to "What changed": `diffDocuments` (`document/diff.ts`, shared with the
  frontend) lists page setup, theme and company details with old → new values, and sections and blocks added,
  removed, changed (which parts) or moved, matched by id; a block that only shifted because another moved is not
  flagged (longest increasing run). On phones the two PDFs and the list are tabs of a full-screen dialog. **Restore**
  puts a version into the draft, or publishes it again as the next version ("Restored version N") to take back a
  change that printed wrong; built-in templates can be compared but not restored. **Change log** is the audit trail.
- **Golden render tests (CRM-365):** `src/modules/pdf/golden/` holds a corpus of stored templates (`templates/*.json`,
  raw v1 JSON that is never upgraded on disk, so every run walks the same upgrade path a stored template does) next to
  the live system templates. `golden.ts` renders each one against five fixed quotations (sample, 40 lines over several
  pages with IGST, USD, no bank accounts, nearly empty) in `pdf` mode (the whole Chromium input from
  `buildPdfRenderInput` in `document.ts`, the same function `pdfRender.service` prints with; fonts left out) and
  `editor` mode (the builder canvas), and `golden.test.ts` compares sha256 hashes with `golden/expected.json`. Any
  change that alters a printed byte fails the suite. `npm run pdf:golden -- --dump <dir>` writes the outputs to diff two
  commits; `-- --update` accepts an intended change (commit `expected.json` with it). `npm run pdf:export-templates`
  (read only, production `.env`) writes the admins' own templates and saved items as corpus files, with company details
  and typed words blanked out unless `--keep-text`; copy them into `templates/` and `--update` on a known-good commit.
- Module support is pluggable through `moduleAdapters.ts` (`QUOTATION`, `CONTRACT`, and since CRM-442 `OPPORTUNITY`,
  `LEAD`, `ORGANIZATION`, `CONTACT`, `TICKET`, `DEVELOPMENT_PROJECT`). The renderer sits behind the
  `PdfRenderer` interface, so Puppeteer could be swapped for e.g. Gotenberg.
- **The browser is not kept for good (CRM-769).** Chromium is launched by the first render and used to stay until the
  API stopped: one quotation PDF in the morning left about 280 MB of browser processes beside a 300 MB API all day.
  `IdleClose` (`renderer/idleClose.ts`) counts the renders and health checks using the browser (waiting in the
  semaphore counts) and, `PDF_BROWSER_IDLE_SECONDS` (default 300, 0 = never) after the last one finished, closes it;
  the next render launches it again (0.3 s on the test machine), exactly as after a crash. A browser closed this way
  is not logged as "disconnected". Measured: 636 MB after a PDF, 320 MB once the browser has closed. Repeated prints
  of an unchanged record never reach the browser at all (the Redis cache above).
- **Contract PDFs (CRM-433):** `GET /api/contracts/:id/pdf` (`registerRecordPdfRoute(router, 'CONTRACT')`), Print / PDF
  on the contract page header and drawer (Preview opens the PDF in the browser's own viewer, CRM-578). `contexts/contractContext.ts` builds the
  context: `contract.*` (number, title, status, value, type, start / end date, period, renewal reminder, opportunity,
  Tally serial, invoice no / invoice date / bill amount, description), the customer (`customer.*`, same keys as quotations, with
  the organization's GST Number and billing address), `contractManager.*` (also exposed as `salesPerson`, so a Signature
  block set to the owner prints the manager's own signature), custom fields (`custom.<fieldKey>`, renamed with the
  form field like quotations') and empty line items / totals / terms. Company details, branding and bank accounts are
  the main company's (`companyService.principalIssuer()`, kind principal), else the template's. The registry says
  which record blocks a module has (`recordBlocks`: Line items, Totals, Amount in words and Terms are quotation-only;
  `validateBlockRefs` refuses them elsewhere), which fields new Field / Details list / code blocks start with
  (`recordFields`) and what its owner is called (`ownerLabel`); the builder's palette, pre-built layouts
  (`layoutsFor(module, registry, factory)`), record picker, sample list (`pdfSamplesFor`: no foreign-currency sample)
  and settings wording follow them. The built-in **Contract** template (`systemTemplates/contract.ts`) is the module's
  default candidate; golden renders `system:contract-standard/*` use four contract samples.
- **Record PDFs for six more modules (CRM-442):** Opportunity, Lead, Organization, Contact, Ticket and Development
  Project records print the same way: `GET /api/<module>/:id/pdf`, Print / PDF in the record page header and drawer,
  Preview in the browser's own PDF viewer (CRM-578). `contexts/recordContext.ts` holds the shared pieces:
  `RecordSource` (values typed as text / date / wall clock / amount / number / list / yes-no, formatted by
  `formatRecordValues` into `record.*` and `<alias>.*` plus `raw`), `assembleRecordContext`, the sample builder
  (`sampleRecordSource`: standard, long, no bank, almost empty) and `recordPdfAdapter`. Each module's
  `contexts/<module>Context.ts` loads the row (with its access check), the customer (organization, primary contact,
  GST Number, billing / shipping address), the owner (`assignedTo.*`, a development project's `developer.*`; both also as
  `salesPerson` for the Signature block) and custom fields (`custom.<fieldKey>`). An opportunity also prints its
  products like a quotation (line items with a Tally serial no. column, totals, amount in words; no terms, always INR).
  Built-in templates live in `systemTemplates/records.ts` (a ticket's is the **Service Report**); long texts print in a
  group with a "not empty" show rule. Golden renders `system:<key>/*` use the four record samples (316 renders).
- **PDF properties and bookmarks (CRM-434):** every PDF goes through `finishPdf` (`pdf/finishPdf.ts`, one pdf-lib pass
  after Chromium, also drawing the letterhead): Title (shown in the viewer's title bar), Author and Subject from
  `pdfInfoOf(document, module, context)` (`document/pdfInfo.ts`): the template's `theme.pdfInfo` texts with `{path}`
  fields, else the module default (`DEFAULT_PDF_INFO`: author `{company.companyName}`); a title the template leaves
  out (or that prints empty) is the record's file name without `.pdf` (Admin › Document Series › File names,
  CRM-578, passed in as `fileTitle`; a builder preview on sample data is titled "Preview"); separators an empty field
  leaves are dropped and an empty result leaves the property out; Creator and Producer are "Nandini CRM". Unknown fields are
  refused on save. A Title block with `bookmark: true` prints as `role="heading" aria-level=<size>` (same look), and
  `buildPdfRenderInput` then asks Chromium for its outline (`outline: true`, tagged PDF), so the PDF gets nested
  bookmarks; titles in the header / footer can't be (Check warns). Pages swapped in for first / last page footers
  keep their bookmarks (`pointOutlineAt` in `renderer/pageFooters.ts`). Builder: Document settings › PDF properties
  (with the preview record's result) and the Title block's "PDF bookmark" switch. Both are opt-in, so existing
  templates print byte-identical HTML.
- **Adding a module:** add it to `PDF_MODULES` (backend `pdf.types.ts` and frontend types), give it fields in
  `fieldRegistry.ts` (`MODULE_FIELDS`: groups, lists, `recordBlocks`, `recordFields`, `ownerLabel`), a context adapter
  (`loadRecordMeta` with the record access check, `loadSource`, `buildContext`, samples) registered in
  `moduleAdapters.ts`, `registerRecordPdfRoute` on its router, its `PDF_REFERENCES` entry in `fieldKeyRename.ts`, at
  least one system template, its golden contexts, its `RECORD_ENDPOINTS` entry (frontend `pdfTemplate.service`), the record picker source and
  the layout words in `layouts.ts`.
- The README's PDF section still mentions Handlebars (`templateEngine.ts`, `sanitize.ts`); those files no longer exist —
  the block document model replaced them (migration `20261112000000_pdf_block_documents`).

## 7. Cross-cutting business features

| Feature | How it works |
| --- | --- |
| **Form customisation** | `FormFieldDefinition` rows per module describe every field (label, tab, section, order, size, required, visibility). Custom fields (`cf_*`) store values in each record's `customDataJson`. Dropdowns are `DropdownCategory` + `DropdownOption`. Built-in defaults live in `formConfig.defaults.ts` and are inserted at startup if missing. Field tiers (locked / default-required / free) are described in [field-locking-policy.md](field-locking-policy.md). |
| **Document numbering** | `DocumentSeries` per module + `DocumentSeriesSettings` (company prefix, separator, financial year). `generateDocumentCode` builds e.g. `NIPL/L/26-27/1004`; modules without a series keep `LD-0001` style codes, which the UI hides. |
| **Soft delete** | Core entities set `isDeleted` / `deletedAt`; lists and lookups always filter `isDeleted = false`. |
| **Denormalised names** | Contacts, opportunities, quotations, tickets and contracts store the organization/contact *name* next to the id (for sort/search). `shared/nameSync.ts` writes renames through to all live linked rows in the same transaction. City names are written through the same way when an admin renames a city. |
| **Audit trail / revisions** | Every create/update/delete stores a field-level diff in `AuditLog` (append-only ledger table, kept forever, with who / where / how per entry — [database design §4.16](database-design.md#416-auditlog)); `GET /api/audit-logs/:entityType/:entityId` turns it into a revision timeline. `GET /api/admin/audit-logs` queries the whole log for admins (filters, keyset paging, labelled entry, facets, stats, per-user activity for the Users tab) for Admin › Audit Log. From an entry an admin can **undo** an update (the `from` values go back through the module's own update, inside `runAsRevertOf` so its entry is written as `REVERT`; fields changed since are left alone) or **restore** a deleted record (`<module>Service.restore`, uniqueness checked again), each once; **export** the current filter to CSV / Excel; and **verify integrity** against ledger digests kept outside the database ([build plan Phase 11](build-plan.md)). |
| **Global search** | One query per category (leads, opportunities, quotations, organizations, contacts, tickets, contracts, products), run in parallel, not row-scoped (modules the role can't view come back empty), with smart detection of entity codes, phone numbers and GST Number prefixes. Which modules (and their order), which fields of each (built-in and custom) and how many suggestions each shows are set in Admin › Customization › Global Search (§8.60); the built-in setting is exactly the search described here. Navbar suggestions read only each module's suggestions (3 by default). The results page reads at most 1,001 ids per module in one query, which also gives the match count capped at 1,000 and a `more` flag ("1,000+"); there is no exact COUNT (CRM-161). Matching stays `contains` (`LIKE '%…%'`, no full-text catalog, which not every SQL Server install has); record numbers and GST Numbers match by prefix. **Trigram index** (code review P1, CRM-522): free text of 3+ printable ASCII characters without `%`, `_` or `[` (not numbers, phones, codes, GST Number / PAN) is first looked up in `SearchGram` (database design §4.60), kept by triggers: per module, `indexCandidates` counts how many records hold each trigram (capped at 5,001), takes the rarest, and reads the records holding it that also hold up to 11 other trigrams, plus records whose text the index can't cut (non-ASCII marker). Those ids (at most 1,000) are added to the module's `where` as `id IN (…)`, so the same `contains` test decides the results; no candidate means no read. When the rarest trigram is in more than 5,000 records or more than 1,000 records hold them all (short, common text such as "lead"), the search reads as before. Measured on 100,000 leads (SQL Server Express): "lead 9999" 226 → 40 ms, "nandini infosys" 300 → 24 ms, a word no record has 405 → 11 ms, "lead" 121 → 114 ms (no index); an equivalence check of 78 searches over records with emails, sub-opportunities, edits, deletes and non-ASCII names gave identical results. |
| **Table filters** | Each user's recent (last 10) and saved filters per module are stored in `TableFilter`. The Filter dialog's fields come from the module's form config (every active, visible field, numbers / amounts as at least / at most / exactly, countries as a country list), plus every list column that isn't a form field through the column's `filter` spec (`DataTableColumn.filter`, e.g. the lead Rating, Quote Created / Sent, Grand Total, record numbers), plus the audit fields (Date Created / Modified, Created By, Age, Unmodified Since). A column without a spec is logged in development, so the dialog stays in step with the table (as of 2026-11-27). |
| **List table scrolling** | List pages scroll as a whole (`TablePageScrollContext` from `CommonMasterView`): the table grows with its rows, its header docks under the navbar (`usePageScrollHeader`) and, with a mouse or trackpad, its horizontal scrollbar is a rail pinned to the bottom of the window (`useStickyScrollbar`, a `position: sticky` box kept in step with the table) instead of sitting under the last row. Touch screens keep swiping the table. The table card uses `overflow: clip` so the rail can stick (as of 2026-11-30, CRM-171). |
| **Email verification** | Free checks (syntax, typo of a common provider, disposable domain, DNS — the domain lookup is cached in Redis for a day) then QuickEmailVerification for the mailbox. **The database is the record of checked addresses**: an address saved on any lead / contact / organization with a result is never sent to the provider again from a form or a save, and there is no periodic re-check. Invalid addresses are never stored: the form refuses to save once its on-blur check said "invalid" (toast, no second call), and the save check rejects them server-side. No Redis cache of results; a 30-minute in-process memory of recent provider answers makes the on-blur check, the save check and the post-save background check of one new address cost one credit (lost on restart or across API instances, costing at most one extra credit). An address whose result is `invalid` is never emailed (customer email draft, workflow Send email) nor used as a calendar attendee; there is no separate bounce flag (the "Invalid Bounce" checkbox was removed in CRM-571, its rows became `invalid` / `marked_bounced`). Admins re-check addresses in bulk under Settings › Email Validation, and can mark risky / invalid ones valid or remove them; an `EmailValidationRun` is processed in the API process (one run at a time, cancellable, resumed at startup). Small runs call the single-address API per address and stop when the provider runs out of credits. Runs of at least `EMAIL_VERIFICATION_LIST_API_MIN` (default 1,000, the provider's own cut-off) use its **List API**: the free checks run first (8 at a time, failures decided for free), the rest are uploaded as one CSV (`POST /v1/bulk-verify`; credits for the whole list are taken at upload, "unknown" results refunded), the job is polled (`GET /v1/bulk-verify/status/{id}`, every 2 / 5 / 15 min by list size; no callback URL, so the API needn't be reachable from the internet; status `ready` = waiting for credits), then the safe-to-send / valid / invalid reports are downloaded and written onto the records (safe to send = valid, valid only = risky, invalid = invalid, unknown = undecided; reasons from the full report when its columns are recognised) and the job is deleted at the provider. **Every result that changes an address on a record is audited** (`EMAIL_CHECK` on the record, from / to result + reason; bulk runs by the admin who started them with the run id as request id, the post-save check by `system`; re-checks that confirm the stored result write nothing). Env: `EMAIL_VERIFICATION_ENABLED`, `QUICKEMAILVERIFICATION_API_KEY` (a fallback since INT-07: a key saved on Admin › Integrations wins, §8.25), `EMAIL_VERIFICATION_LIST_API_MIN`. |
| **Activity write path** (as of 2026-11-26, Calendar Phase 2 P2-3a) | Activity **inserts and updates**, CRM and system, go through two functions in `activity.service.ts`: `insertActivityRow` and `updateActivityRow` (links, owner, attendee sync, completion stamps, `remindAt`, `revision`, audit), told who writes by an `ActivityWriter` (`actor` username, `user`). Delete, bulk delete and restore write the row themselves but call the same write hook (below). Three writes bypass both the functions and the hook: an invitee's RSVP (`respond`, attendee row only; it still runs the post-commit step), the organization / contact rename write-through (`shared/nameSync.ts`, `updateMany`) and the reminder claim (`notification.reminders.ts`, `reminderSentAt` only). CRM saves (`activityService`) pass the signed-in user: the form-configuration check, the past-start rule, the active-owner check, the related-record access check and the activity's locks apply. **System writes** (`activity.system.ts`: `insertSystemActivity` / `applySystemPatch`, for follow-up activities (P2-4), calendar changes (P2-5) and imports (P2-8)) pass `user: null`: the owner is taken verbatim (a lead owned by a deactivated user still saves), and the past-start, admin-required, related-access, deleted organization / contact (a system write copies the links of the record it mirrors; as of 2026-11-26, P2-4) and lock checks are skipped; locking, schedule rules, attendee checks, audit (`changedBy` = actor), `revision` and `remindAt` stay. Only system writes may set columns the API can't (`rowData`, typed `ActivityRowData`: every column except the API's fields and the computed ones, so P2-4's `origin` and P2-8's organizer columns (`iCalUid`, `syncKey`, `organizerEmail`, `organizerName`, `externalOrganizer`; no migration of their own) join it) and re-align `createdBy` on a patch; both land in the row before the audit entry and the hook. They run inside the caller's transaction with configuration loaded before it (`loadFollowUpContext()`: activity config + calendar settings). Insert, update, delete, bulk delete and restore, CRM or system, call the **write hook** `activityWriteHook.onWrite(tx, { before, after, actor, now, markSync, config })` (`activity.writeHook.ts`) inside its transaction: it runs the calendar outbox (`markActivityForSync`, §5.4) unless `markSync` is false (as of 2026-11-26, P2-3b). After commit, callers run `runActivityPostCommit` (reminder, notifications, and the calendar push wake-up unless `skipPush`). **Locks** (`activityLocks.lockFor(row)` / `lockedFieldsFor(row)` in `activity.access.ts`: the follow-up lock (P2-4), else, since P2-8 (as of 2026-11-26), the outside-organizer lock `EXTERNAL_EVENT_LOCKED` on `subject`, `startAt`, `endAt`, `allDay`, `location`, `attendees`, `assignedTo` (and `videoMeeting`, P3-1) of an `externalOrganizer` meeting, which still allows deleting it (= detaching its calendar links); a change of its type to Task / Note is refused with the same code before anything is derived from it (as of 2026-11-27); audit undo / revert of such a row is refused with the same reason): a CRM update gets `409` with the lock's code when it asks to change a locked field (sends it with another value than the stored one, `requestedChanges`) and the field changes; a field the server refreshes on its own (the related record's label, re-read on every save) or one sent back with its stored value passes; a delete of a lock that refuses deletion gets `409`, and a bulk delete leaves such rows alone and lists them in `skipped: [{ id, reason }]` (an optional field of `BulkDeleteResult`, present only when something was skipped). |
| **Follow-up activities** (as of 2026-11-26, Calendar Phase 2 P2-4) | Every open lead / opportunity with a next follow-up has exactly one Planned activity with `origin = 'followup'` related to it (`activity.followUp.ts`). The record stays the source of truth (Lead Rating, ageing, scorecards and the morning email read its own `nextFollowupDate` / `nextFollowupTime`); the activity is what reminders, the bell, Activities tabs, the calendar and (P2-3b) Google / Outlook see. **Write path:** every lead / opportunity writer (create, update, delete, bulk delete, restore, Convert Lead, imports, the backfill) loads `loadFollowUpContext()` before its transaction and calls `reconcileRecordFollowUp(tx, target, outcome, actor, now, { context, notify })` inside it, after `lockRecords(tx, 'lead' \| 'opportunity', [id])` (the lock every save of the record takes). The pure planner `planFollowUpChange` decides: insert / patch only what differs (times, type (blank / Task / Note → Call), owner, creator, organization / contact, the subject only when its derived text changed) / cancel (closed, deleted, cleared) / complete the open one with a recorded response (times kept) before inserting the next / log a separate Completed activity for a "keep" response. Writes go through the system write path (owner verbatim, audited `Activity CREATE / UPDATE` by the saving user, the write hook, so P2-3b's outbox sees them); `createdBy` = the record's creator. They set `quietPastReminder`: a reminder (re)armed for a slot whose moment already passed (timed start, or 09:00 of an all-day day) is stored as sent, so the backfill and saves of past slots never send late reminders. An organization rename (`organizationService.update`, after `propagateOrganizationName`) calls `renameOrganizationFollowUps`: the open follow-up activities of its opportunities get the subject derived from the new name (only when the subject is still the one derived from the old name), through the system path under each opportunity's lock. After commit `afterFollowUpCommit(rows, actor)` drops the activities caches and runs `runActivityPostCommit`. **Races (D45):** the filtered unique index `UX_Activity_openFollowUp` backs the lock; a unique-index error is never caught inside a transaction: it rolls the save back and `retryOnceOnUniqueViolation` runs the whole transaction once more. Convert Lead moves the open follow-up activity to the new opportunity (`relinkFollowUpActivity`) instead of cancel + create. **Locks:** `activityLocks.lockFor` locks `followupType`, `startAt`, `endAt`, `allDay`, `status`, `assignedTo`, `relatedModule`, `relatedId`, `relatedTo` of every follow-up activity (`409 FOLLOW_UP_ACTIVITY_LOCKED`; delete refused; bulk delete skips), returned to clients as `lockedFields`; undo of those fields is blocked with a reason (`auditUndo.undoBlockFor`). **Switch (D44):** `CalendarSyncSettings.followUpActivities` (Admin › Integrations › Calendar sync settings, default on); off = every function is a no-op, existing activities stay, follow-up activities leave the calendar feed. **Backfill:** `npm run followups:backfill [-- --dry-run] [--batch=200]` and the 00:25 `calendar-nightly` step (§5.4) create missing / re-align out-of-line follow-up activities and cancel orphans, one small transaction per record under its lock (idempotent, audited by `system` under `job:followup-backfill`, no notifications). Since P2-5 (as of 2026-11-26) a calendar move of the open follow-up activity is written back through `rescheduleRecordFromCalendar` (§5.4 Pull). |
| **Lead conversion** | `POST /api/leads/:id/convert` creates or links an Organization and Contact, creates an Opportunity and marks the lead `Converted` in one serializable transaction. |
| **Time handling** | Most date-times are **wall clocks** in `BUSINESS_TIMEZONE` (default `Asia/Kolkata`) stored as if UTC (ticket `dueDate`, contract `renewalReminderDate`), and follow-ups are a `DATE` plus a time text. **Activities are the exception:** `startAt` / `endAt` / `remindAt` are true UTC instants, the API takes and returns ISO strings with a zone, and `Activity.timeZone` keeps the zone they were entered in (always `BUSINESS_TIMEZONE` in Phase 1). All-day activities are sent as inclusive days (`allDay: true`, `startDay` / `endDay` `YYYY-MM-DD`) and stored as midnight of the first day → midnight after the last day in that zone, so they stay on the same days whatever zone a viewer is in. Conversions (instant ↔ zoned wall clock, zoned midnight, day arithmetic, the old fake-UTC values → instants for the calendar feed) live in `backend-crm/src/utils/zonedTime.ts` (`Intl`-based, DST-safe, unit-tested). The no-past-dates rule compares in the business timezone; Completed / Cancelled activities may be in the past so a call can be logged afterwards. |

## 8. Frontend design

### 8.1 Structure

```
frontend-crm/src/
  app/                 App Router pages; every module has list, [id], [id]/edit, new (+ leads/[id]/convert,
                       opportunities/[id]/quote, admin/*)
  components/
    common/            CommonMasterView, DataTable, Drawer, TableFilter, import wizard, lookup dialogs …
    forms/, forms/rhf/ react-hook-form field wrappers
    <module>/          module forms, sections, master views
    pdf/builder/       drag-and-drop PDF template builder (dnd-kit, TipTap rich text)
    settings/          form customisation, document series admin
  context/             AuthContext, FormConfigContext, QueryProvider, FormModeContext, CodedFieldDefaultsContext
  services/            apiClient + one service per backend module (createCrudService)
  hooks/queries/       React Query hooks per entity (createEntityHooks) and query keys
  validations/         Zod schemas (mirrored by the backend validators)
  types/               API contracts (mirrored by backend mappers)
  lib/pdf-document/    synced copy of the backend PDF block model
  theme/               MUI theme + CSS colour tokens (light = blue, dark = green)
```

### 8.1a First-load JavaScript (CRM-156)

Everything the root layout mounts, and everything `config/constants.ts` imports, ships with every page, so both stay
small. Rules:

- **`config/constants.ts` imports nothing heavy.**
- **Country names are small, states are not (code review P6).** `data/countryMaster.ts` (249 countries, ~15 KB) holds
  the country list, `DEFAULT_COUNTRY_CODE`, `resolveCountryIso2`, `getCountryNameByCode` and the search
  normalisation; lists, drawers, table filters, phone fields and validations import only it. `data/addressMaster.ts`
  (5,046 ISO 3166-2 subdivisions, ~200 KB) is imported only where an address is edited or a state is normalised: the
  address form fields (`AddressPrimitives`, `RhfAddressSection`), `utils/addressForm.ts` (`normalizeAddressFields`),
  the quotation form defaults (`components/quotations/quoteDefaults.ts`), the organization Address tab, Company
  Details and the City manager. `utils/address.ts` (`formatAddressLine`, `normalizeCountryValue`) stays country-only.
  The unused `config/addressOptions.ts` lists were removed. List pages no longer ship the state lists (CRM-760, below).
- **Root-layout UI that is rarely shown loads on demand** (`next/dynamic`, `ssr: false`) behind a tiny always-mounted
  watcher: `SessionExpiredGate` mounts `SessionExpiredDialog` the first time `sessionExpired` is set (then keeps it
  mounted for its transitions) and prefetches its chunk at idle once someone is signed in, so an expiry hours later
  (after a deploy, or offline) never depends on a fresh chunk download; `BackgroundImports` keeps the tracker subscription and the finished-import snackbar and
  loads `BackgroundImportsPanel` (corner cards, expanded window) only while a background import exists.
- **List-page extras load on first open**: `DataImportModal` is a thin wrapper that fetches `DataImportWizard` (papaparse,
  mapping, preview) when a list's Import button opens it; the DataTable barrel's `ColumnVisibilityPopover` is
  `LazyColumnVisibilityPopover`, which fetches the real popover (@dnd-kit) the first time the Columns button opens it
  and keeps it mounted afterwards. Import the real modules directly only from code that is itself loaded on demand.
- **Drawers and dialogs load when first opened (CRM-760, performance audit E1).** `lazyOnOpen`
  (`components/common/lazyOnOpen.tsx`) wraps a component that has `open` (and `onClose`): nothing is mounted or
  downloaded until `open` is first true, then the real component stays mounted, so it behaves as when it was always
  there. Built this way: every module's record drawer (`*DetailDrawer`) wherever one opens (the 13 lists, the
  calendar, a record page's Related lists through `RelatedSecondaryDrawer`, the merge finder, an opportunity's
  billing), the record page's Related lists table (`RelatedRecordsTableView`, from `RecordWorkspace`), Bulk update and
  Run workflow (`useListBulkActions`), the New / Edit document dialog and the development project's action dialogs.
  - `preloadWhenIdle` (or the component's `.preload()`) fetches the code in the background once the page is idle
    (`utils/whenIdle.ts`), so the first open doesn't wait: on for the one drawer a list is there to open and for a
    record page's Related lists, off where many could open and few do.
  - While code is on its way (only when it takes more than a moment) a thin bar runs along the top of the window.
  - A fetch that fails (connection lost, or the file is gone after an update) never throws, because a thrown chunk
    error would replace the page, unsaved edits included: `onClose` is called (or the `whenUnavailable` option), the
    root layout's `CodeLoadNotice` shows a toast, and the next open tries again.
  - `lazyCode` / `useLazyCode` (`hooks/useLazyCode.ts`) is the piece underneath, for code that isn't a drawer.
  - `next/dynamic` stays for pieces that mount with the page they belong to (a dashboard tab, a button in a drawer).
- **The text editor loads where a formatted field is shown (CRM-760).** `FormattedTextInput` is a light wrapper:
  it draws the field's box (`FormattedTextFrame`) with the text in it, read only, and swaps in `FormattedTextEditor`
  (TipTap, about 400 KB) once its code is here; if that can't be fetched the box says so and offers another try.
  Only the quotation's two descriptions and the Dropdown Manager's templates use it, so no other form pays for it.
  Never import `FormattedTextEditor` or `@tiptap/*` directly outside it (the PDF template builder has its own editor).
- **Import the one thing, not the index file (CRM-760).** The bundler keeps every file an index file (`index.ts`
  with `export * from …`) re-exports, used or not. So:
  - record modules (`components/leads`, `…/contacts`, …) have no index file: a page imports its list view, form or
    drawer from that component's own file;
  - outside a record form, `SectionCard`, `FormGrid`, `ReadOnlyField` and the like come from their own files
    (`@/components/forms/SectionCard`), not from `@/components/forms`, which brings every form field, the lookups
    and the address lists; `DataImportModal` comes from `common/import/DataImportModal`;
  - a form's tab list lives in its own small file (`leads/leadFormTabs.tsx`, …) because the module's drawer reads it
    too; `RelatedRecordsTableView` and `CrmLineItemsSection` are not re-exported by the `Drawer` and `forms/rhf`
    index files, so only the pages that show them load them.
- **Guarded by a test.** `backend-crm/src/validators/firstLoadImports.test.ts` walks the plain `import` statements from
  each page and fails, printing the chain of imports, when a list, global search, the dashboard or Reports reaches a
  record drawer, a record form, the form field library, the address lists, Bulk update, the import wizard or the
  Related lists table; when any page but the PDF template builder reaches the text editor; when a record drawer
  reaches a record form; or when a record drawer is imported without `lazyOnOpen`.
- **One font**: Inter, self-hosted through `next/font/local` from `app/fonts/InterVariable-latin.woff2` (variable
  100–900, latin, `display: swap`, SIL OFL in `app/fonts/OFL.txt`) in `app/layout.tsx`, so no build downloads it from
  Google Fonts (a failed download broke the Turbopack dev build, CRM-164), exposed as
  `--font-inter`, which `theme.ts` puts first in `typography.fontFamily`. Monospace text uses the system stack.

Measured with `next build` (Turbopack, scripts referenced by the prerendered HTML, gzip -9), 2026-11-29:
`/login` 1,648 KiB raw / 515 KiB gzip → 1,120 KiB / 363 KiB (28 → 25 files, fonts 2 → 1);
`/leads` 2,523 KiB / 797 KiB → 2,417 KiB / 766 KiB (papaparse, @dnd-kit, the import wizard and the session dialog no
longer in it; the address master and libphonenumber remain there through the lead form).

Measured the same way on 2026-12-31, before and after CRM-760 (raw / gzip): `/leads` 3.63 MB / 1,223 KB → 2.10 MB /
701 KB; `/organizations` 3.95 MB / 1,339 KB → 2.06 MB / 686 KB; `/dashboard` 3.77 MB / 1,278 KB → 2.10 MB / 705 KB;
`/search` 4.08 MB / 1,382 KB → 2.26 MB / 747 KB; a record page (`/leads/<id>`) 3.72 MB / 1,257 KB → 2.57 MB / 872 KB;
`/leads/new` 2.91 MB / 982 KB → 2.46 MB / 833 KB; `/reports` 3.26 MB / 1,100 KB → 2.39 MB / 800 KB. The lists lost
their drawer, form, form field library, address lists and the text editor; a list's drawer (about 30 scripts) is
fetched in the background once its rows are on screen. Pages that never had them (`/calendar`, `/approvals`,
`/employees`, `/admin`) are unchanged.

### 8.1b Lighthouse basics: landmark, robots.txt, contrast, names, avatar size (CRM-167)

- **One `<main>`**: the root layout wraps every page in `<main id="main-content" class="contents">` (`display: contents`,
  so it adds no box and no page changed its layout). Pages must not render a second `component="main"`.
- **`public/robots.txt`** is plain text, `Disallow: /` (the CRM is sign-in only; booking pages already send
  `noindex`). The proxy matcher skips paths with a file extension, so it is served as a static file.
- **Table header text** uses `var(--crm-slate-600)` (`#475569` / `#A9B6C8`): on the module-tinted header band
  (`moduleTableTintVars`, 12 % of the module colour over paper) it measures at least 6.2:1 in both modes for every
  module; `text-secondary` measured 3.9:1 on the violet / indigo bands.
- **Accessible names**: every `IconButton` carries an `aria-label` (a string `Tooltip` title also counts), and every
  `Select` without a linked `InputLabel` gets `inputProps={{ 'aria-label': … }}` (`StyledSelect` uses its label).
- **Avatars load a fitting size**: `UserAvatar` passes its diameter to `photoSrc(url, size)`, which adds `?size=64` /
  `?size=128` (smallest that is sharp at 2×) to `/api/user-photos/<id>`; the API scales the stored 256 px photo with
  sharp (API plan, `/user-photos/:id`).

### 8.2 Data flow

- **Rendering:** pages are client components (`'use client'`). Each page reads `useAuth()` and redirects to `/login`
  when unauthenticated; the root `/` page checks the `token` cookie server-side and redirects to dashboard or login.
- **Signed-out visitors and the prerendered shell (CRM-155).** `cacheComponents` (Partial Prerendering) serves every
  page's static shell at once, so the shell is the real frame, not a spinner:
  - `src/proxy.ts` (Next.js 16 proxy, formerly middleware) redirects a page request without the `token` cookie
    (`COOKIE.NAME` in `backend-crm/src/config/env.ts`) to `/login?next=<path and query>` (same `safeNextPath` rules
    as the client guard) before any HTML is sent. Public pages pass without it: `/`, `/login`, `/forgot-password`,
    `/set-password`, `/book/<slug>`. `/login` with a cookie behaves as before (the page goes on to the dashboard once
    the session check answers). Only the cookie's presence is checked; the session itself is still checked by
    `GET /api/auth/me`, and `useRequireAuth` still sends a rejected or ended session (401 mid-session included) to
    `/login?next=`. Off when `NEXT_PUBLIC_API_URL` points the browser at another host (the cookie then never reaches
    Next.js). Next's assets, `/images/…`, `/icons/…` and paths with a file extension are not matched.
  - Pages no longer return a full-screen `LoadingScreen` while the session check runs: they return
    `<PendingPage variant label>` (`components/layout/PendingPage.tsx`), the real `Navbar` over a skeleton of the
    page body (`PageBodySkeleton`, list / detail / form / page), from both the `if (loading)` branch and the page's
    own `<Suspense>` fallback (pages that read `useParams` / `useSearchParams` suspend while prerendered). Admin pages
    get the same from `AdminPageShell`: navbar, real breadcrumbs and a `ContentSkeleton` (`loadingVariant`) until the
    user is known. Until then the Navbar shows placeholders for its nav pills, Create button and user menu, so it
    never lists modules or create actions the user may not have. Permission-gated content (the list, record, form,
    the admin view or its "admins only" note) renders only once the user is known; the API enforces access anyway.
  - Inside a page, the sections already load on their own: list scorecards (`ModuleScorecardSummary loading`), the
    table (`loading`), the record form (`recordLoading`), the follow-up history panel and the related-modules dock
    each show their own skeleton from their own query, so each appears as its data lands. No `useSuspenseQuery`
    was introduced. `/set-password` and the `/connected-calendars`
    redirect keep `LoadingScreen`.
- **API access:** `services/apiClient.ts` wraps `fetch` with `credentials: 'include'`, JSON headers, a 30 s timeout
  (GETs retried once on timeout, to ride out a cold database) and `ApiClientError` normalisation.
- **Server state:** TanStack Query (stale 60 s, gc 5 min, no refetch on focus, 1 retry except after a 401). `createEntityHooks` gives
  every entity `useList`, `usePaginatedList`, `useDetail`, `useCreate`, `useUpdate`, `useDelete`. `useList` streams
  (`experimental_streamedQuery` over `service.streamAll`): on first load the list renders page 1's rows as soon as
  they arrive while the remaining pages load in parallel batches of four (`isFetching` stays true until the last);
  a refetch keeps the current rows and swaps in the complete fresh list (`refetchMode: 'replace'`). No module exports a whole-table `use<Module>()` over `useList` any more (CRM-153);
  only `useRecordActivities` uses it, narrowed to one record's activities. The notification
  bell's unread count is the one polled query (every 60 s while the tab is visible, and on focus; §8.4).
- **Server-side lists** (2026-11-28, CRM-152): every list screen (Leads, Opportunities, Quotations, Contacts,
  Organizations, Products, Tickets, Contracts, Referrals, Documents) asks `POST /api/<module>/query`
  for one page and `POST /summary` for the pill and card counts (`useServerListPage` / `useServerListSummary` in
  `hooks/queries/useServerList.ts`, `keepPreviousData`; services spread `createListQueryApi`), sending the Filter
  dialog's criteria (`useTableFilter` without `rows`), the pill, the selected card, the debounced search and the sort.
  The backend is one engine, `modules/shared/listQuery/listEngine.ts`: a module describes its table shape, pills
  (fixed, or one per active dropdown option), built-in cards, search box, extra filter fields, sort keys and row
  loader, and gets its endpoints: `POST /query` (a page), `/summary` (pill and card counts; each record's pill flags
  are worked out in a derived table and summed outside it, so a pill's condition may be a subquery, like Tickets' SLA
  breached, which SQL Server refuses inside `SUM`, CRM-692), `/export` and `/ids`
  (at most 10,000), `/count` (the Filter dialog's live "N matching records"), `/rows` (rows by id, in the order asked;
  unknown or hidden ids left out) and, on modules with a picker label, `/resolve` (the records a typed lookup value
  names exactly, `criteria` / `prefer` / `limit` ≤ 5; CRM-153), plus `/lookup` and `/lookup/summary` (`/query` and
  `/summary` for form pickers). The pickers' four (`/lookup`, `/lookup/summary`, `/rows`, `/resolve`) ask for opening
  records (`view`), the rest for the list (CRM-494). All of them apply the caller's row-level access, so
  the last three never return a record the user couldn't open. Criteria compile with `criteriaSql.ts` (the SQL twin of
  `TableFilter/applyFilter.ts`: same operators, dates on the business timezone, custom fields through their indexed
  copy in `CustomFieldValue`, user and country aliases); `listQuery.ts` maps form fields to SQL fields, row-level access and ORDER BY.
  A custom field (code review P2, database design §4.59) is tested with an `EXISTS` over its copied rows: "is one of"
  and "is" also seek the `(entity, fieldKey, valueKey)` index, negations ("is none of", "is not") wrap the `EXISTS` so
  a record without a value still passes, and a sort reads the copied value by primary key. Measured on 100,000 leads
  (SQL Server 2025 Express): a dropdown filter ~1 s → ~0.1 s, a text "is" ~1.3 s → 4 ms, a multi-select ~3 s → 0.35 s,
  a checkbox ~5.7 s → 0.5 s, dates ~1.7 s → 0.5 s, numbers ~0.8 s → 0.5 s, sorts ~25% faster; results identical to
  the JSON reads on a randomized check (malformed JSON, nulls, lists, objects, long and padded values). Text
  columns sort by the database collation ("Activity 10" before "Activity 3"), not the browser's natural number order. The
  ticket number is the exception: it sorts by its digits read as one number (`TKT-10000` after `TKT-9999`), a value
  the database stores in `Ticket.ticketNumberSort` and keeps by trigger (CRM-761, database design §4.7), so the Tickets
  list, which opens in that order, reads its first page off an index instead of working the value out for every
  ticket (0.7 to 0.8 s a page at 30,000 tickets, now 0.03 s); `GET /api/tickets?sortBy=ticketNumber` and the list with
  no sort key go by the same value. Values
  that come from other tables (an opportunity's Quote Created / Sent, a contact's Location, a product's Usage, a
  document's opportunity) are worked out in SQL and carried on the rows. Scorecards count on the server:
  `useScorecardResolution` names the field and the total (`groupBy` / `sumBy`, built-in totals included) and
  `useModuleScorecard({ counts })` draws the cards (`scorecardCountsFromSummary`). Export (`POST /export`) and
  "Select all matching" (`POST /ids`) fetch at most 10,000 matching rows / ids, with a warning past that. The table
  inside the global search results still filters its few matched rows in the browser (`use<Module>SearchResults`).
  Keys sit under `<module> › list`, so every write of the module refreshes them; quotation writes also refresh the
  Opportunities list and organization writes the Contacts list (`QueryProvider` › `applyCrmUpdate`). A save also
  patches the saved record into the cached pages at once (CRM-157, "Cross-tab sync" below).
  Activities joined the engine on 2026-11-29 (CRM-153, `activity.listQuery.ts`): `ActivitiesMasterView` pages,
  counts, exports and selects on the server like the others. Its load window (Last 30 days – next 60 days …) is sent
  as the condition `window` (`between` two business days, inclusive) next to the dialog's conditions, `?status=` as a
  `status` condition (intersected with the dialog's Status), the pills as `mine` / `today` / `overdue` / `next7` and
  `type:<Followup Type value>` (a type pill whose option is no longer active falls back to "All"), and it always
  sends a sort (`startAt` by default). The dialog's live count and the "N match" chip (`POST /count`) send the window
  too, so they count what the list shows; changing the window drops the counts cached under the old one. The Calendar column's word (Synced, Sending, Error …) is worked out in the browser from
  the sync state, which the engine can't filter by, so the list leaves it out of the Filter dialog
  (`useActivityColumns(…, { serverFiltered: true })`); the search results table, which filters in the browser, keeps
  it. The windows (`ACTIVITY_WINDOWS`) and their condition (`useActivityWindowCondition`) live in `activityTime.ts`.
  Bulk delete reads the selected rows (`POST /rows`) to leave out invitations and
  follow-ups, since a selection can span pages.
- **No whole-table downloads outside the lists** (CRM-153): pickers, forms, drawers and admin previews read the
  same engine (or small lookups) instead of `use<Module>()` / `service.getAll()` over a whole table. Shared pieces
  in `hooks/queries`, all keyed under `<module> › list` unless noted:
  - `listEngine.ts`: the module → list API / query keys registry (`listEngineApi`, `listEngineListsKey`), the 11
    list modules plus Activities and Documents.
  - `useServerLookupModal(module, { open, spec, filterFields, lockedFilterValues, … })` feeds `GenericLookupModal`'s
    server mode, **search first** (CRM-496, §8.54): recently viewed records (`POST /lookup/recent`) until a search,
    then the search's top N (`POST /lookup`, `limit` = the admin's Records shown), from a preset's `serverSpec` in
    `lookupConfigs.tsx` (`toCriteria(filters)` with the browser predicate's matching, a fixed pill such as Active
    referrals / products). Pickers without a spec stay in client mode: users and Nature of Call over the master data.
  - `useLookupSuggestions(kind, text, opts)`: type-ahead names from `GET /api/lookups/{organizations|contacts|
    opportunities|products}` (referrals: `POST /referrals/query`, Active as the
    list shows it, so a legacy blank status counts as Active, in the picker and in `/resolve` too; the old browser pool
    asked `?status=Active` and left those out),
    debounced 250 ms; the previous suggestions stay while the text changes but never across a change of the other
    options (`keepPreviousWithinScope(params)`, CRM-180: another Product Category's products are never shown or
    matched); `LookupField matchMode="none"` shows them as matched by the server,
    `optionsLoading` shows "Loading…". `useOrgContactSuggestions` narrows a form's contact suggestions to its
    organization when it has any contacts: by name (Ticket, Opportunity), or by id plus the contacts tied to it by
    name only (Contract: `organizationId` and `organizationName` together).
  - `resolveLookupRecord` / `useResolvedLookupRecord(kind, value)`: the record a
    typed value names (`POST /<module>/resolve`, `criteria` / `prefer`), the server twin of `findLookupRecord`.
  - `useRecordsByIds(module, ids)` (`POST /rows`, keyed by sorted ids) and `useModuleListSummary(module, body)`
    (`POST /summary`, same key as the list screen's; `scorecardSumBy` in `useModuleScorecard.tsx` gives `sumBy`).
    Admin › List Scorecards' preview (`ScorecardPreview`) counts this way for every module (no pill, no filter, every
    record the admin may see; the Leads built-in cards group by `status`; Activities over the list's default window,
    last 30 days – next 60 days, as the list's own cards count); a field the
    server falls back from (its summary echoes another `groupBy`) shows every card at 0 instead of a skeleton.
  - `useRelatedRecords(entityType, id)` / `useRelatedPage(...)` over `GET /api/related/:entityType/:id` (each related
    module's count and first rows in one request) and `GET /api/related/:entityType/:id/:module` (one page with the
    module's search and sort) from `modules/related` on the backend: matched by the record's link, else the legacy
    name fallbacks, each module counting only what the caller may view there (`allowed: false` without View), the
    record itself `404` unless visible (keys `related › type ›
    id`, refreshed on any CRM write through `subscribeCrmUpdates`, since a Related tab spans modules). A record's
    Related dock (`RecordWorkspace` → `useRelatedModulesForEntity`) reads its badge counts and the first 25 rows of
    each module from one summary request; the Related table (`RelatedRecordsTableView`) shows those rows at once,
    then pages, searches (debounced 250 ms, the module's own search box rules) and sorts the opened module on the
    server (25 / 50 / 100 a page). Only Activities and History are still filled from the record's own lists
    (`useRelatedDatasets`, loaded for the opened tab only). The open dock is as wide as its longest submodule name
    needs (`useDockExpandedWidth`, measured in the page font, 240 to 360 px), so no name is cut off; the page makes
    room for that same width when the dock is pinned (CRM-313).
  - Derived list columns read the row only: Quote Created / Quote Sent (`opportunityQuoteCreated` / `Sent`) and the
    contact Location (`contactLocation`) come from the server on every row source (`/query`, `/rows`,
    `POST /search/records`, `/api/related`), so no column hook loads quotations or organizations.
  - Server-searched Filter dialog options: an `options` field (or a column's `filter` spec) may give
    `searchOptions(search, signal)` and `resolveOptions(values, signal)` instead of a fixed `options` list. The dialog
    then shows a multi-select that asks `searchOptions` as the user types (300 ms, only while open), and chips, the
    Recent list and saved filters name the chosen values through a small label cache filled by every answer and by
    `useResolveOptionLabels` (`TableFilter/asyncOptions.ts`). The Opportunities Product filter works this way over
    `GET /api/lookups/products?search&match=name&anyStatus=true` (every live product, as its options were) and
    `?ids=` for names; values stay product ids, which the server's `products` filter matches against line items.
  - The Filter dialog's server count (`POST /count`) is keyed by `tableFilterCountKey(scope, conditions)` under the
    module's list key, so writes refresh the "N match" chip and the dialog's live count.
  Lookups of organizations, contacts and opportunities are access-scoped (Redis cache only for View = All), so a
  picker never offers a record the user could not open. Visible change (CRM-153): organization, contact and
  opportunity suggestions, and the Activities Attendees picker (contacts), list only the records the user may view
  in that module (none without View), where they used to list every record. Product lookups are the catalogue for
  any signed-in user (no Products › View needed).
- **Lean list rows** (2026-11-29, CRM-159): list responses carry no line items. Opportunity and quotation rows from
  `POST /query`, `/rows`, `/resolve` and the plain `GET /` list leave out `lineItems` (opportunities carry
  `lineItemProducts`, each line's product, for the Products column and its server-searched Product filter);
  `GET /:id`, global search hits and `POST /export` keep full rows. The engine takes a `fullRowsByIds` next to
  `rowsByIds` (the export and `fullRows`); the related records endpoint (`modules/related`) loads the record and an
  organization's Closed Won opportunities (CRM-394) through `fullRows`, so its Products tab reads the lines from the
  database as before.
  `GET /?withLineItems=true` asks for full rows where a browser list needs the lines (the Drawer Layout preview,
  `previewRecords.ts`). The drawers already load the record by id with the row as placeholder; until it arrives the
  Line items and Totals blocks say "Loading line items…" instead of "No line items", and if that load fails
  (after its retries) or finds the record gone they say "Couldn't load the line items." with a Try again button (`LayoutCtx.fullRecord`,
  passed by the Opportunity and Quotation drawers). On CRM_TEST (1 quotation, 2 lines; no opportunities) the
  quotation row went from 3,332 to 2,502 bytes (1,449 to 1,101 gzipped), about 415 bytes (175 gzipped) per line
  item, so a 50-row page at three lines a record sheds about 62 KB before compression (about 26 KB gzipped).
  Long text, custom fields and audit fields stay on every module's rows: any form field can be a column, and the
  cell clamps rather than truncates.
- **Cross-tab sync:** every write calls `notifyCrmUpdate(entity, id?, record?)`, which fires a window event and a
  `BroadcastChannel('crm_sync_channel')` message (the record never crosses tabs; other tabs get the entity and id).
  `QueryProvider` hands each event to `applyCrmUpdate` (`hooks/queries/crmSyncInvalidation.ts`, CRM-157), which
  refreshes only what the write changed, never every query of the app:
  - **The written record:** a create / update in this tab carries the saved record the API returned
    (`createCrudService`, `activityService.updateScoped` for one occurrence), which goes straight into
    `queryKeys.<module>.detail(id)` (`setQueryData`, merged over the cached copy) and into every cached list page
    that shows the row (`patchCachedListRows`: only the row's own keys, so a lean row stays lean). Other tabs, deletes
    and writes without an answer invalidate `detail(id)`; a write without an id (bulk delete, import, bulk status,
    a series edit) invalidates the module's `details()`.
  - **The module's lists:** everything else under the module's key except `detail`, `meta` and `video-options`
    (list pages, summaries, Filter dialog counts, rows by id, lookups, search rows) is invalidated: sort, filter, pill
    membership and counts can change. On-screen queries refetch now; hidden ones are only marked stale and refetch
    when next shown (`refetchType: 'active'`).
  - **Audit:** the record's own revision trail (`auditLogKeys.entity`) refetches if on screen; other trails are
    marked stale without a refetch (`refetchType: 'none'`).
  - **Other modules it changes:** opportunity writes → Documents, Products (usage) and Quotations (a Sales Stage
    change moves the quotations' Quote Stage, CRM-102); quotation writes → every cached quotation record (a new
    quotation moves the opportunity's earlier ones to "Revised", CRM-102),
    Opportunities lists (Quote Created / Sent) and the quotation's opportunity record and revision trail (a new
    quotation moves it to "Proposal/Price Quote"; without the saved record, every cached opportunity record), so the
    opportunity form never shows, and saves back, the old Sales Stage; organization writes → Contacts lists
    (Location); lead / opportunity writes → every activity query (follow-ups); contract writes → the calendar feed.
  - **Name copies:** records that store a copy of another record's name (backend `shared/nameSync.ts`):
    organization → contacts, opportunities, quotations, tickets, contracts, activities; contact → opportunities,
    quotations, tickets, contracts, activities; referral → leads, opportunities. Their records and lists refetch on
    screen when this tab's save changed the name (compared with the cached copy); any other write of those modules
    (and every write from another tab) only marks them stale, so a form or drawer opened later reads them again.
  - **Global search and Related tabs:** every module write refreshes the global search results (`['globalSearch']`)
    and marks every Related tab stale (`queryKeys.related.all`, `refetchType: 'none'`); the Related tabs on screen
    refetch through `useRelatedRecords`.
  - **Entities without keys of their own** are mapped: `form-configs`, `drawer-layouts`, `master-data` (users,
    Nature of Call), `company-formats`, `company-settings` (also opportunity / quotation totals), `/api/admin/roles`
    (roles, Admin › Users, masters), `/api/admin/security-groups` (groups, Admin › Users) and `leadConversion` (leads,
    organizations, contacts, opportunities, documents, products, activities, audit trails). Any other unknown entity
    refreshes nothing.
  The `createEntityHooks` mutations (`useCreate`, `useUpdate`, `useDelete`, `useBulkDelete`) no longer invalidate
  anything themselves: the service's `notifyCrmUpdate` does it once.
- **Record forms read the record's query (CRM-157):** the entity forms (Lead, Opportunity, Quotation
  (`CreateQuoteForm` edit / view), Contact, Organization, Product, Ticket, Contract, Referral,
  Activity; Documents have no edit form) load their record through the same query as the record page and drawer
  (`useLead(id, { placeholderFromList: true })`…, key `queryKeys.<module>.detail(id)`), not a direct `getById` in an
  effect, so the page, its drawer and its form share one request. `placeholderFromList` shows the record's row from
  any cached list of the module (`findCachedListRow`) until the record arrives, so a record opened from a list
  draws at once. Picker items cached under `lists()` (`suggestions`, `lookup-all`, `lookup-name`, `lookup-ids`: a
  few columns only) are never used as the placeholder. `useRecordFormSync` (`components/forms/rhf`) puts the values on the form before paint: a plain
  `reset` for the first values of a record id, and `reset(values, KEEP_USER_EDITS)` (`keepDirtyValues`, `keepDirty`,
  errors, touched and submit state kept) for the record replacing its list row and for background refreshes, so a
  refresh never wipes what the user typed. RHF keeps dirty values per leaf, so the Opportunity and Quotation forms
  pass the refreshed values through `keepEditedLists` first: line items the user changed are kept whole (with their
  totals), never merged line by line with the record's (a removed line coming back). Structural sharing keeps an
  unchanged refetch from resetting anything. A record page stays mounted while hidden, so a save leaves no field
  marked as edited (each form resets to the saved values; OrganizationForm too).
  List rows can be lean (no line items on opportunity / quotation rows, CRM-159), so Save stays off on an edit form
  until the record itself has loaded (`recordSaveGate`, plus a guard in each save handler), and the Opportunity and
  Quotation forms show `LineItemsPending` (skeleton, or "Couldn't load the line items" with Try again) instead of
  their Line items until then: a save can never send values built from a list row. A new quotation from an
  opportunity reads the opportunity through `queryClient.fetchQuery(opportunityDetailQuery(id))`, so an opportunity
  already in the cache is not fetched again. Render-path field reads use `useWatch` (never `methods.watch()` during
  render) so the React Compiler can memoize the forms safely.
- **Bootstrap (CRM-158):** `CrmDataBootstrap` starts the configuration every screen needs at app start-up,
  alongside `GET /api/auth/me` rather than after it: form & dropdown configs, list scorecards, the record-number
  modules (`document-series/shown-modules`), the lookup masters (users, Nature of Call) and the company
  display formats. The requests carry the session cookie, so they need nothing from the session check; they go out
  before it answers only when someone signed in on this browser before and did not sign out (`hasQueryCacheOwner`),
  so `/login` and `/book/<slug>` send none. A start-up request answered 401 is not retried (`QueryProvider`'s retry
  skips 401s) and is discarded: the session check also fails, the cache is cleared and the page guard goes to
  `/login?next=`. On sign-out or a session that ended it clears the whole query cache and the stored copy below.
  There is no combined `GET /api/bootstrap`: the five requests already run in parallel over one connection, so a
  combined endpoint would mostly duplicate the existing routes.
- **Configuration kept across reloads (CRM-158):** `lib/queryPersistence.ts` keeps the slow-changing
  configuration queries in `localStorage` (`crm.queryCache`) with `@tanstack/react-query-persist-client` and the
  sync-storage persister (throttled to one write a second, entries older than 24 h dropped). Only an allow-list is
  written (`PERSISTED_QUERY_KEYS` through `dehydrateOptions.shouldDehydrateQuery`): `form-configs`,
  `drawer-layouts`, `scorecards`, `company-formats`, `company-settings`, `document-series/shown-modules` and
  `currencies/quotation` (the quotation Currency dropdown, CRM-375); never
  record data (lists, records, activities, notifications, search, and the lookup `masters`, whose users
  carry names, phones and emails: they are fetched on every load, alongside the session check). **Never a
  mutation either (CRM-770):** left to its default the library stores every save that is waiting for the network
  (a paused mutation) with what was typed, so a password changed while offline sat in `localStorage` in plain
  text; `dehydrateOptions.shouldDehydrateMutation` is `() => false`. **Written only when it changes (CRM-768):**
  the file has its own subscription to the query cache and saves when an allow-listed query is added, updated or
  removed (`changesStoredCopy`), plus once when it starts keeping a copy for a user. The library's
  `persistQueryClientSubscribe` (and `PersistQueryClientProvider`) must not be used: it turns the whole copy
  (about 350 KB) into text and writes it on every change of any query or mutation, about once a second while
  somebody works (a tour of 12 pages wrote it 11 times, now once). The rules live in
  `lib/queryPersistenceRules.ts`, a file without imports that run, so
  `backend-crm/src/validators/queryPersistence.test.ts` runs them against the real cache library and fails when a
  waiting save or a record query can be stored, or when another file writes the copy. Its buster
  is `<build id>:<user id>`: the build id is `NEXT_PUBLIC_CRM_BUILD_ID` (`next.config.ts`: `CRM_BUILD_ID`, else the
  git commit, else the package version plus the build time), so a new build discards it, and the user id is the last signed-in user
  (`crm.queryCache.owner`). On load the copy is restored for that user only, then copied into the module stores that
  non-React code reads (form configs, display formats); persisted queries keep `gcTime` = 24 h. When the
  session check or a sign-in answers with a different user, `claimQueryCache` drops the restored queries and the
  stored copy before that user is set, so one person's configuration is never shown to another. Sign-out and any
  ended session (401) remove it (`clearQueryCache`). Permissions are not cached: they come with `/api/auth/me` on
  every load. Restored entries are painted at once but marked stale (`invalidateQueries`, `refetchType: 'none'`),
  so the start-up prefetches and the first observers always refresh them in the background: an admin's change made
  while the tab was closed shows on the next load, not after the queries' `staleTime`.
- **React Compiler** (2026-11-29, CRM-162): `reactCompiler: true` in `next.config.ts` (`babel-plugin-react-compiler`
  1.0, a dev dependency) memoizes components and hooks at build time, so a parent re-render no longer re-renders
  children whose props didn't change, without hand-written `useMemo` / `useCallback`. It runs in the default `infer`
  mode with the default panic threshold: a component the compiler can't prove safe is left as written, never a build
  error. The compiler's lint rules already run through `eslint-plugin-react-hooks` (recommended, via
  `eslint-config-next`). Production builds take longer to compile (about 35-46 s instead of about 16 s on the dev box).
  **The time of day is never read in a render**: the business clock object stays the same all along, so the compiler
  keeps the first `clock.now()` for as long as the page is open, and "Just now" or a missing Overdue mark would stay all
  day. The same goes for `Date.now()` and `new Date()`, which also go by the device's clock and zone. Everything that shows a
  time or marks something by now or today follows the server's clock in the business timezone, on a page left open and in any
  device time zone:
  - **Drawn by a component:** the minute from `useNow` (as a wall clock: `useBusinessNow`, both `hooks/useNow.ts`) and the
    day from `useBusinessToday` (`utils/userAvailability.ts`). They stand still in a background tab and move on as soon as it
    is back. `useNow` draws its component again every minute, so it is called in small cells, never in a column memo or the
    page around a table: a ticket's Due Date and SLA, a lead's next follow-up, an activity's Start and Status, a user's status
    chips, `<TimeAgo>` ("5 min ago": audit log, users), `<AgoInSentence>` (profile, sessions, sync worker), `<Ago>` (System
    Health). The day may sit in a memo, which it changes once a day (an opportunity's TODAY mark, the calendar's small month,
    Filter dialog conditions such as This Week, the audit log's Date).
  - **Anywhere else** (validation, default values, exports, a click): `businessNow` / `businessToday` / `serverNow`
    (`utils/businessClock.ts`), named as the API's own in `validators/notInPast.ts`, whose past-date rule the forms repeat.
  - **Dates to pick:** `FromNowTextField` and `TimePicker` start at now. A new record left open past midnight moves the dates
    it filled in with today to the new day (`useRhfForm`), as the API would refuse them; dates the user picked stay.
  - **Counted by the server:** the Activities list asks again with each new minute (Overdue, Today, Next 7 days). The other
    lists ask once more when the business day changes, and only where the answer depends on it: a pill (`byDay` in
    `useServerListPage`: Leads, Opportunities, Contracts, Development Projects) or an applied Filter condition
    (`followsToday`); so do the audit log's tiles. `useNewBusinessDay` runs what a new day needs.
- **Theme:** MUI `cssVariables` with class-based colour schemes; see the root `CLAUDE.md` for the token rules.
- **Filter pills follow the dropdowns:** a list's quick-view pills, scorecard cards and Filter dialog options read
  the same admin dropdown configuration as the forms (`useFormConfigs`, refreshed on the `form-configs` sync event
  whenever the Dropdown Manager saves). Pills that filter by an option value come from `useDropdownPillOptions`
  (`components/common/filterPills`): one pill per active option (Products by Status and by Type), or a fixed pill that shows only
  while its option is active (Activities Calls / Meetings, Organizations Distributor / End User), labelled with the
  option's current label. Removing an option removes its pill and card; records still holding the old value stay in
  "All" and keep showing it in their drawer. Inline lists of option values in a list screen
  (`['Services', 'AMC'].includes(x)`) fail lint (`eslint.config.mjs`, `*MasterView.tsx` and `master/**`); options the
  code relies on are system options (`isSystem`, can't be removed) kept in named constants such as `CLOSED_STAGES`.

### 8.3 Activities and the calendar

- **Screens:** `/activities` (list; `?mine=1`, `?type=`, `?status=` from the nav), `/activities/new` (query prefill
  `type`, `status`, `subject`, `relatedModule`, `relatedId`, `start`, `end`, `allDay`; the form remounts for every
  query string and on every return, as Next keeps the page alive), `/activities/[id]` and `/[id]/edit`, and
  `/calendar?view=&date=&users=&activity=`. A quick-create dialog (same Form Builder fields) opens from a calendar
  slot and the phone FAB, and hands what it holds to `/activities/new` ("Open the
  full form"). `ActivityDetailDrawer` marks complete, reschedules, cancels and deletes (`viewer.canEdit`), and shows
  Accept / Maybe / Decline to anyone invited as a colleague, owner or not. The list hides Edit / Delete on rows the
  user was only invited to and leaves them out of a bulk delete. Record drawers have no Activities tab (removed in
  CRM-452); a record's activities are listed in its record page's Related tab (the Activities submodule).
- **Time zone:** activities are true UTC instants; the screens show and enter them in the business timezone from
  `GET /api/activities/meta` (`Asia/Kolkata` by default), never the device's. `utils/zonedTime.ts` (Intl only, a copy
  of the backend's) converts wall clocks and days; `utils/activitySchedule.ts` holds the form's schedule rules
  (Start required, End not before Start, 31 days at most, no Planned start in the past with 5 minutes' grace) with
  the API's messages. Both are checked against the backend by `validators/contractSync.test.ts`. The "now" of the
  past rule is the server's (`meta.now` plus the time elapsed since it was read), not the device clock.
- **All-day contract:** the form holds the first and last day (inclusive) and sends `{ allDay: true, startDay,
  endDay }`; timed activities send `{ allDay: false, startAt, endAt }` as instants. Updates are merge patches, so
  the form always sends all four keys (`''` for the unused ones).
- **Calendar:** FullCalendar v7 (`@fullcalendar/react` 7.1.4, MIT; `temporal-polyfill` for its named-time-zone
  support), loaded with `next/dynamic` on `/calendar` only. Views: month, week, 3 days (tablets), day and agenda
  (phones). `timeZone` is the business timezone: timed entries are ISO instants, all-day entries day strings with
  FullCalendar's exclusive end. The classic theme plugin is used for layout with its palette replaced by
  `calendar/calendar.css`, which maps every `--fc-classic-*` variable to CRM tokens (light blue, dark green). Event
  chips carry the source module's tint (activities, lead / opportunity follow-ups, contract renewals). Activities
  drag and resize to reschedule (long press on touch, no resize on coarse pointers) with an optimistic update and a
  revert on error; follow-ups and renewals are read-only and open their record. Filters (users, types, sources,
  statuses) sit in a rail on desktops, a right drawer on tablets and a bottom sheet on phones.
- **Follow-up activities** (as of 2026-11-26, P2-4): a lead / opportunity follow-up activity (`origin: 'followup'`)
  shows a "Follow-up" chip tinted with its record's module hue (`FollowUpChip`, list subject column,
  drawer badge); its drawer replaces Mark complete / Reschedule / Cancel / Delete with **Record follow-up** (the
  record's edit page) and explains why; the activity form shows its `lockedFields` greyed out and `inert` with a note.
  On the calendar it comes under the lead /
  opportunity follow-up source with that tint, opens the activity drawer and can't be dragged; the derived item of the
  same record is not sent. Lead / opportunity forms hint "Also in Activities & calendar" beside Next Followup Date
  while the switch is on, and the save message adds "Next follow-up added to the activities." (`utils/followUpActivities.ts`
  reads the switch from the form configuration's `activities` / `calendarSync` module setting). The activities list
  leaves follow-up activities out of a bulk delete and hides their Delete.
- **Busy times** (as of 2026-11-26, P2-6, `components/activities/ActivityBusyTimes.tsx`, `useBusyTimes`, query key
  `['activities', 'busy', …]`): in the activity form (page and quick-create) under Attendees, for a timed Planned
  call / meeting / visit with an owner or invited colleagues, a strip for the start's day (08:00–20:00 business time,
  scrolls sideways inside its own box on phones) shows each person's busy blocks (`busy` solid, `tentative` hatched,
  `away` amber) with a status line for people whose calendar couldn't be read ("Not connected: CRM activities only",
  "Calendar can't be read: …", "Couldn't load the calendar: …"), the chosen window outlined and turning red on a clash, an "Everyone free" row
  whose gaps are buttons (at least 32 px wide and high, however short the gap) that set the start, the same gaps as
  wrapping chips under the track on phones, and **Find a free time** (`suggest` = the current length; `from` rounded
  down to the quarter hour so repeated clicks hit the server caches). While the next day's or people's answer loads,
  the previous answer is not used: rows show for the new people with no blocks, no gaps and no "everyone is free"
  line (review fixes, as of 2026-11-26). The query waits 400 ms after the day / people stop changing and is not sent
  for a day more than 366 days from today.
  Quick-create and the drawer's Reschedule dialog show it behind a "Check availability" button; it is read-only in
  view mode and when the start is locked (follow-up activities). Reschedule sends `exclude` so the activity doesn't
  block itself. The calendar's filters have **Show busy times** (only when other people are picked; `?busy=1`): week /
  3-day / day views then draw the picked colleagues' merged busy blocks as faint background bands. Colours are theme
  tokens only (`text-muted`, `warning-main`, `error-main`, brand outline).
- **Cache:** the calendar feed is `['activities', 'calendar', …]`; contract writes invalidate it (renewals), and lead /
  opportunity writes invalidate every activity query (`queryKeys.activities.all`, `QueryProvider` › `applyCrmUpdate`),
  since their saves write follow-up activities (P2-4). Activity writes refresh their own lists, calendar and busy
  times but not `meta` or `video-options`.

### 8.4 Notifications (navbar bell)

- **Component:** `components/layout/NotificationBell.tsx` (extracted from `Navbar.tsx`; the navbar menus' shared
  hover / click behaviour moved to `components/layout/useDropdown.ts`). Data: `services/notification.service.ts`,
  `hooks/queries/useNotifications.ts`, `types/notification.types.ts`, query keys `['notifications', …]`.
- **Polling, no push:** `useUnreadNotificationCount` refetches every 60 s (`refetchInterval`), never in a background
  tab (`refetchIntervalInBackground: false`), and on window focus; the server answers from Redis
  (`cache:notifications:unread:{username}`). A reminder therefore shows within about a minute of its time. There is
  no WebSocket / SSE infrastructure and the app may sit behind a reverse proxy; at about 50 users this is
  under one request a second. SSE through Redis pub/sub can come later with the same endpoints.
- **List:** loaded when the popover opens (`useNotifications`, an infinite query of 20 per page, newest first,
  "Show older" for the next cursor); each page also refreshes the badge with an unread count read from SQL (not the
  cache), so opening the bell corrects a wrong badge and re-caches the right count. Rows: an icon tile in the record's module tint
  (activities olive, contracts their own colour), title, body, time relative to now in the business timezone (exact
  time on hover), unread dot and tinted background. A click marks the row read (optimistic) and opens `href`
  (activities `/calendar?activity=<id>`, which opens the activity drawer even when the calendar is already open;
  contracts `/contracts/<id>`). Header "Mark all as read"; the footer holds an **Unread | All** switch on the left (pill
  tabs, Unread shows its count) and a settings icon button on the right. Unread is the default and the last choice is remembered per browser (`localStorage`
  `crm.notifications.view`); Unread asks the API with `unreadOnly=true` and drops rows read in the popover at once
  (a click, Mark all as read). Empty states: Unread "You're all caught up", All "No notifications yet" (as of 2026-11-27). Badge: unread count on
  the brand fill, capped at "99+". Phones: the popover is `calc(100vw − 32px)` wide with the list scrolling inside
  (`70vh` at most); rows and buttons are at least 40 px tall.
- **Cross-tab:** read / read-all call `notifyCrmUpdate('/api/notifications')`; `QueryProvider` invalidates only the
  `notifications` keys (no audit log refresh: these writes aren't audited), in this tab and every other open tab.
- **Morning email preview:** My Profile › Notifications' morning summary card (`MorningSummaryCard`) opens
  `MorningSummaryPreviewDialog` (the bell popover's footer link was removed on 2026-11-27), which
  fetches `GET /api/notifications/morning-summary/preview` on every opening and renders the email's HTML in a
  sandboxed `<iframe srcDoc sandbox="">` (no scripts, links inert), full screen on phones, with notes when mail is
  off, the user has no address or nothing is due, and when they won't get it (`notSentReason`: turned off, out of
  office, on leave). Admin roles also get "Send me a test"
  (`POST …/morning-summary/test`); the API's message shows in a toast.
- **Notification settings:** the popover footer's settings icon button (tooltip "Notification settings") closes the popover and opens My Profile ›
  Notifications (`/profile?tab=notifications`), where each bell kind can be turned off (Profile Phase 3).
- **Security alerts** (SEC-12): `security_alert` rows (Monitoring admins only, a system kind that can't be turned off)
  open Admin › Audit Log on the Alerts tab with that alert's drawer (`/admin/audit-log?tab=alerts&alert=<id>`,
  `notificationHref('audit-log', id)`; entity module `audit-log`).
- **Storage and backup warnings** (DAT-07 / DAT-08): `system_health` rows (Monitoring admins only, a system kind that
  can't be turned off) open Admin › System Health on the warning's tab (`/admin/system-health?tab=storage|backups`,
  `notificationHref('system-health', tab)`; entity module `system-health`).

### 8.5 Admin › Integrations (P2-1)

`/admin/integrations` (`IntegrationsView.tsx` in `AdminPageShell`; this section is its Calendar & email and People tabs,
`components/settings/integrations/CalendarAndPeopleView.tsx`, §8.25 has the page; the navbar
"Integrations" item is shown to admin roles only, `navGroupsFor(role)`). One read
(`GET /api/admin/integrations`, query key `integrations.admin`) feeds: readiness alerts (no key, unreadable secret,
not HTTPS, the dev test calendar on), the server facts row, one `ProviderCard` per provider (P2-2b, as of 2026-11-26:
Google key upload or paste with a summary that never echoes the key, the service account email, numeric Client ID and
the exact scopes text to copy into the Admin console; Microsoft client ID, write-only secret with "Replace", expiry
and tenant; the domains the provider serves as chips (a domain the other provider serves is disabled); health and
People counts, with "Show problems" opening People filtered to calendar problems; a two-step "Test connection" with
an optional "Also test as" person; the switch stays disabled until a passing test), the company calendar settings
card, "What goes to calendars" (Followup Types) and the People table (`integrations.people`) with the company email
editor and, per person, the calendar column (provider, status, last error, override / left-out chip) and a
"Calendar…" dialog (`CalendarChoiceDialog`: provider by email domain or an override, leave out of sync with a note,
"Check now"). `?tab=people&issue=<filter>` (the admin notification links) scrolls to People with that filter, on first load and
whenever the bell pushes the link while the page is open (`useSearchParams` in a small Suspense-wrapped listener).
"Also test as" lists only people the provider would sync. Each card keeps its own draft; the view joins
their dirty flags into one `useLeaveGuard`. Writes call `notifyCrmUpdate('/api/admin/integrations')`; settings and
sync-type saves also notify `FORM_CONFIG_SYNC_ENTITY`, so an open Form Builder reloads instead of saving stale module
settings or option meta back; a company email change also notifies `MASTER_DATA_SYNC_ENTITY` (`'master-data'`), which
`QueryProvider` maps to the master data (user directory) query only, so every open tab picks up the new address. A
failed background refetch keeps the cards (and their unsaved drafts) on screen with an inline "Try again" warning;
the full-page error shows only when nothing has loaded yet. Webhooks (P2-7, as of 2026-11-26): the server facts'
"Webhooks" shows Active with the safety-net interval, or why not (no public address / needs HTTPS / switched off),
from `webhooksOffReason`; each calendar `ProviderCard` has an "Instant updates (webhooks)" line (Live / Starting /
Some refused / Off / Not available, with counts) under the webhook URLs; the People calendar column adds a chip per
synced person (Instant / Starting / Polling only, with a tooltip). Labels live in `integrationUi.tsx`; the fields are
optional in `integration.types.ts`, so an older server still renders.

**Provider logos (CRM-90, as of 2026-12-17).** Google, Microsoft, Zoom and WhatsApp show their own logo in their own
colours (`ProviderMark` in `integrationUi.tsx`, `hasBrandMark(key)`) wherever the app shows a provider: the
`ProviderCard` header, the All integrations connector cards, the email logging provider rows and My Integrations'
calendar card. The logo sits on a neutral tile (`brandMarkTileSx`: paper with the standard border), never a
brand-tinted one, and keeps its colours in dark mode; these third-party hex colours are the one exception to the
"no hardcoded colours" rule. Connectors without a drawn logo (QuickEmailVerification, IndiaMART, SMS, telephony) keep
a theme-coloured Material icon on the brand-tinted tile.

### 8.6 Company calendar status (My Profile › Connected accounts, P2-2b)

As of 2026-11-26. The self-contained `components/integrations/CalendarConnectionsCard` (own service, hook
`useOwnCalendarSync` with query key `calendarConnections`, and types contract-tested against the API) lives in My
Profile's **Connected accounts** tab (`/profile?tab=connected-accounts`, `ROUTES.PROFILE_CONNECTED_ACCOUNTS` = the API's
`CALENDAR_CONNECTIONS_PAGE`, §8.7; Profile Phase 4). Since P2-2b it is **status only**: the provider and mailbox, a
status chip (Setting up / Synced / Needs attention / Paused), since and last-synced dates and one calm sentence, or why
the person isn't synced (no company email, excluded by an admin, …). There is nothing to connect or disconnect, and it
never shows an error code or provider text (admins fix problems). Its old props (`callback`, `onCallbackHandled`) are
kept for compatibility and ignored. The CRM calendar shows `CalendarSyncStatusAlert` (an info notice with a "Details"
link) while the status is error or paused. The old page `/connected-calendars` only redirects to the tab.

Calendar → CRM (P2-5, as of 2026-11-26): the card has **Sync now** (while Synced; `useSyncOwnCalendar`, a fixed
sentence per answer from `pullRequestMessage`) and says when changes come back by themselves (`syncHours`).
`CalendarSyncStatusAlert` also starts the **silent page pull** when the calendar page opens (`useCalendarPagePull`,
reason `page`, once per 3 minutes per tab via memory + `sessionStorage`); a pull that changed something (or a queued
one, 8 s later) refreshes activities, leads and opportunities; the status card's and People rows' "Last synced" are
read again then too. Admins get **Sync now** in a person's calendar dialog
(`useSyncPersonCalendar`). The activity drawer's When card shows `ActivityCalendarNotes`: "Updated from Google
Calendar / Outlook <time>" (`calendar.externalUpdatedAt`), and fixed lines for a link that became a repeating event
(`unsupported`), was deleted there (`removed_remote`), is longer than 31 days (`errorCode = too_long`) or a follow-up
kept its time (`warning`; the API returns that note for 7 days after the calendar change only).

### 8.7 My Profile (`/profile`)

- **Page:** `app/profile/page.tsx` (signed-in only), content in `components/profile/` (`ProfileView`,
  `PhotoCropDialog`). Reached from the navbar user menu's "My Profile" and the mobile drawer's account block. A header
  card (large `UserAvatar` with change / remove photo, name, role, department, username, last sign-in) and pill tabs,
  **Profile**, **Notifications**, **Connected accounts**, **Security** and, while Pulse is on, **My day** (§8.65), kept in
  the URL (`?tab=notifications`, `?tab=connected-accounts`, `?tab=security`, `?tab=my-day`; anything else opens Profile).
  A tab switch keeps the other query params.
- **Profile tab:** "Personal details" (first name, last name, mobile (required, CRM-482), office phone; `PATCH /api/me/profile`, field
  errors mapped back to the inputs) and two read-only admin-managed cards, "Work details" (job title, department,
  member since, work email) and "Access" (username, role, reports to; CRM-479). User fields are not in Form Builder (they are treated like admin settings).
- **Notifications tab** (Profile Phase 3, as of 2026-11-26; `GET` / `PATCH /api/me/preferences`): cards with their own Save — which bell kinds appear (one "In app" switch per
  kind; an Email column appears only once a kind can email), the morning summary email switch with its preview,
  the **default reminder** for activities the user creates (company default, No reminder or a reminder label; it only
  pre-fills the activity form's Reminder, client side, on top of the admin default and below a prefill), and **out of
  office** (start / end date, optional message, checked with `utils/notificationPreferences.ts`, the API's rules).
  While out of office (or on leave) the user gets no morning summary and pickers, the assigned-user card and Admin ›
  Users show "Out of office until <date>" / "On leave" next to them (labelled, not hidden); bell notifications keep
  arriving. The user list carries the dates and the client compares them with the business day.
- **Connected accounts tab** (Profile Phase 4, as of 2026-11-26):
  `CalendarConnectionsCard` (§8.6), status only since P2-2b (the company calendar is connected by admins; nothing to
  connect or disconnect). Also in the navbar user menu and the mobile drawer.
- **Security tab:** "Change password" (current / new / confirm, live checklist from `utils/passwordPolicy.ts` and `usePasswordPolicy`,
  the company's rules as the API checks them) and "Where you're signed in" (`GET /api/me/sessions`: device, IP, signed-in time, "This device"
  for the current one, Sign out per other row, "Sign out of all other sessions").
- **Photo:** picked, cropped to a circle in the browser (zoom + drag / arrow keys to pan) and uploaded as a 256 × 256
  WebP (JPEG fallback) of at most 512 KB, base64 JSON like other uploads. Shown everywhere through `UserAvatar`
  (`src` = `${API_URL}/api/user-photos/<id>`, initials on the brand gradient as the fallback); the URL changes with
  every upload, so the browser caches each one forever. The navbar reads name and photo from the auth user (login
  response, then `GET /api/auth/me`); profile / photo saves merge the saved name and photo into it (`updateUser`)
  and refresh the users master data (`['masters']`) so pickers show the new name at once.
- **Data:** `services/profile.service.ts`, `hooks/queries/useProfile.ts` (keys `['me', 'profile']`,
  `['me', 'sessions']`), `types/profile.types.ts`.

### 8.7 Admin › Users (`/admin/users`)

- **Page:** `app/admin/users/page.tsx` in `AdminPageShell` (admin roles), content in `components/settings/users/`;
  a "Users" card on the admin landing page. Not registered in Form Builder.
- **List:** header card with the count and "Add user", a wrapping filter toolbar (search, Active / Inactive / All,
  role, department), a table in its own `overflowX: auto` container on tablets and desktops and cards on phones, row
  actions (Details, Edit, Resend invite / Send password reset link, Deactivate / Activate, and Sign out all sessions for an inactive user), pagination. `GET /api/admin/users` + `GET /api/admin/users/meta`
  (roles with their access, departments, managers, company domains).
- **Add / edit drawer:** a **Profile** section card (CRM-481 merged the old Name, Sign-in, Work and Contact cards):
  first / last name, username (read-only after creation), email (required on create because the invite goes there,
  with "allow another domain" outside the company domains; no password: the user sets their own from the emailed
  link), job title, department, **mobile (required, CRM-482)** and office phone; then **Access** (role picker with its
  access hint from `utils/roleAccess.ts`, reports to; CRM-479), flags (group login, on leave), security groups and,
  for an inactive user, record transfer. The layout is in code: user fields are not in Form Builder. API field errors
  map to the inputs. Mobile is required on add, edit, My Profile and Bulk add (frontend `requiredPhoneSchema`, backend
  `requiredPhone`): an existing user saved without one must be given a mobile the next time their form is saved, while
  other API writes that leave `mobile` out (deactivate, role-only `PATCH`) are unaffected.
- **Invite status:** the Status column shows **Invited** (with "Invite expired" / "Invite not sent" when the newest
  link expired or there is none) or Active, and "Reset link sent" while a reset link is outstanding.
  `SendInviteDialog` sends a new link (Resend invite / Send password reset link); when the email can't be sent the
  mail server's reason is shown in the dialog (also right after Add user: the user is added, Invited, and the dialog
  offers Try again).
- **Leaver record transfer (SEC-11):** deactivating can move the person's records to new owners in the same step
  (`POST /:id/deactivate { transfer }`), and an inactive user's records can be moved later (`GET /:id/records`,
  `POST /:id/transfer`, progress `GET /:id/transfer`, `POST /:id/transfer/cancel`). It is one background Mass Update
  run (`module = 'leaver'`); how records are picked, what "open" means and how follow-ups and repeating activities
  move: §5.7.
- **Details (CRM-497):** the first row-menu item, for every admin with the Users area (also on users they can't
  manage: it changes nothing), opens `UserDetailsDrawer`, a read-only right drawer (full width on phones) fed by one
  request, `GET /api/admin/users/:id/details` (`user-admin/userAdmin.details.ts`): headline tiles (records owned, last
  sign-in, last activity, sign-ins in 30 days), Profile, Access (role and its admin areas, reports to, direct reports,
  security groups, group login, on leave, out of office), Account and sign-in (status chips, added when / by whom,
  deactivated when / by whom from the newest User STATUS_CHANGE entry, last activity, invite / reset link state,
  password last set, signed-in sessions from Redis, wrong passwords in a row, lock), records owned per module (the
  leaver transfer counts, all and open, with the latest transfer), and the 15 newest audit entries about the user and
  by the user. "Full log" (admins with the Monitoring area) opens Admin › Audit Log at `?user=<username>`: the Users
  tab with that user's log open.
- **Delete user (CRM-465):** an inactive user's row menu offers **Delete user** (`DELETE /api/admin/users/:id`,
  `DeleteUserDialog`). It is refused while they own records (the dialog lists them and opens Transfer records), have
  direct reports, a connected calendar or a transfer still running, so nothing is left owned by a user who no longer
  exists. Records and history keep the username as text; the account's own rows go with it. Audited as User DELETE.
- **Bulk add (SEC-11b, CRM-222):** "Bulk add" in the header opens `UserImportDialog` (loaded on first open with
  `next/dynamic`), modelled on Admin › Holidays' import: upload an .xlsx / .csv (parsed in the browser with the shared
  import kit), map its columns (First Name*, Last Name, Email*, Username, Role, Department, Job Title, Reports To,
  Mobile*, Office Phone, Group User), then a server check (`POST /api/admin/users/import` with `dryRun: true`, up to 200
  rows) with a "Role for rows without one" picker and the "allow another domain" option for every row (shown, as in the
  user form, whenever an email is outside the company domains, so every time when none are set). Every row
  follows Add user's rules, read once per request (`userAdmin.import.ts`, a pure classifier plus lookups): a blank
  username is made from the name as the drawer suggests it (`suggestUsername` + `firstFreeUsername`, ported to
  `user-admin/username.ts` and contract-tested), emails and usernames must also be free among earlier rows of the
  sheet, Reports to names a username, email or full name of an active non-group user or of an earlier row (a manager
  further down the sheet or an ambiguous name is a row problem; a full name or address the row shares with someone
  else is looked up as theirs, the row itself counting toward "Two people are called X"; an address held by an
  earlier group row and an earlier person names the person), and the SEC-10 manage rule is a row problem on Role.
  Only ready rows are sent, 5 per request one after another (≤ 10 accepted): every user costs a bcrypt hash, a locked
  transaction and a synchronous invite email, and a slow mail server can take ~20 s per send, so the dialog gives an
  adding request 2 minutes (`USER_IMPORT_COMMIT_TIMEOUT_MS`, not the app's 30 s) and the server stops sending invites
  once the request has run 15 s (`USER_IMPORT_INVITE_BUDGET_MS`; the rest are reported not sent, for Resend invite).
  The server checks the rows again and adds each through `createUserRecord`, the same create as Add user (own
  transaction, locks, `User CREATE` audit), so one bad row never stops the others. **A batch sent again is safe:**
  each added row is kept in `UserImportRows` (importId + rowNumber → user, and later its invite outcome) in the user's
  own transaction, under a lock per row; a request with the same `importId` reports rows found there as added (their
  user, the kept invite outcome or "not known") without checking, adding or inviting them again; only rows whose
  user the same admin created (`Users.createdBy`), since the id comes from the browser: another admin's row is refused
  (`IMPORT_ID_IN_USE`), and the id is lower-cased so the lock name matches. So when an answer is
  lost (timeout, dropped connection), "Try the rest" re-sends that batch, and a group login with a blank username
  can't get a second account. A batch the admin leaves unknown (Finish without trying again) is listed "may already be
  added: check the Users list" in the results and the download. After a request's rows: user caches dropped once,
  calendar enrolment per new user (the enrolment context read once), then the invites one by one; none of these
  after-save steps (nor the summary audit) fails the request: a throw is logged, and an invite that throws is that
  row's "not sent". A user whose invite wasn't sent stays added and is listed in the results ("Resend it from the
  user's menu"). Rows not added can be
  downloaded as an .xlsx with an Errors column and uploaded again. Each request is audited with source `IMPORT` and the
  dialog's `importId` as request id, plus one `Import IMPORT` summary (`entity: users`, `alreadyAdded` when a re-sent
  batch held rows added before); adding requests are limited to
  60 / 10 min per admin (`ratelimit:admin-user-import`, dry runs not counted).

### 8.7a Admin › Roles (`/admin/roles`)

- **Page:** `app/admin/roles/page.tsx` in `AdminPageShell`, content in `components/settings/roles/`; the "Roles" card
  on the admin landing page. Not registered in Form Builder (admin page).
- **List** (`RolesView`): a card grid (`repeat(auto-fill, minmax(min(100%, 280px), 1fr))`) with each role's name (a
  lock on Super Admin), its access badges (Admin for a full admin, "Admin: Users, Data" for some areas, Sees all,
  Custom), active / inactive user counts, description and the
  number of modules it can work in (any right); actions Edit (View for Super Admin), Duplicate ("Copy of …") and Delete.
  The shared `RoleAccessBadges` (roles cards, Admin › Users list, user drawer, role picker) stays inside its container
  (CRM-647): a some-areas badge names the first two areas and counts the rest ("Admin: Users, Company +4 more",
  `adminAreasBadgeLabel`), lists every area in a tooltip that also opens on tap, and ends in an ellipsis if still too
  wide.
- **Editor** (`RoleEditorDialog`, full screen on phones): Role Name, Description, **Admin access**
  (`AdminAccessSection`: No admin access / Full admin / Some areas, with one checkbox per area, one column on phones
  and two from `sm`; a non-full admin can't pick Full admin or an area they don't hold, and a role holding one opens
  read only for them) and the permission grid (`PermissionGrid`): one row per module, one All / Own / None (or Yes / No) select per action, with
  presets (Full access, Own records, View only, No access). Every action is set on its own; only Export is locked to No
  while View is None (CRM-480), as the API normalizes it. The **Export limit** shows only while some module may export
  (CRM-483); hidden, its saved value is kept. A table from `md` up (own `overflowX: auto`), one card per
  module on phones. Read-only for Super Admin. API field errors map to the inputs.
- **Delete** (`DeleteRoleDialog`): a role with users asks for the role to move them to (Super Admin is offered only
  to a Super Admin).
- **Data:** `services/role.service.ts`, `hooks/queries/useRoles.ts` (key `['roles']`); writes also refresh the users
  queries, the master data and the signed-in user (`refreshUser`), so a change to your own role shows at once.
- **Admin › Users** picks a role from the roles of this page only (no free text).
- **Group level:** the grid offers All / Group / Own / None on modules with an owner and a "Group records" preset (Own
  records widened to the user's security groups); Group shows in emerald, Own in amber.

### 8.7b Admin › Security Groups (`/admin/security-groups`)

- **Page:** `app/admin/security-groups/page.tsx` in `AdminPageShell`, content in `components/settings/security-groups/`;
  the "Security Groups" card on the admin landing page. Not registered in Form Builder (admin page).
- **List** (`SecurityGroupsView`): the groups as a tree of cards (sub-groups indented under their parent, less on
  phones), each with its name, an Archived badge, its parent, description (2 lines) and up to six members ("+N
  more"; inactive members struck through); actions Edit, Add sub-group, Archive / Restore and Delete (refused while
  sub-groups sit under it). Cards stack their actions under the text below `md`.
- **Editor** (`SecurityGroupDialog`, full screen on phones): Group Name, Parent Group (the group itself and its
  sub-groups are not offered), Description (long text) and Members (a multi-select of active users showing each
  person's role and current groups; members who were deactivated stay listed until removed). Saving an existing group
  sends the settings, then the member list if it changed.
- **Data:** `services/securityGroup.service.ts`, `hooks/queries/useSecurityGroups.ts` (key `['securityGroups']`);
  writes re-read the signed-in user so the admin's own teammates update at once.
- **Groups on the user** (SEC-11): `AdminUserDto.securityGroups` lists the groups a user is in (archived ones too), and
  the Admin › Users Add / Edit user drawer saves them with the other fields: `groupIds` on `POST` / `PATCH
  /api/admin/users`, one Save changes / Add user button (CRM-499; the separate "Save groups" button and `PUT
  …/:id/security-groups` are gone), applied by `applyUserGroups` inside the user write's transaction. It writes only the difference under the `security-groups` lock plus the
  user's `user:id:<id>` lock, so it can't lose a change made meanwhile on this page (unlike re-sending a group's whole
  member list). Rules, the same wherever members change: the admin must be allowed to manage the person
  (`assertMayManageUser`; on this page only the members added or removed are checked, so a group holding a Super
  Admin can still be edited by an Admin as long as that member stays); a group can't be newly joined while archived;
  an inactive user can leave groups but not join one (as the dialog offers new picks from active users only).
  Deactivation keeps memberships, so a leaver's old records stay visible to their teammates. Audited per touched
  group (`membersAdded` / `membersRemoved`) and on the user (`User` `UPDATE` `securityGroups: { from, to }`).

### 8.8 Display formats (Admin › Company formats, Profile Phase 5)

One company-wide setting for how dates, times and numbers are **shown** (no per-user locale): date format (six
patterns, default `DD-MMM-YYYY`), 12- or 24-hour time, Indian or international digit grouping. The currency is fixed
(INR, `₹`, 2 decimals in documents; a quotation may be in another currency, set on the page's Currencies tab, §8.29)
and the timezone stays `BUSINESS_TIMEZONE`. The page has two tabs (CRM-294): Dates & numbers and Currencies, each
saved on its own (`CompanyFormatsView` → `DisplayFormatsPanel`, `CurrenciesPanel`). Stored in `CompanyFormatSettings` ([database design §4.31](database-design.md)), served by
`/api/company-formats` ([API plan §2.7](api-plan.md)).

- **One formatter core.** `backend-crm/src/modules/company-formats/core/displayFormats.ts` is pure and dependency-free
  (month and weekday names spelled by hand, so output never depends on the ICU version; `Intl.NumberFormat` only for
  digits). `npm run sync:display-formats` copies it to `frontend-crm/src/lib/display-formats/` (generated, never edited
  there); `validators/contractSync.test.ts` fails while the copies differ, like the PDF and drawer-layout models.
- **Legacy styles until an admin saves.** No row = `customized: false`. Each converted call site passes its own
  pre-Phase-5 pattern as a `legacy` hint (`24-Oct-2026, 01:07 PM` in lists and audit times, `25 Nov 2026` in forms and
  PDFs, `05 Nov 2026, 14:30` for "generated at", `Wed 25 Nov` in the bell and the morning email), so nothing changes
  until the first save, which then applies one format everywhere. "Reset to CRM defaults" deletes the row. Known
  exact-reproduction exceptions: `Sept` → `Sep`; `-₹5` instead of `₹-5` on sites that built the sign by hand; the
  frontend instant formatters show the business timezone instead of the device's (the same for devices in IST).
- **Backend users** read `companyFormatsService.load()` (through `cache:lookups:company-formats`; Redis down → the
  database; a failed read → the defaults with a warning, so a PDF, a reminder or a timeline never fails over it):
  quotation PDFs (dates, amounts, numbers, amount in words: lakh / crore for Indian grouping, million / billion for
  international; the PDF cache key includes the formats), the morning summary email (once per run), new bell
  notification texts (once per delivery, sweep or participant notice), audit display times (record timeline, Form
  Builder trail, Admin › Audit Log, ledger status) and, in Admin › Audit Log (entry detail, undo preview, list
  summary), the Before / After values: once saved, `YYYY-MM-DD` days, `YYYY-MM-DDTHH:mm` wall clocks and ISO instants
  (by shape) and fields whose form type is `amount` (grouped, no currency symbol) follow the formats; other numbers stay
  as stored (a bare number may be a year or a count), as does every value while not customized
  (`auditAdmin.present.ts` `cellValue`; the labeler carries the formats). The "Exported N entries" summary count
  follows the grouping. Formatters take the formats as their last argument, defaulting to "not customized".
- **Frontend** (`utils/formats.ts`): a module-level store seeded from a `localStorage` snapshot (`crm.companyFormats`)
  so a returning device renders the right formats before `GET /api/company-formats` returns; `CrmDataBootstrap`
  keeps it fresh (TanStack Query, stale 30 min and refetched every 30 min while the tab is visible, so other users
  see a change within 30 min or on reload) and a save fires `notifyCrmUpdate('company-formats')` so other tabs
  refetch. Frontend instant formatters convert to `BUSINESS_TIMEZONE`.
- **Never re-formatted:** stored values and API JSON (ISO dates, plain numbers; the audit entry's raw `changes`),
  native date / time pickers (the browser decides), exports (the frontend CSVs and the audit CSV / XLSX "Time" and
  "Changes" columns stay on their fixed format: `presentContext([], DEFAULT_DISPLAY_FORMATS)`), and text formatted
  when it was written (`Notification.title` / `body`, `Lead.ratingReason`, saved PDFs).
- **PR5b** (build plan "Profile Phase 5b") moved the remaining ad-hoc call sites onto the same adapters, each with its
  own legacy hint: the private date / time helpers of the settings, profile, audit log, table filter, follow-up,
  ticket, contract and holiday screens, raw ISO columns, record counts (table pagination, toolbar and filter pills,
  search, the audit screens), inline percentages, calendar titles and filters (month-first order for `MM/DD/YYYY`)
  and the time picker's hints; on the backend the audit Before / After values and summary count above and the
  commission-limit message (`₹1,000` in both groupings; the frontend mirror formats with the live setting). With
  that, a save applies to every screen.

### 8.9 Booking links (`/booking-links`, `/book/<slug>`, Calendar Phase 4)

As of 2026-11-26. **Management** (`components/booking-links/`, React Query keys `['bookingLinks', …]`, refreshed by
`notifyCrmUpdate('/api/booking-links')`): the user menu and the mobile drawer show **Booking links** when
`GET /api/booking-links/access` says the switch is on and the user may create links or is an admin, or whenever the user
owns a link (`ownsLinks`: one an admin made for them, or kept after their role lost the right; review fix, as of
2026-11-26) so they can see its bookings and turn it off (`layout/useShowBookingLinks.ts`, cached 5 min). The page lists the user's links as cards (one column on phones, two on
tablets, three on wide screens): copy link, open, on / off, edit, bookings (latest 50, links to the activities), new
address. Admins get "Everyone's links" and an owner picker when creating. The create / edit dialog (full screen on
phones) holds type, durations, location, note, weekly hours (`AvailabilityEditor`: each weekday on / off with up to
three ranges, "Same for Monday to Friday"; plain buttons, no drag), buffers, notice, days ahead, bookings a day,
reminder, phone / company questions and an optional related record. A link whose owner's company calendar is in error
shows "Calendar problem: no times shown"; without a calendar, "CRM activities only". **Admin**: the
`BookingLinksSettingsCard` on Admin › Integrations (switch, who may create).

**Public page** (`app/book/[slug]/page.tsx` → `components/booking/PublicBookingPage.tsx`): outside the app shell (no
navbar, no auth redirect; `PasswordChangeGate` leaves `/book/` alone), `robots: noindex`, `referrer: no-referrer`,
phone first. Duration picker (when several), a day strip (scrolls inside itself; previous / next week), the day's
times as tap targets of 44 px, then name / email (+ phone / company when asked, + message) and a hidden honeypot. Times
show in the visitor's browser time zone, or the company's on request; a time falling on another local date says so.
A taken / expired time sends the visitor back to the refreshed times with a notice; what they typed is kept (the page
holds the details, not the form). While another duration's times load, the previous duration's times are not shown
(their tokens carry the old length), and the form header shows the length. Only a 404 shows "This booking page isn't
available"; a request that got no answer (offline, API unreachable) shows a retryable "couldn't reach the booking
service" (review fixes, as of 2026-11-26). The confirmation offers an `.ics`
download (no email is sent). Theme tokens only (brand blue / green for selection and focus).

### 8.10 Email logging (Calendar Phase 4)

As of 2026-11-26. React Query keys `['emailLogs', …]` (`hooks/queries/useEmailLogs.ts`), refreshed by
`notifyCrmUpdate('/api/email-logs')`. **Record drawers**: `EntityDetailDrawer` takes `emails={{ module, id }}` and adds an
**Emails** tab after Activities (Contact, Lead and Opportunity drawers) only while the company switch is on
(`utils/emailLogging.ts` reads `moduleSettings.activities.emailLogging.enabled` from the form configs, so no extra
request); the panel (`components/email-log/RecordEmailsPanel.tsx`) is loaded when the tab opens and lists emails
newest first with "Load more" (20 a page): subject, time, Sent / Received, from / to, the plain-text snippet (three
lines), an attachment mark, who it was logged from, and "Open in Gmail / Outlook" on the caller's own copy. Restricted
viewers see a one-line note. **Admin**: `EmailLoggingSettingsCard` on Admin › Integrations (switch, default for
people, visibility, retention, snippets, provider health and counts, scopes to copy) with the page's unsaved-changes
guard; `PersonEmailLoggingSection` inside the People › calendar dialog (company default / on / off saved at once, status,
"Log now", delete logged emails with an inline confirmation). **My Profile › Connected accounts**:
`EmailLoggingStatusCard`, read-only, hidden while the company switch is off. Theme tokens only; every layout wraps
(`minWidth: 0`, `flexWrap`, one column on phones).

### 8.11 Long text fields (descriptions, remarks, notes, terms, reasons)

As of 2026-11-27. **Long text has no character limit**, end to end: no counter or `maxLength` in the UI, no `.max()` in
the Zod schemas (frontend `optionalLongText` / `requiredLongText` / `optionalDescription` in `validations/common.ts`,
backend the same names in `validators/common.ts`), and NVARCHAR(MAX) columns (migration
`20261227090000_long_text_unlimited`; `validators/longTextLimits.test.ts` checks the columns and that the schemas take
any length). The only cap is the API's 1 MB JSON body limit. This covers descriptions, remarks, notes, terms (product
and quotation), inactivity reasons, line item Description / Note, ticket case notes, contract / partner descriptions,
activity remarks, the booking link note and admin-added Long Text (textarea) fields (an admin's own Max Length rule
on a custom field still applies). Kept on purpose: street addresses (250, shown with a counter), the public booking
page's visitor message (1,000, an unauthenticated form) and the Out of office message (200, a one-line status).

Admin text boxes follow the same rule (2026-11-28, migration `20261228090000_admin_long_text_unlimited`): the role
description (Admin › Roles), the PDF template description and the Drawer Layout builder's Text block have no limit,
and use `LongTextInput` like the Form Builder's option lists (new field / New Dropdown, one option per line) and the
integrations' service account key box. The key box keeps its 10 KB size cap (a key file, not long text, no counter);
the PDF builder's company Address keeps its 1,000 cap with a counter. The drawer's Text block is shown through
`ClampedText`.

Every long text input is one control, `LongTextInput` (`components/forms/LongTextInput.tsx`), reached through
`RhfTextField multiline` in React Hook Form forms (so Form Builder-rendered textarea fields, built-in or custom, get it
too) and used directly in dialogs and non-RHF forms. It starts at 3 lines, grows with the text to 10 lines, then
scrolls inside (no resize handle); an expand button opens `LongTextEditorDialog`, a larger editor that edits a copy
(Done or Ctrl / ⌘ + Enter applies it, Cancel / Escape leaves the field as it was; Enter there never reaches the form's
or dialog's own Enter handlers). Short dialogs (inactivity reason, Out of office message) and street addresses turn the
expand button off (`expandable={false}`). A counter shows only when a `maxLength` is passed, which long text never
does. Read-only places show long text through `ClampedText` (`components/common/ClampedText.tsx`): the first 3 lines
and a "Show more / Show less" toggle that appears only when the text runs longer (measured, follows resizes; a click
doesn't reach the table row; unbroken strings wrap). `ReadOnlyField` (record views, drawer field blocks, drawer custom
fields) clamps text values by default; the generated textarea table columns, line item
descriptions, the follow-up history and the activity drawer use it too. PDFs print long text in full: line breaks kept
and `overflow-wrap: break-word` on the page (and on the PDF builder canvas). New long text fields follow
`.claude/rules/long-text-fields.md`.

**Formatted long text (CRM-383).** The quotation's Payment Terms Description and Terms & Condition Description, and
the dropdown templates that fill them (`meta.description` of `quote_payment_terms` / `quote_terms_template` options,
Form Builder › Dropdowns), keep bold, italic, underline, strikethrough and bulleted / numbered lists. They are edited
with `FormattedTextInput` (`components/forms/FormattedTextInput.tsx`, whose TipTap editor, `FormattedTextEditor`, is
fetched when the field is first shown, §8.1a; `RhfFormattedTextField` in the quotation
form): toolbar plus the usual shortcuts, 3 to 10 lines then scrolls, no limit. The value is a small HTML subset
(`<p> <br> <strong> <em> <u> <s> <ul> <ol> <li>`, no attributes) defined in `pdf/document/formattedText.ts` (synced to
`lib/pdf-document`): the API sanitizes it on save (`optionalFormattedText`, the option meta transform), anything else is
stripped. Plain text (older values, imports, built-in templates) stays plain and still reads with its line breaks.
`ClampedText` / `ReadOnlyField` show formatted text styled (clamped by height, 3 lines); the PDF Terms block prints it
styled; everywhere text is expected (PDF field values, list exports, merge fields, the audit log, Copy) it reads as
plain text with "•" / "1." list items.

### 8.12 Line items follow the Product Category (CRM-173)

On a record with both a Product Category (`productCategory`, the shared `shared_product_category` dropdown the
Product Catalog uses) and line items, which are opportunities and quotations, the lines follow the selected categories.
Convert Lead creates opportunities without lines and imports write no opportunity lines, so neither is affected.

**Quotations** (CRM-252 / CRM-253) follow it exactly like opportunities. Their Product Category starts as the
opportunity's and is a required-by-default field on every quotation form (`QuotationLineItemsSection
followProductCategory`, the same guard dialog on the Overview tab). It and the line items are editable on edit and on
revise from either side, but **locked on create** (CRM-284): a new quotation from an opportunity shows the
opportunity's Product Category as a disabled input (`LockedInputs`) and its lines read-only
(`CrmLineItemsEditor locked`: the view page's table with an editable Currency above it); either one the opportunity
left empty stays editable. Frontend only: `POST /quotations` still takes them as sent. Every rule below applies, on the server too (`createQuotationRecord`, quotation `update`). Quotation
imports don't send Product Category: the quotation copies its opportunity's and its lines aren't checked. A revision's
lines from the version it revises count as already on the record. The opportunity is never changed by a quotation.

- **Picking.** The Product Catalog popup (`ProductLookupModal productCategories`) lists Active products of the selected
  categories only, and its Product Category filter lists only them ("All" = all of them). Typed suggestions ask
  `GET /api/lookups/products?productCategories=<csv>`; a typed exact catalog name of another category stays a typed
  product with a hint to add the category. With no category selected the catalog shows nothing and the editor says
  to pick one on the Basic tab. Products without a category in the catalog can't be picked.
- **No stale catalog rows** (CRM-180). The popup's first page loads as soon as a category is picked
  (`useServerLookupModal prefetch`: while closed it keeps the popup's opening query loaded under the same key), so it
  opens straight on the new category's products. Picker queries keep the previous rows on screen while the next ones
  load only within one scope: every picker query is keyed on its criteria and pill, so a new scope (other categories,
  other locked filters) never shows another scope's rows. Since CRM-496 the catalog is search first (§8.54); since CRM-552
  a record with a Product Category lists **every** Active product of its categories (no recently viewed, no top N:
  `useServerLookupModal showAll`, which reads every `/lookup` page), and a search narrows them.
- **A category's last line goes, the category goes** (CRM-177): any line change that leaves a category without a
  line removes it from Product Category, the last one too (the field's required check then asks for one again).
  That is the Remove line ×, the Product field's clear ×, and picking a product of another category on a line;
  removing one of two lines of a category keeps it, and typing over a product name removes nothing. Products whose
  details haven't arrived yet are looked up (`GET /api/lookups/products?ids=`) before deciding. Typed products have
  no category.
- **Removing a category** that still has lines asks first (`useProductCategoryLineGuard`): "Remove Category & Lines"
  removes it with its lines and recomputes the totals; "Keep Category" changes nothing.
- **Server.** `assertLineItemsInCategories` (shared/lineItems.ts) refuses a save that creates a mismatch, `400` on
  `lineItems.<n>.productName`: a newly linked product outside the selected categories (or without a category), or a
  category removed while its lines stay (checked when the edit sends `lineItems` or `productCategory`). A line the
  record already had whose product was outside its saved categories (saved before CRM-173, or the product moved
  category in the catalog since) keeps saving, so older records stay editable; the editor marks such a line
  "Product Category X isn't selected". Deleted catalog products are not checked. Categories compare trimmed and
  case-insensitive.
- **A category without lines goes on save** (CRM-191): saving with a selected category that no line holds (picked, but
  its lines never added) still saves, without that category. The server decides (`unusedProductCategories` in
  shared/lineItems.ts, applied by `createOpportunityRecord` and by an edit that sends `lineItems`), so the API, the
  form and Convert Lead / imports store the same thing; the save's response names the dropped categories in
  `removedProductCategories` and the form's toast says "Product Category 'X' was removed because no line item was
  added for it." (`removedCategoriesMessage`, warning toast on the list). Nothing is dropped when the save has no
  lines (the "at least one line item" check refuses it) or when no line holds any selected category (only typed
  products, or older lines outside the categories), so the required Product Category is never emptied by a save.
- **Hidden field.** Product Category is a soft field: when an admin hides it in the Form Builder (inactive or not
  visible in the form), nothing on the form could change it, so neither the editor nor the server applies the rule
  (`followsProductCategory` in opportunity.service.ts, the same test in `CrmLineItemsSection`).
- Code: `components/forms/rhf/lineItemCategories.ts` (rules and the shared line products query),
  `CrmLineItemsEditor productCategories / onProductCategoriesChange`, `OpportunityLineItemsSection` (follows the
  form's `productCategory`).

### 8.13 Numeric inputs are right-aligned (CRM-186)

Every input that holds a quantity, amount, rate, percentage or count shows its value (and placeholder) on the right,
with tabular digits. One rule in `src/app/globals.css` does it: `input[type="number"]` plus any input marked
`data-numeric` (read-only computed values such as line item Gross / Taxable Amount and the locked MRP Rate). So every
`RhfAmountField`, `RhfPercentageField`, `RhfTextField type="number"` and Form Builder Number / Amount / Percentage
field gets it automatically, with prefixes (₹) and suffixes (%) kept as adornments. The line item GST % select lines up
the same way.

Component `sx` must not set `textAlign: 'left'` on a numeric input: an `sx` rule beats the global one (that is how
line item Gross / Taxable Amount stayed left-aligned until CRM-194). Columns of numbers in tables follow suit: list
columns that show an amount, rate or count set `align: 'right'` (Opportunity Actual (Before Tax), Product MRP,
Quotation Grand Total, Contract Value, related line items' Quantity / Taxable Amount), and the read-only Line Items
table right-aligns Quantity through Taxable Amount.

Digit-only identifiers stay left-aligned: phone, PIN code, bank account, GST Number / PAN, OTP and time segments are text
inputs (`numericOnly` / `inputMode`), and the SMTP port opts out with `data-align="start"`. A new number field that
is really an identifier uses the same opt-out.

### 8.14 Number inputs have no spinner arrows (CRM-187)

The browser's up / down stepper arrows are hidden on every `type="number"` input by one rule in `src/app/globals.css`
(`::-webkit-inner-spin-button` / `::-webkit-outer-spin-button` and `appearance: textfield` for Firefox), so every
`RhfAmountField`, `RhfPercentageField`, line item Quantity / Rate / Discount, filter, admin setting and Form Builder
Number / Amount / Percentage field gets it automatically. `NumberInputWheelGuard` (mounted in the root layout) blurs a
focused number field when the mouse wheel turns over it, so scrolling a form never edits a value; keyboard arrow up /
down still step it. Date, time and select carets are not spinners and stay.

Exception: the PDF template editor (CRM-331). Every number field there (`NumberInput` in
`components/pdf/builder/panel/controls.tsx`: page margins, font sizes, line heights, widths, heights, borders, padding
and margin) draws its own up / down stepper inside the box, styled with the theme tokens. A press steps by the field's
`step` (0.5 for mm / pt values such as margins, padding and font size, 0.1 or 0.05 for line height, 1 for whole numbers such as
percentages), holding repeats, the value stays inside the field's min / max, and an empty "auto" field starts at its
minimum. The buttons are skipped by Tab (keyboard arrows already step the input) and are wider on phones for touch.
The global rule above still hides the browser's own arrows.

### 8.15 Tab picks the option in every dropdown (CRM-201, CRM-202)

Pressing Tab in an open dropdown picks an option and focus moves on, like spreadsheet autocomplete.
`TabSelectsDropdownOption` (mounted in the root layout, next to `EnterTogglesCheckboxes`) does it for every MUI
`Autocomplete` and `Select` / `TextField select` in the app, so form fields, lookups, filters, admin settings and Form
Builder dropdown fields all behave the same without per-field code. It replaces the per-field `useTabSelect` hook
that only a few fields (country, state, city, phone country code, multi-selects, lookups) used.

- **Autocomplete**: Tab / Shift+Tab picks the highlighted option (`aria-activedescendant`), or the first enabled one
  when nothing is highlighted, once the user typed, used the arrow keys or clicked the field open since it got focus.
  Tabbing through a form without touching a field never fills it in. The option is clicked, so MUI's own selection and
  `onChange` run. A multi-select picked from typed text keeps focus (type the next value); a second Tab moves on.
- **Select**: Tab in the open menu picks the focused option, closes the menu and moves focus to the next (Shift: the
  previous) field, inside the open dialog / drawer when there is one.
- Nothing happens when the list is closed, shows no options, or the option is disabled or already chosen. Enter,
  Escape and the arrow keys are unchanged.
- **Top match auto-highlighted while filtering (CRM-202)**: every `Autocomplete` has `autoHighlight` on by default
  (`MuiAutocomplete.defaultProps` in `src/theme/theme.ts`), so on every keystroke, and whenever the filtered list
  changes (server suggestions arriving), the first matching option is highlighted; on open, the selected option (or the
  top one) is. The highlight is tinted with `--mui-palette-primary-soft` so it is clearly visible in both modes. Arrow
  keys move it, and what Tab / Enter pick is always the option shown highlighted. Before CRM-202 the free-text fields
  (lookups, Prepared For, Department) only highlighted an option once the typed text matched it exactly.
- `freeSolo` fields (LookupField, Department, RhfSuggestField, Attendees) work the same way: Tab / Enter pick the
  highlighted suggestion (MUI on its own commits the typed text on Enter in a freeSolo field, so the handler clicks the
  highlighted option on Enter first and stops MUI's Enter); Escape closes the list and keeps the typed text, and typed text with no matching suggestion
  stays as typed. `data-tab-select="off"` leaves Tab alone. The global search and the Organization Name duplicate
  suggestions are not MUI Autocompletes and are not touched.

- **Empty dropdowns say so (CRM-532)**: an open dropdown with nothing to pick shows one muted, non-selectable row,
  never a blank sliver. "No options available" when the list has no options; "No results for "<typed text>"" when an
  Autocomplete search matched nothing. Wired in `src/theme/theme.ts` from `components/common/EmptyDropdownMessage.tsx`:
  `MuiAutocomplete.defaultProps.noOptionsText` is `NoOptionsMessage` (reads the focused combobox's text), and a
  `MuiMenu` list rule adds the row to any `role="listbox"` menu (`Select`, `TextField select`) with no items (an item
  that only carries a hidden value gets `HIDDEN_MENU_ITEM_CLASS` so it doesn't count). `StyledSelect` / `RhfSelect`
  render it as a real row and take `emptyText` for a field hint (Contract Title: "No Contract Titles yet: add one on a
  product (Contract Create = Yes)"). A field sets its own `noOptionsText` / `emptyText` only to say something more
  useful (what to pick first, where options come from); `freeSolo` fields keep MUI's behaviour of no popup when there is
  no suggestion.

Rule for new work: `.claude/rules/dropdown-keyboard.md`.

### 8.16 Admin home and admin areas (`/admin`, admin plan F-06, CRM-210)

`frontend-crm/src/config/adminPages.tsx` is the one list of admin pages. Each page has a key, an **admin area**
(`ADMIN_AREAS`: users, company, customization, automation, sales, service, channels, data, monitoring, pulse), title,
description, icon, href, highlights, search keywords and optional `settings` (tabs or settings inside the page that
search can open directly, e.g. `/admin/email?tab=queue`). The admin home shows one section per area that has pages
(no "Coming soon" cards), a search over titles, descriptions, keywords and settings (every typed word must start a
word; Enter opens the first hit, Escape clears), and "Recently opened": `AdminRecentPagesTracker` in the root layout
records each admin page this browser opens in `localStorage` (`crm.admin.recentPages`, last 4; read through
`useSyncExternalStore` so the server render shows none). Area keys are what roles are granted (SEC-10), so never
rename one. The home, its search and "Recently opened" show only pages of the areas the signed-in person holds
(`adminPagesForAreas`); someone with no area sees a notice instead. Each page's `AdminPageShell` takes its `area`
(Form Customization: customization or automation, where an automation-only admin edits only the Rating and Response
rules), and the menu's Admin Panel link shows for any area. A new admin page is added to `ADMIN_PAGES` in the same change. Form Customization opens a form and view
from `?module=<key>&view=dropdowns|fields|rules|preview|drawer` (`ROUTES.FORM_CUSTOMIZATION_FOR`). The Rating & Response Rules
card links with `&scope=rules` (`ROUTES.RATING_RULES_FOR`): the form selector then lists only the forms that have rules
(`RULES_MODULES`: Leads Rating Rules, Opportunities Response Rules) with a "Show all forms" button; other forms are
reached through Form Customization itself. The Audit Log card
(Monitoring) is also found by "security alerts" and "alert rules", and search opens its Alerts tab
(`/admin/audit-log?tab=alerts`, SEC-12).

### 8.17 Duplicate warnings and Admin › Data › Duplicate Rules (DAT-01)

The frontend half of §3.11. The browser never matches records itself: `lib/duplicates/` (generated, §3.11) holds only
the rule types, field catalog, defaults, validation and labels the admin page needs.

- **Plumbing.** `apiClient`'s `RequestOptions.duplicateAck` sends `X-Duplicate-Ack`; `createCrudService` create /
  update, `convertLead` and `auditAdminService.undo` / `.restore` take an optional `{ duplicateAck }`.
  `services/duplicate.service.ts`: `check` (`POST /api/duplicates/check`), `testRules`, `isDuplicateWarning` /
  `isDuplicateBlock` (on `details.code`). Types: `types/duplicates.types.ts`, `ApiError.duplicates`.
- **Save first, then confirm.** `useDuplicateConfirm()` (`components/forms/`) wraps a save: on `409 DUPLICATE_WARNING`
  it shows `DuplicateWarningDialog` (each match with its module chip, a link to the record in a new tab, or "A … you
  can't open" without one; "Go back" / "Save anyway") and on "Save anyway" resends with the token, up to 3 rounds
  (Convert Lead can warn for the organization, then the contact). Going back resolves `undefined` and the form does
  nothing (no toast, no navigation). A `409 DUPLICATE_RECORD` with block matches shows the same dialog in red
  (`blocked`: "Already in CRM", the records with their links, only "Go back"; "Use this one" still works on Convert
  Lead), then goes to the caller's own error handling like any other error: the lead, contact, organization, referral
  and product forms mark `errors[].path` inline (as type `duplicate` for a `DUPLICATE_RECORD`, `serverFieldErrorType`);
  Convert Lead and the audit log's Undo / Restore show the message as a toast. Used by those forms, the referral quick
  create, Convert Lead (with "Use this one" for a contact or organization match) and the audit log's Undo / Restore.
- **While typing.** `useDuplicateCheck` (350 ms debounce, at most 20 values per list as the endpoint takes, only
  complete values: a phone from 7 digits, an email with `@`, a full GST Number / PAN, a name from 2 characters; on edit the
  server compares with the stored values).
  Every record form uses one hook on it, `useDuplicateFieldCheck(methods, { module, fields, recordId })` (`forms/rhf`,
  CRM-357), with every field of the form a rule can be on, so admin-made rules show as they are typed too: leads
  Name, Mobile, Other Phone, Email, GST Number; contacts Name, Mobile, Office Phone, Email; organizations GST Number, PAN;
  referrals Name, Mobile, Email (full form and quick create, through `ReferralFormFields`); products Product Name.
  A **block** match on a scalar field sets a `duplicate` field error (the form can't be saved) and, like warn / allow
  matches, is a `notice` under the input: `fieldHelperText` (`forms/FieldNotice`) shows the red `ExistingRecordMatches`
  in place of a `duplicate` error's sentence, so the matched record can be opened (CRM-360); notices (`notice` of `RhfTextField` / `RhfPhoneField` / `RhfUppercaseField`); email rows get
  one note per address (`listNotices`, red for block; the save's 409 refuses it). It replaced `useExistingRecordCheck`
  and `useTaxIdDuplicateCheck`. Organization names (on the organization and lead forms) keep `useOrganizationNameCheck`, and `ExistingRecordMatches` lists the matches (red for block, amber for warn, muted "Similar:" for
  allow; module colour chips). `useOrganizationNameCheck` reads `check-unique`'s `warning` as a note, never an error;
  `organizationNameNotice` shows its verdict's `matches` through `ExistingRecordMatches` too (on the lead form a block
  reads amber: a lead for a company already in CRM is valid).
- **One duplicate message (CRM-360).** Every duplicate error or warning on a CRM record shows what matched and links to
  the existing record (new tab, so the form isn't lost): `ExistingRecordMatches` under a field or in a list,
  `DuplicateWarningDialog` for a save's 409. Don't write a duplicate sentence without its record: the server's
  payloads carry the matches (`duplicates.matches` on a 409, `matches` on `check-unique`, `matches` on an import's
  failed and skipped rows). Import history keeps matches without the record (`redacted`), so it stays text. Convert
  Lead's "will be linked" notes link the organization / contact by name. See `.claude/rules/duplicate-messages.md`.
- **Convert Lead.** `useConversionPreview` (300 ms debounce) asks `POST /api/leads/:id/convert/preview` and shares the
  answer with both sections (`ConversionPreviewContext`): the organization that will be linked (an organization the
  user can't open shows "will be linked", its id isn't sent, its fields turn read-only and their required checks are
  skipped), the contact that will be linked (one the user can't open shows "will be linked" without a name and isn't
  selectable; its required checks are skipped too), or the visible contacts with that mobile, each with "Use this
  contact". The success message never names a linked record the user can't open.
- **Admin › Data › Duplicate Rules** (`/admin/duplicate-rules`, `components/settings/duplicate-rules/`):
  `useAdminSetting('data.duplicateRules')`, a local draft compiled with the shared core (banner for modules whose
  stored rules fell back to defaults; Save stays enabled while any did, so the repaired rules can be stored without an
  edit), module tabs from `md` and a Select below, rule cards (Block / Warn / Allow
  toggle, locked floors with a tap-to-open tooltip, enabled switch, edit / delete), an add / edit dialog (field,
  method, compare-with modules and columns, scope, action, when editing; the shared validator's problems inline), a
  test panel (`POST /api/admin/duplicate-rules/test` on the draft), and a sticky footer with Save, Discard and "Reset
  this module" (a `SETTING_VERSION_CONFLICT` offers Reload); a leave guard keeps unsaved edits.
- **Import (PR B).** The import wizard's mapping step (`components/common/import/`) has an MUI `Select`
  (`ImportDuplicateModeSelect`, above `ColumnMappingStep`) "If a row looks like an existing record": "Skip the row"
  (default) / "Create it anyway (audited)", sent as `duplicates.onWarn`. It shows only for the entities with duplicate
  rules (`IMPORT_DUPLICATE_MODULE`: leads, contacts, organizations, referrals, products).
  `ImportProgressPanel` shows "N skipped as possible duplicates" (live from the job's `skippedCount`, then
  `result.skipped`) with a "Download skipped rows" button and each row's matches (as `ExistingRecordMatches`, as are a
  failed row's block matches, CRM-360), and "N created despite possible
  duplicates" from `result.warnedCreated`. `importErrorsFile.ts` adds a "Skipped" sheet (the file's own columns plus
  an amber "Possible duplicates" column) next to "Not imported"; "Download skipped rows" puts it first
  (`…-possible-duplicates.xlsx`), and `parseFile` drops that trailing column on upload, so the rows can be imported
  again with "Create it anyway". Update imports (DAT-04 PR B) count rows that match no record with these skips
  ("N skipped (no matching record or a possible duplicate)"), each listed with its reason. Before an update import starts, its preview (DAT-04 PR C, `ImportUpdatePreview`) shows what each row would do.
- **Not moved yet.** `OrganizationNameAutocomplete` is still a custom popup (not MUI), so it misses the app-wide Tab
  handler (§8.15).
- **Duplicate finder (DAT-02 PR 1).** The frontend of the finder routes (§3.11, api-plan §2.9). **Admin panel only**
  (owner decision 2026-12-04): the finder lives in Admin › Data › Duplicates and nowhere else. There are no module
  finder pages, no Find duplicates button on the lists, no Possible duplicates panel in the record drawers and no
  change to the DAT-01 duplicate warning dialog on the forms. Merging is the next bullet.
  - Plumbing: `duplicateService.finderRules` / `groups` / `dismiss` / `dismissals` / `undismiss` (values travel in POST
    bodies); hooks in `hooks/queries/useDuplicateFinder.ts` (`useDuplicateGroups` and `useDuplicateDismissals` page on
    `nextCursor`; a dismissal drops the group from the loaded pages, so **Load more** keeps its place, and refreshes the
    rest of the finder). Types in `types/duplicates.types.ts` (`FINDER_MODULES`: leads, contacts, organizations). There is
    no per-record duplicates endpoint (the drawer panel was dropped with the admin-only decision).
  - Page: `/admin/duplicates` (`ROUTES.ADMIN_DUPLICATES`, `adminPages` key `duplicates`, area `data`,
    `components/settings/duplicates/DuplicatesView`): tabs **Groups**, **Dismissed** and **Merge history** (PR 3).
  - Groups (`components/record-merge/DuplicateFinderView`): module pill tabs (Leads / Contacts / Organizations), a rule
    `Select` from `finder-rules` (unsupported rules disabled with their reason; the selected rule's `describeRule`
    sentence as helper text), hints (phone backfill pending, older organizations without stored name keys, similar names can't be
    grouped), group cards (`DuplicateGroupCard`: the shared value, "N records", "+N you can't open", "Oversized";
    members oldest first in a table that scrolls sideways inside the card; **Not duplicates** = a pair dismissal of the
    visible members, at most 25; **Ignore this value**, the only action on an oversized group), one column on phones
    and two from `lg`, **Load more** while `nextCursor` is set with "N groups hidden as not duplicates". A member's link
    opens the record in its module drawer over the finder (`FinderRecordDrawer` loads the record by id), so
    the loaded groups keep their place.
  - Dismissed (`DismissedDuplicates`): per module, kind, the two records or the rule and a masked value, who, when,
    **Undo dismissal**.
- **Record merge UI (DAT-02 PR 2 + 3).** The frontend of `/api/record-merge` (§3.12, api-plan §2.10), still **admin
  panel only**: merging, the merge history and Undo merge live in Admin › Data › Duplicates and the Audit Log; forms,
  record drawers, list toolbars and the DAT-01 warning dialog are unchanged.
  - Plumbing: `recordMergeService` (`preview`, `merge` with `{ duplicateAck }`, `get`, `moves`, `history`, `retry`,
    `undoPlan`, `undo`); hooks in `hooks/queries/useRecordMerge.ts` (`useMergePreview` and `useMergeUndoPlan` never
    cached, `useRecordMergeRun` polls every 1.5 s while a merge or undo runs, `useRecordMergeMoves` pages the manifest, `useRecordMergeHistory` pages on
    `nextCursor` and polls while a loaded merge runs, `useAfterMergeChange` calls `notifyCrmUpdate` for the merged
    module and every module whose rows moved, from the preview's `related` or the merge's `counts`). Types in
    `types/recordMerge.types.ts`.
  - **Compare & merge** on a finder group card (two or more members the admin can open, not oversized; a larger group
    first asks which two, `PickMergePairDialog`) opens `RecordMergeDialog`: a three-step stepper. *Choose values*: the
    two records with "Keep this record" (a switch previews again; the preview's `suggestedSurvivorId` is followed once,
    and a converted lead on the merged-away side swaps the records once), then the differing fields by form section
    ("Show identical fields" off by default), each value cell a radio (`role="radio"`, keyboard accessible, picked
    cells on `primary-soft`), grouped fields (addresses, lead source, GST, bank…) as one row, text clamped with Show
    more; a table from `md` (scrolls inside), field-first cards with the two values stacked below it; one MUI `Select`
    per phone slot over both records' numbers (a number used in another slot is disabled; numbers left out are named
    "Will be dropped"); the emails with "Keep on merged record", a primary radio and "Will merge with x" for an address
    both hold (more than 20 is refused before sending). *What moves*: the `related` counts, a background-run note when
    `mode` is `job`, the warnings, and "Also rename…" (`renameNameLinks`) for organizations. *Confirm*: "{loser} will
    be hidden and merged into {survivor}…" and **Merge into {survivor}**. Picks are kept by record id, so they survive a
    switch of the kept record and a re-preview. A 409 `DUPLICATE_WARNING` goes through `useDuplicateConfirm`
    (resent with `X-Duplicate-Ack`); a 409 `MERGE_STALE` previews again, keeps the picks that still apply and goes back
    to the first step; blockers disable the merge. Full screen below `sm`.
  - After a merge: `MergeResultSnackbar` says "Merged … Undo" and the kept record opens in its drawer; a background
    merge (202) shows a progress snackbar that polls the merge and turns into "Merged … Undo" (or the failure) when it
    ends. The snackbar (and the Undo dialog it opens) lives in `DuplicatesView`, above the module and tab switches, so
    its end-of-job refresh of every touched module still runs when the admin moves to another module or tab.
  - **Merge history** tab (`MergeHistory`): per module, a progress card for each running merge, then a table (scrolls
    inside) of status pill, kept / merged records (the kept one opens in its drawer), who, when, rows moved, and
    **Details** (`MergeDetailsDialog`: status and progress, changed fields before / after, moved counts per link with
    the server's labels (`related`), every row the merge changed on request (`?moves=1`, 200 a page, Load more), the
    merged record as it was), **Retry** / **Retry undo** (a `failed` background merge or an `undo_failed` undo) and
    **Undo merge**. In the merge dialog the preview's `PHONE_DROPPED` warnings (they describe the default slots) give
    way to the numbers the current slot picks drop, and the request starts from the preview's `defaults`, so a group
    with no shown field keeps its default side.
  - **Undo merge** (`MergeUndoDialog`): the plan's fields (Was / Merged to / Now; `ready` ticked, `conflict` unticked
    and sent with `acceptConflicts` when ticked, `already` / `blocked` greyed), rows per table that go back and that
    moved on since, re-created rows, and the limits of an undo (§3.12). A 409 refusal shows its message. A background
    undo (202) is handed to the caller (`onStarted`), which keeps a `MergeUndoWatcher` mounted outside the dialog
    (`DuplicatesView` for the finder and the history, the entry itself in the Audit Log): it polls the run and, when it
    ends, refreshes every touched module, the finder, the merge history (and the Audit Log entry) and reports the result,
    also after the dialog was closed. The dialog closes itself when the undo ends.
  - **Audit Log**: `AuditEntryActions` shows **Undo merge…** on a MERGE entry when `actions.undoMerge.available` (its
    reason otherwise) and **View merge** on MERGE and MERGED_INTO entries (`changes._merge.mergeId`); a MERGED_INTO
    entry never offers Restore. The merge routes need the Data admin area while the Audit Log needs Monitoring, so
    without Data the band only says where merges are handled, with no buttons.
  - **Old links open the survivor.** `createCrudService.getById` still turns a 404 into `undefined`, except a 404
    `RECORD_MERGED`, which it throws so the error reaches `query.error` (`ApiError.merged` carries the survivor; the
    query client doesn't retry it). `useMergedRecordRedirect(module, error, onRedirect, { recordId })`
    (`hooks/`) shows "LD-0012 was merged into LD-0007" and calls back with the survivor id: the lead, contact and
    organization record, edit and (leads) convert pages `router.replace` to the survivor's same page (the notice is
    handed to the new page in memory), and the three master views' drawer-by-id loaders swap the drawer's id. The
    finder's record drawer treats a merged record as gone.

### 8.18 Admin › Data › Import history (`/admin/import-history`, DAT-04, CRM-261)

Listing and details from PR A; **Undo** from PR D (below). `ImportHistoryView` (`components/settings/import-history/`)
lists every `ImportRun` from `GET /api/admin/imports` (`importHistory.service.ts`, `useImportHistory`: an infinite
query, cursor paging with "Load more", read again on every visit (`refetchOnMount: 'always'`, so **Open in Import
History** finds an import just started) and when an import in this tab finishes, refreshed every 5 s while a loaded
import or undo is still going, else every 30 s, and stopped on 403/404; one run's details every 1.5 s while it runs). Filters: module pill tabs (the import wizard's modules,
not dropdown values; "Users" only for admins who also hold the Users area, since user imports from Admin › Users ›
Bulk add are listed there), an "Imported by" Autocomplete over the user directory and a Status Select; they wrap on
narrow screens. From md up a table in its own `overflowX: 'auto'` container (When, Who, Module, File, Mode, Added /
Updated / Skipped / Failed, status pill, actions); below md each import is a card. Actions: **Details**
(`ImportRunDetailsDialog`, full screen on phones: counts, file / who / when / mode / duplicates choice, the column
mapping snapshot with today's field labels, the first 500 rows not imported with their reasons and possible
duplicates (the field and value matched, "… is already on a lead", never the record), the undo state, deadline and result) and **Audit log** for admins who also hold Monitoring (not for user
imports): `/admin/audit-log?requestId=<id>`, which `AuditLogView` turns into a Request ID filter on the All tab and
then takes off the address. `?import=<id>` opens that import's details; the import results (`ImportProgressPanel`, in
the wizard and the background card) link there as **Open in Import History** for admins with the Data area only (from
the expanded background window it first shrinks that window to its corner card).
Status pills (`ImportStatusPill`, `importHistoryUi.ts`) use the semantic soft tokens, no hex. The wizard sends the
file's `headers` and its `mapping` (`importMappingSnapshot`: unmapped fields dropped, cut to the API's limits) with
every import, so the history shows the mapping and saved-mapping recall (PR E) has recent runs to read.
**Saved column mappings (PR E):** on upload the wizard hashes the headers as the server does (`headersKeyOf`, Web
Crypto sha256 of the normalised, sorted headers) and reads `GET /api/import/mappings` (`useImportMappings`, key
`['import-mappings', entity]`); `chooseMapping` (`components/common/import/importMapping.ts`) applies a saved or shared
mapping made from the same headers (most recently used first), else the user's last import of the same headers, else a
saved mapping whose columns the file all has, else automatic matching. A saved mapping is laid over the automatic
matching: fields no longer on the form are dropped and its columns missing from the file are named under the
`SavedMappingBar`; its saved mode, key, "Also add" and duplicate choices are restored where the user's rights allow.
The bar's "Column mapping" Select switches mapping, "Save mapping…" (`SaveMappingDialog`, "Share with everyone" for
Data admins) keeps the current one, and the owner can rename it, update it with the current columns or delete it.
The import is sent with `mappingId` while a saved mapping is applied. The import
tracker keeps a failed or interrupted import's counts (the job status answered from its `ImportRun`), so the list
refreshes when it wrote rows.

**Undo this import** (PR D, §5.11, API plan §2.11). A row / card offers **Undo…** (`importUndoOffer` in
`importHistoryUi.ts`, a hint only, the server checks it all again) when it is not a user import, the import is not
still running and not undone, it finished less than 30 days ago (same clock as the backend's `undoExpiresAt`), it
added or updated records, and the admin holds the module's Delete (added rows) / Edit (updated rows); a partly undone
or failed undo offers **Undo the rest…** / **Retry undo…**, a running one **Undo progress**. `ImportUndoDialog`
(full screen on phones, content scrolls) reads the plan fresh on every open (`useImportUndoPlan`, not retried on a
4xx) and shows it in plain counts in three sections (records the import added, records it updated, also undone:
follow-ups cancelled or kept with their record, changes to other records put back), each kept line in amber with a
**Show records** list from the plan's `samples` (keys: the created categories `changedSince`, `linkedSince`, `merged`,
`converted`, `alreadyDeleted`, `noAccess`, plus `conflicts` for updated records); the **Also delete N … changed since
the import** checkbox (off); what an undo never takes back; and a solid danger confirm (`--crm-fill-red-700`, hover
`-800`, white text) whose label names the effect ("Delete 120 and put back 48"). A refusal (409, or `canUndo: false`
with `refusal`) or a 403 shows as an alert. While the undo runs the dialog shows progress and **Stop undo**
(`POST /undo/cancel`), then the result and a table of what happened to each item. `ImportUndoWatcher`, kept at page
level above the dialogs, polls the run and, on end (data read after it mounted only, so an old `partly_undone` can't
end it early), calls `notifyCrmUpdate` for the module (plus opportunities for quotation imports, activities for leads
and opportunities) and refreshes the history; the page shows a progress card per running undo and a notice when one
ends. Admin › Audit Log offers **Undo this import…** on the import's `IMPORT` summary entry (`actions.undoImport`)
through the same dialog and watcher; without the Data admin area it shows a note instead, unless the viewer ran the
import (then it undoes through their own route).

**The importer's own undo (CRM-475, 2026-12-14).** `ImportUndoDialog` / `ImportUndoWatcher` / `useImportRun` /
`useImportUndoPlan` take `own` and then call `/api/import/runs/:id` (cached under separate keys). The import result
(`ImportProgressPanel`, wizard and background card) shows **Undo this import** (`ImportUndoAction`) once the import
ended and added or changed records, when the user holds the module's Delete (added) / Edit (updated). The import
window's header has **Your imports** (`OwnImportsDialog`, `useOwnImports`): the user's imports of that module newest
first, each with its status pill, counts and the `importUndoOffer` button. Deleted records go to the Recycle Bin.

### 8.19 Export governance (DAT-05, CRM-262)

**PR A (2026-12-05).** Admin › Roles has an **Export limit** per role (`Roles.exportRowLimit`, "Rows per export", blank
= no limit beyond the system's 10,000): the list engine's `exportRows` (`listEngine.ts`, `exportLimitFor`) holds every
export of the role's users, a selection included, to the first N rows in the list's order and says which limit cut it
(`limitedBy`); the lists' toast reads it through `exportCutNote` (`services/listQuery.service.ts`): "Only the first 500
of 1,200 matching leads were exported: your role can export at most 500 rows at a time." **Admin › Data › Export
history** (`/admin/export-history`, `ExportHistoryView`, `useExportHistory`) lists the list exports from their `EXPORT`
audit entries (`GET /api/admin/exports`): module pill tabs (the CRM modules and Documents), "Exported by", From / To
and "Only exports cut short"; a table from md up (When, Who with role and any "Sign in as" admin, Module, Rows "500 of
1,200", Selected records / Filtered list, Role limit / Cut short pill, IP), cards below md, "Load more".

**PR B (2026-12-05): server-built files from the Form Builder fields.** A list's **Export** button now opens the
**Export dialog** (`components/common/ExportDialog.tsx`, through `MasterExportConfig.server` in `MasterHeaderActions`):
CSV or Excel (remembered per browser), and **Fields**: "All form fields" or an admin's export field set (the default
set preselected). The server builds the file (`POST /api/<module>/export/file`; `exports/listExportFile.ts`): the list
engine's `prepareExportFile` picks the ids as `exportRows` does (same order, access scope and role limit, but up to
100,000 rows), `exportColumns.ts` turns the module's live Form Builder fields (built-in and admin-created, in tab and
form order, with labels made unique as the table's columns are) plus the record number and created / modified columns
into the columns, and the rows are read 500 at a time (`fullRowsByIds`) and written as a stream (CSV with BOM, or
`writeXlsx`) to a temporary file that is sent and removed. Cells keep one fixed format whatever the company display
formats (the browser's `utils/exportCells.ts` rules). In an Excel file, number, amount and percentage columns hold
**real numbers** Excel can add up (CRM-695, `exportExcelCell` / `numberCell`): amounts shown with two decimals, whole
numbers in full. Everything else stays text, codes made of digits included (record numbers, phones, PIN codes, Tally
serials), and so does a number longer than the 15 digits Excel keeps. The same goes for a report's Excel file (its
Records and totals too), a scheduled report's and a dashboard's. CSV files are unchanged. The answer's `X-Export-*` headers feed the same "Only the first …"
note. Lists keep the browser CSV (`columns`) for search results and for Documents, which has no form. **Admin › Data ›
Export fields** (`/admin/export-fields`, `ExportFieldSetsView`, `useExportFieldSets`): module pill tabs, the module's
sets (name, Default badge, first fields, Edit / Delete), and an editor dialog (full screen on phones) with the form's
fields grouped by tab (search, tick, Select all / Clear) beside the picked columns in file order (drag by the grip
to reorder, remove button), name and "Default for Export". Export history shows the file type and field set.

### 8.20 Recycle bin (DAT-06, CRM-263)

**Admin › Data › Recycle bin** (`/admin/recycle-bin`, `RecycleBinView`, `useRecycleBin`; as of 2026-12-05) lists the
deleted records of the 11 CRM modules with records and of sub-opportunities (CRM-693; not Documents, whose delete
is a change of their opportunity) from their soft-deleted rows
(`modules/recycle-bin`, `GET /api/admin/recycle-bin`): module pill tabs with counts, a search, a table from md up
(Record with its number and second line, Owner, Deleted, Deleted by, Deleted for good, Restore) and cards below md,
ticks for **Restore selected** (up to 100) and Previous / Next. Restore runs each module's own restore (the same path
as the Audit Log's Restore), and a banner says how many came back and why any didn't. A lead, contact or organization
merged away (DAT-02) is not in the bin: its merge's undo is the only way back.

**How long to keep.** The page's dialog sets `data.recycleBin.purgeAfterDays`: Never (default) or 7 to 3,650 days.
The purge job (`recycleBin.purge.ts`, a timer every 6 hours, first run 5 minutes after start, in the API and the
worker, one runner at a time through the Redis lock `recyclebin:purge`) does nothing while it is Never; otherwise it
deletes, oldest first and at most 2,000 rows per module a run, the records deleted longer ago than that. Each is one
transaction: the row DELETE and an `AuditLog` `PURGE` entry by `system` ("Deleted for good from the recycle bin (N
days after the delete)"). A record something still points to (a foreign key refuses the delete) stays in the bin, and
so does the survivor of a merge that can still be undone. A purged record can't come back: the Audit Log's Restore
answers 404.

### 8.21 Business hours (ORG-02, CRM-264)

**Admin › Company › Business hours** (`/admin/business-hours`, `BusinessHoursView`, `useBusinessHours`; as of
2026-12-05): one set of opening hours for the company (plan Q30), the `company.businessHours` setting. A row per weekday
with an Open / Closed switch and up to three windows (two `TimePicker`s each, for a lunch break or a split shift), "Copy
to Tuesday–Friday" on Monday, and "Company holidays are closed days" (the active holidays of Admin › Company ›
Holidays). The "How it works out" panel (`POST /api/admin/business-hours/preview`, the unsaved hours on screen once
valid) shows now, open now / closes at or the next opening, 4 business hours from now, 2 business days after today and
the next 14 days. Times are in `BUSINESS_TIMEZONE`, which stays an environment setting.

**Business time core** (`modules/business-hours/businessTime.ts`, pure): `isOpenAt`, `nextOpening`, `closesAt`,
`addBusinessMinutes`, `businessMinutesBetween`, `isBusinessDay`, `addBusinessDays`, `businessDaysBetween` and
`openIntervalsOn`, over a `BusinessCalendar` (hours, zone, holiday days) that `businessCalendar(from)`
(`businessHours.service.ts`) loads for the next 400 days. DST-safe through `utils/zonedTime`. Nothing reads it yet:
lead assignment (AUT-02, "someone at work"), SLA timers (AUT-04) and "N business days" conditions are its first users.
The meeting finder keeps its own 09:00–19:00 (`BUSY_WORKING_HOURS`).

### 8.22 Auto-assignment and the rule run log (AUT-02 + F-05, CRM-265)

**PR A (2026-12-05): the engine.** `modules/auto-assignment`: the core (`autoAssign.core.ts`, pure: `decideAssignment`
tries the module's rules in order; an inactive rule, or one marked "only during business hours" while closed, is
skipped; the first whose F-02 conditions hold picks from its people, a rule whose people are all away hands on to the
next; then the fallback owner, then the creator), the engine (`autoAssign.engine.ts`: condition fields from the Form
Builder, people from the rule's users and security groups with their active sub-groups, out of office from My
Profile, open leads for "fewest open", the round-robin turn under the app lock `assignment-rule:<id>`), the rules
(`autoAssign.rules.ts`) and the run log (`ruleRuns.service.ts`, F-05). The lead create hands a blank Assigned To to the
rules through the `__auto__` marker (`withAutoAssignMarker`, set only while `automation.autoAssignment.leads.enabled`;
import rows use it the same way, `import.processor.ts`); `createLeadRecord` runs the engine, saves the lead and writes
one `RuleRun` row with each rule's trial (its conditions in words, the people passed over and why), so "Why was this
assigned?" reads what happened even after the rule changed. "Test on a record" runs the same code with nothing locked
or written. Off by default: until an admin turns it on, nothing changes.

The admin page (PR B, `/admin/auto-assignment`, `components/settings/auto-assignment/`) has the on/off switch and the
fallback owner (one save of the `automation.autoAssignment` setting each), the rules in order (drag by the grip to reorder, on/off,
edit, delete with confirmation), and a Run log tab (filter by rule and result, Load more, each entry's reasoning). The
rule editor builds a flat all / any condition list from `/fields` with the shared conditions code, and its "Test on a
lead" runs the rule as on screen against a lead number. `components/common/AssignmentExplanation.tsx` draws a decision
(headline, then each rule tried, its conditions met or not, the people passed over) for the test, the run log and,
with PR C, the lead's "Why was this assigned?".

PR C: while auto-assignment is on for leads (`GET /api/auto-assignment/status`), the lead create form starts with
Assigned To blank instead of the signed-in user, makes it optional (`leadAutoAssignFormSchema`, and the Form Builder's
required rule relaxed for it) and says that blank lets the rules pick; the save message names who got the lead. The
lead drawer shows "Why was this assigned?" (`components/common/AssignmentWhy.tsx`, folded, under the first tab) when a
rule run exists for the lead, noting when the lead has been reassigned by hand since.

**Tickets (CRM-436, 2026-12-11).** The same engine runs for tickets (`AUTO_ASSIGN_MODULES = ['leads', 'tickets']`; the
page has a Leads / Tickets tab bar, each with its own switch, fallback owner, rules and run log). A ticket rule can
name a helpdesk team (§8.45, `AssignmentRule.teamId`): the ticket goes to that team with the person the rule picks,
or with nobody yet through the method `queue` ("Nobody yet (the team's queue)"), which is what sends a ticket to a
team's queue. The decision then carries `team` and an empty `username`; the run row's `result` is empty and its detail
names the team. A `queue` rule whose team is no longer an active helpdesk team hands on (`no_team`); a person rule
assigns without it. `ticketService.create` sets the `__auto__` marker only when the body has neither Assigned to nor
a team (a team picked by hand keeps the ticket in that queue), `createTicketRecord` runs the engine and writes the run
row; ticket imports use the marker the same way. The ticket form leaves Assigned to blank and optional while ticket
auto-assignment is on (`ticketAutoAssignFormSchema`), and the ticket drawer shows "Why was this assigned?".

### 8.25 Admin › Integrations (INT-07 CRM-274, one page since CRM-275)

One page, `/admin/integrations` (`components/settings/integrations/IntegrationsView.tsx`), with three tabs: **All
integrations** (`AllIntegrationsView.tsx`, the default), **Calendar & email** and **People** (`CalendarAndPeopleView.tsx`,
§8.5). `?tab=calendar|people` opens a tab (admin home links, the calendar problem notification's
`?tab=people&issue=calendar_problem`); switching tabs replaces the URL. The calendar tabs load on first visit and then stay
mounted, so switching tabs keeps unsaved edits. One admin home entry (Channels: Integrations, hub icon).

`modules/integrations/connector.catalog.ts` lists every outside service: Google Workspace, Microsoft 365 and Zoom (set
up on Calendar & email, `IntegrationProvider`, `managedOn: calendar`), QuickEmailVerification (set up on All
integrations, `Connector`, `managedOn: overview`), IndiaMART (likewise, INT-01, below), and WhatsApp, SMS and telephony
as planned with the plan item that builds them. `GET /api/admin/integrations/overview` gives each one on / off, health, last run,
last error and usage (api-plan §2.16).

Connectors set up on All integrations (`HUB_CONNECTORS`) keep their secrets sealed with secretBox in `Connector` (AAD
`Connector:<key>:secrets`). Code that calls a provider reads them from an in-process snapshot (`connector.store.ts`,
refreshed every 30 s in API and worker processes, reloaded at once after a save here). Each call is counted in memory
with `recordConnectorCall` and written once a minute (`ConnectorUsage` per day, last run / ok / error on the row), so a
provider call never costs a DB write.

QuickEmailVerification: `email-verification/qevKey.ts` picks the key: the key saved on Integrations, else the server's
`QUICKEMAILVERIFICATION_API_KEY` (so a deployment with the env key keeps working until an admin saves one, and again
after the saved key is removed). Switched off = no key (free checks only). A saved key that can't be opened
(encryption key missing or rotated away) never falls back to the server's. The single-address check and the List API
upload are counted; "Test" verifies one fixed address (one credit) and shows the remaining credits when the provider
sends them.

All integrations groups the cards by what they do (calendar and email, video, email checking, lead sources, messaging,
phone calls). A live card shows its health chip and sentence, last run, usage and last error (the error text while it
is newer than the last success); Google / Microsoft open the Calendar & email tab, QuickEmailVerification has an on /
off switch and a key dialog (`QevKeyDialog.tsx`: key in use and its source, test the key in use or a typed one, save,
remove). Coming soon / planned cards name the plan item. Email Validation's "no key" note links to this page.

**IndiaMART (INT-01, Jira CRM-282).** Buyer enquiries from IndiaMART's Lead Manager Pull API (CRM Listing v2,
`indiamart.client.ts`) become leads within minutes:

- **Pulls** (`indiamart.pull.ts`): each API and worker process checks every minute (`startIndiamartPulls`) whether a
  pull is due. A call is claimed under one `sp_getapplock` as a `ConnectorRun` row (database §4.46), so the processes
  together keep IndiaMART's limits: one call at a time, at least 5 minutes (plus 20 s) between calls with the key, key
  tests included (a call without a window would move IndiaMART's own marker, so every call names one). The window runs
  from the end of the latest pull that worked, less 5 minutes' overlap, to now: at most 7 days a call and never past
  IndiaMART's 365 days; the first pull takes the last 24 hours. After downtime pulls follow every 5 minutes until they
  reach now ("catching up"), then every `pullMinutes` (default 10). A failed call doesn't move the window. A run a stopped
  server left `running` is marked `interrupted` after 15 minutes. "Pull now" claims a run the same way (it waits out the
  gap: 409 `INDIAMART_TOO_SOON`) and runs it in the background.
- **Each enquiry** (`indiamart.intake.ts`, oldest first) is mapped (`indiamart.mapper.ts`): name (IndiaMART Buyer when
  blank), mobile / other phone / emails normalized, company, address, city and state only as far as the City master
  knows them, Product Category by the card's rules (first rule whose text is in the product, IndiaMART category or
  subject; else a category named like the product), and a Description holding everything the buyer sent (kind,
  product, subject, message, buyer block, query id). A value a lead field refuses is dropped from the field and stays
  in the Description. It then goes through the duplicate rules' `intakeRecord` with `onWarn: linkElseCreate`,
  `onBlock: link`: no match → a new lead (Lead Source IndiaMART, Status New, a Call follow-up 30 business minutes on,
  rated, notified); an exact visible match → a Note on that lead / contact / organization for its owner; warn
  matches only → the lead is created anyway; a block with nothing to link → skipped and named in the run log. The
  owner: auto-assignment (AUT-02) when it is on, with the card's "Leads go to" person getting what the rules leave
  (`channelOwner` → the engine's `creator`); else that person. No owner (or an inactive one) fails the pull before
  calling IndiaMART. Kinds switched off on the card (catalog views by default) are skipped. The CRM writes as `system`.
- **Once only**: `ConnectorItem` is unique by IndiaMART's query id and written in the same transaction as the lead or
  note, so overlapping windows and racing processes can't add an enquiry twice. A failure keeps the enquiry's payload
  and the next pulls retry it (5 tries, then "Retry" in the run log).
- **Card**: health from the key, on / off, the latest pull and the enquiries given up on; facts for the next pull, who
  leads go to and retries; buttons Set-up / Pull now / Run log. `IndiamartDialog.tsx` has the key (hint, test a typed
  or the saved key, save, remove: removing switches IndiaMART off) and the settings (pull every, leads go to, kinds of
  enquiry, Product Category rules); `IndiamartRunLog.tsx` lists every pull and test with its window and counts, the
  enquiries each handled (linking the lead or record) and the ones that could not be added. Usage = enquiries in the
  last 30 days. The nightly `crm-events` purge drops runs after 90 days and enquiries after 400.
- **Shared with web forms**: the lead part (`leads/lead.channel.ts`: `intakeChannelLead`, the first call slot, the
  system actor, record labels for the logs) and the log's outcome chips (`channelOutcome.tsx`).

### 8.28 Web forms (SAL-05, CRM-287)

Admin › Web Forms (`/admin/web-forms`, Channels area, `components/settings/web-forms/`): forms people fill on the
company website; each submission becomes a lead. Backend `modules/web-forms`, API in api-plan §2.17, tables in
database-design §4.47.

- **Fields** (`webForm.fields.ts`): the lead fields a visitor can fill (name, phones, email, organization,
  designation, department, product category, billing address; State and Country typed), every active custom lead
  field (`custom:<key>`), and Message (into the Description). Labels, hints and options come from the Form Builder,
  so a field reads the same as in the CRM; a field archived later drops out of the form by itself. Name is always
  first and required; the admin sets the order and which others are required.
- **Public page** `/web-forms/<slug>` (`components/web-forms/PublicWebFormPage.tsx`, in `PUBLIC_PATHS`, no app shell):
  hosted, or embedded through the embed code (`?embed=1`): an iframe made by a small script that passes on the
  embedding page's address, its referrer and its `utm_*` tags, and takes the height the page posts
  (`nandini-web-form-height`), so the form needs no scrollbar. A hosted page passes on its own `utm_*` tags.
- **Spam** (the booking pages' public set-up, `middlewares/publicRateLimit.ts`): honeypot `website`; a signed load
  token (`webForm.token.ts`, HMAC with a key derived from `JWT_SECRET`): a send under 3 s after loading, or with the
  honeypot filled, gets the usual thanks and nothing is stored, a token over 24 h old asks for a reload
  (`FORM_EXPIRED`, the page fetches a new one and keeps the answers); 60 views / min and 10 sends / hour per IP, 300
  sends / hour per form; a 16 KB body limit.
- **Into the CRM** (`webForm.submit.ts`): answers are checked (required, active options, the Form Builder's format
  and rule checks for custom fields, the lead's own rules for built-ins; 400 on the field), then `intakeChannelLead`
  as for IndiaMART: a new lead with the form's Lead Source, Status New, a Call 30 business minutes on and a
  Description with the page, referrer, UTM, consent and every answer, or a Note on the matching record. Owner:
  auto-assignment when on (the form's person gets what the rules leave), else the form's person. The submission row
  is written in the lead's transaction; a lead that can't be added is stored as `failed` (Retry on the log adds it
  again with the form as it is now) and the visitor is thanked either way.
- **Consent**: an optional tick box with the admin's text; the text ticked is kept on the submission and in the
  lead's Description. **Thank-you email**: the `web_form_thank_you` template (Admin › Email › Templates), queued
  once per submission when the form has it on and the visitor gave an email.
- **Submissions log**: by form and outcome, 25 a page, with the lead or record linked, the answers, UTM, page,
  referrer and consent; kept 400 days (nightly `crm-events` purge).

### 8.66 Clear (×) button in every dropdown (CRM-704)

Every dropdown field has a × inside, beside its arrow, that empties it. `Autocomplete` fields had it already; menus
(`Select`, `TextField select`, `RhfSelect`, `StyledSelect`) get it from one component, `src/components/common/Select.tsx`:
MUI's `Select` plus the button. The theme hands it to every `TextField select` (`MuiTextField` `slots.select`), and
ESLint refuses `Select` from `@mui/material`.

- It looks and behaves like the Autocomplete's: shown on hover and focus with a mouse, always on touch screens (the theme
  does the same for `Autocomplete`). Delete or Backspace on the focused dropdown does the same. The × sends the same
  change event as a pick, so everything that follows the field (Field Rules, picked templates, follow-up questions) runs.
- What it goes back to: `clearTo`, else an empty list for a multi-select, else the menu's own empty option ("All",
  "None"). With none of these the dropdown always holds a value (rows per page, units, sort orders) and has no ×.
- `RhfSelect` and `StyledSelect` empty the field. `RhfSelect alwaysSet` is for fields that are never blank, because the
  API fills a blank one with its default (statuses, Sales Stage, Left Job, a product's Yes / No fields…): the × undoes the
  pick, back to the value the form opened with, and shows only after a change.
- Locked, disabled and read-only dropdowns have no ×. `fieldSizing.ts` and `RhfSelect` count its room in a field's width.

Rule for new work: `.claude/rules/dropdown-clear.md`.

## 9. Deployment topology

```mermaid
flowchart TB
    U["Users (LAN / internet)"] --> FE["Next.js server :8007 (server.mjs)<br/>npm run build && npm start"]
    FE -- "/api/* (same-origin rewrite)" --> API["API :8008<br/>npm run build && npm run start:prod<br/>RUN_WORKERS=false"]
    U -. "only with NEXT_PUBLIC_API_URL / direct mode" .-> API
    WRK["Worker process<br/>npm run worker:prod"] 
    API --> SQL[("SQL Server")]
    API --> R[("Redis")]
    WRK --> SQL
    WRK --> R
    WRK --> M["smtp-relay.gmail.com:587<br/>(Google Workspace)"]
    API --> C["Chromium (local install or Puppeteer download)"]
```

- Production requires `JWT_SECRET` (≥ 32 chars) — the env schema refuses to start without it.
- `trust proxy` (`TRUST_PROXY`) decides whose `X-Forwarded-For` the API believes, so rate limits and audit entries see
  the client IP. Unset: 1 hop in production, `loopback` in development (the frontend's `/api` proxy on the same
  machine). Same-origin deployments (§2) count the Next.js server: Next.js and the API on one machine = 1, also with
  a load balancer in front of Next.js (Next.js passes the balancer's header on unchanged); Next.js reaching the API
  through another load balancer (`BACKEND_URL` a public address, e.g. two App Services) = `TRUST_PROXY=2`.
- The frontend's `BACKEND_URL` (where `/api` is forwarded, §2) is read at `next build`: build with the production
  value. The API port then only needs to be reachable from the Next.js server, not from browsers (unless
  `NEXT_PUBLIC_API_URL` / direct mode is used, or calendar webhooks reach the API at `PUBLIC_API_URL`). In that case
  set `LISTEN_HOST=127.0.0.1` (API, unset = all interfaces) or close port 8008 in the firewall, so nobody can reach the
  API around the Next.js server (code review S7).
- `BOOKING_SIGNING_KEY` (optional, ≥ 32 chars, same on every API instance): signs booking-page slot tokens; unset =
  derived from `JWT_SECRET` (§3.6 Public booking pages). The public page needs the `trust proxy` setting above, or
  every visitor shares one IP rate limit.
- Migrations: `npm run db:deploy` (`prisma migrate deploy`). Reference data: `npm run seed`.
- Chromium needs its system libraries and fonts on Linux; see the README's "Installing Chromium" section. The renderer
  (`modules/pdf/renderer/chromiumLaunch.ts`, CRM-329) uses `PUPPETEER_EXECUTABLE_PATH`, else Puppeteer's download
  (in the cache of the user who ran the install: run the install as the user the API runs as), else an installed Chrome /
  Chromium / Edge at the usual Linux and Windows paths. `PDF_CHROMIUM_NO_SANDBOX=auto` (default) drops the sandbox when
  the API runs as root on Linux, or retries without it when Chrome says its sandbox can't start. A failed start logs
  `PDF renderer failed to launch Chromium` with the real error, the path, every path tried and a `fix`, and the 503
  `PDF_RENDERER_UNAVAILABLE` message names the cause.
- Health probe: `GET /api/health` (excluded from request logs).
- The server runs Windows, where file names ignore capitals: no two files or folders of a folder may differ only in
  capitals, extension left out (`ReportChart.tsx` / `reportChart.ts`), or `npm run build` fails there while it passes on
  Linux (CRM-705). `backend-crm/src/validators/fileNames.test.ts` checks both apps.
- `npm run build` type checks the frontend within Node's default memory (about 4 GB on the server; it needs about
  2.2 GB). Styles that are spread into other styles are typed `Sx` (`components/dashboards/kit/dash.ts`), one shape, not
  MUI's `SystemStyleObject`: every spread of that four-way union multiplies the types by four, which took the build out
  of memory (CRM-749). ESLint refuses the import. To find a new culprit: `npx tsc --noEmit --generateTrace <folder>`.
- One checkout can run `npm run dev` and `npm run build` in turn. `tsconfig.json` excludes `.next/dev`: the build's type
  check (`tsc`) would otherwise read the page list dev mode left there and fail on pages removed since (CRM-750).
- **Caching and updates (CRM-554)**: page HTML goes out `Cache-Control: no-cache` (next.config.ts `headers()`; Next's
  own `s-maxage=31536000` on prerendered pages would let a caching proxy serve an old deploy's page), the hashed files
  under `/_next/static` keep Next's `public, max-age=31536000, immutable`, and every API answer defaults to
  `private, no-cache` (routes that set their own Cache-Control keep it). The build id (`CRM_BUILD_ID`, else the git
  commit) is also the Next `deploymentId`: asset URLs carry `?dpl=<id>` and a tab on an older deploy makes a full page
  load instead of a client navigation. `AppFreshness` (root layout) compares the tab's build with `/build-id.json`
  every 5 min and on focus and shows "Update available · Refresh" (never reloads by itself), and reads
  `GET /api/config-version` every minute and on focus to refetch Form Builder / settings configuration saved by
  someone else. Works the same under `npm run dev` (the id is read when the dev server starts) and `npm start`.
- Audit log: `AUDIT_DIGEST_DIR` must point at storage the database server can't write (another disk, a mounted
  share or blob container), or the digests prove little; `AUDIT_EXPORT_DIR` (default the OS temp folder) needs room
  for a day of exports (a CSV of a million entries is ~0.5 GB, an Excel file of 500 k entries ~45 MB). A database login that isn't db_owner needs
  `GRANT VIEW LEDGER CONTENT TO <user>` for "Verify integrity".
- Admin › System Health (DAT-07 / DAT-08, §3.6a): a login that isn't db_owner / sysadmin needs `GRANT VIEW
  DATABASE STATE TO [<CRM database user>];` for the biggest tables and the audit log's size, and a user in msdb with
  `SELECT` on `dbo.backupset`, `dbo.backupmediafamily` and `dbo.restorehistory` for the backup status (the page shows the exact statements
  with the login filled in). Without them those sections say why; nothing else breaks.
- Duplicate rules' phone groups (DAT-01 PR B, as of 2026-12-04, §3.11): once after deploying, run
  `npm run phones:normalize` (a dry run: counts, lists the unparseable values), fix or accept what it lists, then
  `npm run phones:normalize -- --apply` (one audit entry per table, also when it stops partway). Safe to run again;
  never runs at start-up.

### 9.0 Protecting stored data: file encryption and the database connection (CRM-340)

Uploaded files (`RecordFile`: an opportunity's Upload Doc, development project files), profile photos (`UserPhoto`)
and PDF template images (`PdfAsset`, CRM-342) live in SQL Server. Two layers protect them (the company logo is public on
the sign-in page and isn't encrypted):

- **Uploads are streamed multipart forms** (code review P3 step 1). `POST /api/files` takes `multipart/form-data`
  (`module` first, then the `file` part), read as a stream by `utils/multipartUpload.ts` (busboy): the bytes are kept
  once as they arrive, with no base64 text or JSON copy, and keeping stops at the module's limit (10 MB opportunities,
  25 MB development projects), the rest drained and dropped. A declared length over the largest file plus 64 KB is
  refused before anything is read (`413 PAYLOAD_TOO_LARGE`), and a body without a length is cut off there. Each file
  then goes through the same type check, virus scan and encryption as before. On the wire a file is a third smaller than
  as base64. The browser waits up to 5 minutes for an upload (other requests: 30 s). Profile photos, PDF template
  images, the company logo and customer email attachments (all at most 1 to 10 MB) are still base64 JSON.
- **Files encrypted at rest** (`services/fileCipher.ts`). `POST /api/files` encrypts the content with AES-256-GCM under
  the active key of `FILES_ENCRYPTION_KEY` (same `k2:<b64>,k1:<b64>` ring format as `INTEGRATIONS_ENCRYPTION_KEY`, but
  its own key), a random 12-byte IV per file, AAD `<Table>:<id>`; `GET /api/files/:id` decrypts it, as do
  `/api/user-photos/:id`, `/api/pdf-assets/:key` and PDF rendering (`services/storedFile.ts` `openStoredFile`). A database
  copy or backup without the key holds no readable file. Without the key new files are stored unencrypted (start-up
  warns, System Health shows it); files stored before keep working (`encKeyId` NULL). Neither the key nor file content
  is ever logged. Set-up, once per environment:
  1. `node -e "console.log('k1:'+require('crypto').randomBytes(32).toString('base64'))"` → `FILES_ENCRYPTION_KEY`
     in the API's and the worker's `.env` (a different value from `INTEGRATIONS_ENCRYPTION_KEY`); keep a copy in the
     company password manager with the backup restore notes: a lost key means the encrypted files are gone, also from
     backups.
  2. `npm run db:deploy` (adds `encKeyId` to `RecordFile`, `UserPhoto` and `PdfAsset`), restart the API and the worker.
  3. Back up the database, then `npm run files:encrypt -- --dry-run` (counts) and `npm run files:encrypt` (one file
     at a time, only rows unchanged meanwhile; safe to run again and while the CRM is in use).
  Rotation: `FILES_ENCRYPTION_KEY=k2:<new>,k1:<old>`, restart, `npm run files:encrypt`, then drop `k1` and restart.
- **Encrypted connection.** `DB_ENCRYPT` (or `encrypt=` in `DATABASE_URL`) turns on TLS between the API / worker and
  SQL Server. Unset it is `true` in production and `false` in development; only `DB_ENCRYPT=false` turns it off in
  production. With the production default the server's certificate is trusted as is (company SQL Servers usually
  run on a self-signed one: traffic is encrypted, the server's identity is not checked); explicit `DB_ENCRYPT=true`
  checks the certificate unless `DB_TRUST_SERVER_CERT=true`. Once SQL Server has a certificate the API machine trusts,
  set `DB_TRUST_SERVER_CERT=false`.
- **Access.** A file opens only for someone who may see a record it is on (§ API plan `GET /files/:id`).
- **Virus scanning** (CRM-344, `modules/files/uploadScan.ts`, `services/virusScanner.ts`). Every upload (record files,
  profile photos, PDF images, the company logo) is scanned in memory by ClamAV's daemon `clamd` over TCP (`zINSTREAM`)
  before it is encrypted and saved. Clean → saved with `scanStatus` `clean`. Infected → `422 VIRUS_FOUND`, nothing
  saved, a CRITICAL `VIRUS_FOUND` audit entry (entity `VirusScan`, never the file) and a `virus_found` security alert
  (one per detection, bell + email to Monitoring admins, switchable in Alert rules). Scanner off (`CLAMAV_HOST` empty) →
  saved `unscanned`. Scanner down or erroring → `503 VIRUS_SCANNER_UNAVAILABLE` (`VIRUS_SCAN_WHEN_DOWN=block`, default)
  or saved `unscanned` (`allow`). `npm run files:scan` scans unscanned / older rows (`--all` re-checks everything not
  infected); a stored file found infected is marked `infected`: `GET` answers `403 FILE_INFECTED`, PDFs leave the image
  out, nothing is deleted. System Health shows the scanner (engine, definitions age: warning past 3 days) and a
  readiness line (off, down, unscanned or infected files). Set-up:
  1. Run clamd where the API can reach it: Docker `docker run -d --name clamav -p 3310:3310 clamav/clamav:stable`
     (includes freshclam), or the Windows / Linux package with `freshclam` scheduled. In `clamd.conf`: `TCPSocket 3310`,
     `StreamMaxLength 30M` (uploads go to 25 MB); on another machine also `TCPAddr` and a firewall rule for the API only.
  2. `.env`: `CLAMAV_HOST=127.0.0.1` (or the scanner's address), `CLAMAV_PORT=3310`; restart; check System Health.
  3. `npm run db:deploy` (adds `scanStatus`), then `npm run files:scan -- --dry-run` and `npm run files:scan`.
  Test with the harmless EICAR test file (eicar.org): its upload must be refused and raise an alert.
- **Admin file export** (CRM-345, Admin › Data › File Export `/admin/file-export`, Data area). The browser makes a
  20-character password and shows it once; `POST /api/admin/exports/files/tickets` holds it in process memory for at
  most 2 minutes (one use, that admin only), and `GET …/download/:ticket` streams an AES-256 ZIP straight to the
  browser, decrypting one file at a time (no unencrypted copy on disk, ZIP built by `@zip.js/zip.js`). Several API
  processes behind a load balancer would need sticky sessions for the ticket. 7-Zip / WinRAR / macOS Archive Utility
  open it; Windows' built-in "Extract all" can't (AES ZIP).
- Not yet (future steps): moving file content out of the database into object storage (MinIO's free edition was
  archived in late 2025; Garage / SeaweedFS self-hosted, or S3 / Azure Blob / R2) once files reach several GB.

### 9.1 Workers: reminders, the morning email and calendar sync need one

Activity reminders, contract renewal notifications and the nightly purge are run by the reminders worker, the
morning summary by the mail worker and calendar pushes, checks and the 00:25 calendar nightly by the calendar sync
worker (as of 2026-11-26, P2-3b); all start together. Run **either** `RUN_WORKERS=true` in the API **or** `npm run worker:prod` as its own process
(recommended in production, with `RUN_WORKERS=false` on the API). With neither, assignment and invitation
notifications (written by the API after a save) still appear, but reminders, renewals and the email never do. Several
processes are safe: claims and unique dedupe keys stop double delivery. Without Redis the worker falls back to a
one-minute database check (§4.3); off-hours contract renewals wait for the 07:00 sweep. A mass update (§5.7) queued
while Redis is up waits for a worker; one left queued or interrupted for more than a minute is picked up again by the
resume sweep (whichever process runs the background jobs, every 30 s), and Cancel ends one that no process is running.

**Running the worker as its own process (code review P4).** The workers and every recurring sweep
(`jobs/backgroundJobs.ts`) start together, in the API while `RUN_WORKERS=true` (default) or in the worker process. To
split them, so a big import, export or PDF run never slows the screens:

1. Give the worker the same `backend-crm/.env` as the API (same database, Redis, `JWT_SECRET`, encryption keys, SMTP).
2. Start it next to the API: `npm run worker` (no build, like `npm run dev`), or `npm run build` then
   `npm run worker:prod`. Keep it running as a service: on Linux `pm2 start npm --name crm-worker -- run worker:prod`
   then `pm2 save` (PM2 restarts it after a crash or reboot with `pm2 startup`); on Windows NSSM
   (`nssm install crm-worker npm.cmd run worker:prod`, start-up directory `backend-crm`).
3. Once Admin › Jobs Monitor lists the worker process, set `RUN_WORKERS=false` in the API's `.env` and restart the
   API. Running both for a while is safe (several processes never deliver twice).
4. Watch it: Admin › Jobs Monitor and System Health show the worker; with no worker heartbeat for 3 minutes the
   workers watch (which stays in the API) rings the Monitoring admins' bell.

Going back is step 3 in reverse: `RUN_WORKERS=true`, restart the API, stop the worker.

### 9.2 Integrations key and public address (before Calendar sync is used)

1. Generate a key **per environment** (laptop, server):
   `node -e "console.log('k1:'+require('crypto').randomBytes(32).toString('base64'))"`.
2. Set it as `INTEGRATIONS_ENCRYPTION_KEY` in `backend-crm/.env` for **both** the API and the worker, and restart both.
3. Keep a copy in the company password manager. Losing it means uploading the Google key and entering the Microsoft
   secret again (no tokens are stored since P2-2b, so nobody has to reconnect anything).
4. Set `PUBLIC_API_URL` to the https address Google and Microsoft reach the API at (e.g.
   `https://crm.nandiniinfosys.com`). Since P2-2b only calendar webhook URLs (P2-7) are built from it; outside
   production it defaults to `http://localhost:<PORT>`, and it no longer blocks Integrations. Not https: calendar
   webhooks stay off (changes from calendars arrive by polling); the API logs a warning at start-up.
5. Rotation: §3.6.
6. Before deploying P2-2 (as of 2026-11-26): run `npm run calendar:check-emails`. Exit 0 ("No duplicates") is safe;
   otherwise fix the listed users on Admin › Integrations › People first. The `calendar_connections` migration
   lower-cases every stored email and stops (THROW, nothing changed) on duplicates among active non-group users; then
   fix them, run `npx prisma migrate resolve --rolled-back 20261127090000_calendar_connections` and deploy again.
7. Follow-up activities (as of 2026-11-26, P2-4): after `npm run db:deploy`, run `npm run followups:backfill -- --dry-run`
   (counts only: missing, out of line, orphaned, fallback type, past slots), then `npm run followups:backfill` (or let
   the 00:25 calendar nightly do it: `calendar-nightly` in the calendar sync worker, §5.4, since P2-3b). Admin › API
   Integrations › Calendar sync settings › "Follow-ups create activities" turns the feature off company-wide
   (existing follow-up activities stay; turning it back on, the next backfill brings every record in line).
8. Deploying P2-2b (migration `20261128090000_calendar_admin_connect`, as of 2026-11-26): P2-2's live OAuth
   connections are stopped (`oauth_retired`) and their tokens dropped, the Google provider's OAuth client is cleared
   and switched off, Microsoft keeps its client id / secret / tenant but is switched off with no domains, and old
   `calendar_reconnect` notifications are deleted. Then connect the company calendars (§9.2.1). The old Google OAuth
   client from P2-2 testing can be deleted in Cloud console (that revokes the test grants).
9. `CALENDAR_FAKE_PROVIDER=true` (development only, ignored in production) adds the test calendar, which needs no
   Google or Microsoft.
10. Calendar webhooks and the HTTPS go-live: §9.2.2 (P2-7).

#### 9.2.1 Connecting the company calendars (owner setup, P2-2b)

**Google Workspace (do first; needs a Workspace super admin who can create a Cloud project in the organisation):**

1. console.cloud.google.com › the nandiniinfosys.com organisation › **New project** "Nandini CRM calendar".
2. **APIs & Services › Library › Google Calendar API › Enable.**
3. **IAM & Admin › Service accounts › Create service account** `crm-calendar-sync` (no project roles needed).
4. The service account › **Keys › Add key › Create new key › JSON** (a file downloads). If Google says "Service
   account key creation is disabled", someone with Organization Policy Administrator turns off "Disable service
   account key creation" (IAM & Admin › Organization policies › Manage policy › Override parent's policy ›
   enforcement off), creates the key, then turns enforcement back on (an existing key keeps working). Alternative:
   exempt only this service account with a tag and a conditional policy.
5. Copy the service account's numeric **Unique ID** (the CRM also shows it after the upload).
6. **admin.google.com › Security › Access and data control › API controls › Manage Domain Wide Delegation › Add new**:
   Client ID = the numeric ID (not the service account email), OAuth scopes exactly
   `https://www.googleapis.com/auth/calendar.events.owned,https://www.googleapis.com/auth/calendar.events.freebusy`
   (the CRM shows this text with a copy button), **Authorize**. It can take minutes, up to 24 hours, to apply.
7. Make sure the Calendar service is on for every organisational unit that should sync.
8. CRM, **Admin › Integrations › Google**: upload the JSON, pick the domains (`nandiniinfosys.com`), Save,
   **Test connection** with "Also test as" yourself (both steps green), switch on, and watch People go from "Setting
   up" to "Synced".
9. **Delete the downloaded JSON** from the laptop (and Downloads); never email it or paste it in chat.

**Microsoft 365 (only if a Microsoft 365 tenant really exists; needs a Global Administrator, or Application
Administrator + Exchange Administrator):**

1. entra.microsoft.com › **App registrations › New registration** "Nandini CRM calendar sync", this organizational
   directory only, no redirect URI.
2. Copy the **Application (client) ID** and **Directory (tenant) ID**.
3. **Certificates & secrets › New client secret**: copy the **Value** (not the Secret ID) and note the expiry.
4. Grant calendar access, one of:
   - **Recommended, scoped (RBAC for Applications)**: add **no** Graph application permission in Entra (a tenant-wide
     grant would cancel the scope). In Exchange Online PowerShell: `New-ServicePrincipal -AppId <client id> -ObjectId
     <enterprise app object id>`, `New-ManagementScope -Name "CRM calendar users" -RecipientRestrictionFilter
     "RecipientTypeDetails -eq 'UserMailbox'"`, `New-ManagementRoleAssignment -App <client id> -Role "Application
     Calendars.ReadWrite" -CustomResourceScope "CRM calendar users"`, then `Test-ServicePrincipalAuthorization`
     (30 min to 2 h to apply).
   - **Simple, unscoped**: API permissions › Microsoft Graph › Application permissions › `Calendars.ReadWrite` ›
     Grant admin consent (every mailbox in the tenant).
5. CRM, **Admin › Integrations › Microsoft**: client ID, secret, expiry, tenant ID, domains, Save, Test as a person
   with a Microsoft mailbox, switch on.

**Security note for the owner:** the Google key or Microsoft secret can read and change every calendar it covers
without anyone's password: treat it as the master password of the company calendar. The CRM stores it encrypted
(secret box), write-only, never logged or audited, and keeps access tokens in memory only (under an hour). Rotate it
yearly and when someone with access leaves (upload / paste the new one, test, delete the old one; the CRM picks it up
within 60 s). On a suspected leak: Google, delete the key and the delegation entry; Microsoft, delete the secret or the
role assignment / consent; then rotate `INTEGRATIONS_ENCRYPTION_KEY` (`npm run integrations:reencrypt`). An admin can
leave anyone (e.g. directors) out of sync on the People table.

#### 9.2.2 Calendar webhooks: HTTPS go-live checklist and runbook (owner steps, P2-7, as of 2026-11-26)

Webhooks make changes made in Google Calendar / Outlook reach the CRM in seconds instead of within the poll
interval. Nothing has to be registered in Google Cloud or Entra: the CRM creates, renews and stops the channels with
the credentials it already has.

**Go-live checklist**

1. Deploy migration `20261215090000_calendar_watch_channels` (`npm run db:deploy`; one new table, nothing else
   changes).
2. The API must be reachable from the internet over **https with a publicly trusted certificate** (Google refuses
   self-signed and IP addresses; Graph needs TLS 1.2+) at `https://<host>/api/webhooks/google/calendar`,
   `/api/webhooks/microsoft/calendar` and `/api/webhooks/microsoft/lifecycle` (the provider cards show them). Behind
   the company's web server: a domain with a valid certificate, HTTPS only; if the server has access restrictions
   or sits behind a gateway / WAF, allow `POST /api/webhooks/*` from anywhere (Google and Microsoft publish no fixed
   source addresses; the CRM verifies every request by its HMAC instead) and keep request bodies up to 256 KB.
3. Google: no domain verification is expected (Google's push notification guide no longer requires it). If Google
   ever refuses a watch with `push.webhookUrlUnauthorized`, verify the domain in Search Console and add it under the
   Cloud project's APIs & Services › Domain verification. Nothing else.
4. Microsoft: nothing more than the calendar permission granted in §9.2.1 (subscriptions on `/users/{id}/events` use
   the same `Calendars.ReadWrite` / RBAC scope). Graph checks the address by sending a `validationToken` that must be
   echoed within 10 s: the API answers it at once without touching the database, so a slow database does not
   matter.
5. Set `PUBLIC_API_URL=https://<host>` (no trailing slash) on the API **and** the worker, keep
   `CALENDAR_WEBHOOKS_ENABLED=true` (default), optionally `CALENDAR_POLL_MINUTES_WITH_WEBHOOKS` (default 30), restart
   both. The API logs "Calendar webhooks are on" at start-up.
6. Admin › Integrations: the server facts show **Webhooks: Active**; within one poll tick (or by the 00:25 nightly
   run for many people, ≤ 20 per tick) each provider card's webhook line goes from "Starting" to "Live" and People
   show "Instant". Test: move an event in your own Google / Outlook calendar during office hours; the CRM activity
   changes within a few seconds.

**Runbook**

- *A provider card says "Some refused"*: the provider refused the watch call for those people (People shows
  "Polling only"; the API log has the provider's code). Usual causes: the address is not reachable over valid https
  (step 2), or Google `push.webhookUrlUnauthorized` (step 3). They keep syncing by the normal poll; the CRM retries
  every 6 hours and every night.
- *Switching webhooks off*: `CALENDAR_WEBHOOKS_ENABLED=false`, restart: notifications are ignored at once, the poll
  returns to `CALENDAR_POLL_MINUTES` for everyone and the 00:25 run stops the channels at Google / Microsoft.
- *Changing the public address* (`PUBLIC_API_URL` host): restart; every channel was made for the old address and is
  replaced by the next runs (poll ticks, then nightly). Keep the old address answering for a week if you can (Google
  channels made for it still deliver until stopped).
- *Rotating `INTEGRATIONS_ENCRYPTION_KEY`* (§3.6): channels signed with the old key keep verifying while the old key
  is still listed and are replaced on the next runs (Graph re-created, Google new channel then stop); only drop the
  old key after a night has passed.
- *A person's channel is gone at the provider* (Graph `subscriptionRemoved` / `missed`, or the nightly existence check):
  the CRM re-creates it and pulls that person's calendar; nothing to do.
- *A provider card says "Not available"*: webhooks are off server-wide; the hint names why (no https address, switched
  off, calendar sync switched off, or no `INTEGRATIONS_ENCRYPTION_KEY`). Only the first three still sync by polling.
- *Microsoft tenant entered as a domain* (e.g. `contoso.onmicrosoft.com`): fine; Graph notifications carry the tenant
  GUID, which can only be compared when the Tenant ID is the GUID, so with a domain the `clientState` HMAC alone
  verifies them.
- *Night-time changes*: notifications outside `CALENDAR_SYNC_HOURS` are acknowledged and not processed (so SQL Server
  stays quiet at night); they come in with the first poll of the morning, or at once with Sync now.
- *Suspected abuse of the webhook URLs*: they are rate limited (600 / min / IP) and every request is HMAC-verified
  (a forged Google ping or Graph notification, lifecycle ones included, is refused before any database read, so abuse
  can't reach SQL Server at night); rotating the encryption key invalidates every channel token.

### 9.3 Outgoing email (Google Workspace SMTP relay)

> Since CRM-149 an admin can also enter the SMTP server (Gmail, Outlook / Microsoft 365, other) on Admin › Email ›
> Outbound Email; the `SMTP_*` settings below are then the fallback used only while no server is saved there.
> Since CRM-121 the recommended way is the **Gmail API** chosen on Admin › Email › Outbound Email (§5.2a), which needs
> no server IP allow-listing and no SMTP settings. The SMTP set-up below still works and is what the CRM uses until an
> admin saves that page.

Email is off until `MAIL_ENABLED=true` and `SMTP_HOST` is set; until then the morning summary can still be previewed
from the bell. The CRM sends as the Sender address on Admin › Email › Outbound Email, else the optional `MAIL_FROM`
(`Name <address>`), else `SMTP_USER` when it is an address; there is no built-in default (CRM-484), and with none of
these email stays off ("No sender address is set"). Links in emails use
`APP_PUBLIC_URL` (default `CLIENT_ORIGIN`), e.g. `https://crm.nandiniinfosys.com`. Invites and password reset links
are emailed this way too (sent by the API itself, not the worker), so a new user can't get in until email works: set
`APP_PUBLIC_URL` to the address users open the CRM at, or the set-password links point to the wrong place.

**Recommended: the Workspace SMTP relay, allowed by the server's IP (no password stored on the server).** Steps for
the Google Workspace admin:

1. Find the CRM server's **public** outgoing IP address (the address Google sees, e.g. `curl -s https://ifconfig.me`
   on the server). It must be a fixed IP.
2. Sign in to the Google Admin console (admin.google.com) as a super admin.
3. Go to **Apps › Google Workspace › Gmail › Routing**.
4. Under **SMTP relay service**, click **Configure** (or **Add another rule**) and give it a name, e.g.
   `Nandini CRM server`.
5. **Allowed senders:** choose **Only addresses in my domains**.
6. **Authentication:** tick **Only accept mail from the specified IP addresses** and add the server's public IP (as
   `203.0.113.10/32`, one entry per server). Leave **Require SMTP Authentication** unticked.
7. **Encryption:** tick **Require TLS encryption**.
8. Save. Changes can take up to an hour (occasionally 24 h) to apply.
9. Make sure the sender address exists in the domain (e.g. a `crm@nandiniinfosys.com` user or group), so replies
   and bounces have somewhere to go.
10. On the server set, in `backend-crm/.env`: `MAIL_ENABLED=true`, `SMTP_HOST=smtp-relay.gmail.com`,
    `SMTP_PORT=587`, `SMTP_SECURE=false` (STARTTLS, which the CRM requires: it never sends in plaintext),
    `SMTP_USER=` and `SMTP_PASS=` empty, `SMTP_EHLO_NAME` = the
    server's host name (e.g. `crm.nandiniinfosys.com`; the relay refuses a bare `localhost` greeting), `MAIL_FROM`
    (required here, since the relay has no `SMTP_USER`, unless a Sender address is saved on Admin › Email) and
    `APP_PUBLIC_URL`; then restart the API and the worker.
11. Check outbound port 587 is open in the server's firewall / cloud network rules.
12. As an admin in the CRM: bell › **Preview morning email** › **Send me a test**. The toast shows the SMTP error if
    the relay refuses (an "invalid credentials for relay" error means the IP rule doesn't match the server's address
    yet). `EmailLog` keeps every attempt with its error.

**Alternative: a mailbox with an app password** (when the server has no fixed IP): create or pick the
`crm@nandiniinfosys.com` mailbox, turn on 2-Step Verification for it, create an **App password**
(myaccount.google.com › Security › App passwords; the Workspace admin must allow 2-Step Verification for that user),
then set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_SECURE=false` (STARTTLS required, so the app password
never crosses the network unencrypted), `SMTP_USER=crm@nandiniinfosys.com`, `SMTP_PASS=<16-character app password>` (spaces removed). Port 465 works too: `SMTP_PORT=465` with
`SMTP_SECURE=true` (TLS from the first byte); never 465 with `false` or 587 with `true`, which fail to connect.
Gmail sends as the logged-in mailbox: a From address (`MAIL_FROM`, or the Sender address on Admin › Email ›
Outbound Email, which wins over `MAIL_FROM` when set) that is neither that mailbox nor one of its verified "Send mail
as" aliases is rewritten to the mailbox. `SMTP_*` changes need a backend (API and worker) restart. Gmail's sending
limits for one mailbox (about 2,000 messages a day) are far above one email per user per day.

The morning summary's schedule and behaviour: `MORNING_SUMMARY_ENABLED` (default true; still needs mail on),
`MORNING_SUMMARY_CRON` (default `0 9 * * 1-6`, business timezone), `MORNING_SUMMARY_SKIP_EMPTY` (default true).
Retention: `NOTIFICATION_RETENTION_DAYS` (90), `EMAIL_LOG_RETENTION_DAYS` (180).

Browser notifications (COM-02, §8.35): `WEB_PUSH_PUBLIC_KEY` / `WEB_PUSH_PRIVATE_KEY` (a VAPID pair from
`npx web-push generate-vapid-keys`; both or neither, else the process doesn't start) and `WEB_PUSH_SUBJECT` (a
`mailto:` or https contact for the push services; default `mailto:` + the CRM's sender address, else the https address of `APP_PUBLIC_URL`). Without the pair the
CRM generates one on first use and keeps it in the `Connector` row `web-push`, sealed with
`INTEGRATIONS_ENCRYPTION_KEY`; without that key either, browser notifications are off. Changing or losing the key pair
makes every browser subscribe again.

## 10. Known gaps and risks

| Item | Notes |
| --- | --- |
| Deactivation / role changes vs untracked tokens | Admin › Users revokes a user's Redis sessions on deactivation or a role change, but an untracked token (Redis down at sign-in) or any token while Redis is down is trusted until it expires (8 h by default): the request path doesn't read `Users.isActive` / `role`. A revocation that failed because Redis was unreachable at that moment isn't recorded, so the tracked sessions survive the outage too (retry from Admin › Users). A per-request database check, or a durable `sessionsValidAfter` timestamp checked against the token's `iat` (or a short token TTL with refresh) would close it. |
| Sessions opened while Redis was down | They are untracked: not in the My Profile list and not signed out by a password change; they last until their JWT expires (8 h by default). |
| Dashboards can lag | A screen or widget is cached for up to 120 s per user. Record writes, goals and approvals drop it, but changes that don't go through `invalidateEntityCaches` (a role's permissions, Documents, a dropdown's labels) show after the 120 s. |
| No automated frontend tests | Backend has 114 `node:test` files (pure logic: validators, numbering, PDF document, access control, audit, time zones, activities (P2-4: the follow-up planner, write path, locks, feed and backfill check against the in-memory activity double), referrals, documents, notifications, mail, cache, integrations: secret box, URL redaction, probes against recorded provider answers, a fake Prisma for the integrations service; profile, password rules, sessions; Admin › Users: username and role rules, reports-to cycles, admin guards; set-password links: tokens, the email, send / verify / accept against Prisma doubles, the link rate limit; calendar connections: the connect → callback → refresh → disconnect flow against the fake provider and replayed Google / Microsoft answers, token refresh races, `providerFetch`; My Profile › Notifications: preference validation, out-of-office rules (contract-tested against the frontend mirror), the preferences DTO and service, per-kind muting in the producer, morning-summary skip reasons; user lookups' away fields; P2-3b calendar push: the outbox and push end to end against the fake provider and the in-memory activity double, Google / Graph event writes against recorded answers, the planner, three-way merge, keys, time-zone mapping, lease and worker helpers). The guarded cache read's Redis tests (Lua compare-and-set, `SCAN` + `UNLINK`, placeholder expiry, 2 MB values) run only with `REDIS_TEST_URL` set. No integration/E2E tests. |
| Notifications are polled, not pushed | The bell asks every minute (§8.4), so a reminder can show up to a minute late; background tabs don't poll. SSE through Redis pub/sub is the upgrade path. Browser notifications (COM-02, §8.35) arrive at once, but only on devices where the user turned them on. |
| Reminders depend on a worker | No worker running = no reminders, renewals or morning email (§9.1). Off-hours contract renewals wait for the 07:00 sweep. With Redis down the fallback polls the database every minute. |
| Follow-up activities not yet run against SQL Server (P2-4) | As of 2026-11-26 the `20261127130000_followup_activities` migration (the `origin` column and the hand-written filtered index `UX_Activity_openFollowUp`) was checked with `prisma migrate diff`, and the write path, planner, locks, feed and backfill with unit tests and the in-memory double, but no real SQL Server run was made. Run `npm run db:deploy` on the dev database, then `npm run followups:backfill -- --dry-run` and the real run (or wait for the nightly step) before relying on it. The morning email deliberately leaves follow-up activities out (`origin <> 'followup'` in its activity sections: it lists follow-ups from the records); a parked hook comment (`morningSummary.sections.ts`) marks where they would join. |
| Morning email not yet proven against the relay | The mail layer, EmailLog claims and the summary are unit-tested (STARTTLS enforcement against a fake SMTP server), and the job schedulers and the guarded unread-count cache were checked against a local Redis, but no real SMTP send or SQL Server run has been done yet; the first real send should be an admin's "Send me a test". `MORNING_SUMMARY_CRON` is read with a small cron subset for the catch-up check (numbers, names, ranges, lists, steps). |
| "Add to Google Calendar" is a one-time copy | Moving the meeting in the CRM doesn't update the copy; real Google / Microsoft 365 sync is Calendar Phase 2 (needs HTTPS on a nandiniinfosys.com hostname). |
| Calendar sync not yet complete (P2-1, P2-2b, P2-3b, P2-3c, P2-5) | As of 2026-11-26 admins connect the company calendars, everyone with a company email is enrolled and health-checked, enrolled people's activities are pushed to their calendars (P2-3b, §5.4), the first-sync backfill, Send invitations and the sync status UI landed in P2-3c, and changes made in the calendar come back by polling in office hours (P2-5, §5.4). Since P2-7 (as of 2026-11-26) calendar webhooks make changes arrive in seconds when `PUBLIC_API_URL` is https (§5.4, §9.2.2); they were tested against hand-written Google / Graph answers, the fake provider and in-memory doubles only (no real Google, Microsoft or SQL Server was reachable), and a webhook outside `CALENDAR_SYNC_HOURS` is dropped by design (the morning poll covers it). Since P2-8 (as of 2026-11-26) customer meetings are imported from the calendar and replies go both ways; tested against the fake provider, hand-written Google / Graph answers and in-memory doubles only (no real SQL Server, Google or Microsoft was reachable). Whether Google's `calendar.events.owned` scope lets the `rsvp` job PATCH an invitation copy (first-run check F3) is unknown until a real run: a refusal is shown on the link (`rsvp_refused`) and the fallback (an owner decision) is the broader `https://www.googleapis.com/auth/calendar.events` scope, which needs both a one-line follow-up change to `GOOGLE_DWD_SCOPES` (`integration.constants.ts`) and the matching domain-wide delegation entry in the Google Admin console; until then Google replies stay CRM-only while Outlook replies are unaffected. Repeating events and events longer than 31 days are not synced back (the link says why); whether to support them is an open owner decision (R20). The P2-5 pull (Google sync tokens / 410 resync, Graph delta / re-baseline) was tested against the fake provider and hand-written provider answers only. Activities created while a person's row was stopped get no link (the P2-3c backfill runs once, at the row's first `ok`). The P2-3b push code (`20261128100000_activity_calendar_sync`) was tested against the fake provider, recorded Google / Graph answers and in-memory doubles only; no real SQL Server, Google or Microsoft was reachable when it was built. The JWT signing, token exchanges, probes and error mapping were written against the providers' documented answers and tested with a local RSA key; no real Google / Microsoft / SQL Server call was made when P2-1, P2-2 and P2-2b were built. Each process pauses a provider by itself after a long 429 (not shared through Redis). |
| Recurring activities are CRM-only (Calendar Phase 4) | As of 2026-11-26 a series lives in the CRM as one row per occurrence over a rolling 90-day horizon, grown by the 00:20 nightly step. Not yet: importing or editing provider recurring series (P2-8 imports single events only; an imported meeting never repeats and a series edit never rewrites a meeting organized outside the CRM, as of 2026-11-27), dragging an occurrence in the calendar asks no scope (it is a "This event" edit, so it becomes an exception). Without Redis the horizon stops growing until the next nightly run (90 days of slack). The migration `20261215110000_recurring_activities` and the series code were tested with in-memory doubles only; no real SQL Server, Google or Microsoft was reachable when they were built. |
| Integrations key is a single point of loss | Losing `INTEGRATIONS_ENCRYPTION_KEY` makes stored secrets unreadable (re-enter them); keep it in the password manager (§9.2). |
| Workers inside the API by default | Long imports and the sweeps share the event loop with requests unless `RUN_WORKERS=false` + separate worker (§9.1). |
| Rate limits fail open | Intentional for availability; brute-force protection disappears while Redis is down. |
| Stale README PDF section | Describes the removed Handlebars engine. |
| `SequenceCounter` doc comment | Points to `documentSeries.sequence.ts`; the code lives in `documentSeries.service.ts`. |

### 8.23 Section cards in forms and record views (CRM-268)

Every titled section of a tab is its own **section card**, so sections of the same tab read as separate blocks:
a rounded card (`border-main`, paper background) with a tinted header strip holding the icon tile and the title,
and a gap between cards. Full width on phones; the body padding shrinks on small screens.

- One component, `frontend-crm/src/components/forms/SectionCard.tsx`:
  - `FormSection` for record forms (create, edit and the view route, which renders the same form read-only). It
    applies the admin's section rename from the Form Builder; a section the admin deleted, or emptied by moving all
    its fields to other sections (CRM-455, e.g. the Product Catalog Status section), loses its card but keeps
    rendering its children, as the old heading did.
  - `SectionCard`, the presentational card (Convert Lead steps, the Form Builder live preview, Admin › Users drawer).
  - Shared tokens (`sectionCardSx`, `sectionCardHeaderSx`, `SECTION_CARD_GAP`…). `noGap` for cards that sit side
    by side in a grid (billing / shipping addresses); `action` for a control in the header (Copy address checkbox,
    Convert Lead's Create a new opportunity).
- Custom sections (`DynamicModuleCustomFields`) and the Form Builder preview use the same card.
- Drawers: `DrawerSectionCard` gets the same tinted header strip when it has no custom background, and the
  Drawer Layout "Card" style uses it; the other styles (Subtle, Brand, Amber, Plain) are unchanged.
- Convert Lead: the three steps are cards; the record's own sections inside a step are sub-sections split by a
  dashed rule (no nested cards).
- Print / PDF views are unchanged. New form sections must use `FormSection`, never a heading plus `<Divider>`.
- The gap between stacked cards uses the sibling selector `AFTER_SIBLING_SELECTOR` (`* + &`), never
  `:first-child` / `:nth-child`, which Emotion reports as unsafe for server-side rendering (CRM-269).
- **Section names in capital letters** (CRM-579): every section title shows uppercase through CSS
  (`sectionTitleCaseSx`: `text-transform: uppercase`, `letter-spacing: 0.05em`), never by changing the stored name.
  Form Builder names, renames and drawer layout titles stay saved as typed (and the rename input shows them as
  typed). Applied by `SectionCard` / `FormSection` titles, `SectionLabel` (Form Builder section headings),
  `DrawerSectionCard` (drawers and the Drawer Layout builder) and Convert Lead's sub-section headings. Tab names,
  field labels, page titles and buttons keep their case. Long names wrap (`overflow-wrap: anywhere`).
  Admin card headers (the title in a `panelHeaderSx` band, System Health cards) and section titles inside dialogs
  and admin drawers spread the same `sectionTitleCaseSx` (CRM-580); hints, dialog titles and cards headed by a
  record's own name (person, template, dropdown, provider, run summary) keep their case.


**Admin cards** (CRM-276 / CRM-277): admin pages sit on `background-subtle`, so their cards use the shared
`surfaceSx` (paper, `border-main`, a soft two-layer shadow that lifts the card off the page) and `panelHeaderSx`
(header band in `background-hover`, a shade darker than the page in light and dark mode) from
`components/settings/form-customization/builderUi.tsx`. Change them there, never with a per-page copy.
### 8.24 Update stays on for a saved record that misses a required field (CRM-273)

An edit form's Update / Save is off while nothing has changed ("No changes to update"), except when the saved record
already fails the form's required-field checks (a record made by Convert Lead or an import with fields left empty).
Then Update stays on, and clicking it runs the normal incomplete-save path: inline required errors, the error toast,
the tab of the first missing field opens and that field takes focus; nothing is sent until every required field is in.
The check lives once in `CommonFormLayout` (`stepwise.issues()` on an unchanged edit), so every module's edit form
(Leads, Organizations, Contacts, Opportunities, Quotations, Products, Tickets, Contracts,
Referrals, Activities, Convert Lead) follows it. Admin › Users' edit drawer does the same with its own schema. Save is
otherwise disabled only while a save is in flight or the record itself hasn't loaded yet (`recordSaveGate`).
Create forms are unchanged. The Organization form counts edits made straight on the form (custom fields, selects)
as changes too.

### 8.26 Detail view submodules (Form Builder › Submodules, CRM-280)

A record's detail page (`RecordWorkspace`) has a sidebar of related submodules (Activities, Contacts, Quotations,
History…) with a count pill each. The dock's first entry is **Details** (no count): picking it, or the module table's back
button, closes the table and shows the record again; the table's ✕ still returns to the list (Jira CRM-376). Form Builder has a **Submodules** tab on every form that has a detail page
(Organizations, Contacts, Leads, Opportunities, Quotations, Tickets, Contracts, Products) where an admin with the
Customization area switches each submodule on or off and drags it (by its grip, mouse or touch) into place. Every form lists every submodule it
can show (`submoduleFits`); the ones outside the form's built-in list start off. A module is never its own submodule
(CRM-299, CRM-303: no Leads on a lead, no Organizations on an organization, and so on for every module), and Email
History is offered only where the record has emails. A submodule that is
on is always listed,
showing **0** and an empty table when the record has none (and 0 when the role can't view that module); one that is off
is hidden. Edits go into the Form Builder draft and are saved with Save Changes, audited in the Form Builder trail.

- Stored as `ModuleSetting (<form>, submodules)` = `[{ id, shown }]` in the admin's order. No row, or a submodule the
  row doesn't name (added in a later release), follows the named ones: the form's built-in submodules shown in their
  order, then the others off, so nothing changes until an admin saves the tab.
- One catalog: `SUBMODULE_CATALOG` (ids, labels, icons) and `BUILT_IN_SUBMODULES` (each view's built-in list) in
  `frontend-crm/src/config/relatedModules.config.tsx`; `orderedSubmodules()` applies the setting for both the sidebar
  (`useRelatedModulesForEntity`) and the tab. One id per submodule everywhere, and one label (Quotations, Products /
  Line Items) except where `labelOn` renames it for one view: an organization's is **Products** (CRM-303). The backend
  mirror (`SUBMODULE_IDS`, `OWN_SUBMODULE`, `EMAIL_HISTORY_FORMS` in `modules/form-configs/submodules.setting.ts`)
  validates the ids per form: a form's own module, Email History on a form without emails, and Sub-opportunities
  anywhere but the Opportunity form (CRM-621: an opportunity's sub-opportunities, `sub_opportunities` in
  `RELATED_MODULES_OF`, built-in and shown) are refused.
- Counts come from `GET /api/related` (`RELATED_MODULES_OF`), the record's activities, its emails and its audit trail.
  A submodule with no link to the record's type there (e.g. Tickets on a lead) shows 0 and an empty table.
- **Email History and Changes** (CRM-299). `history` is **Email History**: the record's emails, drawn by the Emails
  panel of the drawer (`RecordEmailsTab`: the emails sent from the CRM, plus the mailbox emails logged against the
  record while email logging is on), with Send email; its count is both together. It exists on leads, contacts and
  opportunities (sent and logged) and on quotations and tickets (sent only) (`EMAIL_HISTORY_OF`); organizations,
  contracts and products have no record emails, so they don't offer it. `changes` is **Changes**: the record's audit
  trail (what `history` listed until CRM-299), on every view. A setting saved before CRM-299 names `history` and not
  `changes`: `orderedSubmodules()` reads that entry as Email History and Changes, in its place and with its switch,
  until the tab is saved again.
- **Security Groups and Conversion Audit are not submodules** (CRM-299, CRM-303; Admin › Security Groups is unchanged).
  A saved setting that still names one, or a form's own module, is skipped.
- **An organization's view** (CRM-303) lists Activities, Tickets, Contacts, Contracts, Changes, Leads, Opportunities,
  Member Organizations, Documents, Products and Quotations. **Member Organizations** are the organizations whose
  Member Of links to this one (`parentOrganizationId`; `GET /api/related/organization/:id/member_organizations`),
  shown with the Organizations list's columns; a row opens that organization. Its **Contacts** and **Opportunities**
  tables have a **Create Contact** / **Create Opportunity** button for a role that may create one: it opens
  `/contacts/new?organizationId=` / `/opportunities/new?organizationId=` (with `&productCategory=` from the 360 tab, §8.67), whose form starts with the organization
  filled in (the contact's link too; the opportunity links by the name on save, as a typed name does).
- **Customers** (CRM-659, built-in on organizations only, after Member Organizations): the customers a partner gave
  us. It lists the organizations whose own **Partner Company** (organization form, CRM-657) is this organization, and,
  for an organization with no Partner Company of its own, those that live converted leads were converted into
  (`convertedOrganizationId`) where the lead's Partner Company is this organization (CRM-663: the organization's own
  value decides when it is set, so changing it moves the organization); never the organization itself
  (`GET /api/related/organization/:id/customers`). Partner Company is stored as the partner's name, so the match is
  the trimmed Partner Company against this organization's name (case-insensitive); a lead converted into an
  organization that already existed counts too. Rows are organizations the user may open, with the Organizations
  list's columns, links and drawer. A non-partner organization shows 0. Saved Submodules settings need no migration:
  a submodule a setting doesn't name follows it, on when it is built-in.
  A **referral's** record page has the same sidebar now (`RecordWorkspace`, Form Builder › Referrals › Submodules) with
  only **Customers**, **Email History** (CRM-666: emails sent from the referral and logged on its addresses) and
  **Changes** (built-in, all on; nothing else fits a referral). Its Customers are the
  organizations whose own **Referred By** (Lead Source CA / Reference) is this referral and, for an organization with
  no Referred By link of its own, those live converted leads naming it were converted into, matched by `referredById`
  only (CRM-663; `GET /api/related/referral/:id/customers`).
- **A sub-opportunity's record page** (CRM-660) has the same sidebar (`RecordWorkspace` with entity
  `sub-opportunity`). It offers the opportunity's built-in submodules except Sub-opportunities (its own module) and
  Changes (CRM-620): **Activities, Quotations, Contracts, Contacts, Organizations, Leads, Products, Email History**, all
  on by default. Contacts, Organizations and Products are its own (the contact and organization of the details it
  shows, frozen once Closed Won, and the products on its own lines); Activities, Quotations, Contracts, Leads and Email
  History (CRM-667; its Send email sends from the opportunity) are its **parent opportunity's**, since none are made
  from, sent from or related to a sub-opportunity
  (`GET /api/related/sub-opportunity/:id`, the record read as `getForRules`). No Create buttons. The admin sets it on
  Form Builder › Opportunities › Submodules with the **Submodules of** switch (Opportunities / Sub-opportunities),
  stored as `ModuleSetting ('opportunities', 'subOpportunitySubmodules')` (`SUB_OPPORTUNITY_SUBMODULES` validates it).
  Record pages only; the sub-opportunity drawer keeps its Drawer Layout.
- A lead's Organizations, Contacts and Opportunities (built-in on leads, CRM-386) list the records Convert Lead created
  or linked, matched by the lead's `convertedOrganizationId` / `convertedContactId` / `convertedOpportunityId` only
  (never by a shared name), so they show 0 until the lead is converted. Both ways (CRM-493): a contact's and an
  opportunity's **Leads** (built-in) list the converted leads behind them (`convertedContactId` /
  `convertedOpportunityId`), an organization's Leads also the leads converted into it (`convertedOrganizationId`).
  Migration `20270316090000_converted_lead_submodules` turned these on in settings saved before them (the tab saves
  every submodule, extras off, which had hidden them).
- **Related lists follow the open scope** (CRM-493): the record and each related module are read at the level records
  open at (`openLevel`, the engine's `pageWhere` / `countWhere` and `fullRows(…, 'view')`), not the module's list
  (View): a role with View None (and another right) or Own on contacts still sees the contact its lead conversion
  made. Reports keep the list scope.

### 8.27 Locked fields look like Trade Name (CRM-286)

A form value the user can't change keeps a normal, readable look; it is never shown in MUI's faded disabled style.
Two components give it, with one look (`frontend-crm/src/components/forms/LockedInputs.tsx`, `LockedField.tsx`):

- `LockedField`: a value that follows another field (Trade Name, Mailing Name, GST Number, Quote Stage).
- `LockedInputs locked` (or `lockedInputSx` on a container of disabled inputs, as Convert Lead and a locked address
  do): the field's own input, disabled, e.g. Product Category and Valid Until on a new quotation, a picked contact's
  number and email, Commission Type, the lead's Next Followup Date until a Customer Response is picked.

The look: soft fill (`background-subtle`), plain `border-main` outline, the value in `LOCKED_VALUE_COLOR`
(`--crm-slate-600`, chips at full strength), a lock at the end, and no dropdown arrow, clear button, date picker icon or
chip remove (×) icon. A control that is disabled only for a moment (while saving) keeps MUI's disabled style.

### 8.29 Currencies and exchange rates (ORG-04, CRM-291)

The CRM's own currency is the Indian Rupee: product prices (MRP), opportunities and GST are in rupees. A quotation may be
in another currency. Backend `modules/currencies`, API in api-plan §2.19; frontend `lib/currencies.ts` (catalog mirror,
contract-tested), `types/currency.types.ts`, `hooks/queries/useCurrencies.ts`.

- **Admin › Company Formats › Currencies** (the Currencies tab of `/admin/company-formats`, `?tab=currencies`;
  `components/settings/company-formats/CurrenciesPanel.tsx`; its own page until CRM-294, `/admin/currencies` now redirects
  there): the `company.currencies` setting, saved apart from the date and number formats. Exchange rates card: each source on / off with its last answer or error and a Test
  button, Fetch rates now, how often to fetch again (6 / 12 / 24 hours). Quotation currencies card (Offered / All
  currencies tabs, search): offer a currency, its latest fetched rate and source, a fixed rate that replaces it, and
  the rate quotations start with. INR is always offered. The fields are admin settings, not Form Builder fields.
- **Rate sources** (`rateSources.ts`, 10 s timeout, no API key): Frankfurter v2 (`api.frankfurter.dev/v2/rates?base=INR`,
  central bank reference rates, free for any use) first; ExchangeRate-API's open endpoint (`open.er-api.com/v6/latest/INR`)
  only for currencies the first didn't quote. Both give units per rupee; the CRM stores rupees per unit to 2 decimals (CRM-382; 6 for a currency worth less than ₹1, so its rate isn't rounded away). Fixed rates and rates fetched before CRM-382 read rounded the same way; the migration `20270223100000_exchange_rate_two_decimals` rounded saved quotations' rates.
  ExchangeRate-API's terms ask for the credit "Rates By Exchange Rate API" wherever its rates are shown: the admin page
  and the quotation's Exchange Rate hint link to it. It rate-limits heavy use (429 for 20 minutes); the CRM asks at most
  once per interval.
- **Refresh on read**: no timer. `GET /api/currencies` (and the admin overview) fetch when the stored rates are older
  than the interval, one fetch at a time per process, no new try for 10 minutes after a failure; a failed source keeps
  the last good rates. Rates and source health live in `ModuleSetting (system, exchangeRates)`. With no rates stored
  at all a read waits for the first fetch at most 8 s (`FIRST_FETCH_WAIT_MS`), then answers without rates (CRM-375).
  A source that can't be reached logs its network cause (`networkCause`: e.g. `ENOTFOUND`, `ECONNREFUSED`) as
  "Exchange rate source request failed"; the admin page shows only the short message.
- **Quotation form** (`CrmLineItemsSection` `CurrencyFields`): Currency (INR + the offered ones, plus the quotation's
  own when it is no longer offered; shown as `EUR (€) · Euro` by `currencyLabel`, as on the view page, drawer and PDF,
  CRM-293) and, outside INR, Exchange Rate (`1 USD = ₹ …`, prefilled from the fixed or latest
  rate, editable on the quotation only; the hint shows the latest rate with "Use it"). A new currency or rate converts
  the Rate, amount discounts and Lump Sum Discount already entered (kept against their rupee values, so going back and
  forth is exact); a product picked later gets its MRP divided by the rate. The Exchange Rate is part of the line items
  block, like Currency, so it is not a Form Builder field. The options are fetched whenever the form isn't a view,
  locked line items included (a quote created from an opportunity keeps Currency editable). "Loading currencies…" shows
  only while a request runs; a failed or offline request with no list shows "The currencies could not be loaded.
  Retry" under the field, and a list already loaded (this visit or the browser's saved copy) stays offered (CRM-375).
- **No GST outside INR**: the lines go to Tax Rate `0%` (put back when the quotation returns to INR on the same form),
  the GST column, GST split and GST rows disappear from the form, view page, drawer and PDF (`totals.chargesGst`), and
  the API stores `gstType` null. Each quotation keeps its rate; a revision copies it. Older quotations kept their
  amounts; a non-INR one saved before has no rate until it is next saved.
- **Totals in rupees** (CRM-292): the Quotations scorecard's built-in totals (Grand Total, Actual (Before Tax), …) and
  the High Value (₹1L+) pill count each quotation in rupees, amount × the rate it was saved with (`rupeeFactorSql` in
  `quotation.listQuery.ts`; `rupeeFactor` in `lib/currencies.ts` for the search results view, which counts in the
  browser). An older non-INR quotation without a rate counts in the cards but adds nothing to the money. An admin's own
  amount fields are summed as entered.

### 8.30 Company profile: logo, financial year, time zone (ORG-01, CRM-295)

Admin › Company Details opens with a **Company Profile** section card (`CompanyProfilePanel.tsx`):

- **Company logo**: upload (PNG / JPEG / WebP, at most 1 MB), replace or remove. Stored in `CompanySettings.logoData`
  (one logo for the CRM, not per issuing company). It is served without sign-in from `/api/public/company/logo?v=<ms>`
  (cached a year per version; the bytes are held in process memory per version) and shown by the shared
  `<CompanyLogo>` (`components/common/CompanyLogo.tsx`, `useCompanyLogoSrc()` over `GET /api/public/company/branding`)
  in the app header, the mobile menu, the sign-in pages and the public booking and web form pages. Until one is
  uploaded (or while the address can't be read) the built-in logo shows; the space is kept while it loads.
- **PDFs**: a template's own logo wins; a template without one prints the company logo (`withCompanyLogo` in
  `pdfRender.service.ts`, virtual asset key `company:logo`). The logo's version is part of the PDF cache key.
- **Emails**: every system email rendered by `renderEmailTemplate` shows the logo above the app name in its header
  band, by absolute URL (`APP_PUBLIC_URL` + the logo path), only when that is http(s) and a logo is uploaded. The
  morning summary email keeps its own header.
- **Financial year starts in**: `CompanySettings.fyStartMonth` (default April), moved from Document Series, which now
  shows it read only with a link here. Document Series numbering reads it (`financialYearStartMonth()`).
- **Business time zone**: shown read only. It is the server's `BUSINESS_TIMEZONE`, used by business hours, reminders
  and scheduled jobs.


### 8.31 Development Projects (Support, CRM-306)

A Tally customization job between Support and a developer (plan: Claude Doc "Development Projects module: what it is
and how we build it"). Built in five steps (Jira CRM-307 to CRM-311); step 1 (CRM-307) is the backend foundation:

- **Module key** `development-projects` everywhere: form config module, permission module (Admin › Roles), list
  engine, module colour (Fuchsia, `--crm-module-development-projects-*`), route `/development-projects`. Navbar group
  Support, after Contracts. Number `DP-0001` until an admin sets the `developmentProject` document series; the number
  is always shown.
- **Backend** `modules/development-projects`: service with access checks (Own = Developer or creator), the shared list
  engine (pills My Projects / Overdue; cards Running / Pending Testing / Pending Developer Reply / Closed), audit
  with undo (status, requirements and files are blocked from undo), recycle bin, record merge, name write-through,
  merge fields, export record number "Project ID". Status is never set by the form: later steps' actions move it, and a
  Project Closed / Cancelled project is read only. No import.
- **Rights** (Admin › Roles, CRM-312, owner's answer Q3): besides View / Create / Edit / Delete / Export the module has
  **Send versions** (`develop`) and **Test & close** (`test`), Yes / No, shown in the grid's "Other rights" column
  (`MODULE_RIGHTS` in roles/permissions.ts). The Own / Group presets never give them; Full access does.
- **Developer picker**: `GET /api/development-projects/developers`: active users whose role (its Admin › Roles row) has
  Send versions, Super Admin's automatic access not counted; every active user while no role gives it to anyone.
- **Files** go through `/api/files` with module `development-projects` (`recordFile.service.ts` `RECORD_FILE_RULES`):
  the opportunity types plus TCP, TDL, TXT, CSV, XML, JSON, ZIP, RAR, 7Z, 25 MB each, stored in the database like the
  other record files; a project file opens only for people who may view a project it is on.
- **Roles**: the migration gives admin-panel roles full access and adds **Support Team** and **Developer Team**
  starting roles when missing (database-design §4.48).
- **Screens** (step 2, CRM-308), `components/development-projects`:
  - **List** `/development-projects` (`DevelopmentProjectsMasterView`): server-paged like Contracts; built-in cards All /
    Running / Pending Testing / Pending Developer Reply / Closed (`devProjectSummaryItemsFromCounts`, the API's `bucket`)
    until an admin saves a List Scorecard; pills My Projects / Overdue; `?view=` takes a pill or card id; export through
    the server's Form Builder fields; no import; not in global search yet.
  - **Form** `/development-projects/new`, `/[id]/edit`, `/[id]` (view): Project Details (Organization / Contact Person
    lookups, picking a contact fills number, email and organization; clearing the contact clears its number and email,
    clearing the organization clears the contact too (CRM-318); Developer from the role-based picker; Status read
    only), Amount (Advance Amount only when Advance Received is Yes; Balance Due computed), Requirement & Customization
    (`RequirementChecklistField`: one line per requirement, drag by the grip or add / remove, with no remove × while
    only one line is left (CRM-317); Requirement Notes long text), Attachments (`RhfFileList`, several files per field). A Project Closed / Cancelled project has no Edit.
  - **Drawer** (`DevelopmentProjectDetailDrawer`): Overview, Requirements, Files and Changes tabs; Copy Project ID.
  - **Version loop** (step 3, CRM-309, owner's answers Q8–Q12): backend `devProject.loop.service.ts`; the work header
    (`DevProjectWorkBar`, on the drawer's Overview and the view page) shows status, "Waiting on", the hold / cancel
    reason and the buttons the role allows: Start development and Send version (Send versions right); Test version,
    Mark deployed, Put on hold / Resume, Cancel project (Test & close right). Dialogs in `DevProjectActionDialogs`
    (TCP file required; Issues found needs notes; a reason for hold / cancel). Versions tab (`DevProjectVersionsPanel`)
    and Discussion tab (`DevProjectDiscussionPanel`: messages, questions answered by a reply) in the drawer and on the
    view page. Requirement lines show "Delivered in V2" / "Done in V2". Every status move is audited on the project.
  - `RhfFileList` (forms/rhf) is the shared multi-file field; `RECORD_FILE_RULES` / `recordFileAccept(module)` give each
    module's types and size. List Scorecards' preview draws the built-in cards of Leads and Development Projects from
    the same functions as the lists (`BUILT_IN_STATUS_CARDS` in ScorecardPreview).
- **Close Project and Reopen** (step 5, CRM-311, owner's answers Q16 / Q17): the project's creator or an admin (a
  role with the admin panel), not a role right. Close from Deployed (`CloseProjectDialog`): Closure Date (today, never
  future), Final Developed Customization List (starts with the Done requirement lines), Final Remarks and the User
  Manual, Final TCP (starts with the TCP of the last version that passed) and Final Sample Data files, all mandatory;
  the project becomes Project Closed and read only, its Overview shows a Closing card (`DevProjectClosingPanel`) and
  the Files tab the final files. Reopen asks a reason and goes back to Rework In Progress (the work header shows "Why
  it was reopened"); the closing fields stay, so closing again starts from them. A cancelled project never reopens.
  The developer hears of both (`dev_project_update`).
- **From an opportunity** (step 6, CRM-315, owner's answer Q2): an opportunity at Sales Stage PO or Advance Received
  (`DEV_PROJECT_SALES_STAGES`, system options; never a closed deal, Closed Won / Closed Lost, CRM-585) shows "Create Development Project" (`CreateDevProjectButton`)
  in its drawer footer and on its record page, to roles that may create projects. It opens
  `/development-projects/new?opportunityId=<id>`, which fills in Organization, Contact Person, Contact Number / Email,
  Tally Serial No, Project Amount (the opportunity's Grand Total) and, when the opportunity has an Advance Amount
  (CRM-387), Advance Received Yes with that amount (CRM-409). Those filled-in values are locked (CRM-319,
  like a quotation's values from its opportunity); a field the opportunity left empty stays editable. Projects can still be created
  directly. The project keeps no link to the opportunity.
- **Timeline tab** (step 5, CRM-311): `GET /:id/timeline` (`devProject.timeline.ts`, pure `buildDevProjectTimeline`)
  merges the project's audit entries (create, edits by field, requirement lines added / removed, developer changes,
  every status move named with its reason, deployment and closing with the closing file names, delete / restore /
  undo), its versions (sent with their files, tested with the result, notes and files) and Discussion messages,
  newest first. `DevProjectTimelinePanel` shows it in the drawer's Timeline tab and on the project page; field names
  come from the Form Builder labels. The query is keyed on the project's `updatedAt`, so any save refreshes it.
- **Emails, bell alerts and reminders** (step 4, CRM-310, owner's answers Q14 / Q15): `devProject.notify.ts`. After a
  committed action the services call `announceDevProject(projectId, event, actor)` (never throws); the pure
  `planDevProjectEvent` decides who hears of it (the notification table above), the bell row is `dev_project_update` and
  the email is the `dev_project_update` template (Admin › Email › Templates), queued, never with files. Start
  development and Mark deployed tell nobody (the creator moves the project to Deployed themselves). The 15-minute
  reminder sweep (`runReminderSweep`) also runs `sweepDevProjectReminders`: on business days only, at most 500 versions
  and 500 projects a sweep, the `dev_project_reminder` bell and email. The updates and each reminder are built-in
  workflow rules (CRM-644, "Built-in rules" under Workflow rules; Admin › Automation › Workflows › Development Projects), which
  replaced the Admin › Development Projects page and its setting `developmentProjects.reminders`. Both kinds are system
  kinds: My Profile › Notifications can't turn them off.

### 8.32 Reports (RPT-02, CRM-314)

The Reports page saves **reports** (`Report` table, `modules/reports`, api-plan §2.20): a table or summary report on one
module (every module with a form, and Sub-opportunities with its fixed fields, §8.51). Nothing new is queried directly: every run goes through the module's server-side
list engine (`createListQueries`, §8 list engine), so the module's filter fields, row-level access (own / group / all)
and the role's export limit apply exactly as on the list screen.

- **Condition groups** (RPT-05, CRM-398). A report narrows its records with a condition engine tree (§3.9): Match all
  (AND) / Match any (OR) groups nested up to three levels, at most 50 conditions, the same field as often as needed,
  with the engine's operators (is none of, does not contain, is / is not, more / less than, between, empty / not
  empty, within the next / last N days, more than N days ago) on the module's Filter dialog fields. The engine's
  `fullPage`, `aggregate` and `prepareExportFile` take the tree and compile it to SQL (`conditionSql.ts`), so table
  pages, summaries, exports, PDFs, dashboard widgets and scheduled reports all filter the same way. A saved report
  that still holds the Filter dialog's `criteria` is read as one Match all group (`criteriaToConditions`, at parse; no
  data migration). A condition whose field left the form keeps no record, and the builder says so; a save refuses it.

- **Fields from related modules** (RPT-06, CRM-399). A report reads the records its own records link to, one link
  away: an opportunity's organization (its Billing City), contact or referral. The links are the module's live form
  fields with a `recordLink` to a fixed module that has a form (`report.related.ts` `reportLinks`: the
  `RECORD_LINK_FIELDS` entries and admin-created "Record link" fields, §8.40), offered only when the reader's role has
  View on the linked module. A linked field is named `rel.<link field key>.<the linked module's own key>` and works
  as a column, the sort, a grouping and a condition; totals stay the module's own.
  - *In SQL* (`shared/listQuery/relatedSql.ts`). The linked module is read through its own list engine
    (`relatedSource`: its table, its live records the reader may view, its filter fields, its grouping and sort
    expressions), so nothing about a module is described twice and a linked record the reader can't view counts as no
    linked record. Two modules may share a table alias (opportunities and organizations are both `[o]`) and a module
    may link to itself, so the linked table is never joined by name: a condition is a semi-join,
    `<outer id> IN (SELECT id FROM <linked> WHERE <live, visible> AND <the field's own test>)`, with the outer id
    outside the subquery; a grouping or sort value is `(SELECT [rel].[v] FROM (SELECT id, <expr> AS [v] FROM <linked>
    WHERE <live, visible>) AS [rel] WHERE [rel].[id] = <outer id>)`, whose inner alias the outer id can't be mistaken
    for. A negation is the opposite of its positive semi-join, so "is not X" keeps records that link to nothing. The
    linked module's access scope is written with its owner list as one JSON parameter (`accessScopeSql`
    `plainListLimit` 0), since it repeats once per condition and SQL Server takes 2,100 parameters. A custom Record
    link's id is read from its `{ id, label }` JSON and compared in the database's collation.
  - *Cells.* A table page or export batch loads the linked records of its rows once per link through the linked
    module's `fullRows` (which drops the ones the reader can't view) and keeps them on the row under the
    `LINKED_RECORDS` symbol; a related export column (`ExportColumn.related`) reads and formats its value with the
    linked module's own column, so "Organization › Customer Type" reads exactly as Customer Type does in an
    organization export.
  - *Builder.* The catalog lists the links (`related`) and appends their columns and groupings to the module's own
    (`Organization › Billing City`, grouped `Organization › <tab>`); the Conditions dialog lists each link's fields
    under "<Link> (linked record)" (`useReportConditionFields`, the linked module's form and record fields through
    the pure `moduleFilterFields`). A shared report opened by a role without View on a linked module drops those
    columns and groupings, and its conditions on them keep no record (the builder says so).

- **Nested related modules** (CRM-406) replaced the one-link reading above; what follows is how it works now.
  - *Paths* (`reports/report.paths.ts`). From the report's module a link is followed either way (`reportHops`: the
    records its fields point to, `reportLinks`; then the modules whose records point to it, `reportChildren`) and
    again from there, up to `MAX_PATH_LINKS` (4). Links are form fields with a `recordLink` plus `COLUMN_LINKS`
    (`report.related.ts`): id columns with no form field (quotation → opportunity, lead → converted records,
    organization → parent). A path's token joins its links with `>`, a backward link being `<module>:<field key>`;
    its fields are `rel.<token>.<key>`, so RPT-06's saved keys are one-link paths. `resolvePaths` drops a token whose
    field left the form or that passes a module the reader can't view.
  - *In SQL* (`shared/listQuery/relatedSql.ts` `linkPlan`). Each module on a path is still read through its own list
    engine (`relatedSource`), now as a derived table with an alias of its own (`[j0]`, …) that hands out its id, the
    id its link holds (`[k]`) and every value asked of it (`[v0]`, …: grouping, sort and number expressions, and a
    condition as a `CASE WHEN … THEN 1 ELSE 0 END` bit), so inner aliases never meet the outer query. The paths a
    report *shows* (`pathsShown`: columns, sort, groupings, totals, chart fields, `rowPaths`) are LEFT JOINed: one row
    per related record, counted by `total` and by summaries. A path only conditions name is tested in an `EXISTS`
    over the chain of derived tables from the nearest shown path, so it never multiplies rows; a negation is the
    opposite of the positive test, so it keeps rows with no related record. Report rows are ordered by the sort, the
    record id, then the joined ids, so pages don't overlap.
  - *Cells.* `fullPage` and the export's `rowsFor` return one object per row carrying the joined ids (`LINKED_IDS`,
    by path token); `attachLinkedRecords` loads each path's records once per page through that module's `fullRows`
    and keeps them under `LINKED_RECORDS[token]`. An export names its rows by their place, since a record id repeats.
  - *Builder.* `GET /api/reports/links` gives every module's links; `ReportModuleTree` draws the tree from it
    (`reportPaths.ts` `childNodes`), lists the picked module's fields with a search, and adds a field as a column, a
    grouping or a total. The catalog is asked for the paths the report names plus those opened in the tree
    (`?path=`), so every other picker and the Conditions dialog offer the same fields.

- **Totals of child records** (RPT-08, CRM-401). The same links read the other way round: for each record of the
  report's module, how many records of another module link to it, or the sum / average / lowest / highest of a number
  field of theirs (each organization's open opportunities and their value; organizations with no activity in the last
  30 days; leads with no follow-up planned). A definition keeps them in `childTotals` (`{ id, module, link, fn,
  fieldKey?, conditions?, label? }`, at most 6) and names each `child.<id>`, which works as a table report's column
  and sort, a summary's total (and a table report's Chart Total) and a number field of the report's conditions.
  - *Child modules* (`reports/report.children.ts` `reportChildren`, pure). Every module with a live form field whose
    `recordLink` points to the report's module, one entry per field, offered only with View on the child module.
    An activity's Related To names its module on the record (`relatedModule`), so it counts as a link to each module
    it can point to (`ACTIVITY_RELATED_MODULES`) and its total also tests that column. `reportTotals` resolves a
    definition's totals against them (and the child's `moduleMeasures`); one that no longer resolves is dropped like
    a missing column and refused by a save.
  - *In SQL* (`shared/listQuery/childSql.ts`). The child module is read through its own list engine (the
    `relatedSource` of RPT-06, which also answers its number expressions, link id and columns), so only child records
    the reader may view count. A total is one scalar per outer record:
    `(SELECT COUNT(*) | ISNULL(SUM([ch].[v]), 0) | AVG / MIN / MAX([ch].[v]) FROM (SELECT <child's link id> AS [k],
    <number> AS [v] FROM <child> WHERE <live, visible> AND <the total's own conditions>) AS [ch] WHERE [ch].[k] =
    <outer id>)`. As with `[rel]`, the derived table keeps the child's alias away from the outer id (opportunities and
    organizations are both `[o]`; a module may link to itself). The engine (`ReportScope.totals`, `loadParts`) registers
    each as a `numberField` named `child.<id>`, so conditions, `order` and `amountExpr` (a summary's measures, inside
    `aggregate`'s derived table) take it like any number field. A count or a sum of none is 0; the others are NULL.
  - *Cells.* A table page or export batch asks the engine once for the totals its columns show
    (`childTotalValues`: `SELECT id, <scalar> AS [c0], … WHERE id IN (the page's ids)`) and keeps them on the row under
    the `CHILD_TOTALS` symbol; a total column (`ExportColumn.total`) prints the number (rupee amounts with two
    decimals, others with at most four).
  - *Builder.* A "Related Totals" card lists the report's totals; its dialog (`ReportTotals.tsx`) picks the linked
    records (the catalog's `children`), what to work out, a label, and "Only count records where" (the condition
    builder over the child module's fields). The page adds the totals to the pickers itself
    (`reportTotalRules.ts` `catalogWithTotals`, the server's rules again), as columns, totals and, in Conditions, number
    fields under "Related totals". A new total becomes the table's last column; removing one also removes its column,
    sort, totals and the conditions on it. A shared report opened by a role without View on the child module loses
    that total's column, and its conditions on it keep no record (the builder says so).

- **Views and chart types** (RPT-07, CRM-400). Every definition carries `view` (Table / Chart / Both) and `chart`
  (Bar, Column, Stacked column, Line, Area, Pie, Donut, Funnel, Number); a table report also `chartBy` and
  `chartMeasure`. What is drawn is worked out by a few pure rules, the same on the server (`reports/report.chart.ts`)
  and the page (`components/reports/reportChartRules.ts`):
  - `chartSummary(definition)` is the summary a chart plots: a summary report itself, or for a table report its
    records counted (or `chartMeasure` totalled) per value of `chartBy` under the same conditions, so a table
    report's chart is an ordinary `aggregate` run and the table stays one line per record. No `chartBy` = no chart
    (a Number needs none). `reportParts` adds the view: a report that opens as its chart but has nothing to plot
    shows its table.
  - `chartProblem(type, { groups, fn })` says why a type doesn't fit (Stacked column needs two groupings; Stacked,
    Pie, Donut and Funnel need a count or a sum; all but Number need a grouping), and `chartDrawn` falls back to
    bars, or the one figure. The builder greys those types out with the reason under each.
  - `stackedSeries` splits each column by the second grouping: at most six series, the smallest added up as Other.
  - *Old reports.* A summary saved before RPT-07 has no `view`: `withView` (at parse, no data migration) reads
    `chart: 'none'` as Table, and keeps the look of the others (Bar on a date grouping stood upright = Column; Pie
    was a ring = Donut).
  - *Drill-down.* A table run takes `drill`: the groupings of a chart mark and the value its records have. The
    service resolves them against the reader's catalog (`drillMarks`: unknown or unviewable grouping = 400, a date's
    period as a summary keys it) and the engine's `conditionsWhere` adds `<the grouping's own expression> = <value>`
    per mark (`ReportScope.drill`), the exact expression `aggregate` grouped by, so the list always holds the
    records the mark counted (the empty group is `''`). Drill-down is on the report page only, not on dashboard
    widgets, and Other (several groups) opens nothing.
  - *Everywhere else.* `reportPdfSection` follows the view unless told otherwise and draws the report's chart type
    (`report.chartSvg.ts`: inline SVG for print in the light steps of the chart tokens, values written out, a legend
    for stacked parts, a pie's parts named with value and share); a dashboard chart widget runs `chartSummary` of its
    report, so a table report with "Chart By" can be a chart widget, and draws it in the dashboard's own forms (§8.33);
    a scheduled report's PDF and a scheduled dashboard go through the same two paths. CSV / Excel always hold the rows.

- **Table reports** use the engine's `fullPage` (one page of full rows, sorted by any column) and the export columns
  (`exports/exportColumns.ts`: Form Builder fields plus record number and created / modified by and at), so a cell
  reads exactly as in a list export. Their export is the list export file (`listExportTabular` with the report's
  `columns` and name).
- **Summary reports** use the engine's `aggregate`: up to two groups (a field's value as text, or a date field's
  period: day, Monday week, month, quarter, year, or due (overdue / today / next 7 days / later), on the business clock by one fixed offset: exact for IST), COUNT and
  up to six SUM / AVG / MIN / MAX of number fields or line item totals (`builtin.*`; quotations in rupees through the
  module's `amountExprFor`), the largest 1,000 groups plus the totals of every record. Group values are labelled in
  `report.run.ts` (dropdown option labels, user names, countries, periods; empty = `(Empty)`) and ordered dates by
  time, dropdowns by option order, anything else largest first.
- **Saved reports** belong to their owner (only they change or delete them) and may be shared, read only, with roles;
  a reader without View on the module doesn't see one. Exports are audited as list exports (`ListExport`, with the
  report's name) and go through the large export alert (SEC-12).
- SQL pieces of summaries (`shared/listQuery/reportSql.ts`) are pure and unit tested; field keys never reach the SQL
  text (columns are aliased by position).
- With two groups a summary also returns `subtotals`: the first group's own totals from a second `aggregate` (averages,
  lowest and highest don't add up from the rows); the page and the export put each one after its value's rows.
- **PDF export** (CRM-336, `reports/report.pdf.ts`): the same rows as a PDF through the PDF renderer (§ PDF, Puppeteer):
  the company logo, the report's name, module and kind, who made it and when ("only records <name> can see"), the
  report's chart in its chart type when its view shows one (RPT-07; the first grouping by the first total, at most
  25 bars, 40 columns or 120 line points), then the table (when its view shows it) with subtotal and Total lines in
  bold. Numbers and amounts in the company formats (summary
  money totals in rupees). A4, landscape past six columns, "Page x of y" footer. A table report's PDF holds its first
  2,000 records (`MAX_PDF_ROWS`, within the role's export limit); the HTML is built from escaped text only.
- **Export everywhere a report shows** (CRM-441): one `ReportExportMenu` (`components/reports`; Excel / CSV / PDF
  through `POST /api/reports/export`) on the report page, on every saved and standard report card of the Reports list
  (an icon in the card's corner, beside the link so it doesn't open the report) and in every dashboard widget's header
  (the widget loads its report's definition when the menu is used). Shown only with Export on the report's module.
  "Sign-ins by user" (built in the page from the audit log) exports its shown rows and Total as Excel / CSV in the
  browser.

**The page** (`/reports`, `/reports/new`, `/reports/<id>`; `components/reports`): saved reports as cards (All / Mine /
Shared with me, search), and the builder: module (fixed once saved), Table / Summary, **Conditions** (a dialog with
the shared `ConditionBuilder` at `maxDepth` 3: "Add condition" and "Add group" at every level, each group with its own
all (AND) / any (OR); the fields are the Filter dialog's, `useTableFilterFields` with the mass update screen's column
filters; Apply needs every condition complete; the Records card then reads the tree in words), table columns dragged into order
and a sort, or up to two groupings (dates by period) and six totals; and a **Chart** card: the chart type (types the
data doesn't fit greyed out with the reason) and, for a table report, Chart By and Chart Total. The result reruns
400 ms after each change: a page of records (the record number links to the record) or the summary table with
subtotals and a Total line. **Show** above the result switches Table / Chart / Both at once (`dataDefinition` strips
the view and chart type from what is run, so switching asks the server nothing; the choice is saved with the report
by Save). The chart plots the first grouping by the first total (or the record count): sideways bars (first 25),
columns or stacked columns with a legend (first 60), a line or an area (first 120 points), a pie or a donut of the
six largest parts and Other, a funnel (each band with its share of the first), or one figure. A click on a bar,
column, part, slice or point opens the records behind it in a dialog (`ReportDrillDialog`: a table report's own
columns, the module's usual ones for a summary; on touch a line's first tap shows the value and the second opens).
A report groups by fields with one value per record. A built-in field whose value isn't a column of its own is named once,
in the module's `specialSource` (a ticket's Helpdesk Team by name, a quotation's Trade Name from its organization, an
activity's Video meeting by name, its Attendees, a project's requirement checklist): lists and reports filter by it, and
sort and group by it when it is one value. Rules test the same value in memory (`testedValues` in
`conditions/conditionFields.ts`): name a field in both. Lists such as Attendees aren't offered as a grouping, and a saved report that
still has one says so in its setup. A ticket's Due Date and a
contract's Renewal Reminder Date hold the wall clock (`wallClockColumns`), so their stored day is the day.
`report.groupings.test.ts` runs every grouping the builder offers and checks that every form field can be filtered by.
Charts are plain SVG / boxes, no chart library; series colours are the `--crm-chart-series-*` tokens (validated for
colour-blind separation in both modes), a single series uses the brand accent, and every mark has a tooltip. Shared
readers may change and run a report but only save a copy.

**Standard reports** (RPT-03, CRM-321; `report.standard.ts`): ready-made definitions in code, listed above the saved
reports and opened at `/reports/standard/<id>` in the same builder, read only ("Save a copy"). They name only built-in
fields and system dropdown values (checked by `report.standard.test.ts`), and their date windows are worked out from
today on each request. Pipeline by stage and month, lead source performance and conversion, follow-ups due and
overdue by person (Planned activities by Assigned to and Start, due), activities by person (last 30 days), quotation
win rate and value, lost reasons (Closed Lost opportunities by the Customer Response they were lost on, which stays on a
lost deal), tickets by status, contract
renewals (ending in the next 90 days). "Sign-ins by user" reads the sign-in history instead of a module, so the page
builds it for Monitoring admins from the Audit Log's users summary.

### 8.33 Dashboards (RPT-01, CRM-322; redesigned 2026-12-22, dashlets 2026-12-23)

The Dashboard page (`/dashboard`; `components/dashboards/DashboardPage.tsx`, `modules/dashboards`, api-plan §2.21) holds
five **built-in tabs**, each answering one question, and the **saved dashboards** that people make for themselves or for
roles, each in a tab of its own. All of them are **boards of dashlets** (called widgets in the code), and everybody can set
them up for themselves. The address says what is open: `?id=<tab key or dashboard id>`, and `&tv=1` shows it on a wall.

| Tab | Its question | What it shows | Who has it |
| --- | --- | --- | --- |
| `today` Today | What needs me today? | the viewer's own queue (late, today, waiting; within today what its time passed first), their goals, their next seven days | everyone |
| `sales` Sales | Are we on track, and what is driving it? | won against the goal, leads, opportunities, quotations and deals over the period; pipeline by stage; deals and quotations that need a push; sources, people, categories | lists opportunities, leads or quotations |
| `support` Support | Are customers waiting too long? | open tickets by the time they have left, load per person, response and resolution times, opened against closed, what the tickets are about | lists tickets |
| `team` Team | Who is ahead, and who needs help? | one row per person: won, leads, activities against their goals, the last seven working days, overdue work, open deals and tickets | View is All or Group on opportunities, leads, activities or tickets |
| `renewals` Renewals | What money is about to slip? | contracts that ended or end within 90 days, deals not billed yet, what ends in the next twelve months, whose they are | lists contracts or opportunities |

- **People and period** (below) narrow Sales, Support and Team; Renewals takes people only (it shows how things stand
  now); Today is always the viewer's own. The built-in tabs open on this month.
- **The row of tabs** (`shell/DashboardTabs.tsx`, `shell/tabRow.ts`): the built-in ones, then one for each dashboard the
  viewer made or their role was given and for the one the page opens on, in the order they were made. Any other that is
  open has a tab until it is left. The last tab is always **Saved**, a menu of every saved dashboard with **New
  dashboard** at its end; its name never changes. A new dashboard opens in its new tab with the library beside it. Where
  the window has no room for all, the open one, the home one and the newest keep theirs; the others are in the menu. The
  controls beside them keep their places and widths while something is read, so that no tab moves. On a phone one button
  opens a sheet with all of them.
- **Home.** The page opens on what the user chose ("Open on this dashboard", `UserPreference.homeDashboardId`: a tab's key
  or a dashboard) while they can still open it, else the first (by name) dashboard of their role, else Today. A
  `starter` stored in earlier days means "the built-in one" and opens Today; it can't be chosen.
- **"Standard reports"** (id `starter`, in code) is a saved dashboard that comes with the CRM: six standard reports. Its id
  stays `starter`: schedules and emails already sent point at it.

**One definition per number.** A figure is counted by one set of records (`screens/screen.tally.ts`: one SELECT with the
viewer's access and the page's people in it), and every tile, chart, breakdown, tooltip and record list
that shows the figure reads that set.

- *Sales.* Won = the Grand Total of deals at Closed Won, by Closed Won On (below). New leads, opportunities and
  quotations go by the day they were created; a quotation's revisions are left out. The pipeline is every deal that is
  not Closed Won or Closed Lost, as it stands now, in the dropdown's own stage order. In the breakdown by category a
  deal's value is split over its line items' categories, while a count takes a record once in each of its categories.
- *Support.* An open ticket goes by the SLA deadline it is waiting on (the first answer, then the solution), else by its
  Due Date, and is late once that moment has passed (`standingOf` in `screens/screen.tickets.ts`, one rule for Support,
  Today, Team and Needs attention). A first answer that came late doesn't keep a ticket late; the ticket list's "SLA
  breached" pill still finds it. First response and time to resolve are medians in business minutes over the tickets
  answered or resolved in the period, from the SLA timer; tickets already answered when the timer began are left out,
  and without an SLA policy the two are not shown. Closed goes by the moment the ticket last became closed (the SLA
  timer, else the audit log). The CRM has no satisfaction score, so none is shown.
- *Team.* The same wins and leads as Sales, activities Completed by their Start, and overdue work: planned activities
  that ended before today and the past follow-up dates of open leads and opportunities.
- *Renewals.* Contracts by End Date, Expired ones left out; the value is Contract Value, and contracts without one are
  counted apart. Not billed: deals at PO, Advance Received or Closed Won whose Grand Total is above what is billed (a
  deal with its own Invoice No in full, any other by its Closed Won sub-opportunities).
- *Figures about one person* are shown only when the viewer sees that person's work in the module in full
  (`seesWorkOf`): one deal of a colleague the viewer happens to see would read as that colleague's whole month. The lead
  of a helpdesk team sees all its tickets, so its members' tickets are shown to them. Totals stay everything the viewer
  sees. A record several people share counts for each of them and once in the total.

**What counts as a problem.** Each is flagged on the data it is about (a warm hatch, a red word, never colour alone),
with what to do about it on the row.

| Problem | Rule | Action |
| --- | --- | --- |
| Behind the goal ("Missed" once its months are over) | more than a tenth of the goal under an even pace, and not reached | Set goals, for whoever may |
| Quiet deal | open, no change, activity or email for 14 days, nothing planned, no follow-up date (`QUIET_DAYS`) | call, WhatsApp, Plan |
| Quotation expiring | open by its stage's rule, Valid Until within 7 days ahead or 7 days ago | call, WhatsApp, Plan |
| Ticket late / due soon | past its moment / within 24 hours of it, or at the SLA's warning point | open it, Plan |
| Ticket nobody has | Assigned To is empty | Take, Assign |
| A lot overdue | five or more overdue items of one person | open the list |
| Silent | no activity done on the last two working days, by someone whose work it is (an activity goal, an open deal, or one done in the last 30 days) and who is not away, nor was out of office on one of those days | open the list |
| Contract ending / ended | End Date within 30 days / in the last 90 days | call, WhatsApp, Plan |
| Won, not billed | won more than 30 days ago | call, WhatsApp, Plan |

**How a tab is answered** (`modules/dashboards/screens`). `POST /api/dashboards/screens/<key>` runs one loader per
tab (`<key>.screen.ts`), registered with who may open it in `screen.registry.ts`. A loader reads its body, checks
what the role lists and who may be picked, and only then looks in the cache (60 s for Today and Support, 120 s for the
others, per user, role, day and everything that was asked), so nobody is answered from a cache they may not read. Every
part of a tab is counted against one moment. A part the role doesn't list is null and its dashlet is left out. Every record
write drops the cached answers; so do a saved goal, an approval that is requested, decided or recalled, and a change to a
role, a security group or a helpdesk team. **Refresh** (`fresh: true`) counts again past the cache. Days in a request lie
between 1900 and 2999 (`daySchema`), so the period before the asked one always exists.

- **A period and the one before** (`screen.period.ts`): the period is cut into bars (days, weeks, months or years, by
  its length); the last begun bar is unfinished and drawn dashed; later ones are empty. A figure is compared with the
  same number of days of the period before, so a month that has just begun is never held against a full one. "All time"
  starts on the first record's day, takes in records dated ahead, and has nothing to compare with.
- **The records behind a number** (`POST /api/dashboards/records`, `screen.sets.ts`, `screen.records.ts`): each figure
  names its set (`won`, `late-tickets`, `overdue-work`, … `RECORD_SETS`); the answer is that set, a page at a time,
  under the same people and period, narrowed to the bar, stage, person or category that was pressed. A list opened from
  a number therefore holds exactly what the number counted.
- The contract is one file, kept twice: `screens/screen.types.ts` and the frontend's `types/dashboardScreens.types.ts`
  (`contractSync.test.ts` compares them).

**The page.** One row on top: the tabs, the pills Updated, People and Period, **Add a dashlet** (on a phone in the menu) and
More. Below it the board: figures first, then the list or chart where problems show, then breakdowns.

- **Pressing a number, bar, stage or row of a breakdown** opens the **records panel** (`records/RecordsPanel`, a drawer;
  a bottom sheet on a phone) with those records, for the people, days and conditions of the dashlet it stands on. A row opens the record's own drawer over the page, so the viewer keeps
  their place.
- **Actions sit on the row** (`records/RecordsDesk`): call, WhatsApp, Done, Move, Plan (a new activity on the record),
  Take, Assign, Review. They use the same dialogs as the record's own pages, and are offered only where the viewer may
  do them. The row then says so at once ("Done", "Yours"), a toast confirms, and the numbers are read again. A ticket that
  somebody took in the meantime isn't taken away from them. The number to call (`whoToCall`, `screen.rows.ts`) is the one on
  the record itself, else the linked contact's for whoever may open that contact; an activity takes it from the lead or deal
  it is about, for whoever has the activity. A form opened from a row, a record's drawer or its page leads
  back to the dashboard (`?from=`, §3.4), to the place it was scrolled to.
- **A pick is remembered** on the device (`localStorage` `crm:dashboard:filters`) and written into the address
  (`people`, `period`, `from`, `to`), so an address can be passed on as it is; what a link says wins.
- **Fresh numbers**: everything is read again every two minutes while the tab is in front (`DASHBOARD_REFRESH_MS`), and
  when it comes back to the front. The Updated pill says when, and counts everything again when pressed; a dashlet's own
  Refresh does it for that one. While new numbers load, the old ones stay, dimmed; if a read fails or there is no network,
  one line under the header says from when they are. Where nothing at all could be read, one line stands for the whole board
  (`useNothingRead`).
- **What changes by itself** (the time, the day, the state of the query cache) is read with `useSyncExternalStore`:
  `useNow`, `useBusinessToday`, `useDashboardPulse`. Read in a render instead, the React Compiler keeps the first value,
  and "2h left" would stay true all day.
- **Empty accounts** are told what will show and how to start it, never "all clear".

**Boards of dashlets** (`saved/BoardView.tsx`, `saved/board`, `saved/dashlet`, `saved/edit`). Up to 24 dashlets on a grid of
twelve columns, each a third, half, two thirds or the whole of its row, or under another one in its column (`Widget.under`);
one column on a phone. A dashlet shows one of three things (`Widget.source`):

- **A built-in one** (`kind: 'builtin'`, `dashboard.builtins.ts`): the panels the built-in tabs are made of
  (`dashboard.tabs.ts` says which, where and how wide), and a few more: lists of one kind of work, Needs attention,
  Recently opened, System health, Signed in now. The library (`GET /api/dashboards/library`) offers those the viewer's role
  gives something to show, in five groups (My work, Sales, Support, Team, Admin). Dashlets that ask a tab for the same
  share one answer (`dashlet/asks.ts`), so they can't disagree.
- **A report** (`'saved'`, `'standard'`; §8.32) as a number, a chart or a list.
- **Records of its own** (`'own'`): a module and a report definition that lives in the dashlet, with its own columns, order,
  groups, totals and conditions. **New dashlet** makes one. Changing the columns or conditions of a report's dashlet makes
  its own copy of the report; the report stays as it is, and "Use the report as it is" goes back.

Every dashlet has a heading with its name, chips for what it is narrowed to, and its tools: **Refresh**, **Edit**, and More
(time, width, open the report, export, duplicate, move, remove). They are quiet until the card is looked at, always there on
a touch screen, and in one menu on a narrow card.

| What can be set | `Widget` | |
| --- | --- | --- |
| Name | `title` | its own, else the name of what it shows |
| Time | `period`, `followsPeriod`, `periodField` | the page's, or its own: it then wins over the page's, and can lie ahead (Tomorrow, Next week, Next 7 days, two dates) |
| People | `people` | the page's, or its own |
| Conditions | in `source.definition`, or `options.conditions` by module | which records count, as in a report |
| Columns | in `source.definition`, or `options.columns` by module | those of the list; for a built-in list, up to 8 fields besides the usual ones |
| Figures, kinds of work, columns of a table | `options.parts` | which of them, in which order |
| The figure it goes by | `options.measure` | else the one "Sales over time" on the same page shows (`trendFigure.ts`) |
| Rows | `rows` | of a list, 1 to 50 |
| Place and width | the order, `under`, `size` | |

- `dashlet/specs.ts` says what each built-in dashlet can be given; the editor, the questions to the server and the panels
  all follow it. **What a time of its own means** differs: the `period` its figures cover, the `days` it lists (To do for
  tomorrow is what is planned for tomorrow, with the tickets due and the contracts ending on it), or a `date` of its records
  for what shows how things stand now (open tickets due next week). A period that hasn't begun is compared with nothing.
  "Next 7 days" starts today, as in the Filter dialog. Three rules keep it from saying something else than it shows:
  - **It is about the figures it can reach.** Some dashlets show figures a time doesn't change (Late and Open among the ticket
    figures, Overdue in the team table, quiet deals). `specs.ts` says which ones it is about (`timedParts`), and
    `ownTime` in `dashlet/time.ts` is the one place that says whether a time counts; a time is offered only while one of
    those is shown, and the chip's tooltip names them and the date it goes by ("By Due Date").
  - **It takes the place of a list's own days** when it is by the very date that list is about (`daysOfOwn`,
    `screen.context.ts`): contracts that end next quarter are all of them, not only those of the next 90 days, and quotations
    that expire next month are not cut off after a week. A report that keeps days of its own ("ends in the next 90 days") gives them
    up the same way, in the card, its records, its file and the email (`withoutDaysOf`, `dashboard.filters.ts`).
  - **What runs a definition that keeps days of its own** never says "All time": without a period it shows "Own dates", and it
    follows the page only by a date that was picked (`dashlet/useDashletDates.ts`, `timeOf`).
  - **An empty list says what it looked for** when a time or conditions of its own narrow it ("Nothing for next week",
    "Nothing for tomorrow meets its conditions", in one pressed part "Nothing here …"; `screens/nothing.ts`, `NoRows`), never
    that all is well.
  "Coming up" draws 31 days at most, so two dates of one's own can't be further apart there.
- **Chart Type** offers only the forms a card draws (`edit/chartForms.ts`): bars, parts of a whole, steps, columns or a line over
  time, stacked, a number. A type a report brought along shows as the form it is drawn in.
- **As many rows as somebody set** reach the server (`rows`) where its answer holds fewer by itself (`holds` in `specs.ts`).
- **Whose board it is.** A change is kept on the dashboard itself for whoever may change it, and on a version of their own
  for anybody else (`DashboardPersonalLayout`, one row per person and board). The built-in tabs and "Standard reports" are
  nobody's to change for all: each person has their own version of them, and **Reset to the default** drops it. Such a
  board gets a `Dashboard` row (scope `screen`) only once somebody changes it. What others change about it later doesn't
  reach a version of one's own (but the locked dashlets of a role's dashboard), so the first change says that it is one now.
- **One change is kept at once** (`useBoardChanges`, `hooks/queries/useDashboards.ts`). A change is a function of the board's
  widgets, not a finished list. The board is drawn as the server has it with every change on its way on top, so a refused
  one is simply gone again, with a message, and takes nothing else with it. Changes to one board are sent one after the
  other. When the board was changed meanwhile, by somebody else or in another window (409 `STALE_WRITE`: `updatedAt` of the
  dashboard, `layoutAt` of one's own version), the newest version is read and the change is made once more on that: neither
  is lost. Without a network it fails at once. Removing offers Undo.
- **Edit** and **New dashlet** open a panel beside the board, whose card is the live preview; the board itself is still
  meanwhile (`inert`), and Cancel leaves everything as it was. This and Customize save a whole draft, with the version it
  started from: is there a newer one, the page asks instead of writing over it.
- **Where the panel stands** (`edit/SidePanel.tsx`, the library too): beside the board from 900 px of window on, so that
  the card it changes is in sight; under the CRM's own bar below 1440 px, where the board then gives way to one or two
  columns (`squeezed`, `board/grid.ts`); over the board on a smaller window, and a sheet from the bottom on a phone.
- **Customize** (More › Customize, or a dashlet's Move) arranges many at once: dragged by the grip (touch too; **Alt + arrow
  keys** from the keyboard, §8.39) beside or under others, resized by the right edge or the width menu, edited, removed,
  and saved or cancelled together with the shared `SaveActions` (§8.62). Under another card a card only borrows that one's
  width.
- **On a built-in tab** a dashlet the tab comes with stays out of sight while it has nothing to say (nothing comes next, nobody
  to compare: `dashlet/hides.ts`), and so does one the viewer's role doesn't open; the others of the row share its room, and
  a longer column beside it doesn't end below a hole (`evened`, `board/arrange.ts`). Which ones had nothing to say is
  remembered on the device, so that the page doesn't jump when it is read again. One that somebody added, and any on a saved
  dashboard, stays and says so in a few words.
- A dashlet that breaks says so in its own card and leaves the rest alone (`DashletBoundary`). One the viewer can't open, or
  that an admin narrowed to somebody whose numbers they may not look at, says that and asks for nothing; what it was set to
  isn't sent to them (`dashboard.sealed.ts`). Somebody of the team who left stays open to their manager, and anybody to an
  admin who manages users (`mayLookAt`, as the server's `ownersOf`).

**How it looks** (`components/dashboards/kit`). Every panel is built from the same small set: `Card`, `StatTile`,
`MetricTile`, `GoalBar`, `BarChart`, `TotalChart`, `RankList`, `Bullet`, `Sparkline`, `Delta`, `Figure`, `TipLayer`, and
the states in `States.tsx`. Keep to it when adding a panel:

- **Colours** are the `--crm-dash-*` tokens of `color-scale.css` (through `dash` in `kit/dash.ts`): the brand accent for
  people and counts, `money` for amounts, `warn` and `bad` only for problems, grey for the period before. Problems also
  have a shape or a word, because green and red look alike to some readers. The strongest colour is on the problem: in
  Team's day grid a day with something done is tinted, an empty one plain, and only the days that make someone silent warm.
- **Numbers** are short on the screen and cut off, never rounded up (`₹12.4L`, `₹1.2Cr`; `fmtMoneyCompact`), and exact
  in the tooltip. No data is `—`. A change from fewer than 5 is said in grey ("was 3"), not as a percentage.
- **Words**: names, numbers, units and one- or two-word baselines. Explanations live in tooltips (`data-tip`, also shown
  on keyboard focus and on a tap; `data-tip-cut` adds the text itself only where it is cut off); sentences only in empty
  and failed states. The tooltip of a dashlet's name says what it shows.
- **Motion** shows a change and nothing else: bars move to their new size, a press answers at once. Values never count
  up. It is off under the device's "reduce motion" setting and the menu's **Reduce motion** (`crm:dashboard:motion`,
  which also stills the Reports page charts).

**Closed Won On (CRM-671).** Every won figure counts a deal by `Opportunity.closedWonAt`, the moment its Sales Stage
became Closed Won, so editing a won deal later never moves it to another month. The system sets it
(`opportunity.closedWon.ts`, database-design §4.5); nobody can type it, so goals can't be steered with it. It is a
record column like Date Created: the list column, sort and Filter field Closed Won On, the export and report column, a
date grouping of report summaries, a workflow condition and date rule ("30 days after Closed Won On"), a Drawer Layout
value, and a stamp in the footer of the drawer and record page while the deal is won.

**Monthly goals (CRM-606).** Three figures (`dashboard.goals.ts`, table `UserGoal`): the value of the deals won, new
leads and activities done, by Assigned To, over the calendar month.

- **A goal stands until it is changed.** A row says from which month it applies; a month's goal is the newest row at or
  before it (`standingGoals`), so last month keeps the goal it had. Setting a goal writes (or updates) the running
  month's row; an empty box or 0 ends it from this month on.
- **Who sets them**: anyone above the person in Reports to (every level), and admins with Users & roles, who set
  anyone's, their own included: **Set monthly goals** in the page's menu and on Team (`GET` / `PUT
  /api/dashboards/goals`; one row per person, a box per figure; only the boxes that changed are saved).
- **Who sees them**: everyone their own, a manager their team's, those admins everyone's; a goal of a person whose
  records the viewer can't see is left out, because against records they can't see it would look missed.
- **Against a period** (`screens/screen.goals.ts`): Sales and Team show the goals of the people in view added up when
  the period is made of whole months. What counts towards them is only what the people who hold a goal brought in, in
  the months they hold it for, so it can be lower than Won. The mark on the bar is where an even pace would be today.
- The morning summary email has the reader's own (`loadOwnGoals`, §5.2). Targets and forecast (SAL-04) stay dropped.

**Saved dashboards** (`Dashboard` table).

- **Who sees what.** A personal dashboard is its owner's. A role dashboard is shown to the roles it names and is made
  and changed by admins with the Users & roles area.
- **Dashlets that run a report** or records of their own show the record count or a summary's first total as a number, a
  chart, or a list (a table's first rows, or the summary's rows). They run through `reportService.run` as the viewer, so one
  role dashboard shows each person the records their role lets them view; a report that was deleted or isn't shared with
  them, and records of a module they can't list, show as unavailable. The dashboard draws every report in the forms of the
  kit, whatever chart type the report picked: parts of a whole as a share bar with ranked rows instead of a pie, a funnel
  as ranked rows. The report's own page keeps its chart type (§8.32). **Export** (Excel, CSV, PDF) gives every record of
  the dashlet's list for the same people and days (`POST /api/dashboards/widget-export`), to whoever may export the module.
- **Needs attention** (CRM-672; `dashboard.attention.ts`): the problems of the tabs in one list, by the same rules
  and with the same rows and actions: tickets late or due soon, overdue work, approvals waiting for the viewer's own
  decision, quiet deals. Up to 8 rows of each, for the page's people; a kind the role doesn't list is left out.
- **Recently opened** (CRM-598; `dashboard.recent.ts`): the last 8 records the user opened, from `RecentView` (§8.54),
  shown as the search box shows a result and only while the user may still open them. **System health** (Monitoring
  admins) and **Signed in now** (Users & roles admins) read what Admin › System Health › Diagnostics (§3.6e) and Admin ›
  Sessions (SEC-02) read; signing someone out and the fixes stay on those pages.
- **Cache.** `POST /api/dashboards/widget-run` keeps the result of each dashlet that runs a definition for 120 s per user
  (§4.1); a standard report's date window is part of the key, so it moves on at midnight.
- **Schedules** (§8.38) send the dashlets that run a report or records of their own, each for its own time, people and rows;
  built-in ones show the viewer's own day and are left out of the file, and the built-in tabs can't be sent.

**Role defaults and personal versions (CRM-596).** A role dashboard is the role's **default**: its admin designs it
and **locks** the dashlets everyone must keep (`Widget.locked`). Everyone else of its roles has their own version of
it as soon as they change something (`dashboard.personal.ts`, pure and unit tested), saved with `PUT
/api/dashboards/:id/layout` without touching the dashboard. The dashboard keeps its id, so home, the tabs and scheduled
files are unchanged; `DashboardDto` says `canPersonalize` and `personalized`.

- A **locked** dashlet stays the admin's on every version: its owner can move and resize it, not change or remove it,
  and it always shows what the default shows now. One the admin locks later is put back, first, where its owner had
  removed it; one the admin removes from the default goes; one the admin unlocks becomes its owner's.
- Everything else on a version is its owner's, so later changes to the default's unlocked dashlets don't reach it.
  **Reset to the default** (`DELETE /api/dashboards/:id/layout`) drops the version after a confirmation.
- What a user adds must be open to them, as on their own dashboards. A personal dashboard has no locks (the flag is
  cleared on save), and admins who can change the role dashboard always see and edit the default itself.
- **Default period**: a saved dashboard can name the period the page opens it on (`Dashboard.defaultPeriod`, a preset
  counted from today; Details › Default Period). It applies until the viewer picks a period.

**People and period (CRM-595; `dashboard.filters.ts`).** One pick for every dashboard the user opens.

- **People**: Everyone (what the viewer's role shows them, the default), Me, My team (the viewer and everyone below them
  in Reports to, every level, from the role registry's `reportsOf`) or one person: a manager picks among their reports,
  an admin with Users & roles among every active user (`GET /api/dashboards/people`; 403 for anyone else). The pill is
  shown only to someone it changes anything for. A record is a person's by its **Assigned To** field (`assignedTo`,
  whatever the module's form calls it); one that names several people (older records; the forms take one) is each one's
  (`splitOwners`, `assignedToOf`). A report on a module without the field (products) keeps showing everyone's, and its
  widget says so.
- **Period**: all time, today, this week, this / last month, this / last quarter, this financial year (quarters and the
  year follow Company Settings' financial year start), the last 7 / 30 / 90 days, or two dates picked on a calendar.
- **On dashlets that run a report**: each goes by one date field of its module: the one picked with its time
  (`Widget.periodField`), else the date the report groups by, else the day the record was created. A report that keeps
  dates of its own is left alone by the page's period, not by a time the dashlet was given itself. One the page's pick did
  not reach says so. Both picks become condition rules added on top of the report's own (`ReportScope.narrow` in the list
  engine, every one must hold), so they only ever narrow what the viewer's access already shows. A number is compared with
  the period before as the tabs' are. "Open the report" gives the whole report.
- **On built-in dashlets** a time, people or conditions of their own become `records` of the tab they are drawn from
  (`recordsAsksSchema`): one more test in the set each figure counts (`seenSql`), so the records panel lists the same.

**TV mode (CRM-609; `components/dashboards/wall`, `tv`).** "Show on a TV" puts Sales, Support, Team or a saved dashboard
alone on the whole display. The address keeps it (`&tv=1`, with the people and period in force), so a wall screen's
bookmark opens straight into it; the button also asks the browser for full screen (a bookmark can't, so the screen's browser runs in kiosk mode or someone
presses **F** once).

- **A built-in tab on a wall** is laid out to be read from across a room: a few very large figures, each over a faint line of
  how it got there, and two charts below; one colour for what is normal and one for the figure that is wrong; no
  controls. One the viewer changed for themselves shows their own dashlets instead, like a saved dashboard.
- **A saved dashboard** taller than the display moves on by itself, a screenful every 20 seconds (`useTvPages`; a jump
  under Reduce motion). Arrows, Page Up / Down and Space step through it.
- **Keys**: **F** fills the display, **Esc** leaves. The buttons and the pointer go away after a few seconds without the
  mouse.
- **Staying on**: the display is kept awake (Screen Wake Lock, asked again whenever the tab comes back). Numbers are
  read again every two minutes, the dashboard itself every ten, so a change made at a desk reaches the wall. After an
  update of the CRM a wall screen has to be reloaded once.
- **Signed in as someone**: it shows what its signed-in user may see and is signed out when that session ends (§3.6
  Session rules). A wall screen's user gets a role with a long session and View rights only.

**Adding to it.** A **built-in tab**: `SCREEN_KEYS` and its answer in `screen.types.ts` (both copies), `<key>.screen.ts`,
`screen.registry.ts`, its dashlets in `dashboard.tabs.ts`, and its icon and empty state (`screens/icons.ts`,
`saved/TabStates.tsx`). A **built-in dashlet**: its key in `dashboard.builtins.ts` and `types/dashboard.types.ts`, what can be
set on it in `dashlet/specs.ts`, and its panel in `saved/builtins.tsx`. A **number**: a set in the screen's `*_SETS`
first, then the tile that names it, so its records open from the start. A **problem**: its rule as a named constant
beside the loader, a shape and a word on the data, and the action on the row.

### 8.34 Issuing company's quotation PDF template (CRM-355)

Admin › Quotation Settings (SAL-01) was removed on 2026-12-09 at the owner's request: its Terms library edited the same
`quote_terms_template` / `quote_payment_terms` options as Form Builder › Dropdowns, and its Round Off and per-company
Validation Period / Terms / Payment Terms defaults were dropped (new opportunities start with Round Off on; new
quotations start with the Form Builder defaults). Migration `20270219090000_company_quotation_pdf_template` carried
saved template choices over and deleted the setting.

What stays: which templates each issuing company's quotations print with, picked in Admin › PDF Templates in the
**Companies** column of each Quotation template (`TemplateCompaniesPicker`, saved on each change through
`PUT /api/pdf-templates/:id/companies`; CRM-358). Many to many since CRM-359 (table `CompanyPdfTemplate`, the DTO's
`Company.quotationPdfTemplateIds`): a template can serve several companies and a company can use several templates.
Inactive templates take no companies; inactive branches are offered only while already picked.

- On a quotation the Print / PDF menu (`PdfActionsButton linkedTemplateIds`, drawer and view page, from
  `useQuotationPdfTemplates`) lists only the issuing company's active templates
  (`linkedTemplateChoices`); a company with none linked (or none active) gets every active template. It starts on the
  first by name; the user's own pick (remembered in the browser) still wins. Without a template the PDF route prints
  the company's first.
- On the server `renderRecordPdf` without a template passes the record's `RecordMeta.preferredTemplateIds` (quotation:
  `companyService.quotationPdfTemplatesFor(company)`, which never throws) to `resolveTemplate`, which takes the first
  active one of them by name, else the module's first active template by name (no default template, CRM-451).

- **Print / PDF button per module (CRM-451):** no template is a module default any more (`PdfTemplate.isDefault`
  dropped, migration `20270308090000_pdf_no_default_template`; `set-default` route, Default column, builder switch and
  seed default pass removed). `PdfActionsButton` (every record page header and drawer) renders nothing while the
  module's templates load and nothing at all when the record has no active template to print with (none, all
  inactive; company links as above), so a module whose templates are all off shows no button. One template: the
  menu has Preview / Download / Print only; several: a Template section to pick from (remembered per browser).
  The button's text and tooltip come from company setting `pdf.printButtons` (`printButtons.setting.ts`,
  Customization area, `{ [module]: { label ≤ 40, tooltip ≤ 150 } }`, built-in "Print / PDF"), read by every user
  from `GET /api/pdf-templates/print-buttons` (`usePrintButtons`) and edited in Admin › PDF Templates › **Print
  buttons** (`PrintButtonsDialog`, which also says per module whether the button shows). Server side, a render
  without a template takes the first active one by name (`resolveTemplate`); customer emails and workflow emails
  attach a quotation PDF only while `pdfTemplateService.hasActiveTemplate('QUOTATION')`.

### 8.35 Notification centre and browser notifications (COM-02, CRM-338)

Admin › Channels and integrations › **Notifications** (`/admin/notifications`, `components/settings/notifications`)
saves the `notifications.center` setting (`modules/notifications/notificationCenter.setting.ts`; api-plan §2.23). The
catalog of types (`notification.catalog.ts`: group, label, who gets it, whether the type may send the shared email)
is code; each type's row has:

- **Email** (off by default): each bell row is also emailed through the `notification` template (Admin › Email ›
  Templates), queued, deduped by the bell row's key. Types that already send their own email (Development Projects,
  Security alert, System health) link to where that is set instead; Background jobs stopped has no email (mail may be
  what is down).
- **Browser notification** (on by default): reaches only devices where the person turned it on.
- **People may turn it off** (on by default for activity reminders, assignments, invitations and contract renewals,
  the four types My Profile had before): when on, the type shows in My Profile › Notifications with a Bell switch and,
  where the type has them, Email and Browser switches. The bell off turns the whole type off for that person; email
  and browser follow the bell (`notification.delivery.ts` `channelsFor`). Switches only ever turn things off.
- **Also notify**: the recipient's manager and / or every active user of chosen roles get a copy ("For <names> · …").

Delivery (`notification.channels.ts` `deliverChannels`, called by `notify`, the reminder sweep and the public booking
after their rows are written): reads the recipients once, queues the emails (`sendTemplatedMail`, `deliver: 'queue'`)
and hands the pushes to `push.service.ts` `sendPush` without waiting. It never throws; a type with neither channel on
costs nothing. Watchers (people following a record) are not a concept in the CRM, so they are not a recipient choice.

**Browser push** (`modules/push`, Web Push with VAPID through the `web-push` package): My Profile › Notifications ›
Browser notifications (`BrowserPushCard`) registers `public/push-sw.js`, asks the browser's permission and posts the
subscription to `/api/me/push/subscriptions` (one `PushSubscription` row per browser, database-design §4.51). The
service worker shows the message (title, body, the CRM logo) and a click focuses or opens the CRM at the record. A
push service answering 404 / 410, or 10 failures in a row, deletes the device. Keys: `WEB_PUSH_*` env pair, else a
generated pair in the `Connector` row `web-push` (§9). Admin › System Health › Diagnostics shows "Browser
notifications" as ready or not set up. Push needs https (or localhost) and, on iPhone / iPad, the CRM added to the
Home Screen (iOS 16.4+).

### 8.36 Customer emails (COM-01, CRM-339)

**Send email** (the envelope button in the drawer header of leads, opportunities, quotations, contacts, tickets and
referrals (CRM-666), and in their record page's Email History) opens `EmailComposeDialog` (`components/customer-emails`): To / Cc (the record's addresses that may
be emailed, or typed), a template, subject, message (plain text, long text input), the sender's signature at the end,
the quotation PDF on quotations (removable) and up to 5 files from the computer (10 MB together). The draft
(`POST …/draft`) fills the template's merge fields from the record with the sender's access (`mergeFieldsService`,
§3.10) and lists fields that had no value; the sender edits the text and sends. `POST …/send` refuses opted-out
addresses, renders the quotation PDF (`pdfRenderService.renderRecordPdf`, the issuing company's template) and sends
through `sendMail` (kind `customer_email`): the HTML part is the text escaped with paragraphs and links
(`customerEmail.text.ts`). Recipients, sender, Reply-To and attachments travel as `MailInput.extras` and are sealed with
the body in `EmailLog.bodyEnc`, so a failed send is retried (and an admin can retry it) as the same email. Sender: the
company sender with the person's name and Reply-To their address; with Gmail and the `email.customerEmails` switch,
their own mailbox when it is on the sender's domain (the service account sends as them). A sender who connected their
own Gmail (My Profile › Gmail sending, §8.64) sends from it instead, with no Reply-To, even while the company sender is
off; the compose dialog says which address it goes out from. Each send is a `RecordEmail`
row, listed under "Sent from the CRM" in the record page's Email History (Related tab) with the email log's status; it also
shows the logged mailbox emails while email logging is on. The record drawers have no Emails tab (removed in CRM-488).

**Email Templates** (`/email-templates`, Home menu, `EmailTemplatesView`): personal and shared templates by folder,
with search and a module filter; New / Edit / Save a copy / Delete. A template is for one module or any record
(`general`), and "Insert field" puts a merge field at the caret (catalog from `/api/email-templates/merge-fields`,
open to every user). Shared ones are made and changed by Channels admins. **Email signature**: My Profile › Profile
(`UserPreference.emailSignature`), plain text that may use merge fields.

Not built (not asked): rich text (bold, images), scheduling a send, tracking opens, and sending from records of other
modules.

### 8.37 Workflow rules (AUT-01, CRM-341)

Admin › Automation › Workflows (`/admin/workflows`, admin area `automation`) lets an admin build "when X happens to a
record, and these conditions hold, do these actions". Code: `backend-crm/src/modules/workflows/` (core, rules, engine,
actions, webhook), the `crm-events` worker (§5.6). Tables: database-design §4.53. API: api-plan §2.25.

- **Modules.** The Mass Update modules (leads, contacts, organizations, opportunities, quotations, contracts, tickets,
  referrals, activities, products) and development projects (CRM-638, owner's gap #4; `workflow.modules.ts` adds them
  to the Mass Update registry for workflows only): their services make every write, with the record's own rules. A
  development project's conditions can also test its **Status** (no form field: its own steps move it), on the record
  only, so a scheduled rule or Run on existing records can't pick by it; "Set a field" leaves out the checklist, the
  files and the advance pair. **Sub-opportunities** (CRM-640, owner's pick "Both modules"): their saves are record
  events of module `sub-opportunities` (§5.6); conditions test their own fixed fields (Status, Invoice No, Invoice
  Date, Closed Won On, totals; text Status, as in reports) and the parent opportunity's, organization's and contact's
  fields; "Set a field" sets only Invoice No and Invoice Date (refused once Closed Won, like the form); "Update a
  related record" reaches the opportunity. Their owner is the opportunity's Assigned To: it gets notifications and
  emails, but there is no "Owner changed" trigger or "Change the owner" action (`ownerFromParent`). "Deleted" and
  "Restored" work as for every module since they can be deleted (CRM-693). No activities or notes (activities can't link to them) and no customer
  email (not a customer email module). Run workflow is in their drawer (their list's Bulk action only deletes);
  template "Alert when a sub-opportunity is Closed Won" (Status changed to Closed Won).
- **Triggers.** Created; updated; created or updated (`saved`); a field changed (any of the picked Form Builder fields,
  custom fields included: the custom field bag's diff is opened up); the owner changed (`ownerChanged`: an update that
  moved `assignedTo`; modules with an owner); a lead converted (`converted`, leads only); deleted (moved to the recycle
  bin) and restored (CRM-630); N days before / after a date field (Form Builder date fields, Date Created, Date
  Modified), from an hour of the business day; on a schedule (`schedule`, CRM-630: every day, every working day, a
  weekday or a day of the month (1–28 or the last), from an hour; the scheduled reports' timing, RPT-04, working days
  from Admin › Business Hours and holidays). Event triggers come from the record events outbox (F-03), so a rule never
  slows a save (a `merged` event sets nothing off: the survivor's change is an update). Date and scheduled rules come
  from the 15-minute `dates` sweep (`sweepTimedRules`): a date rule asks the list engine for the records whose date is
  that day (`massSelection`, the Filter dialog's `between`); a scheduled rule for the first 10,000 live records that
  meet its conditions, compiled to SQL like a report's (`conditionSelection`, RPT-05), so its conditions must be ones
  a report could use (checked on save, no "changed" tests). At most 500 records per rule and sweep. Both run once per
  record and day (`WorkflowFire` key = the day). **Catch-up** (CRM-636, owner's gap #6): a rule marks a sweep day it
  handled in full (`WorkflowFire` entity `*`, key = that day); days within the last 3 the rule was due on but never
  marked (the workers were down) are swept late: every missed day of a date rule, and the latest missed run of a
  scheduled rule (one catch-up, like scheduled reports), never a day before the rule was last saved. Their run log
  trigger reads "… (caught up)". A date rule's marker key is the record's date, so each record date runs once
  (CRM-665): editing only its timing (days, before / after, hour) keeps the markers; a new date field, another
  trigger or a change of "Runs once" clears them (`editResetsRunMarkers`).
- **Deleted records.** A `deleted` rule reads the record's stored row (custom fields opened up), since the module's own
  read refuses deleted records, and the merge fields use that row. It can only *Notify people* and *Call a webhook*
  (checked on save): nothing writes to a record in the recycle bin or emails from it.
- **Conditions.** The F-02 condition engine on the record as its drawer shows it (read as the user `workflow`, full
  access). On updates the record before the change (the current record with the diff's old values) feeds the
  "changed", "changed to" and "changed from" tests; a create or a date run has no previous record, so those tests are
  false there.
  Besides its own fields (CRM-631, `workflow.context.ts`) a condition can test **related records** — the fields of the
  record's organization, contact or opportunity (the merge fields' relations), keyed `<relation>.<field>` and labelled
  "Organization › Industry" — and **the change** (`run.*`): Made by (the event's actor, or Workflows / System), Made by
  role, Made by the owner (actor = Assigned To), Made through (form = audit source UI, import, API or web form,
  another workflow = a `wf…` request id, background job = any other JOB such as mass update, IndiaMART, email to
  ticket, SLA) and Inside business hours (Admin › Business Hours at the run). They are read only when a rule's
  conditions name them. Date and scheduled runs and "Test on a record" have no change (`run.*` empty, business hours
  still known); a scheduled rule may only test the record's own fields (its records are picked in SQL), and neither
  kind can be watched by "field changed" or used as a date rule's date.
- **Actions,** in order, each through the module's service as the user `workflow` (audit `changedBy = workflow`;
  `workflow` is a reserved username):
  - *Set a field*: the fields and value checks of Mass Update (`massSettableFieldDefs`, `normalizeMassValue`); an
    unchanged value is skipped. Duplicate rules run for the changed fields only; a warn rule fails the action. The value
    is typed in, **copied from another field** of the record (`from: 'field'`, dates as `YYYY-MM-DD`; a value the field
    refuses fails the action) or, for a date field, **today ± N days** (`from: 'today'`, business time zone, up to
    3,650 days) (CRM-632). An opportunity's Sales Stage set this way changes like a bulk update: no new Customer
    Response, no follow-up history row, the next follow-up stays (a closed stage clears it) — the workflow had no conversation to
    report (owner's ask #7, my choice; the editor says so under the field).
  - *Update a related record* (CRM-632): one field of the record's organization, contact or opportunity (the merge
    relations of `workflow.context.ts`), through that module's service with its own rules; skipped when the record
    links none.
  - *Assign* (modules with an owner): a picked active user; **take turns** (round robin) between 2–50 people, the next
    active one after the last given (`WorkflowCursor`, one row per rule and action, forgotten when the actions change);
    or **the related record's owner** (its organization's / contact's / opportunity's Assigned To).
  - *Create an activity*: a type of the Followup Type dropdown (not Note), all-day, due N days after the run, for the
    record's owner or a picked user, linked to the record (modules activities can be linked to). Subject and remarks
    take merge fields.
  - *Add a note* (CRM-632): a Note activity on the record (modules activities link to, with an owner), filed under its
    owner; the text takes merge fields, its first line is the subject.
  - *Create a record* (CRM-635): a new lead, contact, organization, ticket or referral (`workflow.create.ts`). The admin
    sets fields of that module's creation form; each value is merge text read like an import cell
    (`buildImportPayload`: a dropdown option by value or label, dates day first, Yes / No) or, for a date field, today ±
    N days (a date-time at the next full hour). Without an Assigned To the new record gets the record's owner. Saved
    through the module's own `create` as the user `workflow` (required fields, rules, numbering, duplicate rules: a warn
    match refuses it), so its record event can set off that module's rules (chain guard as above). The editor starts
    with a row per required field; the save checks the fields and that every required one is set. Activities have
    their own actions; quotations (an opportunity's, with currency, terms and series) are not created by rules.
    *Opportunities and contracts* (CRM-645): a new opportunity takes line items from the **products** the action names
    (Active catalog products with an MRP and Tax Rate, at that MRP and GST, no discount, the product's description) and
    / or from the record it is copied from; its Product Category is filled with the lines' categories unless the action
    sets it, and a Next Followup Date value is split into date and time (also for leads). **Copy from this record**
    (`copy`, on by default where offered; `workflow.copy.ts` reads the record, the rules are pure in
    `workflow.create.ts`): a contract from an **opportunity** gets its organization, contact, Invoice No / Date and the
    link to it, and one contract is made **per Contract Title** of its lines' products (Contract Create = Yes), with
    the first Tally Serial No of that title's line; a Contract Title set in the action makes one contract (serial as
    the contract form picks it). Titles the opportunity already has a live contract for are skipped, so a rule running
    again makes no duplicates; a contract that fails doesn't stop the others. The contract service still refuses an
    opportunity that isn't Closed Won (CRM-461). An opportunity from an **opportunity** gets its customer (with number
    and email), Product Category and lines (products, quantities, discounts, descriptions, notes, serials; catalog
    products re-priced at today's MRP); from a **contract** (a renewal) its customer and the lines of its Contract
    Title sold on its opportunity (else the first Active catalog product with that title, quantity 1), the contract's
    Tally Serial No on the first. Values the action sets win; setting a linked record's name drops the copied id.
    Templates: "Create a contract when an opportunity is Closed Won" (Sales Stage changed to Closed Won) and "Open a
    renewal opportunity" (30 days before a contract's End Date).
  - *Send an email*: a **shared** customer email template (COM-01, §8.36) to any of: the customer (the record's or its
    contact's first address that may be emailed; customer email modules only), the owner, the owner's manager, picked
    users, members of picked roles, typed addresses (≤ 20), plus CC (≤ 20) (CRM-632). From the company sender with
    Reply-To the owner, or, with **"Send from the owner's own Gmail"**, through the owner's My Profile › Gmail sending
    mailbox (CRM-615, `extras.senderUserId`; an owner without one: the company sender, and the run log says so).
    Quotations attach their PDF. Queued (`queueMail`, dedupe key per rule, record and run); kept as a `RecordEmail`
    row (`sentBy = workflow`) on modules with an Emails tab. Nobody to email: skipped.
  - *Notify people*: bell row `workflow_alert` (and its email / push per Admin › Notifications) to the owner, the
    owner's manager, picked users and members of picked roles; title and message take merge fields.
  - *Call a webhook*: POST, PUT or PATCH to an https address on port 443. Without a body: JSON `{ rule, module,
    entityType, trigger, recordId, record, sentAt }`; with one: the admin's JSON with merge fields filled in, each value
    escaped for a JSON string (`fillJson`) (CRM-632). Up to 10 custom headers (not Host, Content-Length, Connection,
    Transfer-Encoding or the CRM's own), plus `X-CRM-Workflow-Rule`, `X-CRM-Delivery`. **Signed** (CRM-635): the call
    also carries `X-CRM-Timestamp` (unix seconds) and `X-CRM-Signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<body>">`.
    No secret is stored: it is derived from the server's webhook key (secretBox HKDF subkey, by key id) and a random
    `signingId` the save gives the action (`whsec_…`, `webhookSigningSecret`); "New secret" clears the id so the next
    save makes another. The editor shows a saved rule's secret (`GET /rules/:id/signing-secret`, Automation admins, not
    audited). Without INTEGRATIONS_ENCRYPTION_KEY signing can't be turned on, and a signed call whose key is gone fails
    rather than going out unsigned. SSRF guard: no localhost /
    private / link-local / reserved address, checked on the connection's own DNS lookup; no redirects; 10 s timeout;
    one retry after 2 s on no answer or a 5xx.
  - WhatsApp waits for P12.
  An action never throws: its error is a failed result and the next action runs. After a Set a field / Assign the
  record is read again, so later actions see the change. Actions saved before CRM-632 are read with the new settings'
  defaults (`withActionDefaults`: an old Send an email goes to the customer, an old webhook POSTs the record).
- **Flow** (CRM-636).
  - *Otherwise*: a rule may have a second action list that runs when its conditions don't hold (not on scheduled
    rules, whose records are picked by their conditions; a deleted rule's take alerts and webhooks only). The cap and
    "once per record" count either branch; the run log says which ran.
  - *Wait* (an action, 1 hour to 365 days, not last and not twice in a row): the run stops there and a `WorkflowWait`
    row keeps the rest (branch, next action, run key, trigger label, chain depth). The record events drain (every
    10 s, after the events; CRM-637) resumes the due ones (`runQueuedWorkflows`: 50 at a time, starting none after
    5 s, each claimed by deleting its row): the rule must still be on, the record still there, and
    with "go on only if the conditions still hold" (default) the conditions must still choose the same branch, read
    afresh ("changed" tests false, no `run.*` change), else the log gets a `stopped` row. Paused runs are dropped
    when the rule's actions change or it is turned off (deleted: cascade); at most 10,000 per rule. Dedupe keys and
    round-robin turns name the action's branch and place, so the actions after a wait don't clash with the ones
    before.
  - *Stop the rules after this one* (`stopLater`, event rules): when its conditions hold, the module's later rules
    skip that change.
- **Tools** (CRM-637).
  - *Run workflow*: an Automation admin runs an active rule now (not a `deleted` rule) on one record (the drawer
    header's play button, any workflow module) or a list's selection (Bulk action › Run workflow, a Form Builder ›
    Bulk Actions catalog entry shown only to the Automation area). It runs as its trigger would: conditions (the
    person is `run.changedBy`, made through the form; "changed" tests false), "Otherwise", "once per record", waits.
    On a date rule it counts as the record date's run once that date's turn has come (today on or past the date ±
    days, `manualRunDay`): it writes the date's marker, so the sweep doesn't run the date again, and a second run is
    held ("Already ran for this contract's Contract End Date …"). Before the date's turn it leaves the timed run be.
    It is **not held by the daily cap** and doesn't count towards it (its rows carry `RuleRun.trigger = UI` and
    `actor` = the person; the cap counts `JOB` rows only). One record runs in the request and answers what happened;
    more are queued as `WorkflowWait` rows with `branch = run` (`startedBy`, one run key per click, records already
    queued for the rule skipped, within the 10,000-per-rule limit) that the drain runs within seconds.
  - *Run on existing records* (a rule card's play button): counts, then queues the first 10,000 records that meet the
    rule's conditions now, picked in SQL like a scheduled rule (`conditionSelection`); a rule testing related records,
    the change or "changed" refuses (409 `WORKFLOW_CONDITIONS_NOT_LISTABLE`, use the list's selection instead).
  - *Log runs that don't match* (`logSkipped`, owner's gap #2): a run whose conditions don't hold and that has no
    "Otherwise" writes a `skipped` row, "Conditions not met: Rating, Status" (the failed conditions' labels, three
    then "and N more"). Off by default (one row per non-matching event); every Run workflow logs its non-matches and
    "already ran once" records anyway.
  - *Copy*: a rule card's copy button saves "Copy of …", turned off, at the end, checked like a new rule (a signed
    webhook gets its own secret), and opens it in the editor.
  - *Templates* (`workflow.templates.ts`, pure): "From a template" lists ready-made rules the module can use (follow-up
    activity on create, alert the new owner, a date reminder for contracts / quotations / opportunities, a weekly
    nudge on records untouched for 30 days, alert on delete, send to another system); a pick opens in the editor
    unsaved.
- **Built-in rules (epic CRM-641, CRM-642).** What a module's code used to do on its own is a rule that ships with
  the CRM (`workflow.builtIn.ts`, a catalog free of database imports), listed in its own card above the module's
  rules: *a New lead moves to In Process when edited* (setting: the Status), *a new quotation moves its opportunity to
  Proposal/Price Quote* (setting: the Sales Stage), *a newer quotation moves the earlier ones to Revised*, *an
  opportunity's quotations follow its Sales Stage* (setting: Sales Stage → Quote Stage rows) and *follow its owner*.
  An admin turns one off, narrows it with conditions on the record's own fields, changes its settings, or resets it;
  it can't be deleted, copied, reordered or run by hand, and its trigger and step are fixed.
  - **They run inside the save** (`workflow.inSave.ts`, `inSaveRule(tx, key, { record, previous })`): the lead /
    quotation / opportunity service asks whether the rule applies (on, conditions hold), runs the step itself with the
    rule's settings, in its own transaction, and logs a `RuleRun` (`trigger` `save`, one `builtIn` action). So the form
    shows the result at once and the checks of the save see it. The engine never loads them (`IN_SAVE_RULE_IDS`).
  - **Stored lazily**: a rule has no row until an admin opens its module's rules (`ensureBuiltInRules`, id
    `builtin-<key>`); without a row it is on with the built-in settings. A setting equal to the built-in value is not
    stored, so the Quote Stage rows keep following the options' `quoteStageRule` meta; a stored one follows a renamed
    dropdown option (`renameOptionInBuiltInRules`, called by `changeOptionValue`). A setting whose option was removed
    does nothing.
  - **Approvals of won deals (CRM-682, CRM-683)**: *an opportunity changed to Closed Won is asked to be sent for
    approval*, *a Closed Won opportunity sent for approval waits at Approval Pending*, *it
    becomes Closed Won when approved* and *goes back to its previous Sales Stage when rejected or recalled* (§8.43).
  - **Left in code on purpose** (owner's choice 2026-12-19): Convert Lead's own steps, the follow-up cleared when a
    deal closes, Tally serials on Closed Won.
  - **Notification rules (CRM-643)** are asked the same way by the code that sends them (`loadBuiltInRule(db, key)`
    → `applies({ record })`, outside a save where there is none): *the first call of a lead from IndiaMART or a web
    form* (`lead.channel.ts`; setting: working minutes, 5 to 10,080, built-in 30; off = the lead arrives without a
    follow-up), *a customer's email reply reopens a Resolved ticket* (`emailToTicket.store.ts`; setting: the open
    Ticket Status; off = the reply is filed and the ticket stays Resolved), *an email that opens a ticket or a reply
    notifies the team / assignee* (`emailToTicket.engine.ts`), *the contract's owner is notified on its Renewal
    Reminder Date* (`sweepContractRenewals`; writes no run row, as the sweep re-reads the same contracts for 7 days)
    and *the new owner and invited colleagues of an activity are notified* (`notifyActivityParticipants`). Their
    conditions test the stored record (`storedRecord`), without "changed" tests (`builtIn.changeTests` false): the
    caller has no earlier version. Channels and muting stay in Admin › Notifications.
  - **Sub-opportunities (CRM-661)**: *the opportunity moves to Closed Won once its sub-opportunities bill every
    line*, asked by Mark as Closed Won after it commits (`closeParentWhenFullyBilled`; §8.51). Its run row is `done`
    when the opportunity moved and `failed`, with the opportunity save's refusal, when it couldn't
    (`InSaveRun.log(…, 'failed')`). *Marked as Closed Won → ask to send its opportunity for approval* (CRM-700,
    `subOpportunity.askDealApproval`): before that, when the opportunity would need approval to be Closed Won (§8.51).
  - **Development Projects (CRM-644)**: *the creator and the developer hear of what happens on a project*
    (`announceDevProject`, one run row per event that told someone), *the creator is reminded of a version waiting for
    its test* (setting: working days, 1 to 30, built-in 2) and *the creator and the developer are reminded of a project
    past its Expected Close Date* (`sweepDevProjectReminders`; the reminders write no run row). The two reminder rules
    replaced the setting `developmentProjects.reminders` and its admin page: migration
    `20270412090000_dev_project_reminder_rules` stores a rule switched off where its switch was off, and deletes the
    setting's row.
- **Guards.** Every write of a run carries the request id `wf<depth>.<ruleId>`; the events it writes come back with
  it, so a rule never sets itself off and a chain stops after 3 steps. Daily cap per rule (default 500, business
  day); the first capped match of the day writes one `capped` run row. "Once per record" writes a `WorkflowFire`
  marker before the actions (two workers never both run it). An infrastructure error (database down) fails the
  event, which the outbox retries; email and bell rows are deduplicated per run, so a retry doesn't send twice.
- **Run log (F-05).** A `RuleRun` row (`engine = workflow`) per run whose conditions held: outcome done / partial /
  failed / capped / stopped (a wait whose conditions no longer held), a summary, the branch, whether it went on after
  a wait or is waiting (until when), who started it (Run workflow), and the conditions and actions with their
  messages. Rules whose conditions don't hold and that have no "Otherwise" leave no row, unless the rule logs them or
  someone ran it (`skipped`, "Didn't match"). Kept 180 days.
- **Test on a record.** The rule as being edited, on a saved record by id or number: the conditions and what each
  action would do, nothing written or sent ("changed" tests are false in a test).

- **The page.** A Module picker, then Rules / Run log tabs (`components/settings/workflows`). Rules are cards with
  When / If / Then in words, an on / off switch, Run on existing records, Copy, Edit and Delete ("Add rule" or "From
  a template" above them); drag a card by its grip to change the order. The
  editor (full screen on phones) has Rule, When, If (the shared `ConditionBuilder`, `components/settings/conditions`,
  with the "changed" tests only for update triggers), Then (actions added from a menu, dragged into order, each with
  its own settings: Set a field reuses Mass Update's `MassValueInput`; subject, title and message have the merge field
  picker of COM-01) and Limits sections, plus "Test on a record". The run log filters by rule and result and opens
  each run's conditions and action messages. Frontend types `types/workflow.types.ts` are checked against the
  backend constants by `contractSync.test.ts`.

### 8.38 Scheduled reports (RPT-04, CRM-343)

A person emails a report or a dashboard to people and roles on a schedule, from Reports › Scheduled. Code:
`backend-crm/src/modules/report-schedules/` (core, files, runner, service), the `crm-scheduled-reports` worker. Table:
database-design §4.54. API: api-plan §2.26.

- **What is sent.** A saved report the owner can open or a standard report (RPT-03) as PDF, Excel or CSV, or a
  dashboard (RPT-01) as a PDF. The report or dashboard is the owner's; **each recipient's file is run as that
  recipient**: only the records their role lets them view, their export limit. A report needs Export on its module
  (like a download; without it the person is skipped and the run log says so); a dashboard needs View on each widget's
  module (a widget they can't view is left out with a note). Files are made one person at a time.
- **The files.** Report files are the export of §8.32 (`buildReportFile`: CSV / Excel like Export, the PDF of CRM-336
  with up to 2,000 records). A dashboard PDF has one section per widget, in order: a number as a big figure, a chart as
  bars (a chart of a table report shows its list, of a summary without grouping its number, as on the page), a list as
  its first 25 records (or the summary's rows). Over 10 MB, the email goes without the file and says to open it in the
  CRM.
- **When.** Every day, every working day (Admin › Business Hours days that aren't holidays), every week on a weekday,
  or every month on day 1–28 or the last day; at an hour (0–23) of the business time zone. `nextRunAt` is worked out
  on save (and on turning on) and after each run, from now: a time missed while nothing ran is sent once, not once per
  missed time. The sweep runs every 15 minutes, so a 09:00 schedule goes out between 09:00 and 09:15.
- **Who.** Picked active users (≤ 50) and the members of picked roles (≤ 20), deduped: active, non-group users with an
  email address, at most 200 a run (the rest are logged as left out). Only CRM users, never outside addresses.
- **The email.** Template `scheduled_report` (Admin › Email › Templates): the report's name as the subject, what is
  attached, a link to the report or dashboard, and who scheduled it. Queued through the mail service (`queueMail`,
  daily limit, retries) with dedupe key `scheduled_report:<id>:<due time>:<username>`, so a rerun never sends twice.
  "Skip when empty" sends nothing to a person whose file has no records.
- **Run log.** One `RuleRun` row per run (`engine = schedule`, kept 180 days): done / partial / failed / skipped, "3 of
  4 people emailed", and each person's result. The schedule keeps its last run, outcome and summary. When the owner's
  account is switched off, or the report or dashboard was deleted or is no longer open to the owner, the run fails and
  turns the schedule off.
- **Access.** Anyone signed in manages their own schedules (at most 50); admins of the Automation area see and change
  everyone's (the owner stays the creator; the report must still be open to the owner). Changes are audited as CONFIG
  on `ReportSchedule`. "Send a test to me" builds the file as the caller and emails it at once (10 per 10 minutes).
- **The page.** Reports › Scheduled (`/reports?tab=scheduled`, `components/reports/schedules`): schedule cards (what,
  when, to whom, next send, the last result, on / off, Edit, Delete) and a Run log tab with each person's result. A
  **Schedule** button on a saved or standard report and on a dashboard opens the same dialog with it picked: what to
  send and the file, How often / On / At, People and Roles, "Don't send when there are no records", On, and "Send a
  test to me". Frontend types `types/reportSchedule.types.ts` are checked against `schedule.core.ts` by
  `contractSync.test.ts`.

### 8.39 Reordering is drag and drop (CRM-346)

Every reorderable list moves its items by drag and drop; the app has no up / down (or left / right) arrow buttons
for moving items (project owner's rule, `.claude/rules/drag-reorder.md`). Lists use `useDragReorder` with the
`DragHandle` grip: Scorecards, Export field sets, Auto-assignment rules, Web form fields (Name stays first), the PDF
template builder's Details list rows, Line items columns, Totals rows and Terms sections, Workflow rules and actions,
Submodules, Dropdown Manager, Form Builder, Dashboards, Reports, Terms library and requirement checklists.

Keyboard: the hook registers each draggable row in one shared map, and one window `keydown` listener moves the
innermost registered row around the focused element one place on Alt + ↑ / Alt + ↓ (also across a group header in
grouped mode, as a drag would). It is skipped in textareas, selects and comboboxes, where Alt + arrow has its own
meaning. The PDF template canvas keeps dnd-kit's `KeyboardSensor` on its drag handle (its Move up / down toolbar
actions and `nudge` were removed); the Drawer Layout builder moves the selected block or section with Alt + ↑ / ↓
and a header badge with Alt + ← / → (its Settings panel no longer has Move buttons).

### 8.40 Linked-record fields open in a new tab (Form Builder switch, CRM-380)

A field whose value is another record with a page of its own (an opportunity's Organization name, a ticket's Contact, a
contract's Opportunity, an activity's Related To…) has a **New tab** switch in Form Builder (the field row and the field
editor, "Open linked record in new tab"). With it on, a click on the value opens the linked record's page in a new tab
wherever the value shows: list cells (hand-built columns and the generated form-field columns), drawer field blocks and
the record page. With it off nothing changes: list cells keep opening the row's drawer on a plain click (Ctrl / middle
click open the linked record), drawers and record pages show plain text. A value typed without picking a record (no
linked id) stays plain text. Off by default; on for the Opportunities Organization name (the ticket's ask).

- The list of linking fields is the server's `RECORD_LINK_FIELDS` (`form-configs/recordLinkFields.ts`): per module and
  field key, the record's key holding the linked id (`idKey`) and the linked module, fixed (`module`) or read from the
  record (`moduleKey`, Related To). Field DTOs carry it as `recordLink`; the Form Builder shows the switch only for
  fields that have one, and `PATCH /fields/:id` refuses it on others. A new field that links to a record is added to
  that list and gets the switch everywhere without more UI work. Fields that store only a name (Member of, Partner
  Company, Prepared For) or a user (Assigned to) link to no page and aren't listed.
- Frontend: `components/common/LinkedRecordField.tsx` (`linkedRecordHref`, `useRecordLinkField`, `useNewTabLinkFields`)
  and `RecordLink newTab` (target `_blank`, a small new-tab icon, the click never reaches the row). Used by the list
  column hooks, `useFormFieldColumns`, `DrawerLayoutRenderer` (field blocks), `FormField` (record page values) and
  `RhfRelatedRecordField`.
- The Development Projects list's Organization column stays the link to the project itself (it is the record's title).

**Record link custom fields (CRM-395).** An admin can add a custom field of type **Record Link** in Form Builder and
choose which module it **Links to**: any module with a record page (Leads, Opportunities, Quotations, Organizations,
Contacts, Products, Tickets, Contracts, Development Projects, Activities, Referrals and Documents since CRM-397;
`RECORD_LINK_TARGET_MODULES`). The module is stored as `validationRules.linkModule`, required on
create and fixed after that (an update keeps it, whatever rules are sent). The value is `{ id, label }` in
`customFields` (only the id and the name are kept; a cleared picker stores `null`). Such a field gets a `recordLink`
of `{ idKey: 'id', module, inValue: true }` (the id is in the field's own value), so it has the New tab switch like a
built-in linking field, on by default for a new Record Link field.

- Form control: `RhfRecordLinkField`, one picker for every module (CRM-397): a search by record number (prefix) or
  name through `GET /api/lookups/record-targets` (`lookups/recordTargets.ts`), showing number, name and a detail line
  (usually the organization). Only live records the user may view in that module are offered (its View scope;
  products are the shared catalogue; a document follows its opportunity). The modules an activity's Related To
  offers reuse its loaders (`RELATED_LOADERS`), so both pickers label records the same way. A typed name is never
  saved: the record is always picked.
- Shown by its name everywhere (lists, drawers, record page, PDFs, merge fields, exports); lists filter and sort it by
  the name (`JSON_VALUE(…, '$.label')`). The name is the one saved with the value: a later rename of the linked record
  shows after the field is saved again.
- Not importable (a spreadsheet can't pick a record), not on public web forms, and not offered by mass updates,
  report grouping or workflow conditions.

### 8.41 Tally Serial No on opportunity line items (CRM-390 to CRM-394)

The Tally Serial No moved from the opportunity (Billing Details) to each opportunity line item.

- **Line item field** (CRM-390 / CRM-393): under each line, beside Description and Note, a Tally Serial No picker
  (`TallySerialInput` in `CrmLineItemsSection`, on when `OpportunityLineItemsSection` passes `withTallySerial`). It
  lists every serial linked to the organization (`GET /api/lookups/tally-serials`, CRM-448 / CRM-569: stored from its
  Closed Won deals, on its deals' lines or legacy opportunity serial, on its contracts and development projects; the
  line's product first; each serial once, as the serial number alone with no product or record beside it, CRM-576) and
  takes a new one typed, checked like the Tally
  Serial No field (§8.49; by default digits only, 9 digits starting with 7). The list opens as soon as the field is
  focused or clicked (with a dropdown arrow when there are serials) and filters as you type, those starting with the
  text first; a value that is already one of them lists them all. Tab / Enter pick the highlighted serial as in every
  dropdown (freeSolo). The ⓘ tooltip says when no organization is picked yet or it has no serials. Quotation lines have no serial. The view page and drawer Line items block show it.
- **Row layout** (CRM-444, aligned in CRM-450): one row, Description on the left two units tall; on the right (tablet
  up) the Tally Serial No on top and the Note under it, one unit each (`minRows` 1), so the three fields' top and bottom
  edges line up (grid rows `auto 1fr`, Description spanning both, `LongTextInput fillHeight`). Longer Description text
  makes the Note grow with it. The serial has no hint line: how to fill it is in an ⓘ tooltip by its label, and
  several serials (chips) show two plus "+N" and scroll inside the one-line box. Phones stack Description, Serial,
  Note. Without a serial, Description and Note sit side by side.
- **Required per product, shown only where required** (CRM-391 / CRM-445): Product Catalog › Pricing & Tax › **Tally
  Serial Required** (Yes / No, default No, a Form Builder field with a fixed dropdown) is the only switch. A line shows
  the serial only for such a product (or when it already holds one), always with a required mark; the API refuses any
  save without it (a stage-only change re-checks the lines only when moving to Closed Won) and the form puts the
  message under the line's field (Line Items tab).
- **Several per line** (CRM-443): **Multiple Tally Serials** (Yes / No, same section) lets the line pick or type several,
  shown as chips and stored comma separated in `tallySerialNo` (`splitSerials` / `joinSerials`, front and back).
  Without it a line takes one. Each serial is checked and stored on the organization separately.
- **Stored on the organization** (CRM-392): `OrganizationTallySerial` (database-design §4.5), kept in step with the
  opportunity by `syncOpportunityTallySerials` after every save, delete and restore. Set-based since code review P5
  (CRM-526): one read of the batch's opportunities and serial rows (and, only when a serial is taken back, of the
  organizations' other Closed Won opportunities that may keep it), the changes worked out in memory by
  `planSerialSync` (opportunities in order, each seeing what the earlier ones stored or took back), then one delete,
  one insert and updates grouped by product, in chunks of at most 1,000 ids. Deleting 300 Closed Won opportunities
  went from about 4.5 s to 0.9 s of serial work on SQL Server 2025 Express.
- **Products submodule** (CRM-394 / CRM-446 / CRM-447): called just "Products" everywhere. It lists the catalogue
  products the record's lines carry (an organization: the lines of its Closed Won opportunities), one row per product,
  with the Product Catalog's columns only: no quantity, amount or Tally Serial No columns.
- **A product's opportunities** (CRM-764): on an organization, a press on a product of the Products submodule opens the
  organization's opportunities for it (any stage) in the dashboard's own records drawer: `ProductOpportunitiesDrawer`
  over the shared `RecordsDrawer` (`dashboards/records`, also what `RecordsPanel` shows) inside a `RecordsDesk`, so rows
  open, call and plan as on the dashboard. A row is named by its opportunity number (when shown) and stage, with the
  product's quantity. "View product" opens the product's drawer. Products tabs of other records open the product itself.
- **Tally Serial Number on the detail view** (CRM-446 / CRM-570): the organization's and the opportunity's view page
  shows a read only "Tally Serial Number" card (`TallySerialNosSection`) listing every serial of the products linked to
  it, as plain chips (no hover tooltip): an organization's from `GET /api/lookups/tally-serials`, an opportunity's from
  its own lines.
- **Contract and Development Project Tally Serial No** (CRM-569): `RhfTallySerialField` (a `RhfSuggestField` with
  `showAllOnFocus`) offers the same organization serials the same way (just the serial numbers, CRM-576), and keeps a
  new serial as typed.
- Contracts and Development Projects made from an opportunity take its first line item's (first) serial (opportunity lookup
  `tallySerialNo`, `opportunityTallySerial`). The old opportunity value moved to the first line item (migration
  `20270224090000_line_item_tally_serials`); an opportunity without lines keeps it in the legacy column.

### 8.42 Field rules (Form Builder › Field Rules, CRM-407)

Each form has a **Field Rules** tab (not on Convert Lead): a list of rules, top to bottom, each with a name, an on / off
switch, **when** (a condition group from the shared engine, `conditions/core`, up to 3 levels; "changed" tests are
refused because a form has no previous value) and one or more **actions**:

| Action | What it does while the rule holds |
| :--- | :--- |
| Show | The fields are hidden unless some show rule holds (a field named by any show rule starts hidden). With **Empty the values** (`clear`) their values are emptied while hidden. |
| Hide | The fields are hidden (hide wins over show). With `clear`, their values are emptied too. |
| Require | The fields must be filled in (never while hidden). |
| Fill in | Sets a value when the rule starts to hold on the form (a user change, not a record load); form only. With **Lock** (`lock`) the value is held while the rule holds: the form shows the field locked and puts the value in (also on a record that opens with another), and the server refuses any other value (the action's `message`, else "<Field> must be <value> here."). When the rule stops holding because the user changed the form (Sales Stage PO picked by mistake, then Proposal), a field still holding the locked value goes back to what it held before the rule filled it in, else to its default (Add Document → No) (CRM-564). |
| Limit options | The dropdown offers only these options (several rules: the options all of them allow). |
| Check | The field compares with another field of the same kind or a fixed value (`≤ < ≥ > = ≠` for numbers and dates, `= ≠` for text); an empty field passes. Optional own message. |

- Stored as the module setting `ModuleSetting (<form>, fieldRules)` (a `FieldRule[]`), saved through the Form Builder
  draft (`PUT /form-configs/modules/:module/settings/fieldRules`, Customization area). The server validates the rules
  against the form's fields (`validateFieldRules`): unknown fields, show / hide on core-locked fields, acting on a
  field the rule's own conditions test, values that aren't options of the field, compare fields of another kind.
- One pure engine, `conditions/core/fieldRules.ts`, copied to `frontend-crm/src/lib/conditions` by
  `npm run sync:conditions` (contract test): `fieldRuleEffects` (hidden / required / allowed options / cleared / locked),
  `fieldRuleIssues` (checks and limits), `fieldRuleFills`.
- Frontend: `FormConfigProvider` watches the form's values (`useFieldRuleEffects`) and `useFieldOverride` /
  `useFieldRuleState` hide, require and limit built-in and custom fields; `validateConfiguredFields` adds the rule
  errors to the form's validation; the drawer (`useLayoutCtx`) hides the fields the rules hide for the record. Hidden
  fields keep their values unless a clearing rule hides them: then a user change empties them on the form (with the
  linked record's id, e.g. `referredById`) and the server stores them empty (`checkModulePayload` `clearInto`). Locked
  fill-ins: `useRuleLockedValue` in `FormField` / `RhfCheckbox` / `DynamicFormField` (create and edit only) with the
  `LockedInputs` look. Convert Lead's `convertRequiredIssues` applies each record's rules to the fields it shows.
- Server: `checkModulePayload` (`customFieldValidator.ts`, used by every module's create / update, imports, mass
  update, merges and Convert Lead) applies the same effects. On an update only the fields the request sends (or a
  changed custom value) are checked, so an unrelated edit of an older record isn't refused; a changed condition field
  (e.g. Sales Stage) makes the fields its rules require required. Opportunities also pass `actualBeforeTax` worked out
  from the request's line items, so a check against it uses the new value.
- Field key renames (custom field label changes) and dropdown option renames rewrite the stored rules
  (`fieldKeyRename.ts`, `optionValueRename.ts`).
- Since CRM-410 nothing of this is coded into the forms any more: the conditional fields the forms and the API used to
  hard-code are ordinary, editable rules (`BUILT_IN_FORM_RULES` in `form-configs/fieldRules.setting.ts`, seeded by
  migration `20270226090000_field_rules_built_in` into every database that lacks them, by id): leads and
  opportunities Lead Source CA / Reference → Referred By, Partner → Partner Company; leads and organizations GST
  Registration Type Registered / SEZ → GST Number; organizations Customer Type Partner → Nature of Partner;
  opportunities Commission Yes → Commission Amount (above 0) and Commission Type, Commission Type Other → the payee
  bank details, Sales Stage PO → Add Document Yes (locked), Add Document Yes → Document No / Date / Upload Doc (the
  file required). All show + require + clear, as the coded behaviour did. Imports, Convert Lead, merges and quote
  readiness (`fieldRuleProblems`) apply the rules like the forms.
- CRM-607 (owner: "don't make anything hardcoded") moved the rest (`MOVED_FORM_RULES`, migration
  `20270403090000_field_rules_from_code`, appended by id): opportunities Commission Type Self while Commission is Yes
  and the amount is above 0 and up to 1,000, Other above 1,000 (two locked fill-ins; the 1,000 is the rules' value);
  development projects Advance Received Yes → Advance Amount (show + require + clear) and Advance Amount ≤ Project
  Amount; products Contract Create Yes → Contract Title (show + require + clear) and MSP ≤ MRP; contracts End Date ≥
  Start Date; quotations Valid Until ≥ Quotation Date. The zod refinements, mapper clearing and form code that did
  these are gone.
- CRM-657: organizations got the lead form's Lead Source rules (`ORGANIZATION_LEAD_SOURCE_RULES`, migration
  `20270415090000_organization_lead_source`, appended by id): Lead Source CA / Reference → Referred By, Partner →
  Partner Company (show + require + clear), on the new `Organization.referredBy` / `referredById` / `partnerCompany`
  columns, with the lead form's pickers (`ReferredByLookup`, `PartnerCompanyLookup`).
- Locked fill-ins on the server (CRM-607): `checkModulePayload` writes a locked value into a write that leaves the field
  out or empty (Convert Lead, imports, API patches, mass updates), when the write touches the field or what the rule
  reads, then runs the rules again (up to 3 passes, so a filled Commission Type Other shows the payee bank details).
  A different value the write sends itself is still refused with the rule's message. Every module's create, update
  and import now pass `clearInto` (products, contracts, development projects, quotations, contacts, tickets and
  referrals didn't), so clearing rules, fill-ins and case checks reach their built-in columns.
- Kept in code on purpose (not field rules): the follow-up flow (Customer Response / Remarks on edit; it depends on
  create vs edit and the previous value), Activity Note / Task (system types calendar sync relies on; owner's choice
  2026-12-17), a ticket's owner (Assigned to or a Helpdesk Team), status changes with a reason dialog, line item Tally
  Serial checks, address copy, value formats (GST, PIN, PAN, IFSC), GST Number duplicate checks only for GST
  registration types, Closed Won / Lost taking no Customer Response (Response Rules tab; a
  lost deal keeps its last one, or the one picked in the edit form as what it was lost on, among the responses ticked in the tab's
  Closed Lost column, CRM-708).
- Starting rules (migration `20270225090000_field_rules_advance_amount`, CRM-387 / CRM-388): Opportunities "Advance
  Amount" shown at Advance Received and Closed Won, required at Advance Received, can't be more than Actual (Before Tax).
- Products (migration `20270321090000_show_tally_serial`, CRM-537, `PRODUCT_TALLY_SERIAL_RULES`): Show Tally Serial No
  Yes shows Tally Serial Required and Multiple Tally Serials (cleared to No while hidden). The opportunity line item
  reads Show Tally Serial No to show its Tally Serial No and needs one only when Tally Serial Required is Yes too, so a
  Required Yes left behind on a product with Show No (e.g. by an edited rule or the API) does nothing.
- Web forms and IndiaMART intake don't apply field rules: channel intake never refuses an enquiry.

### 8.43 Approvals (AUT-03, CRM-419)

Admin › Automation › Approvals lets an admin say which records need someone's approval. It ships **switched off**
(company setting `automation.approvals`), so nothing changes until an admin turns it on. Code: `modules/approvals`.

- **Process.** Per module (leads, contacts, organizations, opportunities, sub-opportunities, quotations, contracts,
  tickets, referrals, development projects, activities, products; CRM-655: every workflow module, `WORKFLOW_RUNTIME`):
  entry conditions on the shared condition builder (F-02), 1–5 steps, an optional reminder and escalation span in
  business hours (ORG-02), an optional fallback approver and what a step with nobody to ask does (`whenNobody`). A
  step asks any mix of the requester's manager (Reports to), named people, everyone of a role and a security group's
  members (CRM-650), all at once; "Any one of them (OR)" (`any`) passes on the first approval and closes the others'
  tasks ("Not needed"), "All of them (AND)" (`all`) needs everyone; one rejection rejects. Steps run one after the
  other. A step that names one person (the manager alone, or one named person) has no choice to make. Quotations and opportunities also offer Highest Line Discount %, Total Discount %,
  Lump Sum Discount and Grand Total (₹) (`approval.core.ts` `approvalRecord`), opportunities the discount policy's Yes / No
  fields (§8.44). The first active process, in order, whose conditions hold is the record's.
- **An admin with no manager needs no approval** (`exemptAdmins`, CRM-699; a tick box per process, off unless ticked): the
  process passes over a record sent, or last saved, by someone whose role has full admin access and who reports to
  nobody (an inactive or group user in Reports To counts as nobody). The next process whose conditions hold still applies.
- **When a request is made (CRM-678).** Only when someone presses **Send for approval**:
  `approvalStanding(module, id, sendBy)`; without `sendBy` nothing is ever created. **An opportunity has no such button
  (CRM-684):** the dialog on its change to Closed Won, below, is the only way to send it (`submit` answers `409`), and
  until then it stands `open`: no banner, no Needs Approval status. The record
  events worker (handler `approvals`, after `workflows`, so it sees what a rule changed) and a held action only keep
  the Approval Status current. The requester is the person who sent it. A request stores a **fingerprint**: the values
  of the fields its entry conditions read. A record whose values are the same as when it was approved needs no new
  request; a changed value (a higher discount) needs approval again, and so does a record after a rejection or recall.
- **The question after a save (CRM-679, CRM-683).** When a saved record needs approval and the user can send it, the
  shared dialog (`SendForApprovalDialog`, asked for by every record form through `useRecordReturn` → `askForApproval`,
  shown by `SavedRecordApproval` in the root layout) opens **over the form, before it leaves its screen**, with the
  reasons (`reasons` of `GET …/record`) and two ways on: **Send for approval**, which then goes on to the list, or **Go
  back and change it**, which leaves the user on the form (a new record's form is replaced by its edit form, so it isn't
  created twice). **An opportunity is not asked about here**, only when it is closed as won, below. It isn't shown again after a rejection or recall with the same values; the banner's button is there.
- **While pending.** Only a record that was sent is locked; one that needs approval can still be edited. Its service's update and delete (form, import, mass update, workflow
  rules), Revise Quotation and a sub-opportunity's Mark as Closed Won answer `409 APPROVAL_PENDING`
  (`approval.lock.ts`, one unique-key lookup on `openKey`).
- **Held until approved (CRM-653, CRM-654).** Each process picks what a record it applies to can't do while it needs
  approval, waits, or was rejected or recalled ("Until it is approved"; `holdsJson`, null = all of the module's,
  `MODULE_HOLDS`): `pdf` (the record PDF, every PDF module but opportunities), `email` (customer email: leads, contacts,
  quotations, tickets), `convert` (Convert Lead), `closedWon` (an opportunity's Sales Stage moving to Closed Won, a
  sub-opportunity's Mark as Closed Won) and `quoteStage` (quotations). `assertApproved(module, id, hold)` in
  `pdfRenderService.renderRecordPdf`, `customerEmailService.send`, `convertLead` and
  `subOpportunityService.markClosedWon` (the last two through `assertActionApproved`, which loads the engine on first
  use) answers `409 APPROVAL_REQUIRED` naming the state and the action. Quote Stage: when an opportunity's Sales Stage would move its quotations to Negotiation,
  Confirmed or an admin's own stage, a quotation whose Approval Status isn't Approved and whose process holds the
  Quote Stage refuses the opportunity's save (`409 APPROVAL_REQUIRED`, "This quotation QT-… is waiting for approval…";
  `heldByStatus` inside the save's transaction, `quotation.stageRules.ts`). Draft, On Hold, Closed Lost and Revised
  are never held. Creating a quotation is never held, nor an opportunity's PDF and customer emails (owner's choices,
  2026-12-23).
- **Closing a deal as won (CRM-682).** An opportunity save that makes the deal Closed Won, or changes what its process
  reads on a won one, is measured on the values being saved (`waitForApproval`, `closingHold`), on create too; imports
  and Convert Lead are not held. Over a limit it answers `409 APPROVAL_REQUIRED` with `approval: { reasons,
  discounts }` and nothing is saved; the form shows the dialog above (discounts over the policy as the request popup's
  headline and table, `ApprovalReasons`, CRM-737), and **Send for approval** saves again with `sendForApproval:
  true`. At any other Sales Stage a save asks nothing (CRM-683). Four built-in workflow rules (Admin › Workflows ›
  Opportunities, §8.37's built-in rules) decide this and move the deal (`opportunity.approvalStage.ts`,
  `opportunity.approvalClose.ts`):
  - *changed to Closed Won → ask to send for approval* (`opportunity.askApproval`). Off, or its conditions not met: the
    deal closes as won without approval.
  - *sent for approval → Approval Pending* (setting: the stage). The stage it came from is kept on the request
    (`ApprovalRequest.returnStage`). A deal that was already Closed Won keeps the last open stage of its history; one
    created as Closed Won gets the last rule's setting, else the dropdown's default stage. Off: the deal keeps its
    stage while it waits and someone closes it once approved.
  - *approved → Closed Won*, as a normal save by the workflow actor, so quotations, serials and Closed Won On follow. A
    save that is refused (e.g. a required field) is logged as failed and the requester is told.
  - *rejected, recalled or cancelled → back to the stage it came from*.
  These moves leave `updatedBy` alone: `exemptAdmins` looks at who saved the deal last. "Approval Pending" is a
  system Sales Stage option that can't be picked by hand (`400`), and a quotation created meanwhile leaves the waiting
  deal's stage alone.
- **Approval Status (CRM-652).** Table `ApprovalStatus` (one row per record an approval applies to; no row: none
  applies) holds the record's `Needs Approval`, `Waiting for Approval`, `Approved`, `Rejected` or `Recalled`
  (`approval.status.ts`). Written when a request is made (Waiting) or ends (`closeRequest`; a cancelled request leaves
  none) and by every `approvalStanding` (each save, record banner, held action) so a save that makes a process apply
  or stop applying shows. An opportunity never holds `Needs Approval` (CRM-684; migration
  `20270422090000_opportunity_needs_approval` removed those rows). Each change is a `STATUS_CHANGE` audit row on the record (`approvalStatus` from → to), so its
  record event lets workflow rules react ("Approval Status changed to Approved") and the record's history shows it.
  Field `approvalStatus` (Approval Status) of every approval module: a list filter and sort (`moduleFilterFields`,
  `sortScalar`, the subquery `approvalStatusSql`), a report column and grouping (record trailer, `exportColumns.ts`),
  on list / export / report rows (`withApprovalStatus` in `createListQueries`), and a workflow condition
  (`moduleOwnExtraFields`, loaded by `loadWorkflowRecord`; schedule rules can pick by it). Switching approvals off
  deletes every row (no history entries); turning them on again fills them as records are saved or opened.
- **Steps.** `advance` starts the next step that has someone to ask: active, non-group users, never the requester, each
  once, at most 50. A step with nobody asks the fallback approver; else, by the process's `whenNobody` (CRM-651),
  the Automation admins (task source `admins`, the default) or nobody (`skip`: the step shows "Skipped: nobody to
  ask"). A step nobody at all can approve (no admin but the requester) **rejects** the request with the reason: a
  request is never approved quietly. With no step left the request is approved; when steps were skipped the closing
  comment says so ("Every step was skipped: nobody could be asked to approve it"). An escalated person stands in for
  the people still waiting: their approval passes the step in either mode, and while they wait they don't hold an
  `all` step the others approved (`stepOutcome`). Approvers decide from the Approvals page (`/approvals`, opened by the bell and its email); a rejection
  needs a comment. The requester can recall, and so can an Automation admin who isn't one of the request's approvers: an
  approver approves or rejects (`mayRecall`, CRM-736). An approver needs no access to the record: the
  request carries its label and the conditions that held.
- **Reminders and escalation.** Job `approvals` on the `crm-events` queue (scheduler `approval-reminders`, every 15
  minutes): a step that waited the reminder span reminds the people still asked, again after each span (`remindedAt` is
  the claim); a step past the escalation span also asks the escalation person, or each waiting approver's manager,
  once (`escalatedAt`).
- **Turning things off.** A process turned off or deleted, or approvals switched off, cancels the pending requests
  (`cancelPendingRequests`), so no record stays locked; switching approvals off also clears every Approval Status.
- **Notifications.** `approval_request` to the people asked (also reminders and escalations) (opens
  `/approvals?request=<id>`) and `approval_decision` to the requester when it is approved, rejected or recalled by someone
  else (CRM-681): entityModule and entityId the record, opens its **drawer** (`/<module>?record=<id>`,
  `RecordDrawerLink` on each list).
- **Audit.** Processes on `ApprovalProcess`; a request's creation, each decision, escalation and end on
  `ApprovalRequest` (module `approvals`). What the engine does by itself is the user `approval`.
- **Screens.** Admin › Automation › Approvals (`/admin/approvals`, `components/settings/approvals`): the on / off
  switch (turning off asks first), per module the processes (drag to order: the first whose conditions hold is used;
  editor with the shared condition builder, the steps, "Until it is approved" tick boxes, reminders, escalation,
  fallback approver) and the request list.
  Everyone: `/approvals` (`components/approvals/ApprovalsView`: Waiting for me, Sent by me, Decided by me;
  `?request=<id>` opens a request), a navbar button with the waiting count (`ApprovalsNavButton`, shown while approvals
  are on or something waits, from `GET /api/approvals/summary`), and `RecordApprovalBanner` at the top of a record's
  drawer (`EntityDetailDrawer`, by `auditEntity`) and record page: where the record stands, the steps, Approve / Reject
  / Recall and "Send for approval" (not on an opportunity), and what is held (`holds` of `GET …/record`). The banner asks for a record's
  standing only while approvals are on. The Filter dialog of every approval module lists Approval Status.
- **A request on screen (CRM-736).** The popup (`ApprovalRequestDialog`: `/approvals`, notifications, the dashboard, the
  admin's log) and the banner's details share `ApprovalRequestPanes`: who asked and why on the left (`ApprovalReasons`: how
  much it is over the discount policy, and a table of asked for / permissible / over by from the request's `discounts`,
  kept in `discountsJson` when it is made; other reasons as a list), who can approve and the reader's decision in a panel
  on the right (`ApprovalPeople`, `ApprovalDecision`), below on phones, tablets and in a drawer. `SendForApprovalDialog`
  shows the same `ApprovalReasons` to the person about to send it (CRM-737). In lists (`/approvals`, the admin's log) a
  request is a card in the same look (`ApprovalRequestRow`, CRM-740): record and status, who asked, the discounts in
  short with asked for / permissible / over by, and who it waits for. A request that was already waiting when the figures
  came gets them from its deal, locked meanwhile, the first time it is read (`fillFigures`).

### 8.44 Discount policy (CRM-696; first built as SAL-03, CRM-424)

Admin › Sales setup › Discount policy (`/admin/discount-policy`): when an **opportunity's** discounts need approval
before it can be Closed Won. The same limits for everyone, whoever saves. Quotations aren't checked, and no discount
ever stops a save. One company setting, `sales.discountPolicy` (Sales setup area): `{ enabled, defaultPercent,
checkProducts, checkCombined, countCommission, countLumpSum }`. **Off by default**, and it can't be switched on without
a default percentage: there is no built-in one. Code: `modules/discount-policy`; the rule itself is
`shared/discountBenefit.ts`, pure and the same file as the frontend's `lib/line-items/discountBenefit.ts` (a test
compares them).

- **Permissible discount of a line** = Gross Amount × its permissible %. The product's **Maximum Discount**
  (`Product.maxDiscount`, fixed dropdown `product_max_discount`; CRM-669, CRM-698) says which: **Follow the policy**
  (default; also a product typed by hand) the policy's default, **Own limit** the product's Maximum Discount (%)
  (`maxDiscountPercent`, shown and required only then by the seeded products Field Rule `PRODUCT_MAX_DISCOUNT_RULES`),
  **Exempted** none: the line is left out of both checks and of every sum.
- **Check 1, individual product discount** (`checkProducts`): a line's discount amount is over its permissible discount.
- **Check 2, combined opportunity benefit** (`checkCombined`): *actual benefit* (the lines' discounts + Commission while
  Commission is Yes + Lump Sum Discount; the last two while `countCommission` / `countLumpSum`) is over the *permissible
  limit* (the lines' permissible discounts added up). A deal of Exempted products alone has a limit of 0.
- Amounts are compared to the paisa: a discount exactly on its limit is within it.
- **Who approves** is the approvals engine's (§8.43). The policy gives it three Yes / No condition fields for
  opportunities (`DISCOUNT_BREACH_LABELS`): `discountPolicyBreach` "Over the Discount Policy" (either check),
  `discountProductBreach` "Over a Product's Permissible Discount" and `discountBenefitBreach` "Over the Combined
  Permissible Limit". What is over, in words, are the request's reasons, and the figures are what the approval covers,
  so a changed figure asks again. Saving the policy as on makes the process "Over the discount policy" when no process of
  the opportunities tests one of the fields (`ensureDiscountApprovalProcess`): the requester's manager approves, and an
  admin with no manager needs no approval (`exemptAdmins`).
- **When it is asked** is the workflow engine's: the built-in rules `opportunity.askApproval` (changed to Closed Won, or a
  won deal whose commission, lump sum or lines change) and `subOpportunity.askDealApproval` (a sub-opportunity marked
  as Closed Won, §8.51).
- While approvals are off, or no active process asks for the policy and holds Closed Won, nothing is checked; the page
  says so (`GET /api/admin/discount-policy/status`).
- **On the form** (CRM-701): `DiscountPolicySection` under the line items of the opportunity form (create and edit) shows
  the permissible limit, the actual benefit with what it is made of, what is left or over, each product over its own
  permissible discount and the exempted ones, live, from `GET /api/discount-policy` and the lines' products.
- Migration `20270426090000_combined_discount_policy` moved the first policy over: its "Everyone else" line limit became
  the default percentage (none: the policy is off until an admin enters one); limits per role, the Lump Sum Discount
  limit, the MSP switch, refused saves and the check on quotations are gone.

### 8.45 Helpdesk teams and queues (SVC-01, CRM-435)

A helpdesk team is a **Security Group marked as a team** (`SecurityGroups.isHelpdeskTeam`), so access and assignment
read one membership: members are set on Admin › Security Groups, the team's lead and support address on Admin ›
Service setup › Helpdesk Teams (`/admin/helpdesk-teams`; api-plan §2.29). Teams work the company's business hours
(§8.21); a team has no hours of its own. Code: `modules/helpdesk-teams`.

- **A ticket's team.** `Ticket.teamId` (form field **Helpdesk Team**, key `team` = the team's name, `teamId` saved).
  A ticket with a team may have nobody assigned: `assignedTo` is `''` and the ticket waits in the team's **queue**.
  Without a team, Assigned to is required as before (a new ticket without either goes to its creator). On a new
  ticket, picking a team empties the pre-filled Assigned to unless the user already picked a person; the card's
  Unassign button puts a ticket back in the queue. The assignee doesn't have to be a member of the team.
- **Access** (`helpdeskTeam.access.ts`, on top of the role's own rule and never for a role without the action): a
  team's **members** view and edit the tickets waiting in its queue; its **lead** views and edits every ticket of the
  team. Delete keeps the role's rule. Applied on the ticket list (`ticketScopeSql`), a ticket's read and its edit.
  Related lists, reports, exports and mass actions still use the role's rule alone. The teams of each user are part
  of the access snapshot (`roleRegistry.helpdeskTeamsOf`), refreshed by every group or team write.
- **Queue view.** The Tickets list tab **Unassigned in my teams** (pill `team_queue`), shown to people who are in or
  lead a team. The Helpdesk Team column filters and sorts by the team's name.
- **Guards.** A team can't be removed, and its group can't be archived or deleted, while open tickets wait in its
  queue (`400 TEAM_QUEUE_NOT_EMPTY`): they would be left where nobody sees them. Deleting the group clears the team
  from its other tickets. Team changes are audited on the group (`SecurityGroup UPDATE`).

### 8.46 SLA policies and escalation (AUT-04, CRM-437)

Admin › Service setup › SLA Policies (`/admin/sla-policies`; api-plan §2.30; tables database-design §4.56). Code:
`modules/sla` (`sla.core.ts` the timer arithmetic, pure and tested; `sla.engine.ts` apply, re-match, sweep).

- **Policies.** Ordered (drag and drop); the first active policy whose conditions (the shared condition builder, §8.37)
  a ticket meets is its policy. Conditions read the ticket's fields (priority, support type, AMC / Cloud flags,
  helpdesk team…) and `organizationContractType`: the Contract Type of the organization's running contracts (started,
  not ended, not deleted). Targets: first response and resolution, in business minutes on the company's business
  hours (§8.21); either may be left empty. Pausing statuses: any Ticket Status but New, Resolved and Closed.
- **The timer** (`TicketSla`, one per covered ticket) is set on every ticket save (`applyTicketSla`, in the save's
  transaction: create, edit, import, mass update and workflow changes all go through it). It starts at creation; the
  first response is the status first leaving **New**; resolution is **Resolved** or **Closed**. A pausing status stops
  the clock and the due times move by the paused business time; a reopened ticket's clock goes on without the time it
  was closed. An open ticket is matched again on each save (a new policy keeps the clock's start and paused time); a
  closed one keeps its policy; no policy = no timer. Every policy change re-matches the open tickets in the
  background (tickets a policy covers for the first time start then, so old tickets don't breach at once).
- **Warnings and breaches.** The `crm-events` queue's job `sla` (scheduler `sla-timers`, every 15 minutes) reads timers
  whose `nextCheckAt` has come: at 75% of a target it sends a warning, at the due time a breach, each once per clock,
  as notification kind `sla_alert` to the assignee, the team's lead and the assignee's manager. A clock met late is
  breached at that save (no notice). The first breach of a ticket runs its policy's actions once: reassign to a
  person and / or set a priority (actor `sla`, audited as a ticket UPDATE). The ticket's status is never changed.
- **Shown** as `sla` on ticket reads (`toTicketSlaDto`; frontend `components/sla/slaUi.tsx`): the Tickets list's SLA
  column (time left on the clock still running, coloured by state; sort `sla`; CSV export column SLA) and tab **SLA
  Breached** (pill `sla_breached`), and an SLA card (policy, both clocks, ticking each minute) on the ticket drawer and
  record page. The hand-typed Due Date field is unchanged and separate.
- **Admin page.** Policies tab (drag to order, on / off switch, editor dialog with the condition builder, times as
  hours + minutes, pausing statuses, breach actions) and **Report** tab (`GET /report`: per policy and per helpdesk
  team, each clock met / breached / open and the share met, for the last 7, 30, 90 or 365 days).

### 8.47 Email to ticket (SVC-02, CRM-439)

A helpdesk team's support mailbox opens tickets and threads replies into them. Code: `modules/email-to-ticket`
(`emailToTicket.engine.ts` the run, `emailToTicket.text.ts` pure parsing, `emailToTicket.store.ts` the database side,
`emailToTicket.ack.ts` the acknowledgement); tables database-design §4.57; API api-plan §2.29 and §2.31.

- **Switching it on.** Admin › Service setup › Helpdesk Teams: a team with a Team Email gets the switches **Email to
  ticket** and **Send an acknowledgement** (on by default). The address must be a real mailbox (a Google Workspace user
  or an Exchange mailbox, not a group alias) on a domain the company's Google Workspace or Microsoft 365 connection
  serves with mail access (Admin › Integrations › Calendar & email; the same service account / app and mail token as
  email logging, §5.5). Only mail received after the switch turned on is read; a new address starts again from then.
- **Reading.** The calendar sync queue's job `helpdesk-mail` (scheduler of the same name) ticks every 2 minutes; inside
  the calendar sync hours each due mailbox is read (≤ 10 per tick, each at most every 2 minutes, at once again when a
  run stopped at its 50-message limit), outside them only the half-hour ticks read (`isHelpdeskMailTick`). With Redis
  down the calendar worker's fallback tick does the same. A run holds a 10-minute lease on its mailbox, stores the
  messages, then saves the cursor, so a crash reads them again and the unique `providerKey` / Message-ID skips them.
- **Each message.** Skipped: what the mailbox sent, drafts, spam, mail before the start, mail from any team address or
  the CRM's own sender, mail already stored, machine mail (Auto-Submitted, Precedence bulk / list / junk, List-*,
  X-Autoreply, multipart/report bounces, mailer-daemon / postmaster). The ticket it answers is found by a `[ticket
  number]` in the subject, else the provider's conversation in this mailbox, else In-Reply-To / References naming a
  stored email. A reply joins that ticket as an email (a **Resolved** ticket goes back to **New**, audited, the SLA
  clock continues, §8.46; other statuses stay). A reply to a **Closed** ticket, or mail answering nothing, opens a
  new ticket: the team's queue (Assigned to empty, §8.45; auto-assignment rules don't run), Source **Email**, Contact /
  Organization / number from the contact holding the address (else the sender's name and the email's domain, or the
  name for personal mail domains), Problem Reported = the email's new text (quoted history cut; a follow-up starts
  "Follow-up to TKT-…, which is closed."), Due Date one working day (8 business hours) later; the SLA policy applies as
  on any create. Required custom fields are not enforced on email tickets. At most 5 new tickets per sender address an
  hour (the rest are skipped and counted).
- **Attachments.** Files only (no inline pictures, Outlook items or programs), ≤ 10 per email, ≤ 10 MB each and 25 MB
  together, virus scanned (§ file uploads; a scanner that is down means the file is not kept), stored encrypted as a
  `RecordFile` of module `tickets` and served by `/api/files/:id` to whoever can see the ticket. A PDF or picture whose
  bytes aren't one is stored as `application/octet-stream` (downloaded, never shown inline). Files not kept are listed
  with the reason.
- **Acknowledgement.** A new email ticket (not a reply) sends template `ticket_acknowledgement` (Admin › Email ›
  Templates; subject `[{{ticketNumber}}] {{subject}}`) to the sender while outgoing mail is on: from the team address
  when the CRM sends through Gmail on the same domain, otherwise from the CRM sender with the team address as Reply-To.
  It is kept on the ticket's emails with its email log status. Customer emails sent from such a ticket (COM-01, §5.2a)
  also carry the ticket number in the subject and the team address as Reply-To.
- **Who hears.** Notification kind `ticket_email`: a new email ticket tells the team's lead and members; a reply tells
  the assignee (the team when nobody has it). A mailbox that stops working (no provider for the domain, missing mail
  scope or permission, no mailbox) shows its error on the team's card and, on the first failure of a streak, sends kind
  `helpdesk_mailbox_issue` to the team's lead and the Service setup admins (once a day per problem). Actor
  `email-to-ticket` in the audit log.
- **Shown** in the ticket record page's Email History (Related tab): received emails, replies and acknowledgements with
  their files (`GET /api/tickets/:id/emails`), above the customer emails sent from the CRM.

### 8.48 Dialogs open beside an open record drawer (CRM-440)

A dialog opened while a record detail drawer (`EntityDetailDrawer`) is open never runs under the drawer:

- **Above the drawer**: the drawer's content is wrapped in `RaisedLayer`, so every dialog, menu, popover and toast
  opened from inside it sits at z-index 1450, above the drawer stack (1310–1400) and its bookmark tab (1410).
- **Beside the drawer on wide screens (`lg`, 1200 px and up)**: while a drawer is docked, `rightPanelStore` sets
  `--crm-right-panel-space` on `<html>` (the drawer's width plus its 12 px inset). The theme's `MuiDialog` `container`
  pads its right side by it, so the dialog centres in the free space left of the drawer, keeping its 32 px margin from
  the page edge and from the drawer, and shrinks to fit. Full-screen dialogs are not padded.
- Below `lg` the drawer leaves too little room, so the dialog stays centred on the screen (over the drawer).
- New dialogs get this for free: use MUI `Dialog`; don't position dialogs by hand.

### 8.49 Per-field validations (Form Builder › field › Validations, CRM-449)

Every field's editor in the Form Builder has a **Validations** card: checks the value must pass, run in order, each
with an on / off switch, its own error message (empty → a sentence written from the label and the check) and a
remove button. Rows are dragged into order (`useDragReorder`, Alt + ↑ / ↓). "Try a value" runs the checks as the
admin types. Checks belong to the field on its own form; a shared field's checks are the same on every form it is
on. When the same field (§8.52 "Same field": same key, type, options, link, default, validations and field rules) is
on other forms, the card offers "Apply to the same field in other forms" (on by default, CRM-546), so they stay the
same field; a field that only shares a name with another form's field gets no such switch (CRM-544). The field list shows "N checks" on fields with checks.

- **Core** (`backend-crm/src/modules/form-configs/checks/fieldChecks.ts`, pure; frontend copy `lib/field-checks`
  written by `npm run sync:field-checks`, kept equal by `contractSync.test.ts`): check types, which field types offer
  which (`checkTypesFor`), defaults, messages, `fieldCheckIssue`, case conversion, input hints and the admin-side
  validation (`fieldCheckProblems`, also run by the API on `POST` / `PATCH /fields`).
- **Types**: text: exact / min / max length, starts with, ends with, contains, doesn't contain, allowed characters
  (digits, letters, letters and digits, no spaces), not one of, letter case (UPPER / lower / Title: converts the
  value, never refuses it), pattern (regex, anchored, at most 200 characters, nested repeats refused, message
  required); numbers: min, max, whole numbers only, max decimals; dates: earliest, latest, not past, not future,
  within N days of today; email: allowed / blocked domains, max length; phone: allowed country codes; PIN: starts
  with, not one of; multi-select: min / max selections; long text: min length, doesn't contain (no maximum, §8.11).
  Select, checkbox, record link, lookup and file fields have none (Field Rules › Limit options covers choices).
- **Stored** as `validationRules.checks` (`[{ id, type, value?, values?, message?, enabled }]`). The keys that came
  before (`min`, `max`, `minLength`, `maxLength`, `pattern`, `patternMessage`) are read as checks and dropped on the
  next save; a Record link's `linkModule` is kept. A built-in field with no saved list runs `DEFAULT_FIELD_CHECKS`:
  Tally Serial No = digits only, exactly 9, starts with 7 (no longer coded in the zod schemas; the column width, 30,
  is the only coded limit). Opportunity product lines use the Contracts Tally Serial No field's checks
  (`TALLY_SERIAL_FIELD`, `tallySerialChecks()` / `useTallySerialChecks()`).
- **Locked formats** stay coded and show as an "Always checked" row (`lockedFormatOf`): GST Number, PAN, IFSC, website,
  and email, phone (India exactly 10 digits), PIN, number, amount, percentage and date fields. Admins add checks on top.
- **Enforced** by `checkModulePayload` (every create / update, imports, web forms, IndiaMART, mass update, Convert
  Lead, merge) and on the form by `validateConfiguredFields` (built-in and custom fields). Empty values pass; a value
  a save leaves unchanged is not checked (the form compares with the values it opened with), so a stricter check never
  blocks editing an older record. A case check converts the value on submit (`applyConfiguredCase`) and on the server
  (custom values, and built-in ones through `clearInto`).
- Uniqueness stays in Admin › Data › Duplicate Rules (§8.17), linked from the card. Conditional and two-field checks
  stay in Field Rules (§8.42).

### 8.50 Bulk actions, Bulk update and undo (CRM-467, CRM-468, CRM-469)

Every module list has a **Bulk action** menu that works on the ticked records. `useListBulkActions`
(`components/common/bulk-update/`), called by `CommonMasterView`, builds it from the list's own items and the form's
**Form Builder › Bulk Actions** setting, so a new list gets it for free:

- **Catalog** (`config/bulkActions.config.ts`, backend `form-configs/bulkActions.setting.ts`): `update` (Bulk update,
  every Mass Update module, not Development Projects), `markActive` / `markInactive` (organizations), `delete` (every
  list). A list item with another id (Documents' Download Selected Files) stays, after the catalog ones.
- **Setting** `ModuleSetting (<form>, 'bulkActions')` = `{ actions: [{ id, shown }], hiddenFields: string[] }`,
  Customization area, saved with the Form Builder draft. Actions the row doesn't name (no row yet, or added later) are
  shown after the named ones in catalog order. The tab reorders by drag and drop (`useDragReorder`, §8.39), switches
  actions on / off, and switches each Bulk update field on / off. An action that is on still needs the role's right:
  Edit (update, mark active / inactive) or Delete; the menu hides what the role lacks.
- **Bulk action right** (Admin › Roles, CRM-490): a role with Bulk action No on the module gets no Bulk action menu at
  all (`useListBulkActions` `canBulk`); the API answers 403 to `POST /<module>/bulk-delete`, `PATCH
  /organizations/bulk-status`, `POST /mass-actions/bulk-update`, `GET /mass-actions/bulk-update/fields` (unless the
  Customization area, for the Form Builder tab) and `POST /mass-actions/:id/undo` of a list run. Yes still needs the
  action's own right, and each record is checked as before. Admin › Data › Mass Update and its undo keep the Data area
  access. Migration `20270315090000_role_bulk_action` gave every saved role Bulk action Yes where it had Edit or Delete
  on the module, so no menu disappeared.
- **Bulk update dialog** (`BulkUpdateDialog`): the form's fields that a bulk update can set, grouped in section cards in
  the form's order with the form's labels: the owner (Assigned To or its form label; SEC-07) and the mass-settable
  fields (`massSettableFieldDefs`, §5.7: no record numbers, unique values or fields with side effects such as Status,
  stages, Customer Response or follow-ups) minus `hiddenFields`. Every field starts unchanged; filled-in ones are set,
  the eraser clears an optional one, Undo leaves it unchanged. Starting it (`POST /api/mass-actions/bulk-update`)
  checks Edit, the setting, every field and value once; then the `crm-mass-action` runner writes each record through
  its module's service as the user (row access Own / Group / All, Field Rules, per-field validations, duplicate rules
  `changedOnly`, approval locks, audit with the run id as request id), only the fields it doesn't hold yet, in one
  save. One bulk update of a user's own runs at a time (admin runs stay one at a time across the app; the two kinds
  don't wait for each other).
- **Results**: the dialog follows the run (progress, Stop) and then lists each record skipped or not changed with the
  reason; a duplicate rule's refusal shows the matched record with a View link through `ExistingRecordMatches` (§8.17).
  The run also shows in Admin › Data › Mass Update's history.
- **Undo this bulk update** (CRM-469, `massAction.undo.ts`): a finished update, transfer or delete run that changed
  at least one record offers Undo (result dialog for its starter, Admin › Data › Mass Update history and the run's
  Audit Log entry for Data admins). Undo is a new run (`action: 'undo'`, `undoOfId` = the original, same `source`, same
  queue and per-record results) that walks the original's audit entries (request id = run id, not already reverted):
  an UPDATE entry goes back through the Audit Log's per-entry undo (`revertEntry`) as the user, so a field changed
  again since then is left as it is and reported ("Changed again since the bulk update"), and row access, validations,
  duplicate rules (`changedOnly`) and approval locks apply; a DELETE entry is restored from the Recycle Bin. A run that
  has a queued / running / finished undo can't be undone again (409 `MASS_ACTION_UNDONE`); a failed or stopped undo can
  be started again and skips what it already put back.

### 8.51 Sub-opportunities (CRM-472, plan CRM-389)

A **sub-opportunity** is an invoice raised against part of an opportunity's line items, e.g. the finished half of a
product. Plan (agreed with the project owner, 2026-12-14): Claude Doc "Sub-opportunities plan". Phase 1 (server,
CRM-472) is `backend-crm/src/modules/sub-opportunities/`; screens are CRM-473 and PDFs / reports / search / Form
Builder / record links CRM-474.

- **The parent stays the whole deal.** Its lines, Grand Total and Sales Stage are never reduced and are what the
  pipeline, scorecards, dashboards and reports count; sub-opportunities live in their own tables
  (`SubOpportunity`, `SubOpportunityLineItem`), so no opportunity query has to filter them out. Closed Won means the
  deal is won, not billed.
- **Fully billed closes the deal (CRM-661).** When Mark as Closed Won leaves nothing of the parent to bill (Billing
  Status Fully billed: every line billed in full on Closed Won parts, by one part or several), the built-in workflow
  rule `subOpportunity.closeParentWhenBilled` (Admin › Workflows › Sub-opportunities; on until an admin turns it off,
  conditions on the sub-opportunity's fields) moves the parent to Closed Won (`subOpportunity.closeParent.ts`). It runs
  after the part's own transaction has committed, as an opportunity save by the user `workflow` (like a workflow's Set
  field), so the approval hold on Closed Won, required fields, line serials, the follow-up cleared, the Quote Stage
  rule and the opportunity's workflows (e.g. contracts on Closed Won) all apply. A parent already Closed Won is left
  alone; a refused save leaves the part Closed Won and the parent where it was, with a `failed` run row giving the
  reason, and Mark as Closed Won returns `parentClosedWon` so the screen says what happened. Only Mark as Closed Won
  runs it: a parent edit that lowers its lines to what is billed doesn't close the deal.
- **The deal is approved before its first invoice (CRM-700).** A deal billed in parts is invoiced long before it is
  Closed Won itself. So Mark as Closed Won first asks, as if the whole parent were being closed as won, whether an approval
  process that holds Closed Won applies to it (the discount policy, §8.44, or any other): `dealHeldFromBilling`
  (`subOpportunity.dealApproval.ts`), while the built-in rule `subOpportunity.askDealApproval` (Admin › Workflows ›
  Sub-opportunities) is on and its conditions on the sub-opportunity hold. The parent is measured, never the part. The
  dialog shows the reasons and sends the parent; the part stays In Process, the
  parent keeps its Sales Stage (its next stage would stop the billing) and is locked while it waits. Someone marks the
  part as Closed Won once the parent is approved. The approval is remembered, so later parts and the parent's own move
  to Closed Won pass, until a figure it covers changes.
- **One way of billing per opportunity.** Billed in full = the parent's own Invoice No / Date (then no
  sub-opportunities); billed in parts = sub-opportunities (then the parent's Invoice No / Date stay empty, the last
  part is one more sub-opportunity). Made only at Sales Stage PO or Advance Received (`BILLABLE_SALES_STAGES`):
  never on a closed deal (Closed Won / Closed Lost, CRM-585); In Process ones made earlier can still be marked Closed
  Won after it closes.
- **Lines** (`subOpportunity.billing.ts`, pure): a copy of parent lines, which can only be left out or billed in
  part, never above what is left (the parent line − its In Process and Closed Won parts). **How a line
  is split (CRM-614)** comes from its product's Product Type (`product_type`, product catalog): the system option
  **Service** is split **by amount** (each part bills rupees of the line's Gross Amount), every other type (Software,
  Product…) **by quantity**. An amount part is stored as Quantity 1 × Rate = the amount billed, so the shared line
  math, views, reports and exports read it unchanged; `SubOpportunityLineItem.billBy` (`quantity` / `amount`) records
  the split, and a line keeps the split its live parts were made with even if its product's type changes later
  (`lineBilling`). Product, Rate, Discount and GST are the parent line's; an amount discount is shared in proportion
  (quantity, or amount), the part billing the rest of the line taking what is left of it. Product Category follows the
  lines (CRM-177). A parent line with several Tally serials shares them out: each part picks from those no other
  part carries; a single serial goes on every part.
- **Totals:** the shared line math (`lineItemTotals`); the parent's Lump Sum Discount shared by Total Taxable Amount;
  Round Off and GST split the parent's. The part that bills the last of the parent takes what is left of the Lump Sum
  Discount, and its Round Off the paisa rounding left (≤ ₹1), so the parts add up to the parent's Grand Total exactly;
  no part may go over what is left (`409 OVER_BILLED`).
- **Status (CRM-619):** In Process (lines, Invoice No, Invoice Date editable; the parent's details shown live) →
  Closed Won (one click, with no popup: Invoice No and Date are the invoicing API's to fill in, not built yet, so they
  may be empty, CRM-707; what was typed while In Process is kept; lines and totals worked out once more, the parent's details frozen in
  `frozenDetailsJson`; `closedWonAt` / `closedWonBy`). There is **no Cancel** (CRM-624, the
  Cancelled status and its Cancellation Reason / Cancelled On / By went; migration
  `20270406090000_remove_sub_opportunity_cancel` soft-deleted the rows that were Cancelled, each with a DELETE audit
  entry holding its cancellation details). An opportunity with any sub-opportunity can't be deleted or Closed Lost.
- **Delete and restore (CRM-693, reversing CRM-618's "no delete"):** in either status, one at a time (list, drawer, record
  page) or with Bulk action › Delete Selected (all or none). A soft delete: the lines, amount and serials it billed can be
  billed again on the opportunity, its other In Process parts are worked out again, and the opportunity's Sales Stage is
  left alone. Admin › Data › Recycle bin and the Audit Log restore it, unless that would bill twice: refused with the reason
  when the opportunity is deleted, Closed Lost or billed in full by its own invoice, when what it billed has been billed
  since, or when the opportunity's prices changed (its total would no longer be the one it had).
- **Import (CRM-693):** `imports/builders/subOpportunities.ts`, one row = one In Process sub-opportunity: Opportunity
  (number), Product with Quantity (or Amount for a service), Invoice No, Invoice Date; no Product bills everything left.
  Rows only add (no update mode) and there is no "Undo this import": they are deleted in the list instead.
- **Locked parent** (CRM-694): from its first sub-opportunity on, an opportunity is edited only by roles with **Edit after
  sub-opportunity** (Admin › Roles; migration `20270424090000_edit_after_sub_opportunity` starts it as Yes for admin and
  manager roles). `opportunityService.update` refuses anyone else with `403 PARENT_LOCKED` (`assertParentEditable`), so
  the form, follow-ups, bulk update (skipped with the reason), record transfer and import updates (refused in the preview)
  are all held; a new quotation leaves the Sales Stage alone, and dashboards offer no follow-up on it. Records carry
  `hasSubOpportunities`; `usePermissions().parentLocked` hides Edit in the list, drawer and record page, and
  `ParentLockedNotice` says why (also on the edit form, whose Save is off). Only editing is locked: email, PDF, quotes,
  linked activities and more sub-opportunities follow the role as before. What the CRM does by itself (workflow rules,
  approvals, closing the fully billed parent, renamed organizations, a follow-up moved in a synced calendar) still
  writes to it.
  Numbers are never reused. Migration `20270405090000_sub_opportunity_status_bill_by` renamed the stored statuses (Draft → In
  Process, Invoiced → Closed Won), the `invoicedAt` / `invoicedBy` columns and the saved reports' keys and values.
- **Not the parent's (CRM-617):** a sub-opportunity has none of the deal's Commission (and payee bank details) or
  Documentation fields (`SUB_OPPORTUNITY_PARENT_ONLY_FIELDS`, drawer-layouts document): its details, record page,
  drawer and drawer layout leave them out, also from details frozen before.
- **Numbers** (CRM-592): Admin › Document Series lists Sub-opportunities like any module. Without a series a part is
  numbered `<parent>-S<n>` (`OPP-0042-S1`, `generateSubOpportunityCode`) and that number shows while opportunity
  numbers do (`shownModulesOf`); with one it takes the series' next number (`NIPL/SO/26-27/0001`, counter `SOPP@<FY>`)
  and shows. Existing parts keep their numbers. PDFs, file names (`{number}`), duplicate notes, audit entries and the
  global search's Sub-opportunity No. field follow the `subOpportunity` series, not the opportunity's.
- **Guards on the parent** (`subOpportunity.core.ts`, called by `opportunityService.update` / `remove` /
  `bulkRemove`, so the form, mass update, bulk update and workflows all meet them): while it has an In Process or
  Closed Won part, no Closed Lost, no own Invoice No / Date, billed lines keep product, Rate, Discount, GST, the serials
  parts carry and at least the billed quantity (an amount line: a Gross Amount at least the amount billed), no delete;
  once a part is Closed Won, Lump Sum Discount and Round Off are locked. A parent save re-works its In Process parts'
  totals. Every sub-opportunity write locks the parent row
  (`lockRecords('opportunity')`), so two parts can't bill the same quantity at once.
- **Line ids are stable:** an opportunity save updates the lines it still sends (by id), creates new ones and deletes
  the rest (`writeLineItems`), so `parentLineItemId` stays valid. The forms already send each saved line's id.
- **Access** follows the parent: Opportunities permissions (no Roles row of its own), the parent's row-level access,
  the parent's owner. Audit entity `SubOpportunity` (module `opportunities`), its trail readable by those who can see
  the parent.
- **Screens (CRM-473, `frontend-crm/src/components/sub-opportunities/`):** **Create Sub-opportunity** on the parent's
  record page and drawer footer (PO / Advance Received / Closed Won, Opportunities Create; disabled with the reason
  when billed in full or nothing is left) opens `/opportunities/:id/sub-opportunity`; an In Process one is edited at
  `/sub-opportunities/:id/edit` and viewed at `/sub-opportunities/:id`. The BASIC tab is the parent's own form
  (Form Builder layout, custom fields) in view mode with the sub-opportunity's own Product Category and
  Actual (Before Tax), without the Commission and Documentation sections (`OpportunityBasicSection asSubOpportunity`).
  In place of the parent's Billing Details card the BASIC tab shows the sub-opportunity's own **Billing Details**
  section (CRM-656, reversing CRM-646's move to Line Items; named Invoice until CRM-658, then Invoice Details until
  CRM-662): Invoice No and Invoice Date (the fields keep those labels),
  edited there on the create / edit form and shown there on the record page (labels always shown with a dash until
  filled in, plus the Closed Won stamp, CRM-623). `SubOpportunityParentDetails invoice` renders it in the caller's
  own form and mode, outside the opportunity's Form Builder settings (`WithoutFormConfig`), so it is a separate card
  from the parent's same-named Billing Details: an admin renaming or deleting the parent's section in the Form Builder
  doesn't touch it. Status is the header chip, and there is no Tally Serial
  Number card (the lines show their serials);
  the Line Items tab ticks parent lines, lowers quantities or, for a service, the amount (up to what is left), picks
  serials and edits Description / Note, laid out as the opportunity's lines (CRM-613: Description two units tall on the
  left, Tally Serial No over Note on the right, help in the label's ⓘ tooltip; the Tally Serial No shows on the same
  rule as on the opportunity's lines, CRM-625: a product with Show Tally Serial No = Yes or a line holding a serial, and
  it always comes from the opportunity's line, locked and empty while that has none), with amounts and the Summary Breakdown from
  `POST /opportunities/:id/sub-opportunities/preview` (the server's own math, so the editor shows what the save
  stores; nothing is saved or locked). The record page has
  Delete, Mark as Closed Won (one click, CRM-707) and View Opportunity; no Changes tab (CRM-620), no print.
  The parent's Line Items tab (view) shows a **Billing** card (Billing Status, deal value / Closed Won / In Process /
  left, per line ordered / Closed Won / In Process / left, in rupees for a line split by amount, its
  sub-opportunities with their Invoice No and Date). The list is `/sub-opportunities`, under Opportunities in the menu, built on the
  shared list engine (`CommonMasterView` + `DataTable`, CRM-560) so it looks like every other list: Status cards
  (All / In Process / Closed Won, counts from the list API), search, sort, column manager, selection, row
  View / Edit (In Process) / Delete, Import, Bulk action, side drawer, its own Sub-opportunities permissions (CRM-639: the menu item shows with
  their View, in the Opportunities item's place when the role has no Opportunities list; View Opportunity shows only to
  roles that may open opportunities; the parent's Billing card lists its sub-opportunities only to roles that may open
  them) and the Opportunities table tint; columns in `subOpportunityColumns.tsx`. Query keys: `subOpportunities`, `opportunities.billing(id)`; a sub-opportunity write refreshes the
  parents' Billing cards, a parent write the sub-opportunities.
- **Connections (CRM-474):**
  - *No printing (CRM-618).* A sub-opportunity has no PDF, print route or file name; Opportunity templates that used
    the old "Sub-opportunity No." field drop it (`RETIRED_FIELD_PATHS`).
  - *Global search.* The Opportunities searcher also matches the opportunity's own Invoice No, its sub-opportunities'
    numbers (`OPP-0042-S1`) and Invoice Nos; the result is the parent opportunity, with a match chip naming the
    sub-opportunity.
  - *Parent form (CRM-616).* While an opportunity is billed in parts (an In Process or Closed Won sub-opportunity),
    its Billing Details show the parts' own Invoice No and Invoice Date grouped by sub-opportunity (CRM-628): one small
    block per part (oldest first, side by side, wrapping to one column on phones), its number once as the heading (a
    link to it; a new tab from the edit form), then its Invoice No and Invoice Date under their (admin) labels, "Not set
    yet" where empty. Read only in the record view and the edit form, where the hint "Billed in parts: each
    sub-opportunity has its own invoice" sits above the blocks (the server refuses the deal's own).
  - *Submodule (CRM-621).* Form Builder › Opportunities › Submodules offers **Sub-opportunities** (built-in, shown;
    only on the Opportunity form). It lists the opportunity's sub-opportunities, any status, through
    `GET /api/related/opportunity/:id/sub_opportunities` (the list engine of `subOpportunity.listQuery.ts`), with the
    Sub-opportunities list's columns; a row opens the sub-opportunity drawer.
  - *Record links.* `sub-opportunities` is a Record Link target module (custom "Record link" fields can point to a
    sub-opportunity; picker matches its number, Invoice No or the parent's name / organization, Sub-opportunities access
    at the parent's owner). Audit Log entries of a sub-opportunity are filed under Opportunities and link to its own page.
  - *CSV export.* The Sub-opportunities list exports the selected rows, else the rows of the current card and search
    (client side through `MasterHeaderActions`, from the list API, up to 10,000 rows).
  - *Recycle Bin (CRM-693).* Deleted ones are listed under their own Sub-opportunities tab; see *Delete and restore*.
  - *Invoice No:* not checked for duplicates (the CRM-477 rule was removed in CRM-664: invoices are pushed in by API).
  - *Reports (CRM-476):* Sub-opportunities is a report module (§8.32), listed after Opportunities. It has no Form
    Builder form, so its fields are a fixed list (`form-configs/virtualForms.ts`: Status, Invoice No / Date, Closed Won
    On and By, and the totals Gross Amount … Grand Total) that every report piece reads
    through `formFieldsOf` / `formTabsOf` (export columns, filter fields, groupings, totals, sort). The form-configs
    payload carries them as `virtualFieldsByModule` for the builder's condition fields. Rows come from the list engine
    over a derived table (`subOpportunity.listQuery.ts`: the sub-opportunity joined to its parent; deleted when either
    is; access is the parent's owner or creator under Opportunities). The column link `opportunityId` leads to the
    parent opportunity, and back from an opportunity to its "Sub-opportunities" (related fields and child totals:
    how many parts, the sum of their Grand Totals). Rights: View / Export on Opportunities. A sub-opportunity's
    lines are not a report module.
  - *Drawer (CRM-478, CRM-622):* rows of the Sub-opportunities list, of the parent's Billing card and of its
    Sub-opportunities submodule open a side drawer (`SubOpportunityDetailDrawer`; the number link opens it too, Ctrl /
    middle click opens the record page). The list clears its drawer row on close like every other list (its docked
    drawer doesn't slide out on `open={false}`, CRM-626). It is drawn from its own **Sub-opportunities drawer layout** (Form Builder ›
    Opportunities › Drawer Layout, "Drawer of" Sub-opportunities; drawer-layout module `sub-opportunities`): its
    fields are the Opportunity form's (`drawerFormModule`) less the parent-only ones (`drawerExcludedFormFields`), plus
    its own Sub-opportunity No, Status, Grand Total and the parent's number; it may show line items
    and totals. The built-in layout heads it with the organization, its number, Status, Grand Total and Invoice No;
    its BILLING DETAILS section (id `s-invoice`; number, Status, Invoice No, Invoice Date) is the last on the Basic
    tab, where the opportunity drawer has Billing & Commission, as on the record page (CRM-656, reversing CRM-648; a
    layout an admin saved before keeps its own arrangement). It was INVOICE until CRM-658 and INVOICE DETAILS until
    CRM-662; each rename's migration renames it in saved layouts that still carry the built-in title / piece name.
    The footer has Mark as Closed Won and View Opportunity; Edit while In Process; no Changes tab (CRM-620),
    no print.
    The builder's "Preview with" lists the 25 newest sub-opportunities and loads the picked one in full (the parent's
    details and its lines, mapped by `subOpportunityLayoutRecord`, the drawer's own mapping); before CRM-634 it only
    offered the made-up sample.
  - *On the opportunity's drawer (CRM-633):* the Opportunities drawer layout can show the opportunity's Billing
    summary: values "Set by the system" `subOpportunityNos` (Sub-opportunity Nos, the numbers as chips),
    `billingStatus` (Billing Status; an auto badge takes the Billing card's colours), `closedWonAmount`,
    `inProcessAmount`, `leftToBill` (`OPPORTUNITY_BILLING_FIELDS`), and the **Sub-opportunities** block
    (`subOpportunities`, opportunities only, `SUB_OPPORTUNITY_PARENT_MODULES`): one card per sub-opportunity, newest
    first as on the Billing card, with its number (opens its page in a new tab), Status, Grand Total, Invoice No and
    Invoice Date ("Not set yet"). The drawer adds them from `GET /opportunities/:id/billing` (`useWithBillingValues`),
    only while its layout uses any (`layoutUsesBilling`); the builder previews them on the sample and on real
    opportunities. The built-in layout ends the Line Items tab with a SUB-OPPORTUNITIES section that hides while there
    are none.

### 8.51a Documents: add, change, delete and import (CRM-693)

Activities › Documents was a read-only list of what opportunities hold. It now writes too, with rights of its own in
Admin › Roles, and a write there **is** the opportunity's Documentation section:

- **One way to save.** `modules/documents/document.write.ts` locks the opportunity, checks the role's Documents right at the
  opportunity's owner, the locked parent (`assertParentEditable`, CRM-694) and a pending approval, then checks Add Document,
  Document No, Document Date and Upload Doc by the opportunity form's own schema, field configuration and Field Rules and
  stores them through the same `document.sync.ts`. The audit trail is an UPDATE of the **opportunity**, so a change or
  delete is undone from the Audit Log there.
- **New / Edit** is a dialog on the Documents list, drawer and page (`DocumentFormDialog`): Opportunity (a record picker,
  fixed on an edit), then the form's Documentation fields with their labels from the Form Builder. An opportunity holds one
  document: picking one that has it shows the shared duplicate note with a View link, and the save answers
  `409 DUPLICATE_RECORD` with that document.
- **Delete** (one, or Bulk action › Delete Selected) turns Add Document to No. The row goes for good: it isn't in the Recycle
  Bin. A Field Rule that keeps Add Document at Yes (built in: Sales Stage PO) refuses it with its own message; a bulk
  delete keeps such rows ticked and says why.
- **Import** (`imports/builders/documents.ts`): Opportunity (number), Document No, Document Date, for opportunities without a
  document. A spreadsheet carries no file, so Upload Doc is left empty and added with Edit. No update mode, no undo.
- **Screens.** `useDocumentActions` holds who may do what (`documentOwner`: the opportunity's Assigned To and creator) and the
  dialog for all three screens; `CommonMasterView` takes `rowOwner` / `canEditRow` for it.

### 8.52 Shared fields (Form Builder field editor, CRM-471, CRM-531)

A **shared field** is defined once and placed on any number of forms, like a shared dropdown. There is no separate
Shared Fields tab (removed in CRM-531): sharing is managed only in the field editor (Add Field / Edit on a form's Form
Fields tab), and a shared field's row shows "Shared with" chips for its other forms. A field that isn't shared but
is the **same field** on other forms (below) shows "Also on" chips; a field that only has the same key or name on
another form is not the same field and its row and editor say nothing about other forms (CRM-543, CRM-546).

- **Same field (CRM-546)**: two fields on two forms are the same field only when they have the same key AND are the
  same kind (both built-in or both custom) AND the same type of input AND take their options from the same dropdown
  list AND link to the same module AND have the same default value AND the same switched-on validations (type, value,
  message; order ignored) AND the same enabled Field Rules acting on them (each rule's conditions plus its show / hide
  / require / fill in / limit options / check actions on the field; rules where the field is only a condition act on
  other fields and don't count). Label, placeholder, hint, tab, section, width, Required, visibility and Convert Lead
  settings may differ: they are presentation or each form's own. Description is never the same field on two forms
  (CRM-558, owner's call: each form's Description describes its own record), so it shows no "Also on". Duplicate Rules are module rules (Admin › Duplicate
  Rules), not part of a field. Core: `sameField.ts` (`fieldDifferences`, `isSameField`, `sameFieldElsewhere`);
  `fieldPlaces.ts` turns them into row chips and the Edit list (Convert Lead included when it shows the field).

- **Add Field › Shared field** switch creates a new shared field (define it, then "Also add it to" other forms). An
  existing shared field goes on more forms from its Edit › Add to More Forms (CRM-534: no "use an existing one" in
  Add Field).
- **Edit** a shared field's copy: lists every form it is on (tab › section, Required, hidden) with **Remove** for the
  other forms, **Add to More Forms** (placed on Apply, with this form's Required), and **Delete Shared Field**
  (confirm lists its forms).
- **Edit of a field that isn't shared** (CRM-533, CRM-543, CRM-546): when the same field is on other forms, an
  "Also on N other forms · not linked yet" box lists them (tab › section, other label, hidden) with **Make Shared**.
  Otherwise only a quiet line with **Share with Other Forms**: for a built-in field it opens the Make Shared dialog;
  for a custom field on one form it opens a form picker, and on Apply the field is made shared (`makeShared`) and
  placed on them. A built-in field that can't be shared shows nothing.

- **Storage**: `SharedField` (label, key, type, placeholder, hint, default, dropdown, checks) plus one
  `FormFieldDefinition` row per form with `sharedFieldId`. The API copies the shared settings into every row on each
  save (`syncSharedField` in `formConfig.service.ts`), so forms, drawers, lists, import / export, PDF merge fields,
  reports, Field Rules and Bulk update read ordinary field rows and need no change. Values live under the same key in
  each record's custom data.
- **What is shared / per form**: label, key, type, options, placeholder, hint, default value and validations are the
  shared field's (one field, one name and key everywhere). Tab, section, order (drag and drop), width, Required,
  form / drawer visibility, Convert Lead settings and Field Rules are each form's own.
- **Editing** a copy's shared settings on any form changes them on every form (the field editor says so). A rename moves stored values on every form it is on.
- **Keys**: a shared field's key may not be any other custom field's on any form, and a new or renamed field of one
  form can't take a shared field's key (it is added with the shared field's Edit › Add to More Forms instead).
- **Removing / deleting**: removing a copy takes it off that form only; the shared field stays on its
  other forms. Removing its last form deletes the shared field (CRM-534), so none is left on no form. Deleting the shared field (field editor, with the list of
  its forms) deletes every copy; records keep their
  values. Its dropdown stays while the shared field exists and can't be deleted on its own.
- **Built-in fields** (CRM-535): Make Shared links a built-in field with the built-in copies of the forms ticked (at
  least two forms in all). They share label, placeholder, hint and default value; each keeps its column, type, dropdown list
  and checks (set on each form). Delete Shared Field and Remove of a built-in copy
  are hidden (Unshare instead), and deleting a copy leaves the link, which ends with one form left.
  CRM-539: when a custom field can be its kind of input (`CUSTOM_FIELD_TYPES`), it can go on forms without it (Make
  Shared's "Also add it to other forms", Edit › Add to More Forms): there it is a custom field under the built-in key
  (values in the record's custom data), with the source's dropdown list (`SharedField.dropdownCategoryId`); renaming
  that copy keeps the key. Such copies can be removed like any shared copy.
  `SharedField.isBuiltIn`; its key doesn't block a custom field's name on forms without that built-in field.
- **Unshare** (CRM-536, Edit of any shared field's copy): this form keeps it as its own field; for the other forms the
  admin picks **Keep it** (a separate field on each, settings as they are now) or **Remove it** (taken off those forms;
  not offered when locked there). Records keep their values. Draft op `unshareField`.
- **Unshare from one form** (CRM-549): in a shared field's Edit, every form's row has **Unshare** (beside Remove):
  that form keeps the field as its own, with the settings it has now, and the other forms stay shared; when fewer
  than two forms would be left, the shared field ends (every form keeps its copy). Draft op `detachSharedField`,
  `POST /shared-fields/:id/detach`. Unsharing this window's own form closes the editor. A form unshared this way still
  has a field under the shared key: its Edit shows "Not shared on this form" with **Link to Shared Field**, which
  stages `makeShared` with the shared field's id; the API's make-shared joins the existing shared field under the key
  (the copy takes its settings) instead of refusing. Its row shows "Also on" for the shared forms while it is the
  same field.
- **Make Shared**: the dialog lists the forms that have the same field (its row's "Also on" forms, all ticked when it
  opens, CRM-548; this form fixed, the others can be unticked. CRM-545's "only this form ticked" predates the strict
  same-field match) and, below,
  every other form, each with a tab / section to add it on (CRM-539; forms with another field under the key can't be
  picked). Titled "Share '<label>' with Other Forms", it says the field is the same field on its "Also on" forms but
  not linked yet, each form keeping its own copy (CRM-556; earlier "isn't shared yet, nothing to unshare here" read as
  wrong next to the "Also on" chips),
  nothing is shared until Make Shared and Save Changes, and Cancel leaves it unshared; until at least one more form
  is ticked or picked, the reason shows beside the disabled button (CRM-542). Unshare lives in the Edit of a shared field. The admin picks whose settings win; the rows join, dropdowns they no longer use are released as
  for a deleted field. Only the same field can join (CRM-546): same-key fields that differ stay separate, listed in
  the dialog with what differs ("different options", "different field rules"…); the draft op always sends the
  joining field ids, because the API's own check (`makeFieldShared`) refuses only another kind of input or link.
- **Draft**: `createSharedField`, `makeShared` and `deleteSharedField` ops, and `createField` with `sharedFieldId`, are
  staged with the rest of the Form Builder and saved with Save Changes (`configDraft.ts`).


### 8.53 Date + time fields move on to the time (CRM-487)

Every date-and-time pair (`RhfDateTimeField`, both the separate date + time and the `combined` value, and the activity
`RhfScheduleField` in timed mode) opens its `TimePicker` columns, hours focused, as soon as a day is picked from the
date field's calendar (mouse, touch, or the phone's date dialog). The shared `useDateThenTime()` hook
(`components/forms/TimePicker.tsx`) wires it: `timeRef` → the TimePicker's `pickerRef`, `onDateKeyDown` → the date
input, `datePicked(day)` from its change.

- A date **typed** with the keyboard (a change within 500 ms of a key press in the date field) stays in the date field,
  so its segments can still be typed; Tab moves on as before.
- In the columns, clicking an hour moves on to the minutes; clicking a minute completes the time and closes them.
- Date-only fields are unchanged. A new date + time input must reuse these two components (or the hook) rather than a
  native `datetime-local`.

### 8.54 Record pickers: recently viewed, then the top N of a search (CRM-496)

A form's record picker (Select Organization, Contact, Opportunity, Referral and the Product Catalog: every
`GenericLookupModal` in server mode) never lists the whole module.

- **Opened with nothing typed** (filters at their default or locked values): the user's recently viewed records of
  that module, most recent first, at most **Records shown**, that the picker's locked filters and fixed pill keep
  (`POST /<module>/lookup/recent`), under a "Recently viewed" heading. With **Show recently viewed records** off, or
  none to show, it shows the "Type to search" hint.
- **Opened with a field already filled** (CRM-538): a value already typed in the field (Organization Name), a filter
  the form carries over (a contract's organization in the Opportunity picker; the form's organization
  locked in the Contact picker of a contract, quotation, opportunity, ticket or development project) opens straight
  on the **top N** of that search (as after Search, with
  the "Showing the top N of M" note), not on recently viewed. `useServerLookupModal` treats any filter away from its
  default as a search; a scope that hides in a locked value or the spec passes `autoSearch`. Fixed scopes that are not
  a form value (Left Job = No, Partner Company's Customer Type = Partner, a contract opportunity's Sales Stage = Closed
  Won) don't count: those pickers still open on recently viewed.
- **Organization > Contact Person > Opportunity chain on the contract form** (CRM-563): once a Contact Person is linked
  (picked or resolved, so `contactId` is set), the Opportunity picker's Contact Person filter is locked to that name
  (exact, list filter `opportunityContact`), it opens on that contact's top N Closed Won opportunities (`autoSearch`),
  and the field's typed suggestions narrow the same way (`GET /lookups/opportunities?contactName`). Picking another
  contact clears an opportunity of a different contact; changing the organization still clears both. The contract form
  is the only form with an Opportunity picker today.
- **Product Catalog of a record's Product Category** (CRM-552): lists every Active product of the categories, with no
  recently viewed and no top N (`showAll`, mode `all`); Search narrows the full list.
- A select filter with an empty-valued option ("All") shows that option's label when picked (`displayEmpty`), not a
  blank box (CRM-552).
- The Organization picker's **Customer Type** filter is a single select (a record has one Customer Type, CRM-575):
  "All" first, then the admin's active `org_customer_type` options by label (`OrganizationLookupModal` fills them in).
  The Partner Company picker shows it locked to Partner. List Advanced filters keep "is any of" like every dropdown.
- **Every picker filter is a single select** (CRM-581): Nature of Business / Nature of Partner, Type of Entity and
  Assigned to (Organization), Left Job and Assigned to (Contact), Sales Stage and Assigned to (Opportunity) take one
  value, "All" first (`withAllOption` in `lookupConfigs.tsx`), so the menu closes as soon as an option is picked, like
  every single-select dropdown in the app. Only multi-selects (`multiple`, `disableCloseOnSelect`) stay open to pick
  more.
- **The dialog's height fits its rows** (CRM-582): the same width for every picker, the height growing with the rows
  shown (at most the top N) up to `min(680px, screen − 64px)`, where the results scroll inside. The results area keeps
  a floor (`min(180px, 25vh)`) so the loading, empty and "Type to search" states don't jump.
- **Search** (the button, or Enter in any filter box) asks for the top N matches (`POST /<module>/lookup`, `limit` =
  Records shown): label is the text, then label starts with it (`searchRankSql` / `labelRankSql`), then records the
  user viewed lately, then the list's order. When more match, "Showing the top N of M matches. Refine your search…".
  Typing and select changes do nothing until Search; Clear goes back to the opening view. Column sorts reorder the
  rows shown. Up / Down move between rows (Down from a text box reaches the first one); Enter picks.
- **Settings**: company setting `customization.recordPickers` `{ showRecent (default on), resultLimit (1–50, default
  5) }`, Admin › Customization › Record Pickers (`/admin/record-pickers`); every user reads it through
  `GET /api/record-pickers/settings`. One setting for every picker.
- **Recent views** (table `RecentView`, `services/recentViews.service.ts`): one row per user per record, written by
  `GET /<module>/:id` (record page and drawer) of organizations, contacts, opportunities, products and referrals (and,
  for the dashboard's "Recently opened" widget only, of leads, quotations, tickets and contracts, CRM-598) and
  by a pick (`POST /<module>/lookup/picked`, only for a record the user may open); the newest 50 per user per module
  are kept. Reads keep only live records the user may still open (`view`, `openLevel`), so deleted, merged or hidden
  records never show; purged and merged-away records and a deleted user's rows are removed. The Organizations list's
  Recently Viewed pill reads the same table (it was a Redis sorted set of 20, not recorded without Redis).
- Unchanged: type-ahead suggestions under a field, Convert Lead's matches, duplicate checks and the client-mode
  pickers (users, Nature of Call).

### 8.55 Security Groups members show who is Admin, Manager or Team (CRM-500, CRM-529, CRM-577)

Admin › Security Groups tells at a glance who is an admin, a manager or a regular team member, in words (never colour
alone), in two places: the **Members** picker and the member pills on each **group card** (CRM-577: who manages the
group shows without opening Edit). **Only Security Groups** shows role tags: the owner asked for them nowhere else
(CRM-529, restated with CRM-577), so every other user picker (form user fields, attendees, Calendars, Bulk update,
Reports to, helpdesk teams, approvals, workflows, auto-assignment, SLA, web forms, IndiaMART) and the Helpdesk Teams
cards stay plain, with no tags, no Admins / Managers / Team grouping and no role second line. Don't add them to a new
picker or list.

- **Group cards** (`SecurityGroupsView`): each member pill reads the name, then its `UserRoleTag` (nothing for Team).
  Members are ordered Admins, Managers, then Team (`sortByUserTier`) before the first six are shown, so the admins and
  managers are never hidden behind "+N more". The view calls `useMasterData()` so the tags appear once the user
  directory loads.

- **Rule** (`backend-crm/src/modules/roles/roleTier.ts`, `userRoleTier`): **Admin** = a role with full admin panel
  access (Super Admin included; a role holding only some admin areas is not called Admin). **Manager** = anyone else
  whose role name contains the word "Manager", or who has people reporting to them (Admin › Users › Reports to).
  **Team** = everyone else. A label only: access is still decided by the role. Sent as `roleTier` on each user of
  `GET /api/lookups/users`, worked out per request from the roles snapshot (`roleRegistry`), so a role or Reports to
  change shows within its refresh.
- **Pieces** (`frontend-crm/src/components/common/UserRoleTag.tsx`): `UserRoleTag` (a small "Admin" / "Manager" pill,
  nothing for Team), `UserChipLabel` (selected chips read "Anshul Gupta  Manager"), `sortByUserTier` + `userTierGroup`
  (options grouped under Admins, Managers, Team: MUI groups neighbouring options, so sort first) and
  `SelectableUserOption`. The picker looks the tier up by username in the user directory.
- **Picked people stay in the list** (CRM-503): the Members picker keeps the people already chosen in its option list,
  under their heading, with a check mark at the end of the row (`SelectableUserOption`). A click on a checked row takes
  the person out.
- **Admins left out unless members** (CRM-504): the picker offers Admins only while they are in the group (saved
  members or picked now, shown checked); an admin who isn't a member isn't listed. Managers and Team are listed as
  before.

### 8.56 Dropping files on file fields (CRM-551)

- **One drop handler**: `useFileDrop(onFiles, disabled)` (`forms/rhf/useFileDrop.ts`) is spread on the whole input
  area of `RhfFileUpload` (Upload Doc and other single-file fields) and `RhfFileList` (several files). It reacts only
  to drags that carry files, counts enter / leave so the highlight doesn't flicker over children, and always cancels
  the browser's own drop over the field (also while disabled, uploading or full, when the drop does nothing).
- **Drop on an attached file replaces it** in `RhfFileUpload`, like its Replace button; `RhfFileList` adds dropped
  files whether they land on the Add box or on the files already listed.
- **App-wide guard**: `PreventFileDropNavigation` (root layout, beside `TabSelectsDropdownOption`) refuses a file
  dropped anywhere no drop zone handled it, so the browser never opens or downloads it and the form being filled is
  kept. Native `<input type="file">` keep their own drop. New drop zones use `useFileDrop` (or cancel `dragover` /
  `drop` themselves, like the import `FileUploadDropzone`).

### 8.57 What a picker fills goes away with the pick (CRM-568)

Owner's rule (`.claude/rules/picker-autofill.md`): a value that picking something filled into another field is taken
back when that pick is cleared (its ×, backspace, typing over it, the form emptying it), or replaced when another record
is picked, wherever the field still holds what the pick filled. A value the user typed or edited stays.

- **One tracker** (`frontend-crm/src/utils/pickerAutofill.ts`, `PickerAutofill`, framework-free): per picker field it
  remembers the picker's text at the pick and each value filled (with what to go back to). `fieldChanged(field)` takes a
  pick back once its picker no longer says that text (case and outer spaces ignored, as typed names resolve);
  `formReset()` (a record loaded) drops picks without taking anything back. Two picks that filled the same value share
  it (it stays until both are gone); a later pick that overwrites a field takes it over. Cascades follow on their own:
  clearing a contact takes back the organization it filled, whose own pick then takes back the address.
- **React Hook Form**: `usePickerAutofill(methods?, { linkedIds, loadedFills })` (`components/forms/rhf`) keeps one
  tracker per form (keyed by its `control`, shared by every section) and feeds it from `watch`. `pick(source, values,
  { onlyIfEmpty, restore })` fills; the returned `PickerFill` (`current`, `fill`) adds values fetched later and drops
  them once the pick is gone. `linkedIds` (name → id) empties an id when its name is changed by the user or emptied,
  and never fills an id without its name. `loadedFills` (picker → fields) makes a saved record's values count as its
  picker's; `adopt(source, values)` does the same for values that depend on the record (the contract's opportunity).
  Taken-back values are set dirty and re-validated only to clear an error they showed.
- **Where it runs**: Contract (Contact Person → organization; Opportunity → contact, organization, Tally Serial No,
  Invoice No / Date), Ticket (Organization → Account Address, Contact Person → number,
  email, organization, address; Nature of Call → Ticket Priority with `restore`), Development Project (Contact →
  number, email, organization), Activity (Related To → organization, contact; Contact → organization, all
  `onlyIfEmpty`), Quotation (Organization → billing / shipping address; Contact → number, email, organization),
  Opportunity (Contact → number, email), Contact (Organization link), Referred By (lead, opportunity, Convert Lead:
  the referral link), line items (Product → Description, Rate, GST via `withoutProductFills`; typing over the product
  name takes them back too) and every City field (`CityAutocompleteField` → State: `onStateFilled(state, change)`;
  a city or state changed from outside, such as Copy Billing Address, leaves the state as it is).
- **Not pickers**: Field Rules' Set value, Convert Lead (unlinking restores the lead's own values), the quotation
  Terms templates (clearing takes back only unchanged text), duplicate checks and PIN code lookups.
- **Guard**: `backend-crm/src/validators/pickerAutofill.test.ts` runs the tracker on a fake form and fails when a
  component under `frontend-crm/src/components` handles `onSelectRecord` / `onPicked` without `usePickerAutofill`.

### 8.58 Document file names (CRM-572)

Admin › Document Series has two tabs (shared `PillTabs`, `?tab=file-names`): **Numbering** (the series, as before) and
**File names**: the name each kind of record file is saved under. Each tab saves on its own and shows the unsaved dot.

- **Setting**: company setting `documents.fileNames` (`document-series/documentFileNames.setting.ts`, Company area,
  versioned saves, audited as Configuration). Per document (Quotation, Opportunity, Sub-opportunity, Lead,
  Organization, Contact, Ticket, Contract, Development Project): a `pattern` of fixed text and `{field}`s and a
  `style` for names (`slug` acme-traders-pvt-ltd, or `asTyped`). Defaults are the names files had before
  (`{number}_{customer}`, slug), so nothing changes until an admin edits them; a stored value that no longer passes
  reads as the default.
- **One core** (`document-series/file-names/fileNames.ts`, pure, copied to `frontend-crm/src/lib/file-names` by
  `npm run sync:file-names`, checked by `contractSync.test.ts`): the documents and their fields, pattern checks and
  `buildFileName`. A field with no value is left out with the separators that joined it (`_`, `-`, spaces, dots);
  codes and dates keep letters, digits, `-` and `_` (`NIPL/Q/26-27/8` → `NIPL-Q-26-27-8`); names are capped at 60
  characters, the whole name at 150; characters Windows / macOS refuse are replaced, leading dots and reserved device
  names (`CON`) can't happen, and an empty result falls back to the document's word (`quotation`).
- **Where it applies**: `pdfRender.service.recordFileBaseName` builds the name for every record PDF from the record's
  `RecordMeta.fileName` values (number only while its module has a series, customer, owner's full name…), the
  template's name, today's date in the company date format and the Document Series financial year. So the download,
  the browser viewer's own Download after Preview (CRM-578), the customer email
  attachment, the email composer's attachment chip (`recordPdfFileName`) and workflow email attachments all carry
  the same name. Files already downloaded or sent keep theirs. List exports, report files and uploaded files are not
  record documents and keep their own names.
- **Screen** (`components/settings/document-series/FileNamesPanel.tsx`): one row per document with its live name;
  opening it shows the pattern input, field chips that insert `{field}` at the cursor, the name style, a preview on a
  sample record (the next number of its series as saved on Numbering; a quotation shows a new and a revised one) and
  Reset to default.

### 8.59 GST Number checks (CRM-573)

"GSTIN" is not a name in the application: the field is **GST Number** (`gstNumber`) everywhere: leads, organizations,
quotations (read-only copy), Admin › Company Details (`Company.gstNumber`, was `gstin`), PDF fields
(`customer.gstNumber`, `company.companyGstNumber`), the `{{company.gstNumber}}` merge field, duplicate rules, search
and messages. Import column aliases and admin search keywords still accept "gstin" as a synonym.

- **Format** (form and server, `gstNumberProblem` in `validators/common.ts`, mirrored in `frontend-crm/src/validations/common.ts`
  and checked equal by `validators/common.test.ts`): trimmed and uppercased, the 15-character pattern, a real state
  code (01 to 38, 97, 99), then the check digit (the GST Network's mod-36 checksum), each with its own message. Locked in
  the Form Builder (admins can add checks, not remove these). A quotation's GST Number is copied from its organization
  and not checked there.
- **Shown and required**: the starting Field Rule "GST Number when registered" (leads, organizations) for Registered,
  Composition Scheme and SEZ; other types hide and empty it. Composition Scheme was added by CRM-573 (migration
  `20270323090000_gst_number_everywhere` updates a stored rule whose types an admin hadn't changed).
- **Imports**: a lead or organization row with a GST Number and a blank Registration Type is Registered, so the rule
  keeps the value.
- **Duplicates**: "Same GST Number" warns (leads against open leads and organizations, organizations against
  organizations), only for GST registration types (`isGstRegistrationType`, Composition Scheme included).

### 8.60 Global search settings (CRM-574, CRM-583, CRM-584)

Admin › Customization › **Global Search** (`/admin/global-search`, `components/settings/global-search/`) sets what the
search box at the top of every page can find: the modules, and per module the **fields users can search it by**
(every searchable field of its form, named as on the form, each on or off). One company setting, `customization.globalSearch`
(`modules/search/search.settings.ts`, audited as `Setting`), saved with Save changes; Reset to built-in fills the
draft with the built-in value, which is the search exactly as it was before the setting existed.

- **Shape**: `{ order: [every module once], leads: { enabled, suggestions, fields, title, subtitle }, … }`, one key per
  module so the audit log shows which module changed. `fields` lists every built-in field of the module once (on or
  off) and its custom fields (on or off; one not listed is off), in the admin's order. The read schema makes an
  older or partial value whole (unknown keys dropped, catalog fields added since appended with their built-in on /
  off, custom fields past the 10th switched on turned off); the save schema checks every module once, at least one
  module on, at least one field on in a module that is on, suggestions 1–10, at most 10 custom fields **on** per
  module, a title of one displayable field and a subtitle of 1–3; `validateSave` refuses a custom field switched on
  that is not a live searchable field of that module's form.
- **Modules**: switched off, a module is not queried and is left out of the response's `modules` (navbar groups and
  the results page's tabs and sections follow that order). Access is unchanged: a role without View still gets the
  module emptied (`hideUnviewable`).
- **Built-in fields** (`search.catalog.ts`, `SEARCH_MODULES`): a fixed list per module, each with how it matches
  (`kind`: text, email, phone, record number, tax id, number) and its `where` clauses, values for the match chip and,
  for displayable fields, its title / subtitle value. The fields searched before CRM-574 are on by default; extra
  fields an admin may switch on (designation, department, city, referred by, partner company, lead given by, PAN,
  TAN, MSME, Nature Of Call, product Contract Title…) are off. Labels come from the Form Builder (renamed labels
  follow). Every text column of the list is in the trigram index whatever is switched on (database design §4.60).
  **Only fields users see on the record** (CRM-583): a field of the module's form (`formKey`), the record number, or a
  submodule's field, which names its submodule (`from`, e.g. the opportunity's Sub-opportunity No. and Invoice No,
  shown with a "Sub-opportunities" badge). Columns no form shows are not offered (the old Opportunity Name, an
  organization's import-only emails); `search.catalog.test.ts` checks every field against the module's form and its
  Form Builder label.
  **Built-in fields deleted from the form** (CRM-597): a field whose Form Builder field was deleted (hidden tombstone)
  is neither listed on the page nor searched (`searchFieldsOnForm`, from the form configs; all fields when they can't
  be read). A field over several form fields keeps only the ones left, under the same setting key (Contacts "Phone 3,
  4 and 5" with Phone 5 deleted is "Phone 3 and 4"). The setting still keeps its entry, hidden, so the save schema's
  "every built-in field once" holds; a custom field later added under the deleted field's name is a separate custom
  field with its own values.
- **Field order** is the order of the match chip: when the text matched a field not shown in the title or subtitle,
  the result names the first matching field of the list. Results stay most recently updated first (no weighting).
- **Custom fields** (`custom:<FormFieldDefinition id>`, so a renamed field stays searched): text, long text,
  uppercase, email, phone, PIN code, number, dropdown and multi-select fields. Matched in `CustomFieldValue` (the
  trigger-kept copy, `valueKey` = first 400 characters, `jsonType` 1 / 2, each multi-select value) with
  `LIKE '%text%'` (a phone number by its last 10 digits), at most the 500 most recently updated records per module
  (`CUSTOM_MATCH_CAP`), added to the module's `where` as `OR id IN (…)`. Dates, checkboxes, amounts, percentages and
  Record Link fields can't be searched. The admin page lists every searchable custom field of the form in the same
  list as the built-in fields, off until switched on (`fitToCatalog`; a module can have 10 on at once). A custom
  field deleted or changed to another type since the save is skipped by the search and left out by the page.
- **Results**: `suggestions` per module (the navbar no longer sends `limit`; the results page asks for ids and
  totals as before); `title` (a displayable built-in field; an empty value falls back to the built-in title) and
  `subtitle` (1–3 fields joined by •), null = the module's built-in title / subtitle.
- **Caching**: the settings are read inside the cached search (`runSearch`); saving the setting drops the `search`
  cache area (`afterChange`). `GET /api/search/settings` (`searchService.summary`) lists for the signed-in user the
  modules searched and their field labels (the results page's empty state); `GET /api/admin/global-search/catalog`
  gives the admin page the fields, custom fields, built-in title / subtitle and limits.

### 8.61 Record PDF Preview in the browser's own viewer (CRM-578)

Preview (the Print / PDF button and its menu, `PdfActionsButton` → `usePdfActions.preview`) opens the record's PDF
itself in a new tab, `GET /api/<module>/:id/pdf?disposition=inline&templateId=…` (`pdfTemplateService.recordPdfUrl`;
the session cookie signs it in), in the browser's own PDF viewer. The CRM's viewer pages (`/<module>/:id/print`,
`RecordPrintPage`, `PdfViewerPage`) are gone.

- **One name everywhere**: the viewer's title bar and tab show the PDF's Title, which is the record's file name
  (Admin › Document Series › File names, §8.58) unless the template sets its own Title (PDF properties, CRM-434); the
  viewer's Download saves under the `Content-Disposition` name, the same file name. The render cache key carries the
  file name, so a new pattern, day or financial year is a new PDF.
- **Template**: the Print / PDF menu's Template list (remembered per browser) decides which template Preview, Download
  and Print use; a quotation's list is its issuing company's (CRM-359). Without one the route prints the record's.
- **Errors**: an API address the browser opened as a page (`Sec-Fetch-Dest: document`) gets its error as a short
  HTML page with the message (`middlewares/errorPage.ts`, from `errorHandler`) instead of JSON: a quotation waiting
  for approval, no access, signed out, too many requests.

### 8.62 Save / Cancel buttons: one placement everywhere (CRM-587)

Every Save / Cancel group in the app is the shared `SaveActions` (`components/common/SaveActions.tsx`), never
hand-placed buttons:

- **Order and side**: always right-aligned (also once it wraps under a header's text), left to right Reset → other
  secondary actions (`extra`: Preview, Send test, Test connection…) → Cancel → the primary Save **last**. Labels:
  `Reset to built-in`, `Cancel`, `Save changes` unless the thing saved is named (`Save template`, `Save layout`).
  Cancel is always shown and off until there are changes; never "Discard" / "Discard changes".
- **Where**: a page that saves as a whole puts it in its header card, `AdminPageHeader`
  (`components/settings/AdminPageHeader.tsx`: icon tile, title, description, actions on the title's row from `md`,
  a right-aligned row below on phones and tablets). A card or editor that saves on its own (integration cards, an email
  template, a profile card through `CardSaveFooter`, the scorecard editor's bar, the Drawer Layout toolbar) puts it at
  its bottom / toolbar, right-aligned. Record forms keep `FormStickyFooter` (same order), dialogs `DialogActions`
  (Cancel then the primary).
- **Size**: buttons 40 px tall (`saveActionButtonSx`); on phones they share the row and Reset takes its own row.
- **Disabled primary**: a disabled filled button shows a muted fill (`background-hover`) and muted text in both modes:
  `primaryButtonSx` and the theme's `MuiButton` override (`&.Mui-disabled:where(.MuiButton-contained)`, so a button's
  own disabled sx still wins). Before, the gradient stayed behind grey text and the label was unreadable.

### 8.63 Customizable document numbering (CRM-600, CRM-601, CRM-602)

Admin › Document Series › Numbering builds each module's record number from a **pattern** of fixed text and blocks,
instead of the old fixed shape (company prefix / module prefix / financial year / number / suffix, one separator).

- **Core**: `backend-crm/src/modules/document-series/numbering/numbering.ts`, pure, copied to
  `frontend-crm/src/lib/numbering` by `npm run sync:numbering` (`contractSync.test.ts` fails while the copies differ),
  so the page checks and previews with the code the server numbers with. It also holds the module list, labels and
  legacy prefixes (`documentSeries.format.ts` and the frontend's hand-kept `utils/documentSeries.ts` are gone).
- **Blocks**: `{seq:N}` (running number, at least N digits, 1-8; exactly one), `{date:FORMAT}` (the record's creation
  day on the business calendar; any mix of `YYYY YY MMM Mmm MM M DD D` and `- / . _`), `{fy}` / `{fy:FORMAT}`,
  `{fyEnd:YY|YYYY}`, `{quarter}`, `{fq}` (financial quarter), `{week}` (ISO), `{doy}`, `{company}` (a Number code, below),
  `{parent}` (sub-opportunities: the opportunity's number). Fixed text: letters, digits and `/ - _ .`; no spaces.
  **All capitals** upper-cases the whole number.
- **Reset periods**: never, financial year (default; the only behaviour before), calendar year, quarter, month, day.
  Each period has its own counter (`SequenceCounter` `LD@2026`, `LD@Y2026`, `LD@2026Q4`, `LD@2026-12`,
  `LD@2026-12-17`, `LD@ALL`); financial-year keys are the ones series always used, so live series carried on counting.
- **Checks** (`seriesIssues`, server and page alike): the number must show the period it restarts in (a monthly series
  needs month and year; a financial-year series needs `{fy}` or a year with the month, a calendar year alone spans two
  financial years), one `{seq}`, known blocks, `{company}` only once the principal company has a Number code, `{parent}` only for
  sub-opportunities, and the longest possible number (8-digit count, longest month and financial year, a 10-character Number code (codes can change later), the
  longest opportunity number for `{parent}`) within the 50-character code columns. Same pattern on two modules only
  warns. The skip-a-taken-number guard stays.
- **Next number**: an admin can move the current period's count forward (`nextNumber` in the save, a guarded `MERGE`
  that never lowers a counter); never back.
- **Page**: rows like the File names tab (one per series, opening into the editor): pattern box with block chips
  inserted at the cursor (Date, Financial year and FY end open a menu of formats with today's result), Start again,
  Starting number, Next number, All capitals, and a preview (next number today, first number after the next reset,
  the number once the count outgrows its digits, longest length, a number for any picked date). Saving a change to a
  saved series' next number first shows "next number now / after saving" per module.
- **Company Number codes** (CRM-602): each company in Admin › Company Details has a `numberCode` (up to 10 letters and
  digits, unique; the principal's came from the old Document Series company code). `{company}` writes the principal
  company's code, except on quotations: `generateQuotationCode` (quotation create, imports included) looks up the
  quotation's Issuing Company by name and writes its code ('' when it has none; the page warns). The Numbering tab
  only shows the codes, with a link to Company Details.
- **Counting per issuing company** (quotations, `perCompany`, needs `{company}`): each company counts on its own
  counter `QT@<period>@<code>` (a company without a code on the shared `QT@<period>`). Switching it on or off carries
  the counters it moves to on from the ones it leaves for the current period (`carryOnAcrossCompanyCounters`), so no
  number repeats; each count starts from the starting number at the next reset. Next number can't be moved then.
- **Applies from** (CRM-602): a saved series can hold one scheduled change (`DocumentSeriesSchedule`, a full format
  plus `appliesFrom`, a business day after today). `formatInForce` (core) picks it for records created from that day,
  on server and page alike; until then the current format numbers. The page edits the scheduled format in the row
  with an Applies from date (preview: first number from that day, plus today's next number under the current
  pattern; "Drop scheduled change" restores the current one). Once the day has come the API returns it as the series,
  and the next save makes it the series row.
- **Search**: an all-digit number (`20261217-0001`) reads as a phone number; the lead, contact, opportunity and ticket
  list searches also match their number column then (global search already matched it through its digits term).

### 8.64 Gmail sending per user (CRM-615)

Each user may connect their own Gmail (or Google Workspace) mailbox, so the customer emails they write from a record
(§8.36) go out from it instead of the company sender.

- **Where.** New users get it as the optional **step 2 of 2** of setup: right after choosing their password on the
  invite link (`SetPasswordForm` → `GmailSetupStep`, signed in by then) they enter their Gmail address (filled with their
  CRM email) and a Google **app password**, or choose **Skip for now**; both open the dashboard. Password resets and
  expired passwords have no step 2. The step skips itself when a Gmail is already connected or the server can't keep app
  passwords. Later, on **My Profile › Connected accounts › Gmail sending** (`GmailSendingCard`): the same form
  (`GmailSendingForm`), then Test connection, Change and Remove. A "How do I get an app password?" fold-out lists the
  Google steps (2-Step Verification, myaccount.google.com/apppasswords).
- **Storage.** `UserMailbox` (database design §4.1g): address + app password sealed with secretBox (AAD
  `UserMailbox:<userId>:appPassword`, `INTEGRATIONS_ENCRYPTION_KEY`), never returned. Without that key the feature says
  it isn't available (`503 MAILBOX_UNAVAILABLE`). The password check is a real sign-in to smtp.gmail.com (587,
  STARTTLS required) before anything is saved; a refusal (535 / EAUTH) tells the user to make a new app password.
  API: `/api/me/mailbox` (api plan, My Profile). Only addresses are audited (`gmailSending`).
- **Sending.** `customerEmail.service` sets `MailExtras.senderUserId` when the sender has a saved Gmail; `mail.service`
  looks the mailbox up at every attempt (`personalMailboxFor`), sends through `mailTransport.deliverPersonal` (a
  one-off nodemailer transport as that mailbox, From = their name and address, Reply-To only for a ticket's support
  mailbox) and logs the row with provider `user_gmail` and their address. Such emails need no company sender, don't
  count toward or wait for the company's daily limit (Gmail keeps its own), and are retried by the queue even while the
  company sender is off. A failed sign-in isn't retried (the Email Queue error says to enter a new app password). If the
  mailbox was removed (or its password can't be opened) before a send or retry, the email goes out from the company
  sender, or is logged `skipped` when that is off.
- Not built (not asked): other providers (Outlook), OAuth sign-in instead of app passwords, workflow emails from the
  owner's Gmail, re-sealing app passwords in `integrations:reencrypt` after a key rotation (users re-enter theirs:
  `needsPassword`).

### 8.65 Pulse: who is using what (epic CRM-685)

Managers see what their people have open, how active they are and what they get done. **Off until an admin switches it
on** (Pulse › Settings, `/pulse?tab=settings`). Admin › Pulse is one entry (CRM-723) that opens the same page as the menu does,
on Overview (CRM-741); who holds only the admin area Pulse and sees nobody's activity has no such tab and gets the View log.
The admin search finds that one entry too, also by the words of its settings and view log, which are no results of their own
(CRM-743).

- **What is recorded.** Which page and record a person has open, and whether they are using it. Never screenshots, what
  they type or anything outside the CRM. Where they are is recorded apart from it, once they said yes (**Location**, below). Calls, meetings, emails and changes aren't recorded again: they
  are read from Activities, the email tables and the audit log. A page printed with the browser's Print command is written to
  the audit log (**Exports and prints**, below).
- **Beats.** `PulseTracker` (frontend `components/pulse/tracker`, mounted in the root layout) sends `POST /api/pulse/beat`
  once a minute and whenever the page, the record or being active changes. Of a browser's open tabs only one sends, the
  one used last (`tabLead.ts`). A drawer names its record through `useOpenRecord` (`EntityDetailDrawer`,
  `DocumentDetailDrawer`), so a record opened over a list counts as that record. "Idle" is the time since the last click,
  key or scroll in any tab (`lib/user-activity`, shared with the idle sign-out).
- **Stretches.** The server alone says when a beat came. `applyBeat` (`pulse.spans.ts`, pure) makes the person's last
  `PulseSpan` longer or starts the next one: a day is a few hundred rows a person at most. Idle counts from the last
  click, not from the moment it is noticed. More than 3 minutes without a beat = the CRM was closed: that time is nobody's.
- **Business hours only** (setting, on): beats outside Admin › Business Hours are dropped.
- **No staff notice, recording auto-on** (CRM-721, the owner's decision): while Pulse is on, everyone's activity is
  recorded from their first beat. There is no pop-up, no **I accept** and nothing shown to staff about it; the only
  place a person sees their own Pulse is My Profile › **My day**. An admin signed in as somebody else records nothing.
  (The earlier "notice staff accept first" was removed: no acceptance gates recording, the `PulseNoticeAcceptance` table
  is dropped, and the `monitoring.pulse` setting's old `notice` key is ignored.)
- **Rights** (CRM-711; `roles/pulseRights.ts`, `pulse.access.ts`; Admin › Roles › *Pulse*): each role says whose activity
  it sees (everyone; the people below them in Reports to, at any depth; nobody) and whether it may **export** it. Changing
  the settings and reading the view log is the admin area **Pulse** (`pulse`), apart from both, so whoever runs
  Pulse needn't see anybody and whoever sees everybody can't change what is recorded. A role that sees everyone is guarded
  like an admin area (`GUARDED_RIGHT_KEYS`, `seesEveryone`): only who sees everyone can give, edit, assign or remove it
  (`403 ADMIN_AREA_NOT_HELD`), and gaining it raises the `admin_granted` alert. New roles see the people who report to
  them and don't export. Everybody has their own day in My Profile (setting, on).
- **Nobody sees somebody above them** (CRM-724, the owner's rule; `roles/hierarchy.ts` `isAbove`), whatever their role's
  right says. (1) A Super Admin is above everybody who isn't one, also above the manager they report to. (2) Then Reports to
  decides: managers at any depth are above their people. (3) People of different teams go by their role: a full admin is
  above who isn't one. People at the same level see each other as far as their rights go. It is part of `Sight`
  (`sightOf`), which every reading asks: the tabs, locations and pings, a person's day, the export, goals, reminders and the daily summary. The
  View log leaves out what somebody above the reader looked at and who looked at theirs. Before the role snapshot has
  loaded only a Super Admin sees anybody. The security alerts about what one person did (`PERSONAL_RULES`, §3.6) follow the
  same rule; the audit log itself and Admin › Sessions don't.
- **View log** (CRM-711; `pulse.views.ts`, Pulse › **View log**): who looked at whose activity and when, for the admin
  area Pulse. One entry a visit (`VIEW` on `PulseView` in the audit log, SECURITY): the Overview, Right now, the Team numbers,
  the CRM usage, the exports and prints, the neglected records, the locations or somebody's day or places, with the team, the days and how many people it showed. Going on
  looking (the screen reads again every 30 seconds) keeps the visit open; 30 minutes without a reading end it (Redis
  `pulse:view:*`, else the process's memory).
  Reading one's own day isn't noted. A **ping** for somebody's location is noted every time (`notePing`). Exports stand in the same list. An entry of somebody signed in as another person
  names both, as everywhere in the audit log.
- **Request limits** (CRM-711; `pulse.limits.ts` `LIMITS`): a person may send 120 beats, read 120 Pulse screens and report
  30 prints a minute, export 10 times, remind 60 times and ping 60 times in 10 minutes; then 429. Counted in Redis, else in the process.
- **Settings** (`monitoring.pulse`, `pulse.setting.ts`): recording, what is recorded, idle after 2 / 5 / 10 / 15 minutes,
  the "Needs attention" rules (each can be off), from when on use is high and medium (**CRM usage**), the daily summary email, everybody's own day, whether
  and how often locations are recorded, days kept.
- **Kept**: details 90 days (setting), daily totals (`PulseDay`) a year, locations 30 days (setting: 7 to 180). The 00:20 nightly job (`runPulseNightly`) writes
  the totals of finished days and deletes what is past its time, also while Pulse is off. A screen asking for a day the job
  missed writes its totals itself, so nothing depends on Redis.
- **Right now** (CRM-688, `/pulse?tab=now&team=<manager>`; `pulse.now.ts`): one row a person, read again every 30 seconds
  while the tab is in front. Active / idle = heard from in the last 3 minutes; else offline, or on leave (On leave, or
  today in their Out of office days). Its tiles filter the list. The day strip joins the stretches of a day and lays calls,
  meetings and visits over them (`pulse.busy.ts`: Activities whose Followup Type has the call, meeting, presentation or
  visit icon, own ones and accepted invitations, once they began). The menu shows **Pulse** to who sees somebody, while it
  is on.
- **Needs attention** (`nowRow`, pure; the limits are settings): not signed in by a time of a working day (only people who
  are recorded, and not on a visit), idle for long and not in a call or a meeting, many items late, or little done on time
  on 2 of the last 3 working days. Never somebody on leave.
- **Work due, late and on time** (`pulse.work.ts`): planned activities, the next follow-up of open leads and opportunities,
  and open tickets (by the clock they wait on, as the dashboards do); done are completed activities and closed tickets, on
  the day they were due. On time = done on that day or before it. Counted for the person, not for the viewer.
- **What a viewer reads of a record**: its name and link only when they may open it (`pulse.records.ts` asks the module's
  own list rules); else only its module. The same for what was changed (`pulse.events.ts`: the audit log's data changes,
  one entry a request, without background jobs and "Sign in as").
- **Remind** (`pulse.remind.ts`): a notification that says what is late and due, never how active somebody was. At most
  one in 2 hours a person (and a record), by whomever; nobody reminds themselves.
- **One person's days** (CRM-689, CRM-725; `/pulse?person=<username>`, `&date=` or `&from=&to=`; `pulse.day.ts`): opened from their
  name, today by default. The person is in the query of the Pulse page, not a route of its own (CRM-733): `/pulse/admin` read
  like a part of the admin panel. The old address redirects (`next.config.ts`), for the links of emails already sent. *One day*: the day along its hours in three lanes (in the CRM; calls, meetings and emails;
  changes), everything they did newest first, what is left of today with a reminder for each late item, and the active time
  by module, by record and by day. Another day than today has no "Still to do", and one older than the details kept only
  its totals. **Usual** = the average of the 10 working days before it that something is known of (at least 3), for today
  only up to this time of day. *Several days* (at most 92, `pulse.days.ts`; `DatePill`: shortcuts, or a first and a last
  day in the calendar): the same figures added up with their average a working day in place of "usual", the days' goals
  added up, and a line a day along the same hours, each a press away from its own page. A day off is listed only with
  something on it. The newest 300 things they did are told one by one.
- **The graph of a day** (CRM-726; `person/DayGraph.tsx`, pure part `kit/dayLine.ts`): pointing at, tapping or moving along
  it with the arrow keys (it is a slider) says the time, whether they were active, idle or not in the CRM and since when,
  what was open (`open`: `openOf`) and what they did then; a change or an edge within 5 pixels is what is meant. Left alone,
  today tells what is going on now. Time without a sign for over 3 minutes is drawn as a dotted line and named "Not in the
  CRM" (closed, or the computer asleep), so a gap never looks like missing data; the strips of Right now say the same.
- **Words** (CRM-727): every tab says in a line what it tells (`TAB_HINTS`), and so does every card whose title doesn't
  (`PulseCard` `hint`); shares carry a %, column heads and tiles say in their tooltip what they count, and legends name each
  colour, the dash included.
- **Emails sent** (`pulse.emails.ts`): those written in the CRM plus those of the person's own mailbox that email logging
  filed; the mailbox's copy of one of the CRM's counts once. The subject shows only for an email of the CRM on a record the
  viewer may open.
- **Team** (CRM-690, `/pulse?tab=team&team=&period=&from=&to=`; `pulse.team.ts`): what everybody got done over at most 92
  days (the last 7 by default) beside the days before. The database only counts; `workFigures`, `columnsOf`, `cellOf`,
  `teamRows`, `byHourOf` and `teamTable` are pure. Rules: *on time* counts what was due before today (today's column shows
  "1 of 3", done of due, instead); while the period runs, the last of the days before counts only up to this time of day; *active a
  day* averages the days a person was active; *follow-ups* are completed activities on leads and opportunities; an hour
  counts from 5 active minutes. A column is a working day (a day off only with something on it), a week for more than 14
  days; its box opens the person's day or week. One day alone (`period=today`, `yesterday`, CRM-732) always has its column. *Today
  alone* has nothing on time or late yet: the tile, the boxes and the hint say what is done so far, and the On time column
  is left out. A row is marked, with a reminder, by the "late" and "on time" limits of the settings.
- **Reading many records**: calls and logged emails are read with a join (`pulse.busy.ts`, `pulse.emails.ts`), not as a
  Prisma relation: that names every parent record in a parameter, and a month of a team passes SQL Server's 2,100.
- **Speed** (CRM-710). *One reading for everybody who looks*: `sharedRead` (`utils/sharedRead.ts`, in the API process's
  memory) gives those who see the same people one reading of the facts for 15 s (Right now) or 30 s (Team); whoever asks
  while it is under way waits for it. Its key names the people, so a viewer only ever shares with somebody who sees exactly
  the same ones, and names of records and reminders are never in it: they are read for each viewer. `asOf` is when the
  facts were read. *Counted by the database*: calls, meetings, follow-ups and work come grouped by person and day. For more
  than 10 people the queries don't compare owners with names (that took longer than counting everybody); the caller keeps
  its own. "Last seen" is one step into the index a person, and the totals of finished days are checked once a day a
  process. Measured with 128 people, 1.2 million stretches and 55,000 activities, before and after: Right now 1.1 s and
  0.2 s (0.04 s when shared), 20 people opening it at once 7.9 s and 0.8 s, Team 7 days 1.2 s and 0.5 s, 90 days 2.6 s and
  0.8 s. Finished days' work is not stored in the night, as its count follows the records (an item done late, moved or
  handed over).
- **Daily goals** (CRM-713; `pulse.goals.ts`, table `DailyGoal`): how many calls, meetings (visits too) and follow-ups
  made on leads and opportunities a person is to get done on a working day. *A goal stands until it is changed*, like the
  Dashboard's monthly ones (§8.33): it is saved with the day it applies from, and earlier days keep theirs. A day has
  goals when it is a working day and the person isn't away, or worked on it anyway. *Who sets them*: who sets the person's
  monthly goals (their managers; admins with Users & roles), as far as their role shows them the person's activity;
  nobody else their own. **Set goals** on Team opens the same dialog as the monthly goals (`GoalsDialog`; `GET` / `PUT
  /api/pulse/goals`). *Where they show*: a bar under Calls, Meetings and Follow-ups of a person's day and of their own **My
  day**; a **Goals** column in Right now (today so far) and on Team (the days before today, as for *on time*), a tile
  there, a column in the export, and `6 of 10 calls` in the daily summary. The share is the average of the figures, none
  counting for more than all of it (`goalsReached`): twice the calls don't make up for a meeting that didn't happen.
  Several people or days are added up by figure first. Missing a goal is no "Needs attention". Goals aren't part of the
  shared readings, so a changed one shows at once. Without calls and meetings (the setting) only follow-ups have goals.
- **CRM usage** (CRM-714, `/pulse?tab=usage&team=&period=&from=&to=`; `pulse.usage.ts`): who hardly uses the CRM, and which
  modules nobody opens, over at most 92 days (the last 30 by default). *How much* (CRM-729, `levelOf`) goes by the time somebody was active on an
  average working day: **high** from 2 hours, **medium** from 30 minutes, **low** below that, **inactive** without a single day
  used. Both limits are settings (`levels`, *Usage levels*: high 1½ to 6 hours, medium 15 minutes to 1 hour); each level is a
  tile that narrows the list, and `&level=` in the address does the same. The list begins with who uses it least. It tells who
  doesn't get to the CRM, it is no ranking: nothing sorts or praises by most minutes. *A day is used* when the person was active in the
  CRM, signed in or changed something on it (audit log, so work outside business hours counts too). *Out of* the working
  days before today on which Pulse recorded anybody: not days off, days away, days before their account or while Pulse was
  off. Today never pulls an average down: it counts only where it lifts it. Not told of somebody on leave. *One day*
  (CRM-732) goes by the time of that day; it is the only case in which today counts for everybody, as today so far, and
  "inactive" reads "Not in it yet" then. When the period begins before Pulse recorded
  anything, it counts from the first recorded day and says so. *Modules*: how many of the people whose role opens a
  module's list (Calendar goes by Activities, Reports are everybody's) opened it or changed something in it, the least used
  first; pressing one lists who could and didn't. Left out while Pulse doesn't record pages (the setting). One reading is
  shared for 60 seconds. With 135 people and 300,000 changes in the audit log: 30 days about 1 s, 7 days 0.3 s, 92 days
  2.5 s; 0.03 s when shared.
- **Overview** (CRM-730, `/pulse?tab=overview&team=&period=&from=&to=`; `pulse.overview.ts`): the first tab, everybody the
  viewer sees on one page, the last 30 days by default. How many used the CRM, the active time a person a day and in all, the
  changes made; everybody's active time by day; how many people are at each usage level; what was done (records
  created, changed and imported, follow-ups, calls, meetings and visits, emails) and by how many; and what left the CRM. Each part is a press
  away from the tab that tells who: a day opens Team on it, a level CRM usage narrowed to it, the last card Exports and
  prints. The levels are those of CRM usage and the counts those of Exports and prints: both read the same functions
  (`usageFacts`, `usageRow`, `takenBy`), so the tabs can't disagree. An import counts the records it created and updated; a
  PDF is no change. Shared for 60 seconds; 0.9 s cold with 134 people over 30 days, else 0.02 to 0.1 s.
- **Exports and prints** (CRM-731, `/pulse?tab=exports&team=&period=&from=&to=`; `pulse.taken.ts` finds them, `pulse.exports.ts`
  is the screen): who took what out of the CRM over the last 30 days by default. All of it comes from the audit log, so
  exports and PDFs from before this tab are there too. *Exports*: lists, reports, Pulse's own numbers and the audit log saved as a
  file (`EXPORT` on `ListExport`, `AuditExport`), with how many rows. *PDFs*: a record's PDF that was opened, downloaded,
  printed or emailed (`PDF_GENERATED`), with its template. *Prints*: a page the browser's Print window was opened on (`PRINT`
  on `PagePrint`, SECURITY), with the open record; nothing says whether it then came out of a printer. `watchPrints` (frontend
  `tracker/prints.ts`, `beforeprint`) tells `POST /api/pulse/print`, the same page at most once a minute, at any
  hour while Pulse is on, from the day this was built. *Not counted*, and said on the tab: attached files opened in Documents
  or in emails. Neither are the CRM's own jobs and the files of its set-up (a PDF template). An admin signed in as
  somebody else took it themselves; the row names both. Tiles narrow to a kind, **By person** to one person and **Taken out
  most** (the 15 most common) to one thing; the counts of each follow the picks of the others. Who sees everyone also sees
  what people took who have left. A record the viewer may not open shows only its module. 50 rows a page, up to the moment of
  the count, so that a page never shifts. They stand in a person's day too (**Exports and prints** in *What they did*). The
  counts are shared for 30 seconds.
- **Signed in as** (CRM-742, `/pulse?tab=signed-in-as&team=&period=&from=&to=`; `pulse.signedInAs.ts`): who used "Sign in as"
  (§3.6) to be in somebody else's account, from when to when, and what they changed there, over the last 30 days by default. All
  from the audit log, so it reaches back before this tab: `IMPERSONATE_START` is joined to its `IMPERSONATE_END`, and to what was
  done, by the session's id. *What they did*: records and settings that were changed (one line a request; what a job did later
  isn't in it), each field with what was in it before and after, and what was exported, made a PDF of or printed. A time shows
  its newest 100, the audit log has all. A record the viewer may not open shows only its module, without its fields.
  *The end* is known when they went back to their own account. While neither session was signed out it says "so far"; else only
  by when it was over at the latest (an hour is the longest). *Who sees it*: only who sees **both** people, so an admin never
  learns that a Super Admin was in an account, their own included. A manager sees their team but not the admin above them: the
  tab is there only for who sees everyone, as an empty one would say something false. For the same reason an empty list reads "Nothing to show",
  not that nobody did. **Who it was** and **Whose account** narrow it to one person; the counts of each follow the pick of the other.
  20 times a page. The same card stands on the page of either person, for the days it is about, and the graph of a day has the
  time spent in another account in its *In the CRM* row (no beats come from such a session, so it would be a gap). What was
  changed counts in nobody's numbers; what was taken out of the CRM does, for who took it.
- **Neglected** (CRM-715, `/pulse?tab=neglected&team=&days=`; `pulse.untouched.ts` finds them, `pulse.neglected.ts` is the
  screen): the open leads and opportunities nothing has happened on for 7, 14 (default), 30, 60 or 90 days, longest first,
  with their stage, value, owner and last follow-up. *What counts* is a change by a person (audit log, without what a job
  changed, such as a Rating that ages overnight), an activity, an email sent from the record or logged from a mailbox and,
  for an opportunity, a quotation. A follow-up that is planned, or was due within those days, keeps a record off the list:
  until then it is only late. Tiles narrow it to leads, opportunities, those whose **follow-up was missed** and those with
  **nothing planned**; **By person** counts them per owner and narrows it to one. The counts of the one follow the pick of
  the other. **Remind** sends the owner a notification about that record. A manager sees the records of their people; who
  sees everyone also sees those of people who left and those nobody owns. A record the viewer may not open shows only its
  module, without a stage or value. One reading of everybody's records is shared for 60 seconds (`sharedRead`); who sees
  which is told apart afterwards. 11,000 neglected leads take about 1 s, 0.06 s when shared. The dashboards' *quiet
  deals* (`sales.screen.ts`) stay apart: opportunities in the viewer's own list, two weeks, nothing planned.
- **Location** (CRM-728, `/pulse?tab=location&team=`; backend `pulse/location/`, frontend `components/pulse/location/`):
  where people are while they have the CRM open, on a map, and a **Ping** that asks for it now. Part of the Pulse setting:
  on by default while Pulse is on, every 15 minutes (1 to 60), kept 30 days.
  - *First a message, then the browser's question.* Whoever signs in reads that the CRM records their location:
    when, why, who sees it and for how long (`LocationNotice`; every sentence in it has to stay true). **Continue** is
    saved (`LocationState.noticeAt`) and the browser asks. Without both nothing is
    stored: `recordPlace` refuses a place before the first, and the browser gives none before the second. Who said no, or
    hasn't answered, is shown as such. An admin signed in as somebody else records nothing.
  - *Asked once* (CRM-739, CRM-751; tracker `asking.ts`, `asked.ts`): a person answers the message once per browser;
    signing in again doesn't bring it back, whatever they answered. Never where the browser was told no, or over plain
    http://. Who said **Not now** and later allows it in the browser's site settings reads it then. The automatic
    update and a ping read the place only while the browser says it is allowed (`readPlace`), so neither makes it ask.
    Chrome says `prompt` again once an "Allow this time" ends (a page load is enough) and while Windows hasn't let Chrome use
    the location: nothing is recorded then until they allow it in the browser's site settings, and the list says "Not allowed for every visit in the
    browser". A device that is allowed to and still gives no place is tried again after 5 minutes.
  - *Business hours only*, whatever the setting for beats says, pings included. Outside them the screen shows the last
    known places and when hours begin again.
  - *How a place arrives.* No sockets: the open CRM asks `POST /check` every 15 seconds while it is in front (else once a
    minute) whether its place is wanted, `isWanted`: a ping waits, or the last place is old enough. So a ping is answered
    within about 15 seconds. The server alone says when a place was recorded; the browser says how exact it is.
  - *What a web page can't do.* A browser gives a location only to a tab **in front** and only over **https://** (or
    localhost). With the CRM closed, minimised or behind another tab there is only the last known place and its time; a
    ping then waits 30 minutes for the person to come back. Over plain http:// nobody can be located: the tab and the
    settings say so (`NoHttpsNote`), and no message is shown to staff, as the browser couldn't ask them. A computer
    without GPS is placed by its network, which can be off by kilometres: "within 1.4 km" is always shown.
  - *Who sees it.* A right of its own per role, **Can see and ping their location** (`Roles.pulseLocation`,
    `location.access.ts`), for the people whose activity the role sees and never for somebody above (CRM-724). Roles that
    see everyone began with it; managers get it from an admin. Each view and every ping stands in the View log.
  - *Several devices*: the one that gives its location counts while it is open (`replaces`), so a refusal on the computer
    doesn't hide the phone.
  - *The map* is Leaflet with OpenStreetMap's pictures, loaded only on this tab. The viewer's browser fetches them, so
    OpenStreetMap learns which area is looked at, not who is there. Its public server promises no availability;
    `NEXT_PUBLIC_MAP_TILE_URL` (`frontend-crm/.env.example`) names another one. Coordinates are sent to nobody for an
    address; **Google Maps** opens a place there when pressed. People at one place share a pin that lists them.
- **Export** (for roles that may): the Team tab's numbers as an Excel file, a row a person or a row a person and day,
  audited as `EXPORT` on `ListExport:pulse` (Export history, large export alert). `writeXlsx` writes a cell given as a number as a number.
- **Own day** (CRM-691, My Profile › **My day**, `/profile?tab=my-day`, `MyDayPanel`): the same day as a manager sees,
  without reminders, and with no notice or accept step (CRM-721). The tab shows while the setting gives everybody their
  own day (`access.ownDay`, on by default when Pulse is on). `/pulse` sends who sees nobody there.
- **Daily summary** (CRM-691, setting, on; `pulse.summary.ts`): one email to each manager on working days from the set time
  on (19:00) about everybody below them: who needs attention and why, and a line a person (done of due, what they logged,
  active time). `dailySummary` and `renderDailySummary` are pure. The mail worker's every-minute `deliver` job asks
  whether it is time, so a new time counts at once and a worker that was down makes it up before midnight. Once per
  manager and day (`EmailLog.dedupeKey` `pulse_summary:<day>:<username>`); sending and retries are the email queue's. None
  to a manager who is away, has no email address or may not see their people, and none on a day nothing was recorded.

### 8.67 Customer 360 (epic CRM-716)

Everything about one customer on one page: how much they buy, what runs, what is pending on both sides, what happened, and
whom we know there. It is the first tab of the organization's record page, **360**, and the one that opens
(`/organizations/:id`); the form's own tabs follow it. Backend `modules/customer-360/`, frontend
`components/customer-360/`. It is read from the records each time; only what a customer's health was in a month is stored.

- **Who sees what.** Whoever may open the organization opens its 360 (`openCustomer`: 404 / 403 as its page). Each part is
  of the records the viewer's role opens (`customer360.scope.ts`), and `null` for a module it doesn't, which the page then
  leaves out: a support role without opportunities sees no amount anywhere, that of a contract included. When a role opens
  only some of the records of a module, the page says that the numbers are of those (`partial`). *Facts about the
  customer* are judged by all records whoever looks: since when they are one (the first deal won, or the first contract's
  start), the last talk, whether a contract was renewed or quoted, and its visits. Such a fact never comes with the
  contents of a record the viewer can't open.
- **Numbers.** Business (Grand Total of the deals won, and in the company's financial year), contracts that run and what
  they bring in a year, open deals, open tickets and the late ones, the last talk. *A talk* (`customer360.talk.ts`) is a
  completed activity in which somebody was reached, or a ticket they called or came in about; tasks, notes, emails and
  tickets from Email or the Web Portal are none. Which Followup Type is a visit, a call or an email goes by the **icon** the
  admin gave the option, so a renamed one stays what it is; a Customer Response with the rating rule for unanswered calls
  says that nobody was reached.
- **Contracts** (`customer360.contracts.ts`, `judgeContracts` pure). Judged by their dates; one set to Expired is left out,
  and one that ended stays for 90 days unless it was renewed. *Renewed* = another with the same title, on the same serial,
  that ends later. *Quoted* = a quotation made from 90 days before the end on, for a product with that Contract Title. The
  amount of one that runs for over 13 months is that of twelve. *Visits used* = completed activities of a visit type, linked
  to the contract, or else in its time (the one that ends first when they fall in several).
- **Pending on both sides** (`customer360.pending.ts`). *We owe*: renewals to quote (due as many days before the End Date
  as the Renewal Rules say, listed from 30 days ahead), agreed visits left (once one is behind an even spread, or 60 days
  before the end), tickets that don't wait for the customer, planned activities and follow-ups of open deals due within 30
  days, running development projects (with the tester while a version waits for its test), and quotations of the last 90
  days that weren't sent. *They owe*: quotations sent and not answered, projects with unanswered questions, tickets that
  wait for them (the SLA clock is stopped, or the status stops one). Each thing stands on one side only, the late first.
- **The button of a row** (`actionOf`). The viewer's own work, or nobody's: **Open**. Somebody else's: **Remind**, a
  `pulse_reminder` notification (§5.1), once in two hours for a record whoever asks. A renewal: **Create quote**, only for
  who may make a quotation from that deal. Visits: **Plan visit**. On their side **Email** writes from the record itself, or
  from the contact when the viewer may not edit the record (CRM-489); **Email the list** puts all of it in one email to
  one person.
- **Timeline** (`customer360.timeline.ts`). Activities, emails (sent from the CRM, logged from mailboxes, on tickets),
  tickets, deals, quotations, contracts and projects, the latest first, narrowed by a pill, with what was said. Every event
  is found first as a line of a few columns (one `UNION ALL`, at most the latest 5,000), put in order and counted; only
  those of the page asked for are read in full. An email logged for several records, or sent from the CRM and found again in the
  mailbox, stands once. A restricted email shows to the same people as in the record's Emails tab, and a hidden recipient
  to nobody else. Three quiet weeks or more are drawn as a gap.
- **Tally serials** with the contracts on each and how many development projects were made for it; **People** with the last
  talk and with whom, who left the job last, and a warning when nobody talked with the main contact for 30 days.
- **The page.** `useCustomer360` and `useCustomerTimeline` hold it (`['customer-360', …]`); every module write refreshes it
  (`crmSyncInvalidation.ts`). The wording is in `words.ts`: the server sends what happened, never sentences. A tab of
  `CommonRecordDetailView` / `CommonFormLayout` can be marked `cards`: its content then stands on the page below the tab
  bar as cards of its own, instead of inside the record's card.
- **Health** (CRM-718; `customer360.health.ts`, pure). A customer is *At risk*, *Watch* or *Good*, always with the reasons,
  by fixed rules; one serious reason makes it At risk, any other one Watch:

  | Reason | Watch | Serious |
  | --- | --- | --- |
  | A contract ended within 90 days, neither renewed nor quoted | | always |
  | A contract ends, not quoted | within 30 days | within 7 days |
  | Tickets late (not the ones that wait for the customer) | 1 | 2 or more |
  | Nobody talked with them | for 30 days | for 60 days |
  | Nobody talked with the main contact, though with others there | for 30 days | |
  | A quotation without an answer | for 14 days | |

  Without any talk in the CRM the days count from when the organization was added, and that is never serious. *A customer*
  is an Active organization that has bought something (a deal won, or a contract begun) and has a contract that runs, starts
  later or ended within 90 days, or a deal won within a year; any other organization has no health. For its first 30 days as
  a customer it is *New*. The verdict goes by all records, so it is the same for everybody; a contract or a person is named
  in a reason only to who may open them. On the tab a reason leads to the card that says more about it.
- **One reading for the tab and the list** (`customer360.facts.ts`). `loadFacts` reads what the rule needs for one
  organization or for all of them with the same queries: contracts judged by `judgeContracts`, tickets against their SLA
  clocks, last talks, main contacts and open quotations. Whole tables are joined in memory, so no query names more than the
  2,100 parameters SQL Server takes. For all of them it is shared by everybody for 30 seconds (`sharedRead`).
- **Customer health** (`/organizations/health`, Sales › Organizations; `customer360.healthList.ts`,
  `components/customer-360/health/`). The customers of the viewer's organization *list* (its View right), who needs us most
  first: At risk before Watch, then by the number of serious reasons and by what their contracts are worth in a year. The
  tiles count all of them, or one owner's; Why and By owner count those that need attention, and a press narrows the list.
  Amounts, contract ends and tickets are left out for a role that doesn't open them. What it is narrowed to stands in the
  address. **Export** makes an Excel file of the list as narrowed: the right to export organizations and the role's export
  limit, noted in Export history as an export of organizations.
- **What it was last month** (`customer360.history.ts`, table `CustomerHealthMonth`). The nightly job (§5.1) writes each
  customer's level of the current month, and only what changed, so a month that is over keeps the one of its last day. The
  tab says "was Good in Nov" when it is another now. There is nothing to say for the months before this was built.
- **Business and support, by year** (CRM-719; `customer360.years.ts`). Grand Totals of the deals won (by Closed Won Date) and
  tickets opened, in the company's last five financial years (§8.30), from the first with anything
  in it. *Tickets per ₹1 lakh* is this year's tickets over this year's business, beside last year's; it is left out for a role
  that opens only some of the deals or tickets, which would compare the one's part with the other's whole. A New customer has
  no card. A role without opportunities sees *Support, by year*.
- **Not bought yet** (CRM-719; `customer360.notBought.ts`, for roles that open opportunities). What similar customers bought
  and this one didn't, the most bought first. *A purchase* is a Product Category (TallyPrime Silver isn't missing for who has
  TallyPrime Gold): one of a deal won, or that of a product the customer has a contract for, by the product's Contract Title,
  name or category. *Similar* = the same Nature of Business; with fewer than 5 such customers who bought anything it is all
  customers, and the card says so. Left out: what only one of them bought, categories without an Active product, archived
  options. What is on an open quotation or deal says *Quoted* / *In a deal*, whoever's it is, with a link for who may open
  it; the rest have **Create**, which opens a new opportunity with the organization and the category filled in. The counts are
  of all records, the same for everybody, and name nobody; they are kept for 5 minutes (`sharedRead`).
- **Where the cards stand.** From tablets up the timeline has the others beside it. From four cards on, two of them stand
  below (`placesOf` in `Customer360.tsx`): by year and not bought yet, or, for a role or customer without one of them, people
  with the other or with the serials. On a phone they follow each other: contracts and people before the timeline, the rest after.

### 8.68 Modify Columns follows the form (CRM-734)

A list's columns are the module's hand-built ones (`use<Module>Columns`) plus one for every other field of its form
(`useFormFieldColumns`: built-in and custom, active and visible in the form; hidden until switched on). The same
columns serve the related records tables.

- **The form names the column.** A hand-built column that shows a form field (`fieldKey ?? id`) takes the field's label
  and form tab, so a rename in the Form Builder shows in the table header and in Modify Columns. A repeated label gets
  its section (Billing City). The `label` written in code is only what shows until the form configuration has loaded:
  write the form's default label there. A column whose id isn't the field's key names it with `fieldKey` (Actual (Before
  Tax): `subtotal` → `actualBeforeTax`), else the field gets a second column.
- **Every column stays listed.** `buildColumnSections` (`DataTable/columnSections.ts`) puts each column in one section,
  shown or not: its form tab, or **More Columns** when it is no form field (record number, dates, derived values).
  Display Columns above them is the table's order of the shown ones. Before, a column shown by default was listed only
  while it was shown, so unticking it took it out of the list until Reset.
- Not form modules: Sub-opportunities list their own fixed fields (`virtualForms.ts`) as hidden columns, Documents the
  Documentation fields of the opportunity.
- Exports (`exportColumnCatalog`) take their headings from the form too. The search popups' columns (`lookupConfigs.tsx`)
  are fixed: word them as the form's default label (Assigned to), like the popup's own filters (CRM-738).

### 8.69 Employee 360 (epic CRM-744)

One page per employee: what they have to do, which customers would miss them, what they got done, and whether they need help or
have room for more. It is about sharing work out, so there is no score and nobody is put in a ranking. Backend
`modules/employee-360/`, frontend `components/employee-360/`. Everything is read from the records each time; only what is
handed over while somebody is away is stored (`HandOver`).

- **Three pages.** `/employees` (Home › Employees): everybody whose page the viewer may open. `/employees/:username`: one of
  them. `/my-360` (Home › My 360): the viewer's own; the address with their own username leads there. The menu shows Employees to
  who looks after people (`access.employees` of `/auth/me`, `looksAfterPeople`).
- **Who opens whose page** (`seesEmployees`). Everybody their own. A manager those who report to them, at any depth. Who
  manages users (admin area `users`, as for everybody's goals) everybody's. Never somebody above them (`roles/hierarchy.ts`, as
  in Pulse, §8.65); while the server doesn't know yet who that is, only a Super Admin opens another's page.
- **What a page tells of records.** How much somebody has to do is counted whole, whoever looks: a count says nothing about a
  customer. What is late or due is *named* only for who may open the record (`wordsFor`, `visibleRecords`); of any other there
  is its kind and its day. Figures (won, deals, products, tickets solved, goals) show only when the viewer's role sees all the
  records of that kind the person has (`seesFigures`, the rule of the dashboards). Customers are those the viewer may open,
  their money only with contracts and opportunities.
- **Open work** (`employee360.work.ts`). The things Customer 360 says we owe (§8.67), of all records, by whom they wait on:
  planned activities (of a repeating one the next), follow-ups of open leads and deals, tickets, renewals to quote, quotations
  of the last 90 days that weren't sent, and running development projects (with the tester while a version waits for its test).
  It is open work once it is late or due within 30 days, or when it has no date; every open ticket is. What waits for the
  customer is nobody's. A shared record counts for each of its owners.
  It is read two ways (CRM-762). **Of everybody it is only counted** (`everyCount`): the database groups the planned
  activities, the follow-ups and the open tickets by owner, day and whether they are late, and the API gets a line for
  each group (about 2,700 lines, 0.3 MB, for 94,000 open things of 30 people). The Employees list, the workload beside a
  page and the suggestions of "While away" go by these lines. **Thing by thing it is read for the people asked for**
  (`itemsOf`): whose page it is, whom Remind is for, who holds handed-over work. Their records are found by Assigned To
  (`assignedToOf`, as the dashboards do: the username, and the stored values that name several people). Both readings
  say once which records count (`plannedSql`, the same lists of closed statuses and stages, `waitsForCustomer`), and a
  ticket's day and lateness in SQL follow `standingOf` (the SLA clock it waits on, else its Due Date). Renewals, unsent
  quotations and projects are few and are read whole for both. Each reading serves everybody for 30 seconds, and a
  record write drops it. Before, every open thing of the company was read into the API and cached as one value (22 MB
  for 100,000 things, a second to read back on every page): the list took 4.3 s cold and 1.1 s cached, and takes 0.3 s
  and 0.1 s now; a page 2.7 s and 0.3 s, now 0.5 s and 0.1 s.
- **Workload** (`employee360.load.ts`, pure). Open work beside the average of the others of the same department (of the same
  role for who has none) who are at work and have something open: *Heavy* from a third more, *Light* from a third less, and only
  when that is at least 5 things. Somebody with nothing open who had no such work since the first of last month gets no word:
  they do something else.
- **Why it says so.** Reasons beside the word, each leading to its card: things late, customers at risk, customers only they
  talk with, less than 75% done on time, and things due while they are away. *On time* = done by its day, this month up to yesterday, as Pulse counts it
  (§8.65); with fewer than 5 things due it is shown but is no reason. **Needs help** = heavy, 3 or more things late, or that
  share. **Has room** = light, nothing late, and at work today.
- **The button of a row.** On another's page **Remind**, for what is late: a `pulse_reminder` notification (§5.1), once in two
  hours for a record whoever asks. On one's own what is to do: **Call**, **Create quote** or **Open**.
- **Customers** (`employee360.customers.ts`). Those they own with their health (§8.67), who needs us most first. *Also knows
  them* = who else of ours talked with them last, within a year; "Nobody" is what gets lost when somebody leaves. Who owns none
  (support) sees who talked to them most in 90 days.
- **What was done** (`employee360.figures.ts`). Goals of the month with what a steady pace would be by today; won by month;
  open deals by stage, and *quiet* ones (nothing has happened for 14 days, the first choice of Pulse › Neglected); deals won by
  Product Category in a year and tickets by Nature of Call in 90 days (the median of the business minutes, without the time they
  waited for the customer), both beside the others of the team; calls, meetings, visits and tasks beside the same days of last
  month. Two closed deals or three tickets at least, else nothing is said.
- **Activity** (`employee360.activity.ts`). How long they were active on the last working days, only for who may see that in
  Pulse while Pulse is on, and noted in its View log like a day opened there. Never on somebody's own page.
- **While away** (`employee360.away.ts`, CRM-747). What falls due on somebody's days away, late things too when those have begun:
  on their days out of office, or for who has none on the days picked on the card (today, tomorrow, others). Beside each thing
  stands a person, and why:
  - **Suggested** (`employee360.suggest.ts`, pure) is who solved most tickets of that Nature of Call (90 days, 3 at least), else
    who talked with the customer last, else who won most deals of that product (a year, 3 at least, and no smaller a share than
    the others), else who takes another thing of that customer, else who has the least open. Only people of the same team who are
    at work that day, may edit such a record and are free at its time (`busyBetween`, §8.65); nobody with a heavy load for what
    they know, nobody without such work or above the person for having little to do. What is suggested to somebody counts as
    theirs for the next thing.
  - **Picked** can be anybody the viewer may assign records to (Admin › Assignment rules) whose role edits that module and who is
    at work then. Emptying the field leaves the thing with its owner.
  - **Not handed over**: a record with several owners, a version of a project to test (only who made the project can), and what
    the viewer's own role can't change. Quotations that weren't sent have no day and aren't in it.
- **Handing over** (`employee360.handOver.ts`). The record's Assigned To becomes the deputy, through the module's own service with
  the viewer's rights, so lists, reminders, dashboards and calendars follow. A `HandOver` row, written first and taken away when
  the change is refused, remembers whose it is and until when. The open deal of a renewal goes along unless it is due itself.
  What was only with somebody for a colleague who is away stays that colleague's, on their day. **Undo** gives all or one of them
  back at once. It goes back by itself on the first working day after the days (§5.12).
- **Employees** (`employee360.list.ts`). Who needs help first, then by how much there is to do. Tiles count all of them or one
  manager's team; pills narrow it to who needs help, has room or is away; *Away soon* says what falls due on the days away and leads to
  handing it over.
  *Good at* = the product they won most of, or the topic they solved most of (3 at least), when they do it no worse than the
  others. **Export** needs the right to export from Pulse, and is noted in Export history as an export of users.
- **Speed.** Figures of everybody are read once and shared (`sharedRead`, 60 seconds), so a list of 100 people asks no more
  queries than one page. Every module write refreshes both (`crmSyncInvalidation.ts`), and so does saving goals.
- **Shared with Customer 360**: `VerdictBand` (a word, its reasons and the figures under it), `SignChip` and `FigureBars` in
  `components/dashboards/kit/`, `PillButton` in `components/pulse/kit/`.

### 8.70 Shared pieces of screens that were copies (CRM-763, CRM-772)

Four pairs of screens had been written as copies of each other. Each pair now builds on one shared piece, so a change to
the look or the behaviour is made once:

| Screens | Shared piece | What it holds |
| :--- | :--- | :--- |
| Activity and Referral quick create | `components/common/QuickCreateDialog.tsx`: `QuickCreateDialog`, `QuickCreateFrame`, `QuickCreateHeaderButton` | The dialog (full screen on phones, mounted per opening), the header tinted with the module's color (`getModuleColor`, CLAUDE.md §5), the fields' padding, Cancel and Save. A new quick create passes its module, icon, titles and fields. |
| Auto-assignment and Workflows run logs | `components/settings/RunLog.tsx`: `RunLogPanel`, `RunLogRow` | The Rule and Result filters, loading / error / empty states, the list with Load more, and one run's row (record link, result pill, two lines, a button that opens the details). |
| Import History and Export History | `components/settings/HistoryPage.tsx`: `useHistoryUsers`, `HistoryUserFilter`, `HistoryLoading`, `HistoryFooter`, `historyTabsSx` | The "Imported by" / "Exported by" filter and the names of the rows, the placeholder rows, the failed-refresh note and Load more. Both pages use `AdminPageHeader` (§8.62) for their header. |
| Company Formats › Dates & numbers and Password & Sign-in | `components/settings/SettingEditor.tsx`: `useSettingDraft`, `SettingLastChanged`, `ResetSettingRow`, `ResetSettingDialog` | The working copy of a setting (taken from the server copy on load and after every save, reset or reload), "Last changed by … on …", and the reset row with its confirmation. |

`components/settings/LoadErrorAlert.tsx` holds the two alerts an admin page shows when a read fails: `LoadErrorAlert`
(nothing on screen yet: the reason, with Try again) and `RefreshWarningAlert` (the page keeps what it loaded before, or
part of it could not be read). Every admin screen uses them (CRM-772: 28 hand-written copies under
`components/settings` were replaced), so the Try again button looks the same everywhere and waits while the retry runs;
`sx` only places the alert in its screen (a margin, wrapping). `validators/sharedScreenPieces.test.ts` fails when a
screen in that folder writes a Try again button of its own. With the same change Duplicate Rules and Assignment Rules
show `SettingLastChanged`, and Session rules uses `ResetSettingRow` and `ResetSettingDialog`.

The same pass removed what nothing read: about 290 unused functions, constants, types and re-exports in both apps, eight
index files nothing imported (§8.1a: one thing is imported from its own file), and the endpoints
`GET /api/lookups/address-master`, `GET /api/lookups/tax-id-holders` and `GET /api/leads/check-duplicates`
([API plan](api-plan.md)). Frontend copies of backend values that `contractSync.test.ts` compares are kept.
