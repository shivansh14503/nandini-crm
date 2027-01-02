# Nandini CRM — Database Design

> **Status:** living document, generated from `backend-crm/prisma/schema.prisma` and `prisma/migrations/`. Newest:
> `20270512090000_open_work_count_indexes` (Jira CRM-762: `IX_Activity_status_startAt` also holds `seriesId`, and the new
> `IX_Lead_nextFollowupDate` and `IX_Opportunity_nextFollowupDate`, hand-written with INCLUDE columns, §5), as of
> 2026-12-31. Before it
> `20270511090000_ticket_number_sort` (Jira CRM-761: `Ticket.ticketNumberSort`, the ticket number's sort value, kept by
> a trigger and indexed, §4.7), as of 2026-12-31. Before it
> `20270510090000_search_gram_compression` (Jira CRM-758: `SearchGram`'s two indexes are page-compressed, §4.60), as
> of 2026-12-31. Before it
> `20270509090000_email_owner_indexes` (Jira CRM-755: `EntityEmail`'s four owner indexes also hold `email`, §4.9), as of
> 2026-12-31. Before it
> `20270508090000_foreign_key_indexes` (Jira CRM-754: six plain indexes on foreign key columns that had none, §4.2 and
> §4.4), as of 2026-12-31. Before it
> `20270507090000_hand_over` (Jira CRM-747: the new `HandOver`, §4.65), as of 2026-12-28. Before it
> `20270505090000_employee_location` (Jira CRM-728: the new `LocationPoint` and `LocationState`, §4.64, and
> `Roles.pulseLocation`, §4.1c), as of 2026-12-28. Before it
> `20270504090000_pulse_no_notice` (Jira CRM-721: drops `PulseNoticeAcceptance`; Pulse recording is auto-on for everyone,
> with no staff notice to accept, §4.61), as of 2026-12-28. Before it
> `20270503090000_customer_health_months` (Jira CRM-718: the new `CustomerHealthMonth`, §4.63), as of 2026-12-26. Before it
> `20270502090000_daily_goals` (Jira CRM-713: the new `DailyGoal`, §4.61). Before it
> `20270501090000_unusual_use_alerts` (Jira CRM-712: the new `RecordOpen` and `UserDevice`, §4.62). Before it
> `20270430090000_pulse_rights` (Jira CRM-711: `Roles.pulseView`, `Roles.pulseExport` and the admin area `pulse`, §4.1c).
> Before it `20270429090000_activity_status_start_index` (Jira CRM-710: hand-written index
> `IX_Activity_status_startAt`, §5). Before it `20270428090000_closed_lost_responses` (Jira CRM-708: data only, `Closed Lost` added to every Customer Response's
> `opportunityStages`, Option `metaJson` keys), as of 2026-12-25. Before it
> `20270427090000_lost_customer_response` (data only: lost deals get the Customer Response they were lost on back from the audit log), before it
> `20270426090000_combined_discount_policy` (Jira CRM-696: `ApprovalProcess.exemptAdmins`, §4.55; the `sales.discountPolicy`
> setting in its new shape; `Product.maxDiscount` `No limit` renamed `Exempted`; approval processes of quotations that
> tested only the discount policy deleted, their waiting requests cancelled), as of 2026-12-24. Before it
> `20270425090000_sub_opportunity_document_rights` (Jira CRM-693: data only, `Roles.permissionsJson` gets `delete`, `import`
> and `bulk` for sub-opportunities and `create`, `edit`, `delete`, `import` and `bulk` for documents, as far as each role's
> Opportunities rights and the module's own View go, §4.1c), as of 2026-12-24. Before it
> `20270424090000_edit_after_sub_opportunity` (Jira CRM-694: data only, `editParent` on the Opportunities entry of
> `Roles.permissionsJson` for admin and manager roles, §4.1c), as of 2026-12-24. Before it
> `20270423090000_pulse` (Jira CRM-686: the new `PulseSpan`, `PulseDay` and `PulseNoticeAcceptance` (the last dropped by
> CRM-721), who is using what in
> the CRM, §4.61), as of 2026-12-24. Before it
> `20270422090000_opportunity_needs_approval` (Jira CRM-684: data only, drops the `Needs Approval` status rows of
> opportunities, §4.55), as of 2026-12-23. Before it `20270420090000_updated_at_milliseconds` (Jira CRM-676: data only, §7), as of 2026-12-22. Before it
> `20270419090000_opportunity_closed_won_at` (Jira CRM-671: `Opportunity.closedWonAt`, when a deal was won, filled for
> deals already won, §4.5), as of 2026-12-22. Before it `20270418090000_product_max_discount` (Jira CRM-669: `Product.maxDiscount` (default `Follow the policy`) and
> `Product.maxDiscountPercent`, a product's own line discount limit for the Discount Policy; products field rule), as of
> 2026-12-21. Earlier:
> `20270410090000_sub_opportunity_permissions` (Jira CRM-639: data only, `Roles.permissionsJson` gets a
> `sub-opportunities` entry with the access each role had through Opportunities, §4.1c), as of 2026-12-18. Earlier:
> `20270404090000_user_mailbox` (Jira CRM-615: the new `UserMailbox`, a user's own Gmail for sending, §4.1g), as of
> 2026-12-18. Before it `20270403090000_field_rules_from_code` (Jira CRM-607: the opportunities, development-projects, products, contracts and
> quotations `fieldRules` settings get the rules that replace the last coded conditional fields; no schema change), as of
> 2026-12-17. Before it `20270402090000_user_goals` (Jira CRM-606: the new `UserGoal`, a person's monthly goals on the
> dashboard, §4.50), as of 2026-12-17. Before it `20270401090000_custom_fields_built_in` (Jira CRM-603) and
> `20270331090000_document_number_companies` (Jira CRM-602: `Company.numberCode` (the principal's taken from
> `DocumentSeriesSettings.companyPrefix`, which goes), `DocumentSeries.perCompany`, new `DocumentSeriesSchedule`, §4.13),
> as of 2026-12-17. Before it `20270330090000_document_number_patterns` (Jira CRM-601: `SequenceCounter.prefix` 10 → 60,
> `DocumentSeries.pattern` / `resetPeriod` / `allCaps` replacing the fixed-shape columns, §4.13), as of 2026-12-17.
> Before it `20270327090000_dashboard_personal_layouts` (Jira CRM-596: `Dashboard.defaultPeriod` and the new
> `DashboardPersonalLayout`, each user's own arrangement of a role dashboard, §4.50), as of 2026-12-17. Before it
> `20270326090000_remove_street_and_quotation_leftovers` (Jira CRM-588: drops `Organization.billingStreet` /
> `shippingStreet` (copies of the address) and `Quotation.status` / `quotationSubject` / `notes` / `termsAndConditions`;
> a street held only in the old column is copied into `billingAddress` / `shippingAddress`, old Terms text into an empty
> `termsAndConditionDescription`, and every record whose old values aren't kept elsewhere gets an audit UPDATE entry
> (by `system`, request id `migration:20270326090000`; the default `Draft` status is not logged)), as of 2026-12-17.
> Before it `20270325090000_remove_leftover_columns` (Jira CRM-586: drops the leftover columns no form shows,
> `Opportunity.opportunityName`, `Quotation.quotationTitle` / `opportunity`, `Lead.primaryLatitude` / `otherLongitude`,
> `Organization.billingLatitude` / `shippingLongitude`; a record still holding a value first gets an audit UPDATE entry
> (value → empty, by `system`, source JOB, request id `migration:20270325090000`); `Opportunity_searchGrams` redefined
> without `opportunityName` and opportunities re-indexed), as of 2026-12-17. Before it
> `20270324090000_search_grams_more_fields` (Jira CRM-574: the `<Table>_searchGrams` triggers of Lead, Opportunity,
> Quotation, Organization, Contact, Ticket and Product also index the fields Admin › Global Search can switch on, §4.60;
> no table change), as of 2026-12-16. Before it
> `20270321090000_show_tally_serial` (Jira CRM-537: `Product.showTallySerial`, set Yes where `tallySerialRequired` was
> Yes; products field rule), as of 2026-12-15. Before it `20270320090000_shared_built_in_fields` (Jira CRM-535: `SharedField.isBuiltIn`), as of 2026-12-15. Before it
> `20270316090000_converted_lead_submodules` (Jira CRM-493: data only, a saved `ModuleSetting (<form>, submodules)`
> turns on Organizations / Contacts / Opportunities on leads and Leads on contacts and opportunities, keeping the
> admin's order), as of 2026-12-14. Before it
> `20270315090000_role_bulk_action` (Jira CRM-490: data only, `Roles.permissionsJson` gets `bulk: 'all'` on every module
> where the role may Edit or Delete), as of 2026-12-14. Before it `20270314090000_product_contract_title`. Before it
> `20270313090000_shared_fields` (Jira CRM-471: new `SharedField` table, `FormFieldDefinition.sharedFieldId` with its
> foreign key and index), as of 2026-12-14. Before it
> `20270312090000_sub_opportunities` (Jira CRM-472: `SubOpportunity`, `SubOpportunityLineItem`, §4.5a), as of 2026-12-14.
> Before it `20270311090000_mass_action_undo` (Jira CRM-469: `MassAction.undoOfId` and its index, §4.35), as of 2026-12-14. Before it
> `20270310090000_mass_action_source` (Jira CRM-467: `MassAction.source` and the `(requestedById, status)` index, §4.35),
> as of 2026-12-14. Before it `20270227090000_company_branding` (Jira CRM-417: `Company.logoAssetKey`, `sealAssetKey`, `brandColor`), as of
> 2026-12-11. Before it `20270226090000_field_rules_built_in` (Jira CRM-410: the leads, organizations and opportunities `fieldRules` settings
> get the starting rules that replace the coded conditional fields; no schema change), as of 2026-12-10. Before it
> `20270225090000_field_rules_advance_amount` (Jira CRM-407 / CRM-387: `Opportunity.advanceAmount`, the Opportunities
> `fieldRules` module setting), as of 2026-12-10. Earlier status (160 migrations,
> latest `20270210100000_dashboards` (Jira CRM-322: `Dashboard`, §4.50, and `UserPreference.homeDashboardId`); before it
> `20270210090000_reports` (Jira CRM-314: saved reports, `Report`, §4.49); before it
> `20270209130000_advance_received_system_stage` (Jira CRM-315: Sales Stage Advance Received becomes a system
> option); before it `20270209120000_dev_project_closing` (Jira CRM-311: closing columns, closing files, unique key per
> category); before it `20270209110000_dev_project_versions` (Jira CRM-309); before it
> `20270209100000_dev_project_rights` (Jira CRM-312: Send versions / Test & close rights); before it
> `20270209090000_development_projects` (Jira CRM-307: `DevelopmentProject`, `DevelopmentProjectRequirement`,
> `DevelopmentProjectFile` (§4.48), the Support Team / Developer Team starting roles), as of 2026-12-08; before it
> `20270204090000_quotation_exchange_rate` (Jira CRM-291: `Quotation.exchangeRate`, currency labels turned into
> ISO codes), as of 2026-12-08; before it `20270203090000_web_forms`; before it `20270202090000_drop_quotation_opportunity_synced_at` (Jira CRM-289: drops `Quotation.opportunitySyncedAt`,
> which only served the opportunity drawer's retired "Revise Quote"), as of 2026-12-07; before it
> `20270201090000_indiamart_leads` (Jira CRM-282, §4 `ConnectorRun` / `ConnectorItem`); before it
> `20270131090000_retire_quotation_other_ref_remarks` (Jira CRM-285: quotation Other Ref. and Remarks leave the
> Form Builder, columns kept), as of 2026-12-07; before it `20270128090000_export_field_sets` (export field sets, DAT-05 PR B / Jira CRM-262: new `ExportFieldSet` table,
> §4.42), as of 2026-12-05; before it `20270127090000_role_export_limit` (export limit per role, DAT-05 PR A:
> `Roles.exportRowLimit`, §4.1c); before it `20270126090000_import_mappings` (saved column mappings, DAT-04 PR E: new
> `ImportMapping` table, §4.41); before that `20270125090000_import_runs` (Admin › Data › Import history, DAT-04 PR A: new
> `ImportRun` table, §4.40); before that `20270124090000_record_merge` (record merge, DAT-02: `RecordMerge`,
> `RecordMergeMove`, §4.39) and `20270123090000_duplicate_finder` (duplicate finder, DAT-02: `DuplicateDismissal`, §4.38),
> as of 2026-12-04; before them `20270122090000_duplicate_rule_indexes` (duplicate rules, DAT-01 / Jira CRM-258: eight plain indexes on the
> columns the rules match on, §5; the rules themselves are the company setting `data.duplicateRules`, §4.14
> `ModuleSetting`; no table, no data change), as of 2026-12-04; before it `20270121090000_system_health` (Admin › System Health, DAT-07 / DAT-08 / Jira CRM-255 / CRM-256: new
> `DbSizeSnapshot`, `SystemHealthWarning` and `RestoreDrill` tables, §4.37), as of 2026-12-04; before it
> `20270120090000_security_alerts` (security alerts, SEC-12 / Jira CRM-223: new `SecurityAlert` table, §4.36), as of
> 2026-12-04; before it `20270119090000_quotation_product_category_required` (Jira CRM-253) and `20270118090000_quotation_revisions` (quotation revisions, Jira CRM-235 / 236 / 237 / 250: `Quotation.revisionOfId`,
> `revisionRootId`, `revisionNumber`, `opportunitySyncedAt` (dropped by CRM-289) and two indexes, §4 `Quotation`), as of 2026-12-03; before it
> `20270117090000_quote_stage_unlocked` (data only, CRM-239), as of 2026-12-02; earlier, `20270116090000_audit_impersonator` (Admin › Users › Sign in as, SEC-11c: `AuditLog.impersonatorId` /
> `impersonatedBy` and the `(impersonatedBy, createdAt)` index, §4.16), as of 2026-12-02; earlier,
> `20270115090000_user_import_rows` (Admin › Users › Bulk add, SEC-11b: new `UserImportRows` table, §4.1f), as of 2026-12-02; earlier, `20270114090000_mass_action_subject_user` (Admin › Users leaver record transfer, SEC-11: `MassAction.subjectUserId` + index, `MassAction.moduleCountsJson`, §4.35), as of 2026-12-02; earlier, `20270111090000_mass_actions` (Admin › Data › Mass Update, DAT-03: new `MassAction` table, §4.35), as of 2026-12-02; earlier, `20270109090000_password_history` (Admin › Password & Sign-in, SEC-01: new `PasswordHistory` table, §4.1e); earlier, `20261220100000_roles` (Admin › Roles: new `Roles` table, §4.1c; `Users.Role` now names a row of it; start-up seeding fills it from the role names in use with the access they had), as of 2026-11-27; before it `20261220090000_product_catalog_dropdowns`, data only (Products, Jira CRM-15 / CRM-108: the "Zz Rename Check" custom field of the product form is deleted with its stored values and list cards; new `product_manufacturer` dropdown (Manufacturer) holding the Product Catalog sheet's manufacturers and every manufacturer products carry, and the built-in `manufacturer` field row becomes a `select` linked to it; the sheet's product lines join `shared_product_category` and `Software` joins `product_type`), as of 2026-11-27; before it `20261219100000_product_catalog_fields` (Products: `category` renamed `productCategory`, `taxType` dropped after Tax Type None became Tax Rate 0%, `manufacturer` indexed; the Form Builder's product rows, saved product drawer layouts and table filters follow; the Sale Information section becomes Product Information), as of 2026-11-27; before it `20261217100000_opportunity_organization_text`, data only: the Opportunities form's built-in `organizationName` field row in `FormFieldDefinition` goes from `lookup` to `text` (the form's Organization name is a plain input now; `Opportunity.organizationName` / `organizationId` unchanged, the API still links by name), as of 2026-11-27; before it `20261216110000_booking_video`, booking links' default video meeting (`BookingLink.videoMeeting`); before that `20261216100000_email_logging`, Calendar Phase 4 email logging, with its review fixes; before that `20261215110000_recurring_activities`, Calendar Phase 4 recurring activities; before that `20261215100000_activity_conference`, Calendar Phase 3 P3-1 video meetings; before that `20261215090000_calendar_watch_channels`, Calendar Phase 2 P2-7 webhooks; before that `20261128120000_booking_links`, Calendar Phase 4 booking links; before that `20261128100000_activity_calendar_sync`, Calendar Phase 2 P2-3b, whose columns P2-3c (first-sync backfill) and P2-5 (calendar → CRM pull) use without a migration of their own; P2-6 busy times needed no migration (it reads `Activity` through the existing `[isDeleted, startAt]` index and stores nothing); P2-8 customer meetings from the calendar and replies both ways needed none either (as of 2026-11-27: it writes imported activities into the existing `Activity` organizer / `syncKey` columns, `attendee` rows of `ActivityExternalLink` (`baseJson` `{ self, mine? }`: the reply last agreed with the calendar, and the CRM reply of the owner of a meeting organized outside the CRM) and reads `CalendarSyncUser.importMeetings`; a meeting organized outside the CRM keeps the organizer's `ready` join link in the P3-1 conference columns, read only, and never gets a `seriesId`). Update it in the same change as any schema migration.
> Related: [System design](system-design.md) · [API plan](api-plan.md) · [Build plan](build-plan.md)

---

## 1. Overview

| | |
| --- | --- |
| Engine | Microsoft SQL Server (schema `dbo`) |
| Access | Prisma 7 ORM through `@prisma/adapter-mssql`; a few raw SQL statements (`MERGE` for counters, `sp_getapplock` for locks, `OPENJSON`) |
| Tables | **60** application tables + Prisma's `_prisma_migrations` |
| Owned child tables ("sub tables") | 7: `EntityEmail`, `OpportunityLineItem`, `QuotationLineItem`, `DropdownOption`, `ActivityAttendee`, `UserPhoto`, `UserPreference` |
| Migrations | `backend-crm/prisma/migrations/` (`npm run db:migrate` in dev, `npm run db:deploy` in prod) |
| Seed | `backend-crm/prisma/seed.ts` (`npm run seed`) |

### Tables by domain

| Domain | Tables |
| --- | --- |
| Identity | `Users` (model `User`), `Roles` (Admin › Roles), `SecurityGroups` / `SecurityGroupMembers` (Admin › Security Groups), `UserPhoto` (profile photos), `UserPreference` (My Profile › Notifications), `UserMailbox` (a user's own Gmail for sending), `PushSubscription` (browser notifications), `UserInvites` (set-password links), `PasswordHistory` (replaced password hashes), `UserImportRows` (the user each Bulk add row added) |
| CRM core | `Organization`, `Contact`, `Lead`, `Opportunity`, `Quotation`, `Ticket`, `Contract`, `DevelopmentProject` (with `DevelopmentProjectRequirement`, `DevelopmentProjectFile`, §4.48), `Document`, `Product` |
| Activities & calendar | `Activity`, `ActivityAttendee`, `ActivityExternalLink` (an activity's copy in a connected calendar + push outbox, P2-3b), `ActivitySeries` (a recurring activity's rule; its occurrences are `Activity` rows, Calendar Phase 4) |
| Owned children | `EntityEmail`, `OpportunityLineItem`, `QuotationLineItem` |
| Referral master | `Referral` (Referred By of leads and opportunities) |
| Reference masters | `NatureOfCall`, `Country`, `Subdivision`, `City` |
| Numbering | `DocumentSeriesSettings`, `DocumentSeries`, `SequenceCounter` |
| Customisation | `DropdownCategory`, `DropdownOption`, `FormFieldDefinition`, `SharedField`, `ModuleSetting`, `DrawerLayout`, `DrawerPiece` |
| Automation | `RecordEvents` (record events outbox, §4.34) |
| Admin lists | `Holiday` (Admin › Holidays, shown on the Calendar) |
| Company settings | `CompanyFormatSettings` (Admin › Company formats: date, time and number display) |
| PDF & files | `PdfTemplate`, `PdfTemplateVersion`, `PdfAsset`, `PdfSavedItem`, `RecordFile` |
| Audit & UI state | `AuditLog`, `AuditExport`, `AuditDigest`, `SecurityAlert` (Admin › Audit Log › Alerts, §4.36), `TableFilter`, `ModuleScorecard` |
| Notifications & outgoing mail | `Notification` (navbar bell), `EmailLog` (every email the CRM sends), `PushSubscription` (browser notifications), `CustomerEmailTemplate` / `RecordEmail` (customer emails, COM-01) |
| Email checks | `EmailValidationRun` |
| Data tools | `MassAction` (Admin › Data › Mass Update runs, §4.35) |
| Storage & backups | `DbSizeSnapshot` (daily database size), `SystemHealthWarning` (storage / backup warnings raised), `RestoreDrill` (restore drills logged), Admin › System Health, §4.37 |
| Integrations | `IntegrationProvider` (Admin › Integrations), `CalendarConnection` (an employee's company calendar sync state, P2-2b), `CalendarSyncUser` (admin's per-person calendar choice, P2-2b), `CalendarWatchChannel` (a person's calendar webhook channel, P2-7) |
| Booking links | `BookingLink` (an employee's public scheduling page), `BookingLinkBooking` (one booking made on it), Calendar Phase 4 |

## 2. Design conventions

These rules come from SQL Server's constraints and apply across the schema:

1. **Primary keys:** `NVARCHAR(50)` UUIDs generated by Prisma for business tables. Exceptions: `Users.Id` and
   `City.id` (`INT IDENTITY`), `Country.iso2Code`, `Subdivision.subdivisionCode`, `DocumentSeries.module`,
   `SequenceCounter.prefix`, `DocumentSeriesSettings.id` and `CompanyFormatSettings.id` (always 1).
2. **Business codes:** every core entity has a unique human code (`leadCode`, `accountCode`, `quotationCode`, …)
   issued by the document-series engine. Unique constraints cover deleted rows too, so a code is never reused.
3. **Soft delete:** core entities, `PdfTemplate` and `PdfSavedItem` have `isDeleted` + `deletedAt`.
   Rows are never physically deleted by the app, so foreign keys never block a "delete". `DropdownCategory` uses
   `deletedAt` as a tombstone; `NatureOfCall` uses `isActive`; `DropdownOption.isActive` is always true (archiving was removed, migration `20261120180000_remove_archive`).
4. **No cascade cycles:** SQL Server rejects multiple cascade paths (error 1785). Every cross-entity foreign key is
   `ON DELETE NO ACTION / ON UPDATE NO ACTION`. Only owned children cascade from their single parent.
5. **No scalar arrays:** string lists are stored as JSON in `NVARCHAR(MAX)` columns suffixed `Json`
   (`productCategoryJson`, `communicationTypeJson`, `emailAddressJson`, `contractTypeJson`). Repeating
   objects with their own fields (emails, line items) are child tables.
6. **Custom fields:** each customisable entity has `customDataJson` = `{ "cf_fieldKey": value }`, described by
   `FormFieldDefinition` rows.
7. **Ownership & audit columns:** `createdBy` / `updatedBy` hold **usernames** (not FKs to `Users`), plus `createdAt`
   / `updatedAt`. The owner is `assignedTo`, also a username string.
8. **Denormalised display names:** child records keep the parent's name next to its id (`organizationName` +
   `organizationId`, `contact` + `contactId`, `billingCity` + `billingCityId`) so lists sort and search without
   joins. The app writes renames through to linked live rows in the same transaction.
9. **Unicode:** all text is `NVARCHAR`. String defaults that contain non-ASCII (e.g. `₹` in `currency`) are **not** set
   as DB defaults, because Prisma emits them without the `N` prefix; the API always sets them.
10. **Money:** `DECIMAL(18,2)` (discount percentage on products `DECIMAL(5,2)`). Tax rate is a string (`"18%"`).
11. **Dates:** `DATE` for calendar dates (follow-ups, quotation date, invoice date); `DATETIME2` for timestamps.
    Ticket `dueDate` and Contract `renewalReminderDate` are wall-clock times in `BUSINESS_TIMEZONE` (stored as if
    UTC). The exception is `Activity.startAt` / `endAt` (and `remindAt`): **true UTC instants**, with the zone they
    were entered in kept in `Activity.timeZone`; everything else stays wall-clock. Conversions go through
    `backend-crm/src/utils/zonedTime.ts`.
12. **Column widths** are ≥ the frontend's `FIELD_MAX_LENGTH` (`frontend-crm/src/config/fieldLimits.ts`). Long text columns (descriptions, remarks, notes, terms, reasons, line item description / note, ticket case notes) are `NVARCHAR(MAX)`: long text has no limit (migration `20261227090000_long_text_unlimited`).
13. **Phones** are stored in E.164 (`+919811234567`), `NVARCHAR(20)`. Indian (+91) numbers always have exactly 10 national digits: the phone input stops at 10 (other countries at their longest libphonenumber length) and the API rejects any other length (CRM-271, `NATIONAL_MAX_DIGITS`).

## 3. Entity-relationship diagram

```mermaid
erDiagram
    Organization ||--o{ Organization : "parent of"
    Organization ||--o{ EntityEmail : "corporateEmails"
    Organization ||--o{ Contact : has
    Organization ||--o{ Opportunity : has
    Organization ||--o{ Quotation : has
    Organization ||--o{ Ticket : has
    Organization ||--o{ Contract : has
    Organization ||--o{ Activity : "concerned by"
    Organization ||--o{ CustomerHealthMonth : "health of a month"
    Contact ||--o{ EntityEmail : emailAddress
    Contact ||--o{ Opportunity : "contact for"
    Contact ||--o{ Quotation : "contact for"
    Contact ||--o{ Ticket : "raised by"
    Contact ||--o{ Contract : "contact for"
    Contact ||--o{ Activity : "contact for"
    Contact ||--o{ ActivityAttendee : "invited as"
    Activity ||--o{ ActivityAttendee : attendees
    Activity ||--o{ ActivityExternalLink : "calendar copies"
    ActivitySeries ||--o{ Activity : "occurrences"
    CalendarConnection ||--o{ ActivityExternalLink : "pushes"
    CalendarConnection ||--o{ CalendarWatchChannel : "notifies through"
    Lead ||--o{ EntityEmail : emailAddress
    Referral ||--o{ EntityEmail : emailAddress
    Referral ||--o{ Lead : "referred"
    Referral ||--o{ Opportunity : "referred"
    Lead }o--o| Organization : "converted to"
    Lead }o--o| Contact : "converted to"
    Lead }o--o| Opportunity : "converted to"
    Opportunity ||--o{ OpportunityLineItem : lineItems
    Opportunity ||--o{ Quotation : quotes
    Opportunity ||--o{ Contract : "contracted as"
    Opportunity ||--o| Document : "documented by"
    RecordFile ||--o{ Document : "file of"
    Organization ||--o{ DevelopmentProject : "customer of"
    Contact ||--o{ DevelopmentProject : "contact of"
    DevelopmentProject ||--o{ DevelopmentProjectRequirement : requirements
    DevelopmentProject ||--o{ DevelopmentProjectFile : files
    DevelopmentProject ||--o{ DevelopmentProjectVersion : versions
    DevelopmentProjectVersion ||--o{ DevelopmentProjectFile : "version files"
    DevelopmentProject ||--o{ DevelopmentProjectComment : discussion
    RecordFile ||--o{ DevelopmentProjectFile : "file of"
    Quotation ||--o{ QuotationLineItem : lineItems
    Product ||--o{ OpportunityLineItem : "priced in"
    Product ||--o{ QuotationLineItem : "priced in"
    Country ||--o{ Subdivision : has
    Country ||--o{ City : has
    Subdivision ||--o{ City : has
    City ||--o{ Organization : "billing/shipping city"
    City ||--o{ Lead : "primary/other city"
    City ||--o{ Quotation : "billing/shipping city"
    DropdownCategory ||--o{ DropdownOption : options
    DropdownCategory ||--o{ FormFieldDefinition : "feeds select fields"
    DropdownCategory ||--o{ SharedField : "feeds shared select fields"
    SharedField ||--o{ FormFieldDefinition : "placed on forms"
    Users ||--o| UserPhoto : "profile photo"
    Users ||--o| UserMailbox : "own Gmail for sending"
    Users ||--o| UserPreference : "notification preferences"
    Users ||--o{ Users : "reports to (reportsToId)"
    Dashboard ||--o{ DashboardPersonalLayout : "arranged by a user as"
    Users ||--o{ UserGoal : "monthly goals"
    Users ||--o{ DailyGoal : "daily goals"
    Users ||--o{ PulseSpan : "active and idle time"
    Users ||--o{ PulseDay : "daily totals"
    Users ||--o{ LocationPoint : "was at"
    Users ||--o| LocationState : "answered about location"
    Users ||--o{ RecordOpen : "opened on a day"
    Users ||--o{ UserDevice : "signs in with"
```

Not drawn (no foreign keys, linked by convention):

- `assignedTo` / `createdBy` / `updatedBy` / `changedBy` / `TableFilter.username` → `Users.Username`.
- `AuditLog.entityType + entityId` → any audited row (polymorphic).
- `DocumentSeries.module` → module name; `SequenceCounter.prefix` → series key.
- `CompanyFormatSettings` (one row, `id = 1`) stands alone: it relates to no table.
- `PdfTemplate.documentJson` / `draftJson` may reference `PdfAsset.key` (logo) — deletion of an asset the published document or a draft uses is blocked in code (older `PdfTemplateVersion` rows may lose it).
- `Ticket.natureOfCall` → `NatureOfCall.name` (a name, not an id).
- `Activity.relatedModule + relatedId` → the linked record (a lead, opportunity, contact, organization, quotation,
  ticket or contract; polymorphic, checked by the API). `ActivityAttendee.username` → `Users.Username`.
- `Notification.username` / `EmailLog.toUsername` → `Users.Username`; `Notification.entityModule + entityId` → the
  activity or contract it is about (no foreign key: the row outlives a deleted record and is purged by age).

## 4. Table reference

Column lists below group fields; see `schema.prisma` for exact types and lengths.

### 4.1 `Users`

Pre-existing table kept for compatibility (columns `Id`, `Username`, `Password`, `Role` mapped by Prisma).

| Column | Type | Notes |
| --- | --- | --- |
| `Id` | INT IDENTITY PK | Frontend `User.id: number` |
| `Username` | NVARCHAR(50) UNIQUE | Used everywhere as the owner/creator identifier |
| `Password` | NVARCHAR(255) | bcrypt hash; legacy plain-text values are re-hashed on next login |
| `Role` | NVARCHAR(50) | Default `Sales Executive`. The **name** of a row in `Roles` (§4.1c), matched by `normalizeRole` (case, spacing and dash style ignored). The role's permissions and admin panel switch decide what the user can do (`modules/roles`). Admin › Users picks one of the roles in the table (400 `VALIDATION_ERROR` on `role` for any other name). Renaming a role in Admin › Roles renames it here on every holder; deleting one moves its holders to the role the admin picks |
| `email`, `department` (NVARCHAR(50)) | | `email` is unique in code only (SQL Server allows one NULL in a unique key). Since P2-1 the CRM writes it through `modules/users/userEmail.service.ts` (Admin › Integrations › People, Admin › Users through its in-transaction checks `assertCompanyEmailAllowed` / `assertEmailKeepsConnection` / `assertUserEmailFree`, and the calendar connect auto-fill): trimmed and lower-cased, unique among **active non-group** users (writers serialise on an application lock), a company domain (`activities/calendarSync` `companyDomains`) unless the admin allows another, audited `User UPDATE`. As of 2026-11-26 (P2-2) the database enforces it too: filtered unique index `UX_Users_email` (`WHERE email IS NOT NULL AND isActive = 1 AND isGroupUser = 0`; the migration lower-cases stored emails first and stops on duplicates, pre-check `npm run calendar:check-emails`). While the user has a live calendar connection the address can't be changed or cleared (409 `EMAIL_CONNECTED`; every email writer also takes the user's `calendar-connection:user:<username>` lock, the one the connect takes, so the two can't both pass on stale data); an empty one is filled from the verified company account at connect. Both admin-managed (read-only on My Profile) |
| `fullName` | NVARCHAR(100), default `''` | Display name read everywhere (lookups, audit log, quotation PDFs). A profile write that changes a name sets it to `trim(firstName + ' ' + lastName)` |
| `firstName`, `lastName` | NVARCHAR(100) NULL | Edited on My Profile (name-cased like other person names; together ≤ 99 characters so `fullName` fits). NULL or stale for users created or renamed outside the app: the API then shows them split from `fullName` (`resolveNameParts`) |
| `phone` | NVARCHAR(20) NULL | The **mobile** number (E.164); My Profile calls it Mobile, quotation PDFs print it as the sales person's phone |
| `officePhone` | NVARCHAR(20) NULL | Desk / landline number (E.164), My Profile |
| `signatureAssetKey` | NVARCHAR(80) NULL | PdfAsset key of the user's signature (My Profile › Signature for PDFs); quotation PDFs whose Signature block prints the sales person's signature use it (CRM-428, migration `20270301090000_user_signature`) |
| `passwordChangedAt` | DATETIME2 NULL | Set by `POST /api/auth/change-password` and by using a set-password link; NULL = never changed in this CRM. Sending a reset link leaves it as it is |
| `jobTitle` | NVARCHAR(100) NULL | Free text set in Admin › Users (read-only on My Profile). Not an access rule |
| `reportsToId` | INT NULL, FK → `Users.Id` (NO ACTION / NO ACTION), indexed | The user's manager (Admin › Users "Reports to"). The API refuses the user themselves, anyone below them (no cycles; chain walked up to 50 levels, writers serialise on an application lock), an inactive or group login. Kept when the manager is deactivated. NO ACTION: a user with direct reports can't be deleted |
| `invitePending` | BIT NOT NULL, default 0 | **Invited**: added in Admin › Users and hasn't set a password from the emailed link yet (the stored hash is of a random value nobody knows; sign-in answers `403 INVITE_PENDING`). Cleared when a set-password link is used (`POST /api/auth/invite/accept`). Replaced `mustChangePassword` (2026-11-27) |
| `failedLoginCount` | INT NOT NULL, default 0 | Account lockout (`auth/accountLockout.ts`): wrong passwords in the current run. Back to 0 on a successful sign-in, a password set from a link, an admin unlock, and when a lock is applied |
| `lastFailedLoginAt` | DATETIME2 NULL | When the last wrong password was typed; a run older than the policy window (15 min) starts again from 1 |
| `lockedUntil` | DATETIME2 NULL | Sign-in refused (`423 ACCOUNT_LOCKED`) until then; shown as **Locked** in Admin › Users. NULL or past = not locked. Cleared by "Unlock account" |
| `createdBy` | NVARCHAR(50) NULL | Username of the admin who added the user in Admin › Users; NULL for older users (seed, SQL) |
| `deactivatedAt` | DATETIME2 NULL | When an admin last deactivated the user; NULL again on activation |
| `isActive`, `isGroupUser`, `onLeave`, `lastLoginAt` | | Inactive users can't sign in or be assigned. Set in Admin › Users (`onLeave` is a plain switch). Out-of-office dates live in `UserPreference` (§4.30, set by the user in My Profile); a user is **effectively on leave** when `onLeave` is set or today (business timezone) is in their out-of-office range |

Indexes: `email`, `isActive`, `reportsToId`.

The username is set once (Admin › Users validates `^[a-z0-9][a-z0-9._-]*$`, 3–50, stored lower-cased, unique
case-insensitively) and never changes: records store it as their owner. Users are never deleted by the app, only
deactivated.

Migration `20261126235000_user_admin` (Profile Phase 2) adds `jobTitle`, `reportsToId` (+ index `Users_reportsToId_idx`
and the self foreign key `Users_reportsToId_fkey`), `mustChangePassword` (NOT NULL, default 0), `createdBy` and
`deactivatedAt`. Nothing is backfilled: existing users keep `mustChangePassword = 0` and NULL elsewhere. Writes from
Admin › Users are audited as the acting admin: `CREATE` (a snapshot without any password), `UPDATE` (diff),
`STATUS_CHANGE` (`isActive`) and `PASSWORD_RESET` (retired with temporary passwords; old entries stay readable).

Migration `20261229090000_account_lockout` (2026-11-28) adds `failedLoginCount` (NOT NULL, default 0, constraint
`Users_failedLoginCount_df`), `lastFailedLoginAt` and `lockedUntil` (both NULL). No backfill: every account starts
unlocked. Locks and unlocks are audited (`ACCOUNT_LOCKED`, `ACCOUNT_UNLOCKED`).

Migration `20261217090000_user_invites` (2026-11-27) replaces `mustChangePassword` with `invitePending` (NOT NULL,
default 0, constraint `Users_invitePending_df`): users who still had `mustChangePassword = 1` (a temporary password
they never changed) become Invited (`invitePending = 1`), so their temporary password stops working and an admin
sends them an invite from Admin › Users; then the old column and its default constraint are dropped. It also
creates `UserInvites` (§4.1b).

Migration `20261126230000_user_profile` adds `firstName`, `lastName`, `officePhone` and `passwordChangedAt` (all NULL)
and splits every existing name once: `firstName` = the text before the first space of `LTRIM(RTRIM(fullName))`,
`lastName` = the rest, trimmed (NULL when empty); a blank `fullName` leaves both NULL. `fullName` itself is not
rewritten (`npm run seed` splits the same way, `splitFullName` in `modules/profile/profile.dto.ts`). Writes: the
user's own profile edit (My Profile, audited as a User `UPDATE` with a diff of first / last / full name, mobile and
office phone), sign-in (`lastLoginAt`, legacy password re-hash) and the password change (`passwordHash`,
`passwordChangedAt`, audited as `PASSWORD_CHANGE` with only the timestamp).

### 4.1c `Roles` (Admin › Roles)

Migration `20261220100000_roles` (model `Role`, new table only). Module `backend-crm/src/modules/roles`. One row per
role a user can hold; `Users.Role` stores the role's `name`.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | INT IDENTITY PK | |
| `name` | NVARCHAR(50) UNIQUE | Shown everywhere a role is shown. Unique also by `normalizeRole` (checked in code: `Sales-Executive` clashes with `Sales Executive`) |
| `description` | NVARCHAR(MAX) NULL | Shown on the role card (2 lines); long text, no limit |
| `adminPanel` | BIT NOT NULL, default 0 | Holds at least one admin area (opens the admin panel). Off = no admin access, whatever `adminAreasJson` holds |
| `adminAreasJson` | NVARCHAR(MAX) NULL | Admin areas (SEC-10, migration `20270110090000_role_admin_areas`): NULL with `adminPanel` on = **full admin** (every area, including areas added later: every role that had the admin panel before reads this way); a JSON array of area keys (`users`, `company`, `customization`, `automation`, `sales`, `service`, `channels`, `data`, `monitoring`, `pulse`) = only those. Writes store every area ticked as NULL and none as `adminPanel` 0 |
| `permissionsJson` | NVARCHAR(MAX) NOT NULL | `{ "<module>": { "<action>": "all" \| "group" \| "own" \| "none" } }` (`group` since migration `20261230090000_security_groups`; offered wherever `own` is) for the 13 modules of `PERMISSION_MODULES` (leads, contacts, organizations, opportunities, sub-opportunities, quotations, contracts, tickets, development projects, referrals, activities, documents, products) and the actions each offers (view, create, edit, delete, export, import, bulk: every module has them (sub-opportunities since CRM-639, `20270410090000_sub_opportunity_permissions`, and in full with documents since CRM-693, `20270425090000_sub_opportunity_document_rights`) except development projects, which has no import but `develop` / `test`; opportunities also has `editParent`, Edit after sub-opportunity, CRM-694, `none` while Edit is `none`, given to admin and manager roles by `20270424090000_edit_after_sub_opportunity`; `bulk` since `20270315090000_role_bulk_action`, CRM-490; as of 2026-11-28 a stored role that predates a module's export / import reads it as `none` until an admin turns it on). Read through `normalizePermissions`: a missing or unknown value is `none`, Create / Export / Import / Bulk are only `all` or `none`, the module without an owner (products) only `all` or `none`, and (CRM-480) View is the list only: the other actions don't follow it, except Export, which is `none` while View is `none` |
| `exportRowLimit` | INT NULL | Most rows one list export may hold for the role's users (DAT-05, migration `20270127090000_role_export_limit`); NULL = only the system limit (10,000). Ignored for Super Admin |
| `pulseView` | NVARCHAR(10) NOT NULL, default `team` | Whose activity the role sees in Pulse: `all`, `team` (the people below them in Reports to) or `none` (CRM-711, migration `20270430090000_pulse_rights`: `all` for full admins and roles with the Monitoring area, which also got the area `pulse`; `none` for the others where the old Pulse setting kept managers out). Super Admin always sees everyone |
| `pulseExport` | BIT NOT NULL, default 0 | May export it. Set by the migration only for the roles that see everyone; 0 while `pulseView` is `none` |
| `pulseLocation` | BIT NOT NULL, default 0 | May see and ping where the people it sees are (CRM-728, migration `20270505090000_employee_location`, which set it for the roles that see everyone); 0 while `pulseView` is `none` |
| `isSystem` | BIT NOT NULL, default 0 | Super Admin: always full access and the admin panel whatever the row says; can't be edited, renamed or deleted |
| `createdAt`, `createdBy`, `updatedAt`, `updatedBy` | | |

**Seeding** (`roleSeed.ts`, at API start-up, idempotent). When the table is empty it is filled with the role names
the CRM used to hard-code plus every role a user holds, each with the access its name gave before: `Super Admin`
(system), `Admin` (admin panel, every record), `Administrator` (admin panel, own records), the other every-record
roles of `GLOBAL_ACCESS_ROLES` (every action on every record, no admin panel) and every other name (own records: View / Edit / Delete own, Create,
Export and Import yes; referrals stay viewable by all, as before). After that only `Super Admin` and roles that users hold
but no row matches are added; a role an admin deleted is not brought back. Writes are audited (entity `Role`, module
`roles`, category CONFIG, admin-only in the audit log).

### 4.1d `SecurityGroups` and `SecurityGroupMembers` (Admin › Security Groups)

Migration `20261230090000_security_groups` (models `SecurityGroup`, `SecurityGroupMember`; new tables only, no
backfill). Module `backend-crm/src/modules/security-groups`. Teams / branches read by a role's **Group** level
([system design](system-design.md) › Authorization › Security groups).

`SecurityGroups`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | INT IDENTITY PK | |
| `name` | NVARCHAR(100) UNIQUE | Also unique in any case (checked in code) |
| `description` | NVARCHAR(MAX) NULL | Long text, no limit |
| `parentId` | INT NULL FK → `SecurityGroups.id` (NO ACTION) | The group this one sits under; never a loop (`400 GROUP_CYCLE`). A group with sub-groups can't be deleted (`400 HAS_SUB_GROUPS`). Index `SecurityGroups_parentId_idx` |
| `isActive` | BIT NOT NULL, default 1 | 0 = archived: keeps its members, grants nothing, and cuts off its sub-groups |
| `isHelpdeskTeam` | BIT NOT NULL, default 0 | 1 = the group is a helpdesk team (SVC-01, migration `20270303090000_helpdesk_teams`; Admin › Service setup › Helpdesk Teams): tickets can sit with it (`Ticket.teamId`) |
| `teamLeadId` | INT NULL | The team's lead (`Users.Id`); no FK (a second path to `Users` beside the members' cascade is refused by SQL Server), so a lead who no longer exists reads as none |
| `teamEmail` | NVARCHAR(120) NULL | The team's support address, lower case; unique among teams (checked in code, `409 DUPLICATE_RECORD`) |
| `emailToTicket` | BIT NOT NULL, default 0 | Email to ticket (SVC-02, migration `20270306090000_email_to_ticket`): the support mailbox `teamEmail` is read and opens tickets (§4.57). Needs `teamEmail` |
| `emailAcknowledge` | BIT NOT NULL, default 1 | Send the acknowledgement (template `ticket_acknowledgement`) to the sender of a new email ticket |
| `createdAt`, `createdBy`, `updatedAt`, `updatedBy` | | |

`SecurityGroupMembers`

| Column | Type | Notes |
| --- | --- | --- |
| `groupId` | INT FK → `SecurityGroups.id` (CASCADE) | PK (`groupId`, `userId`) |
| `userId` | INT FK → `Users.Id` (CASCADE) | Index `SecurityGroupMembers_userId_idx`. A user can be in several groups |
| `addedAt`, `addedBy` | DATETIME2, NVARCHAR(50) NULL | |

Writes are audited (entity `SecurityGroup`, module `security-groups`, CONFIG, admin-only). Both tables are read whole
into the role registry snapshot (a few hundred rows at most), never per request.

### 4.1b `UserInvites` (set-password links)

Migration `20261217090000_user_invites` (model `UserInvite`). Module `backend-crm/src/modules/auth` (`invite.token.ts`,
`invite.service.ts`). One row per emailed set-password link: a new user's invite or an admin-sent password reset.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | INT IDENTITY PK | Also orders a user's links (newest wins) |
| `userId` | INT, FK → `Users.Id` **ON DELETE CASCADE** | |
| `tokenHash` | CHAR(64) **UNIQUE** | Hex SHA-256 of the 256-bit token; the token itself is only in the email, never stored or logged |
| `purpose` | NVARCHAR(20) | `invite` (user still Invited), `reset`, or `expired` (SEC-01: handed out by sign-in when the password has expired; 15 minutes, `createdBy` NULL so it doesn't count against the forgot-password limit) |
| `expiresAt` | DATETIME2 | Sent + 72 h (`expired` links: + 15 min) |
| `usedAt` | DATETIME2 NULL | Set once, by a conditional update, when the link sets the password: single use |
| `revokedAt` | DATETIME2 NULL | A newer link was sent, another link was used, the email changed or the user was deactivated |
| `createdAt`, `createdBy` | DATETIME2, NVARCHAR(50) NULL | The admin who sent it |

Index `UserInvites_userId_createdAt_idx`. A link works while `usedAt` and `revokedAt` are NULL and `expiresAt` is in
the future. A row whose email couldn't be sent is deleted again. Rows are kept after use (no retention job yet; they
hold no secret).

### 4.1e `PasswordHistory` (replaced passwords)

Migration `20270109090000_password_history` (model `PasswordHistory`, admin plan SEC-01). Module
`backend-crm/src/modules/auth/passwordHistory.ts`. One row per replaced password, so Admin › Password & Sign-in's
"Remembered passwords" (`historyCount`, 0–12) can refuse a new password that matches one of the last N.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | INT IDENTITY PK | Orders a user's rows (newest first) |
| `userId` | INT, FK → `Users.Id` **ON DELETE CASCADE** | |
| `passwordHash` | NVARCHAR(255) | The bcrypt hash that was replaced (a legacy plain-text row is bcrypt-hashed first): never a password |
| `createdAt` | DATETIME2 | When it was replaced |

Index `PasswordHistory_userId_id_idx`. Written in the transaction that stores the new hash (change password, a reset or
expired link; not an invite, whose hash is of a random secret), under `user:id:<id>`; the newest 12 rows per user are
kept whatever the setting (`PASSWORD_HISTORY_KEEP`), so raising it later covers recent passwords too.

### 4.1f `UserImportRows` (Bulk add: the user each sheet row added)

Migration `20270115090000_user_import_rows` (model `UserImportRow`, SEC-11b, Jira CRM-222). Module
`backend-crm/src/modules/user-admin/userAdmin.import.ts` (with `createUserRecord` in `userAdmin.service.ts`). One row
per user Admin › Users › Bulk add created, so an adding request sent again with the same `importId` (its answer was
lost to a timeout) reports the rows already added instead of adding them twice.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | INT IDENTITY PK | |
| `importId` | NVARCHAR(36) | The dialog's import id (a UUID; also the `requestId` of the import's audit entries) |
| `rowNumber` | INT | The row's line in the uploaded file |
| `userId` | INT, FK → `Users.Id` **ON DELETE CASCADE** | The user the row added |
| `inviteStatus` | NVARCHAR(20) NULL | `sent` / `failed` / `mail_disabled` once the invite was tried; NULL until then |
| `inviteError` | NVARCHAR(500) NULL | Why the invite wasn't sent |
| `createdAt` | DATETIME2 | |

Unique `UserImportRows_importId_rowNumber_key` (`importId`, `rowNumber`); index `UserImportRows_userId_idx`. Inserted
in the transaction that creates the user, under the app lock `user-import-row:<importId>:<rowNumber>` (which also
re-checks for an existing row, so two overlapping requests can't both add it; the API lower-cases `importId`, as app
lock names compare in binary); the invite columns are updated after the email is tried. `importId` comes from the
browser, so a row is reported back only to the admin who created its user (`Users.createdBy`): another admin sending
the same id gets the row refused (409 `IMPORT_ID_IN_USE`), never the user. Kept with the user (a few bytes per
bulk-added user).

### 4.1a `UserPhoto` (profile photos)

Migration `20261126230000_user_profile` (new table). Module `backend-crm/src/modules/profile`. A user's profile photo,
bytes in the database like `RecordFile` / `PdfAsset`: `id` (uuid), `userId` (INT, **UNIQUE**, FK → `Users.Id`
**ON DELETE CASCADE**), `mimeType` (≤ 50, detected from the bytes: PNG, JPEG or WebP), `sizeBytes`, `data`
(VARBINARY(MAX), ≤ 512 KB; the crop dialog sends 256 × 256), `encKeyId` (NVARCHAR(8) NULL), `createdAt`. `data` is encrypted at rest like `RecordFile` (CRM-342: AES-256-GCM with the `FILES_ENCRYPTION_KEY` key `encKeyId`, AAD `UserPhoto:<id>`; `encKeyId` NULL = stored unencrypted, served as is until `npm run files:encrypt`) (migration `20270216090000_photo_asset_encryption`). One row per user; a new upload deletes the
old row and inserts a new one with a **new id** (one transaction, serialized per user with an app lock), so
`/api/user-photos/:id` never changes content and is cached forever. Photo changes are audited on the user
(`UPDATE`, `changes.photo: { from: oldId, to: newId }`). User queries never load the bytes (the profile selects only
`photo.id`).


### 4.1g `UserMailbox` (a user's own Gmail for sending, CRM-615)

One row per user who connected their Gmail, on My Profile › Connected accounts › Gmail sending or in the optional
second step of new-user setup (system design §8.64). No row = not set up (or skipped). Rows go with their user
(`ON DELETE CASCADE`). Migration `20270404090000_user_mailbox`.

| Column | Type | Notes |
| --- | --- | --- |
| `userId` | INT PK, FK → `Users.Id` | Cascade delete |
| `email` | NVARCHAR(120) | Gmail / Google Workspace address, lower case; also the SMTP username (smtp.gmail.com, 587, STARTTLS) |
| `appPasswordEnc` | NVARCHAR(MAX) | Google app password sealed with secretBox (`INTEGRATIONS_ENCRYPTION_KEY`, AAD `UserMailbox:<userId>:appPassword`). Never returned, logged or audited |
| `lastTestAt` / `lastTestOk` / `lastTestMessage` | DATETIME2 NULL / BIT NULL / NVARCHAR(300) NULL | Last sign-in check (on save and on Test connection) |
| `createdAt` / `updatedAt` | DATETIME2 | |
### 4.2 `Organization` (customer accounts)

| Group | Columns |
| --- | --- |
| Identity | `id`, `accountCode` (UNIQUE), `organizationName` (stored UPPERCASE), `mailingName`, `tradeName` |
| Overview | `natureOfBusiness`, `accountStatus` (`Active`/`Inactive`), `inactivityReason`, `typeOfEntity`, `customerType`, `natureOfPartner` (partner organizations only: shown, required and emptied otherwise for `customerType` Partner by a starting Field Rule, CRM-410; list `partner_nature`; migration `20261125170000_org_nature_of_partner`), `sapCodeTallyId`, `showroomBranchCode`, `leadSource`, `referredBy` + `referredById` → `Referral` (NO ACTION) and `partnerCompany` (as on leads, CRM-657: shown, required and emptied otherwise for `leadSource` CA / Reference and Partner by starting Field Rules; migration `20270415090000_organization_lead_source`, index `referredById`), `memberOf`, `parentOrganizationId` → `Organization`, `numberOfEmployees`, `annualTurnover`, `addDescriptionAndScope`, `accountVerified`/`verifiedAt`/`verifiedBy`, `activeAmc`, `activeCloud`, `provideSupport`, `assignedTo` (owner) |
| Billing address | `billingAddress` (the street; the `billingStreet` copy was dropped by CRM-588), `billingCityId` → `City`, `billingCity`, `billingState`, `billingPostalCode`, `billingCountry` |
| Shipping address | same set with `shipping*`, `copyAddressFromBilling` |
| Tax & bank | `registrationType`, `panNumber`, `msmeRegnNumber`, `gstNumber`, `cinNo`, `tanNumber`, `accountName`, `bankName`, `ifscCode`, `accountNo`, `typeOfAccount`, `bankAddress` |
| JSON | `customDataJson` |
| Audit | `createdBy`, `updatedBy`, `createdAt`, `updatedAt`, `isDeleted`, `deletedAt` |

Indexes: `organizationName`, `accountStatus`, `assignedTo`, `gstNumber`, `billingCityId`, `shippingCityId`,
`(isDeleted, createdAt)`, `(isDeleted, accountStatus, assignedTo)`, `(isDeleted, assignedTo, createdAt)`,
`(isDeleted, createdBy, createdAt)` (migration `20270101090000_owner_list_created_by_indexes`, CRM-160).
**Filtered unique index** (raw SQL, not in `schema.prisma`): `Organization_organizationName_live_key` on
`organizationName WHERE isDeleted = 0`. Re-check `prisma migrate diff` after future migrations so Prisma doesn't try
to drop it.

**Parent (CRM-754):** index `(parentOrganizationId)`, the organizations below a parent (migration
`20270508090000_foreign_key_indexes`, which also indexes `FormFieldDefinition.dropdownCategoryId` and
`SharedField.dropdownCategoryId`).

**Merged records (DAT-02, migration `20270123090000_duplicate_finder`):** `mergedIntoId` NVARCHAR(50) NULL (the
surviving record's id; no FK, so a merge chain never blocks a delete), `mergedAt`, `mergedBy`; index `(mergedIntoId)`.
Set only by a record merge (DAT-02 PR 2), on a row that is also `isDeleted = 1`. A merged row is not a deleted row in the
usual sense: a plain restore refuses it (409 `RECORD_MERGED_USE_UNDO`), duplicate checks with scope `all` skip it, and
only the merge's undo brings it back (§6).

**Name keys (DAT-02, same migration):** `nameKey` / `tradeNameKey` NVARCHAR(450) NULL, indexed: `companyNameKey()` of
`organizationName` / `tradeName` (the duplicate rules' company-name key: "ABC Pvt Ltd" → "abc private limited"; null
for a blank name). Wider than the 200-character names because a key can grow ("&" → " and ", "Tech" → "technologies");
`organizationNameKeys` cuts it to 450 characters (`ORG_NAME_KEY_MAX`, 900 bytes, under the index key limit), the same way
on every save and in the backfill. Written by `toOrganizationData` on every create, update, import and lead conversion (a static test,
`organizationNameKey.test.ts`, keeps every organization write that can change a name on that path). Rows saved before
the migration stay NULL until `npm run orgs:namekeys -- --apply`; re-run it whenever `canonicalizeOrgName` changes, as
stored keys then go stale. Only the duplicate finder's "Same company name" groups read them.

### 4.3 `Contact`

`id`, `contactCode` (UNIQUE), `name`, `organizationName` + `organizationId` → `Organization`, `mobile` (required),
`officePhone`, `phone3`–`phone5`, `assignedTo`, `isPrimaryContact`, `designation`, `department`, `leftJob`,
`communicationTypeJson` (string[]), `doNotCall`, `addDescription`, `customDataJson`, audit/soft-delete columns.
Emails live in `EntityEmail`.

Indexes: `organizationId`, `mobile`, `name`, `assignedTo`, `(isDeleted, createdAt)`, `(isDeleted, assignedTo, createdAt)`,
`(isDeleted, createdBy, createdAt)` (migration `20270101090000_owner_list_created_by_indexes`, CRM-160).

**Merged records (DAT-02):** `mergedIntoId`, `mergedAt`, `mergedBy`; index `(mergedIntoId)`. As on `Organization` (§4.2).

### 4.4 `Lead`

| Group | Columns |
| --- | --- |
| Identity | `id`, `leadCode` (UNIQUE), `name`, `mobile`, `otherPhone`, `mailingName`, `tradeName`, `organizationName`, `designation`, `department` |
| Qualification | `leadSource`, `leadType` (Lead Type: admin dropdown `lead_type`, e.g. Inbound / Outbound / Marketing), `rating` (Rating: `Hot` / `Warm` / `Cold`, set by the system and never on a form — not a form-builder field), `status` (default `New`), `productCategoryJson`, `followupType`, `customerResponse` (latest follow-up outcome from the leads' own list `lead_customer_response`, option meta `ratingRule`; opportunities have their own `opportunity_customer_response` with `opportunityStages` / `noFollowUp`. History: migration `20261125220000_shared_customer_response` had merged them into one shared list; start-up seeding (`customerResponseSplit.ts`) splits that list again, copying the admin's options to each module, and the old row becomes `activity_customer_response`. Each module's Customer Response is its own field, never linked as a shared field), `nextFollowupDate` (DATE), `nextFollowupTime`, `registrationType`, `gstNumber`, `turnover`, `noOfEmployee`, `referredBy` (shown, and required, when `leadSource` is CA or Reference: the name of the linked Referral) + `referredById` → `Referral` (NO ACTION, migration `20261125230000_referrals`; NULL for a value typed before that migration, which is kept as it is), `partnerCompany` (set, and required, when `leadSource` is Partner: the name of an organization whose Customer Type is Partner, picked in the organization picker; migration `20261125210000_lead_partner_company`, which replaced the short-lived `natureOfPartner` column of `20261125180000_lead_source_details`), `assignedTo`, `remarks`, `description` |
| Addresses | `primary*` (with `primaryCityId` → `City`), `other*` (with `otherCityId`), `copyAddressFromLeft` |
| Conversion | `convertedAt`, `convertedBy`, `convertedOrganizationId`, `convertedContactId`, `convertedOpportunityId` (FKs) — set only by the convert endpoint |
| Other | `customDataJson`, audit/soft-delete columns |

Status `Converted` is a system option: it can only be set by conversion and can never be left.
Indexes: `status`, `rating`, `assignedTo`, `mobile`, `nextFollowupDate`, `primaryCityId`, `otherCityId`,
`(isDeleted, createdAt)`, `(isDeleted, assignedTo, createdAt)`, `(isDeleted, createdBy, createdAt)` (migration
`20261231100000_lead_created_by_index`, CRM-152: the "created by me" half of row-level access in the server-side list).
Migration `20261120200000_lead_rating` added `rating` and moved any `Hot` / `Warm` / `Cold` still stored in `leadType` into it.
Rating bookkeeping ([lead-rating-rules.md](lead-rating-rules.md), migration `20261121090000_lead_rating_rules`):
`ratingReason` (why, NVARCHAR(200)), `unansweredCalls` (INT, default 0: consecutive "Unanswered calls" responses),
`ratingAgeingFrom` (DATE, indexed) + `ratingAgeingJson` (`{ limits: { hot, warm }, response }`): set only while the
Rating ages under a "Days since response" rule; the nightly job reads them. `nextFollowupDate` is now a locked,
required field for leads (closed leads have none).
**Merged records (DAT-02):** `mergedIntoId`, `mergedAt`, `mergedBy`; index `(mergedIntoId)`. As on `Organization` (§4.2).
**Converted into (CRM-754):** `convertedOrganizationId`, `convertedContactId` and `convertedOpportunityId` each have an
index (migration `20270508090000_foreign_key_indexes`): the Related panels of an organization, a contact and an
opportunity list the leads converted into them, and an organization's Customers submodule (CRM-659) reads the
organizations that a partner's leads became. Without the index that read could scan every lead for each organization.
**Follow-ups due (CRM-762):** hand-written `IX_Lead_nextFollowupDate (isDeleted, nextFollowupDate) INCLUDE (assignedTo,
status, followupType)` (migration `20270512090000_open_work_count_indexes`; Prisma can't model INCLUDE columns, so it is
not in the schema file). Employee 360 counts everybody's follow-ups due from it alone, and Pulse reads a person's (§5).
`Opportunity` has the same index with `salesStage`.

### 4.5 `Opportunity` and `OpportunityLineItem`

`Opportunity`: `opportunityCode` (UNIQUE), `productCategoryJson`, `contact`/`contactId`,
`organizationName`/`organizationId`, `contactNumber` (optional), `contactEmail`, `referredBy` + `referredById` / `partnerCompany` (as on leads: required for Lead Source CA / Reference and Partner), `type`, `salesStage`, `leadSource`,
`leadGivenBy`, `nextFollowupDate`/`Time`, `followupType`, `customerResponse` (as on leads; NULL / empty at Closed Won, at Closed Lost the one the
deal was lost on, given back to older lost deals from the audit log by migration `20270427090000_lost_customer_response`), `remarks`, `description`, `assignedTo`,
billing (`invoiceNo`, `invoiceDate`; `tallySerialNo` is legacy since CRM-390: the serial is on each line item, the
column keeps only the value of an opportunity that had no line item when migration
`20270224090000_line_item_tally_serials` moved the others to their first line, and is never written), `commission` (fixed `Yes` / `No`; NULL until picked when the admin's dropdown has no default option, CRM-495) with
`commissionAmount` (DECIMAL(18,2), shown and required above 0 while `Yes` and emptied otherwise by starting Field Rules, CRM-410), `advanceAmount` (DECIMAL(18,2) NULL, Jira CRM-387 / migration `20270225090000_field_rules_advance_amount`: shown, required and capped at Actual (Before Tax) by the Field Rules, not by the column), `commissionType` (fixed `Self` /
`Other` while `Yes`; not editable: always `Self` up to 1,000 and `Other` above, set by the API from the amount), the commission payee's bank details shown, required and
kept only while `Other` (starting Field Rule) (`accountName`, `accountNo`, `bankName`, `ifscCode`, `panNumber`: the Organization columns' sizes and
rules), documentation (`addDocument` fixed `Yes` / `No`, set to `Yes` and locked at Sales Stage `PO` by a starting Field Rule; while `Yes` the opportunity
has a `Document` row (§4.24) with Document No, Document Date and the file, which the API returns on the
opportunity as `documentNo`, `documentDate`, `documentFile`; `No` deletes it), totals (`lumpSumDiscount`,
`totalAmount` (Gross Amount), `totalDiscount`, `subtotal` (Total Taxable Amount), `actualBeforeTax` (Total Taxable
Amount − Lump Sum Discount), `totalTax` (GST), `gstType` (NVARCHAR(10) NULL: `IGST`, `CGST_SGST`, or NULL = plain
GST because no Company State or no customer state (shipping, else billing) was known when it was saved; CRM-168), `roundOff` (BIT, default 1: the Round Off checkbox),
`roundOffAmount` (signed: what rounding the Grand Total to the rupee added or took off), `grandTotal` — recomputed
server-side to the paisa, see "Summary Breakdown" below), `customDataJson`, audit/soft-delete. An opportunity has no currency (its amounts are in ₹):
`currency` and `groupName` were dropped by `20261221090000_line_items` (Jira CRM-111).

`closedWonAt` (DATETIME2 NULL, label Closed Won On, Jira CRM-671): when the deal was won. The system sets it with the
Sales Stage (`opportunity.closedWon.ts`): the moment it becomes Closed Won, kept while it stays there, NULL in any other
stage; a deal created already won takes its Invoice Date (start of that business day) when that has come. Migration
`20270419090000_opportunity_closed_won_at` filled it for deals already won: the audit log's latest move to Closed Won,
else the Invoice Date, else the day it was created as won, else the day it was last changed.

`OpportunityLineItem` (owned, cascades from `Opportunity`; Jira CRM-111): `productId` → `Product` (nullable),
`productName` (snapshot, label Product), `quantity` (≥ 1), `rate` (DECIMAL(18,2), the product's MRP, or typed for a
product without one), `grossAmount` (= quantity × rate), `discount` (as entered: a percentage 0–100, or an amount off
the line up to the gross amount), `discountType` (NVARCHAR(20), `percentage` (default) or `amount`; migration
`20261222090000_line_item_discount_type`, existing lines `percentage`), `discountAmount` (= gross × discount %, or the
amount), `taxRate` (GST, a `product_tax_rate` option such as `18%`; the product's Tax Rate when it has one),
`taxableAmount` (= gross − discount amount), `description`, `note`, `tallySerialNo` (NVARCHAR(1000), CRM-390: 9 digits
starting with 7, checked by the API except a value already saved; shown when the product's `showTallySerial` is
`Yes` (CRM-537) and required at every save when its `tallySerialRequired` is `Yes` too, CRM-445; several comma separated when its `multipleTallySerials` is `Yes`, CRM-443,
migration `20270307090000_multiple_tally_serials`; `QuotationLineItem` has none), `sortOrder`. The three amounts are DECIMAL(18,2)
(default 0) and always computed by the API (`modules/shared/lineItemMath.ts`, mirrored by the frontend's
`lib/line-items`). Only `discount`, `description` and `note` may be empty. Totals: Gross Amount = Σ gross, Discount = Σ
discount amount, Taxable Amount = Σ taxable, GST = Σ taxable × rate, Grand Total = max(0, taxable + GST − lump sum
discount), all rounded to whole rupees. Migration `20261221090000_line_items` renamed `amount` → `rate`, turned
per-unit (`direct`) discounts into percentages, normalized `GST 18%` / `--None--` to `18%` / `0%`, filled the new
amounts and dropped the old `discountType` (`percentage` / `direct`), `salePrice`, `taxAmount` and `total`.

Indexes: `organizationId`, `contactId`, `salesStage`, `assignedTo`, `nextFollowupDate`, `(isDeleted, closedWonAt)`,
scoped-list composites (`(isDeleted, assignedTo | createdBy, createdAt)`, §5);
line items on `opportunityId` and (`productId`, `opportunityId`) (migration `20261218090000_product_usage_index`, which
replaced the single-column `productId` index: product usage counts read distinct product / opportunity pairs).

### 4.5a `SubOpportunity` and `SubOpportunityLineItem` (Jira CRM-472, plan CRM-389)

An invoice raised against part of an opportunity's line items (e.g. the finished half of a product). Migration
`20270312090000_sub_opportunities`. The parent opportunity is never reduced: it stays the whole deal, and sub-opportunities
never count in opportunity totals, scorecards, dashboards or the pipeline.

`SubOpportunity`: `subOpportunityCode` (UNIQUE, NVARCHAR(60): the next number of the Sub-opportunities document series
(CRM-592), or without one the parent's number + `-S<sequence>`, e.g. `OPP-0042-S1`;
numbers aren't reused), `opportunityId` → `Opportunity` (NO ACTION), `sequence` (INT,
UNIQUE with `opportunityId`), `status` (NVARCHAR(20): `In Process` (default) / `Closed Won`, CRM-619), `invoiceNo` (NVARCHAR(30)),
`invoiceDate` (DATE), `closedWonAt` / `closedWonBy`, `productCategoryJson` (the parent's Product Category values its lines still hold), `frozenDetailsJson`
(NVARCHAR(MAX): the parent's details (organization, contact, addresses, owner…) as they were at Mark as Closed Won; NULL
while In Process, which shows the parent's current details), the opportunity's totals columns (`lumpSumDiscount` (its share of
the parent's), `totalAmount`, `totalDiscount`, `subtotal`, `actualBeforeTax`, `gstType` and `roundOff` (the parent's),
`totalTax`, `roundOffAmount`, `grandTotal`), audit columns and soft delete (CRM-693: a deleted one no longer bills
its lines and can be restored from the Recycle Bin while they are still free; it can't be cancelled, CRM-624: `isDeleted`
is also set on the rows that were Cancelled before migration
`20270406090000_remove_sub_opportunity_cancel`, which gave each a DELETE audit entry with its cancellation details and
dropped `cancellationReason` / `cancelledAt` / `cancelledBy`). No owner column: its owner is the parent's.
Indexes: (`isDeleted`, `status`, `createdAt`), `invoiceNo`.

`SubOpportunityLineItem` (cascades from `SubOpportunity`): `parentLineItemId` (the `OpportunityLineItem` it bills; no
foreign key, so a deleted record's lines don't hold the parent line), `billBy` (NVARCHAR(10), default `quantity`;
`amount` for a line split by amount, CRM-614: the parent line's product has Product Type Service; such a line is
Quantity 1 × Rate = the amount billed), then the `OpportunityLineItem` columns
(`productId`, `productName`, `quantity` (> 0, at most what is left on the parent line), `rate`, `grossAmount`,
`discount`, `discountType`, `discountAmount`, `taxRate`, `taxableAmount`, `description`, `note`, `tallySerialNo`,
`sortOrder`). Indexes: `subOpportunityId`, `parentLineItemId`.

Migration `20270405090000_sub_opportunity_status_bill_by` (CRM-619 / CRM-614) renamed the statuses (Draft → In Process,
Invoiced → Closed Won) and `invoicedAt` / `invoicedBy` → `closedWonAt` / `closedWonBy` (also in saved Sub-opportunities
reports), added `billBy`, and made Product Type option **Service** a system option (kept, active, can't be removed).

Since CRM-472 an opportunity save keeps its line items' ids (lines it still sends are updated, new ones created, the
rest deleted) instead of deleting and re-creating them all, so `parentLineItemId` stays valid.

### 4.6 `Quotation` and `QuotationLineItem`

`Quotation`: `quotationCode` (UNIQUE; a revision's is `<original code>-R<n>`), **revisions** (Jira CRM-235 / CRM-236 /
CRM-237, migration `20270118090000_quotation_revisions`): `revisionOfId` (the version this one revises; NULL on an
original; no FK, soft deletes), `revisionRootId` (the chain's original; NULL on the original itself), `revisionNumber`
(INT NOT NULL DEFAULT 0: 0 original, 1 = R1…; numbers of deleted versions are never reused), indexes
`Quotation_revisionOfId_idx` and `Quotation_revisionRootId_idx` (the CRM-250 column `opportunitySyncedAt` was dropped
by migration `20270202090000_drop_quotation_opportunity_synced_at`, CRM-289, with the drawer's "Revise Quote"), the opportunity link is `opportunityId` (the retired CRM-105 columns `quotationTitle` / `opportunity` were dropped by migration `20270325090000_remove_leftover_columns`, CRM-586), `quoteStage` (default `Draft`; set only by `quotation.stageRules.ts`, CRM-102 / CRM-246, never by a user: `Revised` when a newer quotation is made for the same opportunity, Negotiation / On Hold / Confirmed / Closed Lost when the opportunity moves to Negotiation / On Hold / Closed Won / Closed Lost; `quote_stage` has six built-in options, Draft / Negotiation / Confirmed / On Hold / Closed Lost / Revised, no longer system options since CRM-239 (migration `20270117090000_quote_stage_unlocked`): an admin may rename / delete / add them, and each built-in option's `metaJson.quoteStageRule` (`draft` … `revised`) is what the rules match, so a renamed option keeps its rule; migration `20270113090000_quote_stage_auto_options` renamed `Revised Quote` to `Revised` and moved quotations on removed stages (Delivered, Closed Accepted, Closed Dead) to their opportunity's stage, else Confirmed / Closed Lost / Draft), `quotationDate`,
`validUntil` (worked out from the date and `validationPeriod`; locked on the form, CRM-285), `validationPeriod`,
`remarks` / `otherRef` (retired from the form, Form Builder and imports by CRM-285: migration
`20270131090000_retire_quotation_other_ref_remarks` removed their Form Builder rows; old values kept and still shown
and printed, new quotations leave them NULL), terms (`termsAndCondition`, `termsAndConditionDescription`),
payment terms, `assignedTo`, `opportunityId` → `Opportunity`, `company`,
`preparedFor` (a CRM user's full name, picked from an autocomplete of users; older rows may hold free text such as
`Customer`; migration `20270106090000_quotation_prepared_for_user_lookup` made its Form Builder row a lookup, Jira
CRM-96), `productCategoryJson` (string[] as JSON: starts as the linked opportunity's Product Category and is edited on the
quotation forms, the line items following it, Jira CRM-253; imports, and saves that don't send it, copy the
opportunity's on create or relink; migration `20270105090000_quotation_product_category` added it and filled existing
quotations from their opportunity, Jira CRM-190; `20270119090000_quotation_product_category_required` made its Form
Builder field required by default, like the opportunity's),
`currency` (ISO code, e.g. `INR`, `USD`; migration `20270204090000_quotation_exchange_rate` turned the old labels such as `US Dollar: $` into codes, CRM-291), `exchangeRate` (DECIMAL(18,6) NULL: rupees for one unit, 1 for INR; kept to 2 decimals, 6 below ₹1, since CRM-382 (migration `20270223100000_exchange_rate_two_decimals` rounded older ones); NULL on an older non-INR quotation; a quotation outside INR has no GST: lines at `0%`, `gstType` NULL), totals
(same set as Opportunity), customer snapshot (`organizationName`/`Id`, `contact`/`Id`,
`contactNumber`, `contactEmail`, `mailingName`, `gstNumber`), billing address (required) and shipping address (with city
FKs) (the legacy alias columns `status`, `quotationSubject`, `notes` and `termsAndConditions` were dropped by migration
`20270326090000_remove_street_and_quotation_leftovers`, CRM-588), `customDataJson`,
audit/soft-delete. Migration `20270102090000_quotation_overview_cleanup` (Payment Terms Custom percentages, three
stages) was undone by `20270103090000_revert_quotation_overview_cleanup` when PR #152 was reverted; quotations it had moved
to On Hold stay there.

`QuotationLineItem`: same shape and rules as `OpportunityLineItem`, cascades from `Quotation`; a quotation needs at
least one line. `groupName` was dropped by `20261221090000_line_items`.

**Summary Breakdown (Jira CRM-111, migration `20261223090000_line_item_summary`).** Opportunities and quotations work
out their totals with one shared module (`backend-crm/src/modules/shared/lineItemMath.ts`, mirrored byte for byte in
`frontend-crm/src/lib/line-items/lineItemMath.ts`), in integer paisa:

1. `subtotal` (Total Taxable Amount) = Σ line `taxableAmount`; `lumpSumDiscount` (at most the subtotal, else `400`).
2. `actualBeforeTax` = subtotal − lump sum. The lump sum is shared across the GST rates in proportion to their taxable
   amounts (largest remainder, so the shares add up to it exactly).
3. GST per rate on its share: `IGST` = rate × base when the customer's state differs from the Company State
   (`CompanySettings`), `CGST_SGST` = half the rate × base twice (each rounded) when it is the same or the customer has
   none, plain GST when no Company State is set. The customer's state is the shipping state, else the billing state
   (the billing one when "copy address from billing" is on): a quotation's own address, an opportunity's
   organization's. States compare ignoring case and accents, with ISO codes (`IN-GJ`) and old names (`Orissa`) accepted.
   The Summary Breakdown (form, view page, drawers, PDF) never splits GST by rate or shows a percentage: one
   `Add: IGST` row, or one `Add: CGST` and one `Add: SGST` row (`Add: GST` while the state is unknown), each the sum
   over every rate, so CGST + SGST equal `totalTax` exactly (Jira CRM-184). Nothing new is stored; old records show
   the same way.
4. `grandTotal` = actual + GST, rounded to the nearest rupee (0.50 up) while `roundOff` is on; `roundOffAmount` holds
   the difference.

`gstType` is a snapshot taken on every save, so a later Company State change doesn't move saved totals; the one
exception is records saved while no Company State was set (`gstType` NULL), which take the split when an admin first
saves one. The migration adds the four columns (existing rows `roundOff = 1`, `actualBeforeTax = max(subtotal −
lumpSumDiscount, 0)`); on the first start after it, the API recomputes every opportunity and quotation (and their line
amounts) with this math once (`ModuleSetting (system, lineItemSummaryTotals)` marks it done), keeping `updatedAt`.

### 4.6a `CompanySettings` (Admin › Company Details)

Same migration. Module `backend-crm/src/modules/company-settings`. **Single row, `id = 1`**, written by the first save.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | INT PK | Always 1 |
| `companyState` | NVARCHAR(80), default `''` | Our company's Indian state or union territory (canonical name from the address master); `''` = not set. Follows the principal company's State |
| `fyStartMonth` | INT, default `4` | Month the financial year starts, 1-12 (ORG-01, migration `20270205090000_company_profile`, moved here from `DocumentSeriesSettings` with its value). Document Series numbering reads it |
| `logoData` | VARBINARY(MAX) NULL | The company logo (PNG / JPEG / WebP, at most 1 MB; ORG-01). NULL = the built-in logo. Never in the cached row: read on its own, held in process memory per version |
| `logoMimeType` / `logoFileName` | NVARCHAR(20) / NVARCHAR(200) NULL | The logo's type (detected from its bytes) and the uploaded file's name |
| `logoUpdatedAt` | DATETIME2 NULL | Upload time; its milliseconds are the logo's version (`?v=` in its URL, PDF cache keys) |
| `updatedBy` | NVARCHAR(50) NULL | Username of the last admin who saved |
| `updatedAt` | DATETIME2 | |

Saves are audited as `CompanySettings UPDATE` (entity id `company-settings`, audit module `company-settings`, CONFIG):
`companyState`, `fyStartMonth` and `logo` (file name from / to) changes.

### 4.6b `Company` (Admin › Company Details: principal and branch companies, Jira CRM-195)

Migration `20270106090000_companies`. Our own companies: exactly one `principal` (the head office) and any number of
`branch` companies. Each company is an option of the quotation's Issuing Company dropdown (`quote_company`), matched by
name and kept in step by `company.service.ts` (system option, active while the company is, default = the principal);
`Quotation.company` stores the name. At start-up, while the table is empty, one row is created per active Issuing
Company option (the default option, else the first, becomes the principal and takes `CompanySettings.companyState`).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `kind` | NVARCHAR(20) | `principal` \| `branch` |
| `companyName` | NVARCHAR(200) UNIQUE | The Issuing Company option's value |
| `gstNumber` / `pan` | NVARCHAR(15) / NVARCHAR(10) NULL | Uppercased, format-checked (the GST Number also its state code and check digit). `gstNumber` was `gstin` until migration `20270323090000_gst_number_everywhere` (CRM-573, renamed with its values) |
| `phone` / `email` / `website` | NVARCHAR(16) / (120) / (255) NULL | Phone in E.164 |
| `address` | NVARCHAR(250) NULL | Short multi-line street address (not long text) |
| `numberCode` | NVARCHAR(10) NULL | What `{company}` writes in document numbers (CRM-602, migration `20270331090000_document_number_companies`, which gave the principal company the old `DocumentSeriesSettings.companyPrefix`): letters and digits, uppercased, unique among the companies (checked by the server, case-insensitive). Quotations write their issuing company's, every other record the principal's; it also names a quotation's per-company counter |
| `logoAssetKey` / `sealAssetKey` / `brandColor` | NVARCHAR(80) / (80) / (7) NULL | Branding its PDFs print with (CRM-417): `PdfAsset.key` of the logo and of the seal, and a hex colour. NULL = the PDF template's own. A `PdfAsset` a company points at can't be deleted |
| `city` / `state` / `postalCode` | NVARCHAR(80) / (80) / (6) NULL | India only: state from the address master, 6-digit PIN. The principal's state mirrors `CompanySettings.companyState` (the GST source of truth, read from there) |
| `isActive` | BIT, default 1 | Inactive branches leave the dropdown; the principal is always active |
| `sortOrder` | INT | Principal first, then branches in the order added |
| `createdBy` / `updatedBy` / `createdAt` / `updatedAt` | | |

Writes are audited as `Company CREATE / UPDATE` (entity id = the company id, audit module `company-settings`, CONFIG).

### 4.6c `CompanyBankAccount` (a company's bank accounts, Jira CRM-350)

Migration `20270218090000_company_bank_accounts`. Any number per company (at most 20), edited in Admin › Company
Details › Edit company and saved with the company (the list replaces the stored one; `ON DELETE CASCADE` from
`Company`). A quotation PDF's Bank Details block prints the issuing company's default account or all its active ones;
the Company Bank fields (`company.bank.*`) print the default. Column names and widths match the Organization's bank
fields.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `companyId` | NVARCHAR(50) FK → `Company` | Cascade delete |
| `accountName` / `bankName` / `accountNo` | NVARCHAR(200) / (100) / (18) | Required. Account No: 6-18 letters or digits, uppercased |
| `ifscCode` / `swiftCode` | NVARCHAR(11) NULL | Uppercased, format-checked (IFSC 11 characters, SWIFT 8 or 11). IFSC Code is required on every save (CRM-351); the column stays NULL-able for accounts saved before that |
| `typeOfAccount` | NVARCHAR(30) NULL | The Organization form's Type Of Account options |
| `bankAddress` | NVARCHAR(250) NULL | Branch and its address; required on every save (CRM-351), NULL-able as above |
| `upiId` | NVARCHAR(100) NULL | `handle@provider`, lowercased |
| `isDefault` | BIT, default 0 | Exactly one active account is the default while the company has any (`withOneDefault`: the first marked, else the first active one) |
| `isActive` | BIT, default 1 | Inactive accounts never print |
| `sortOrder` | INT | The admin's drag-and-drop order (10, 20, …) |
| `createdAt` / `updatedAt` | | |

Index `(companyId, sortOrder)`. Changes are audited on the company's `Company UPDATE` as one `bankAccounts` change
("HDFC Bank ••••5678 (default); …", account numbers masked).

### 4.6d `CompanyPdfTemplate` (which Quotation PDF templates a company uses, Jira CRM-359)

Migration `20270220090000_company_pdf_templates` (it moved each company's one `Company.quotationPdfTemplateId` of
CRM-355 / CRM-358 into a row here and dropped that column). Many to many, edited in Admin › PDF Templates' Companies
column (`PUT /api/pdf-templates/:id/companies`). A quotation's Print / PDF menu lists its issuing company's active
templates (every active one when it has none) and starts on the first by name (no default template, CRM-451).

| Column | Type | Notes |
| --- | --- | --- |
| `companyId` | NVARCHAR(50) FK → `Company` | PK part; cascade delete |
| `templateId` | NVARCHAR(50) FK → `PdfTemplate` | PK part; cascade delete (templates are soft-deleted, so links to a deleted template stay but never print) |
| `createdAt` | DATETIME2 | |

Index `templateId`. Changes are audited per company as `Company UPDATE` (`quotationPdfTemplates: { added | removed }`).

Indexes: `opportunityId`, `organizationId`, `contactId`, `quoteStage`, `assignedTo`, city ids, scoped-list composites
(`(isDeleted, assignedTo | createdBy, createdAt)`, §5).

### 4.7 `Ticket` (support)

`ticketNumber` (UNIQUE), `ticketNumberSort`, `amcFlag`, `cloudFlag`, `ticketSubject`, `organizationName`/`Id`,
`contact` + `contactId`, `contactNumber`, `contactEmail`, `ticketPriority`, `source`, `supportType`, `supportMode`,
`natureOfCall` (name from `NatureOfCall`), `ticketStatus` (default `New`), `dueDate` (DATETIME), `problemReported`,
`problemObserved`, `resolution`, `reasonForEscalatedCalls`, `rca`, `addDescription`, `accountAddress`, `leftJob`,
`assignedTo`, `teamId`, `customDataJson`, audit/soft-delete.

`teamId` (INT NULL FK → `SecurityGroups.id`, NO ACTION; SVC-01, migration `20270303090000_helpdesk_teams`) is the
helpdesk team the ticket is with. `assignedTo` stays NOT NULL and is `''` while the ticket waits in its team's queue
with nobody on it (allowed only with a team). Deleting the group clears `teamId` in code first.

`ticketNumberSort` (DECIMAL(38, 0) NOT NULL, default 0; CRM-761, migration `20270511090000_ticket_number_sort`) is
what a sort by ticket number sorts by: every digit of `ticketNumber`, in order, read as one number (`TKT-0042` = 42,
`2026-27/0042` = 2026270042; 0 with no digit or more than 38), so `TKT-10000` follows `TKT-9999` whatever the
Document Series pattern puts around the digits. **Never written by the app**: the `AFTER INSERT, UPDATE` trigger
`Ticket_ticketNumberSort` sets it through the scalar function `dbo.digitsAsNumber(text)` whenever the number is written
(an update that doesn't write the number ends at the trigger's first line), so a ticket added by a script is right
too. The migration fills it for existing tickets. Until then the Tickets list (which opens sorted by number, newest
first) worked the value out for every ticket on every request: 0.7 to 0.8 s a page at 30,000 tickets, now 0.03 s.

Indexes: `ticketStatus`, `ticketPriority`, `assignedTo`, `dueDate`, `organizationId`, `contactId`,
`(teamId, assignedTo)`, `(isDeleted, ticketNumberSort DESC)` (the list's own order: its first page is read off the
index in order, the id that breaks ties being part of every index), scoped composites
(`(isDeleted, assignedTo | createdBy, createdAt)`, §5).

**`OrganizationTallySerial`** (CRM-392, `opportunities/opportunity.tallySerials.ts`): an organization's Tally serials,
stored from the line items of its Closed Won opportunities. `organizationId` → `Organization`, `serialNo`
NVARCHAR(30), `productId` / `productName` (the line's product), `opportunityId` (the opportunity it was stored from),
`createdBy`, `createdAt`, `updatedAt`. Kept in step by `syncOpportunityTallySerials` after every opportunity create,
edit, delete and restore: a Closed Won opportunity stores each serial its organization doesn't hold yet; leaving
Closed Won, being deleted or moving to another organization takes back the serials stored from it (one that another
Closed Won opportunity of the organization still carries is stored again from that one). No unique key, so an
organization merge moves the rows as they are (`RELATIONS.organizations`); readers show each serial once. Indexes
`(organizationId, serialNo)`, `(opportunityId)`, `(serialNo)`. The migration filled it from the Closed Won
opportunities on file.

### 4.8 `Product`

`productCode` (UNIQUE), `productName`, `hsnCode`, `productCategory` (one option of the shared Product Category dropdown;
`category` until `20261219100000_product_catalog_fields`), `type`, `manufacturer`, `taxRate` (Tax Type was dropped in
that migration: products with Tax Type None got Tax Rate `0%`), `discount` DECIMAL(5,2), `cost`/`mrp`/`msp` DECIMAL(18,2) (returned as strings by the API),
`contractCreate`, `contractTitle` NVARCHAR(100) NULL (the title a contract for the product takes: set while Contract
Create is `Yes` and required then, null with `No`; the contract form's Contract Title list is these titles, each once.
CRM-466, migration `20270314090000_product_contract_title`, which gave existing Contract Create products their product
name; `20270319090000_clear_copied_product_contract_titles` (CRM-530) emptied every title still equal to its product's
name, so the list holds only titles typed on the product form), `showTallySerial` (NVARCHAR(3) `Yes` / `No`, default `No`, fixed dropdown
`product_show_tally_serial`, CRM-537: an opportunity line item with the product shows a Tally Serial No; migration
`20270321090000_show_tally_serial` set it to `Yes` on every product whose `tallySerialRequired` was `Yes`),
`tallySerialRequired` (NVARCHAR(3) `Yes` / `No`, default `No`, fixed dropdown
`product_tally_serial_required`, CRM-391: the shown serial is required; counts only with `showTallySerial` `Yes`), `multipleTallySerials` (NVARCHAR(3) `Yes` / `No`, default `No`, fixed dropdown
`product_multiple_tally_serials`, CRM-443; both are `No` while `showTallySerial` is `No`), `maxDiscount` (NVARCHAR(20) `Follow the policy` / `Own limit` / `Exempted`,
default `Follow the policy`, fixed dropdown `product_max_discount`, CRM-669, CRM-698: how the discount policy checks an
opportunity line with the product, system-design §8.44), `maxDiscountPercent` DECIMAL(5,2) (the product's own permissible
discount in %, set while `maxDiscount` is `Own limit`, required then and null otherwise by the products form's field rule;
migrations `20270418090000_product_max_discount`, `20270426090000_combined_discount_policy`), `description`, `termsAndConditions`, `status` NVARCHAR(30) (`Active` / `Inactive`, default
`Active`; fixed dropdown `product_status`), `inactivityReason` NVARCHAR(500), `inactiveSince` DATETIME2 (the exact moment, shown as date + time) and
`inactivatedBy` NVARCHAR(50) (username), `customDataJson`, audit/soft-delete. Only roles with the admin panel (`isAdminUser`) change
`status`; making a product Inactive needs a reason and stamps `inactiveSince` / `inactivatedBy` (kept while it stays
Inactive, cleared when it is made Active again; both changes are in the audit diff). Only Active products can be put
on new opportunity / quotation line items; lines that already hold an inactive product keep it. Migration
`20261219090000_product_status` replaced the former `isActive` BIT (every existing product became Active; a row with
`isActive = 0` became Inactive since its last update).
Products are not row-scoped (everyone sees all). A new or restored product's name must not match a live product's
(checked in code); renaming one is not checked. Indexes: `productName`, `manufacturer`, `productCategory`, `status`,
`(isDeleted, createdAt)`.

### 4.9 `EntityEmail` (shared child table)

One table holds emails for four parents. Exactly one of `organizationId`, `contactId`, `leadId`, `referralId` is set per row; each
FK cascades on delete. Columns: `email`, `isPrimary`, `isOptedOut`, `sortOrder`, and the
automatic check result `verificationStatus` (`valid` | `risky` | `invalid`; null = not checked / undecided; an
`invalid` address is never emailed),
`verificationReason`, `verifiedAt`. The database is the record of checked addresses: a decided result is final
(no periodic re-check), and an address saved on any record counts as checked everywhere — `replaceEmails` copies an
existing result onto a new row with the same address. Only an admin bulk check (`EmailValidationRun`) changes it.
The old `isInvalidBounce` flag was dropped in `20270322090000_remove_invalid_bounce` (CRM-571): rows that had it became
`invalid` with reason `marked_bounced`.
Returned as `corporateEmails` (organizations) or `emailAddress` (contacts, leads, referrals). Writes replace the full set
(`replaceEmails`). Indexes on `email` (duplicate checks) and on each FK together with the address: `(organizationId, email)`,
`(contactId, email)`, `(leadId, email)`, `(referralId, email)` (CRM-755).

**Why the address is in the owner indexes:** every text search asks "has this record an address containing the text"
(global search, the Leads / Contacts / Referrals list search box and Email filter conditions, the contact picker, the
plain `GET` lists). With the address in the owner index that is one seek per record, answered from the index alone.
With the owner id alone SQL Server read the email index (`IX_EntityEmail_email_owner`, §5) as a `LIKE` range, which
for `'%text%'` is the whole index, once for every record: with 50,000 leads and 90,000 addresses those searches failed
after 15 s on words that are common in names but not in addresses. They now take 0.02 to 1.5 s. Keep `email` in
these four indexes.

### 4.10 Partner Companies (removed)

The Partner Companies module (tables `PartnerCompany` and `PartnerCompanyContact`, `Ticket.partnerCompany` /
`partnerCompanyContact`, the legacy `Organization.partnerCompaniesJson`) was removed in migration
`20270208090000_remove_partner_companies` (CRM-304), with every setting saved for module `partner-companies`. The
Lead / Opportunity **Partner Company** field is unrelated: a text name picked from organizations whose Customer Type is
Partner. Audit Log rows about partner companies stay (append-only).

### 4.11 Address masters: `Country`, `Subdivision`, `City`

| Table | Key | Source |
| --- | --- | --- |
| `Country` | `iso2Code` | ISO 3166-1, sheet `Country_Master` of `seed-data/CRM_Address_Master.xlsx` |
| `Subdivision` | `subdivisionCode` (ISO 3166-2) | sheet `State_Region_Master`; cascades from `Country` |
| `City` | `id` INT IDENTITY | `seed-data/cities.csv.gz` (built by `npm run build:city-master`); admins add/rename/remove |

`City` notes: `seedKey` (`country|subdivision|searchName`) lets the seed add only new cities and never resurrect a
renamed or removed one; `isHidden` hides removed seeded cities (admin-added cities are hard-deleted); `searchName` is
lowercased without diacritics/punctuation for search; `population` orders suggestions. The `City → Subdivision` FK is
`NO ACTION` to avoid a second cascade path from `Country`.
Indexes: `seedKey`, `(countryIso2, searchName)`, `(subdivisionCode, searchName)`.

### 4.12 `NatureOfCall`

Ticket categories: `name` (UNIQUE), `priority` (`High`/`Medium`/`Low`, suggests the ticket priority), `isActive`,
`sortOrder`.

### 4.13 Document numbering: `DocumentSeriesSettings`, `DocumentSeries`, `DocumentSeriesSchedule`, `SequenceCounter`

| Table | Rows | Columns |
| --- | --- | --- |
| `DocumentSeriesSettings` | 0 or 1 (`id = 1`) | `fyFormat` (how `{fy}` writes the year: `YY-YY`, `YYYY-YY`, …). The financial year's start month is `CompanySettings.fyStartMonth` (ORG-01); the codes `{company}` writes are `Company.numberCode` (CRM-602; `companyPrefix` moved there) |
| `DocumentSeries` | one per module that has a series | `module` PK (`lead`, `opportunity`, `subOpportunity`, `quotation`, `organization`, `contact`, `ticket`, `contract`, `developmentProject`, `product`), `pattern` NVARCHAR(100) (fixed text and blocks, e.g. `{company}/L/{fy}/{seq:4}`), `resetPeriod` (`never`, `financialYear`, `year`, `quarter`, `month`, `day`), `allCaps`, `startingNumber` (CRM-601, migration `20270330090000_document_number_patterns`, which turned each older series into the pattern giving the same numbers), `perCompany` BIT default 0 (CRM-602: quotations count per issuing company) |
| `DocumentSeriesSchedule` | 0 or 1 per series | `module` PK, FK → `DocumentSeries.module` (cascade delete): a change that takes over on `appliesFrom` DATE (a business-calendar day after the day it was saved): `pattern`, `resetPeriod`, `allCaps`, `startingNumber`, `perCompany`, `updatedBy`, `updatedAt` (CRM-602). Records created from that day are numbered by it; the page shows it as the series once the day has come, and saving then makes it the series row |
| `SequenceCounter` | one per counter | `prefix` PK NVARCHAR(60) = legacy prefix (`LD`, `QT`, …) for the original numbering, or `<prefix>@<period>` for a series: `LD@2026` (financial year starting 2026), `LD@Y2026`, `LD@2026Q4`, `LD@2026-12`, `LD@2026-12-17`, `LD@ALL` (never resets), and for quotations counting per issuing company `QT@<period>@<Number code>` (`QT@2026@NIPL`; a company without a code uses the shared key); `currentValue` |

Example output: `NIPL/L/26-27/1004`, `Q-261217-008`. A module with no `DocumentSeries` row keeps `LD-0001` style codes,
and the UI hides those numbers. Sub-opportunities have no original running number: without a `subOpportunity` row they
take their parent's number + `-S<n>` (shown while opportunity numbers are), with one their series' counter (`SOPP@2026`,
CRM-592; `{parent}` writes the opportunity's number). Each reset period has a counter of its own, so a period is never
numbered twice. Numbers are taken with a single `MERGE … WITH (HOLDLOCK)` inside the inserting transaction, and
codes already in use (e.g. imported, or from an older pattern) are skipped.

### 4.14 Form & dropdown customisation

| Table | Purpose | Key rules |
| --- | --- | --- |
| `DropdownCategory` | A named option list, e.g. `lead_status`. `module` = owning module or `shared` | `key` UNIQUE; `isSystem` for built-ins; `deletedAt` tombstone so startup seeding doesn't recreate a deleted built-in |
| `DropdownOption` | One option (cascades from category) | UNIQUE `(categoryId, value)`; deleting removes the row (records keep the raw value, shown tagged "Removed"); `isSystem` options (e.g. lead `Converted`) can't be deleted or renamed; `isDefault` pre-selects; `metaJson` for extras |
| `FormFieldDefinition` | One field of one module's form | UNIQUE `(module, fieldKey)`; tab/section placement, order, size, placeholder, hint, default; `isRequired`, `isCoreLocked`, `isSystem`, `isActive`, `isVisibleInForm`, `isVisibleInDrawer`, `opensRecordInNewTab` (default 0; fields that link to a record, `RECORD_LINK_FIELDS`: a click opens the linked record in a new tab, Jira CRM-380, migration `20270222090000_field_opens_record_in_new_tab`, which turns it on for the Opportunities Organization name), `isVisibleInConvert` (contacts / organizations / opportunities: shown on the Convert Lead form, set apart from the record's own form); Convert Lead's own `convertIsRequired`, `convertFieldSize` (a size or `auto`) and `convertSortOrder`, all nullable: `NULL` = the record's form setting applies, so changes made on that form reach Convert Lead (fields with a `convertSortOrder` fill, in that order, the places they hold on the form; others keep theirs); `convertSectionKey` (the field's Convert Lead section, see `ModuleSetting` `convertSections`; `NULL` = its section on the form); `dropdownCategoryId`; `validationRulesJson` (`min`, `max`, `minLength`, `maxLength`, `pattern`; `linkModule` for a `recordlink` custom field, CRM-395, whose values are stored in the record's custom data as `{ id, label }`). Custom fields have keys prefixed `cf_`; `sharedFieldId` (nullable FK to `SharedField`, indexed, Jira CRM-471: this form's copy of a shared field, whose label, key, type, placeholder, hint, default, dropdown and `validationRulesJson` the API keeps equal to the shared field's on every save) |
| `SharedField` | A field defined once and placed on several forms (Form Builder field editor › Shared field, Jira CRM-471) | UNIQUE `fieldKey` (no other custom field of any form may have it); `label`, `fieldType`, `placeholder`, `hint`, `defaultValue`, `dropdownCategoryId` (FK, NO ACTION), `validationRulesJson`, `isBuiltIn` (Jira CRM-535: links built-in fields of the forms that have them; only label, placeholder, hint and default value are synced, `validationRulesJson` stays null and `dropdownCategoryId` holds the source's list; CRM-539: it can be placed on forms without that built-in field as a custom row (`isSystem` 0, the built-in key) when its type is a custom field type; it is never deleted with its rows, and it ends when one form is left). Its forms are the `FormFieldDefinition` rows with its id; removing it from a form deletes that row only. Deleting it deletes its rows (records keep their values) and its dropdown when nothing else uses it. Unshare (CRM-536) deletes it and unlinks its rows, keeping or removing the other forms' copies. A dropdown a shared field uses can't be deleted on its own |

Index: `(module, isActive, sortOrder)` on fields; `(categoryId, isActive, sortOrder)` on options.
Per the project's rules, deletes in the form builder are permanent (no reset/restore).

Option `metaJson` keys the app reads: `ratingRule` on the options of the list the leads Customer Response field
uses (`{ rule: followUpGap | daysSinceResponse | unansweredCalls, hot, warm }` or `{ rule: always, rating }`),
`opportunityStages` (Sales Stage values, Closed Lost included, never Closed Won; absent = every open stage and Closed Lost) and `noFollowUp: true` on the options of the list
the opportunities Customer Response field uses (`opportunity_customer_response`; the leads use their own `lead_customer_response`;
the opportunity edit form offers only the options that fit the picked Sales Stage: `RhfSelect keepOptions`, CRM-192),
`closesLead: true` on lead Status options (all validated by the API), and `durationMinutes` / `icon` on
`shared_followup_type` options (an activity's default length and its calendar icon; seeded on the built-in types and
kept across a rename; an option without them falls back to 30 minutes and the generic icon). The `stage` key of CUS-01 Stage settings (migration
`20270206090000_stage_settings`) was removed with the feature by `20270207090000_remove_stage_settings` (CRM-301).

`shared_followup_type` (Leads, Opportunities, Activities) has two system options, `Task` and `Note`, offered on
Activities only: the Lead / Opportunity / Convert Lead forms hide them, their APIs refuse a change to one (a record
already storing one keeps it), and neither can be the dropdown's default. Activities also have `activity_status` and
`activity_reminder` (§4.25).

`ModuleSetting` — module-level settings edited in Form Builder outside the fields: PK `(module, key)`, `valueJson`,
`version` (INT, default 1, bumped by every save; migration `20270107090000_module_setting_version`), `updatedBy`,
timestamps. Key `fieldRules` (any form) holds the form's Field Rules (`FieldRule[]`, system-design §8.42; migration
`20270225090000_field_rules_advance_amount` seeds the Opportunities Advance Amount rules; `20270226090000_field_rules_built_in`
adds, by rule id where missing, the leads / organizations / opportunities rules that replaced the coded conditional
fields, CRM-410). Module `company` holds the **settings registry** (admin plan F-01, `modules/settings`): one row per
registered company setting, key = the setting key (`security.passwordPolicy`), no row = the setting's default, and a
save from a screen showing an older `version` is refused (409). Duplicate rules (DAT-01) are the row `(company,
data.duplicateRules)`: `{ version: 1, modules: { leads | contacts | organizations | referrals |
products: [{ id, label, enabled, field, method, targets: [{ module, fields, scope }], action, onUpdate, builtIn,
locked? }] } }` (system-design §3.11; rule ids are strings inside the JSON, so they stay stable; a module list that no
longer validates reads as that module's defaults). Today `leads` / `ratingNewLead` = `{ hot, warm }` (no row = default Hot 0–5 days, then Warm),
and `contacts` / `organizations` / `opportunities` › `convertSections` = Convert Lead's own sections of that record:
`[{ key, label, custom?, deleted? }]`, listing form sections Convert Lead renamed (by section key) or deleted, and
sections made on Convert Lead (`custom`, keys prefixed `convert_`). No row = Convert Lead uses the form's sections. A
field's place in them is its `convertSectionKey`; deleting a section moves its fields, never deletes them. Convert Lead
shows a section only while one of its fields is on it.
Each form with a detail page (`organizations`, `contacts`, `leads`, `opportunities`, `quotations`, `tickets`,
`contracts`, `products`) › `submodules` = `[{ id, shown }]`: its detail view sidebar's submodules (any the form can show: never its own module) in the admin's order
(Form Builder › Submodules, CRM-280). No row, or a submodule not listed, = the form's built-in ones shown in order, the
others off. A row saved before CRM-299 names `history` (then the change log, now Email History) and not `changes`, and may name the retired `security-groups` / `conversion-audit`: the detail view reads `history` as Email History and Changes and skips the retired ids, until the tab is saved again (no migration). `(system, exchangeRates)` holds the fetched exchange rates and each rate source's last success / error (CRM-291, written by `modules/currencies/currency.service.ts`, not an admin setting).

Record side drawer layouts (Form Customization › Drawer Layout, migration `20261123140000_drawer_layouts`):

| Table | Purpose | Key rules |
| --- | --- | --- |
| `DrawerLayout` | The admin's layout of one module's record drawer | PK `module` (any CRM module key: `leads`, `contacts`, `organizations`, `opportunities`, `sub-opportunities` (CRM-622: drawn from the Opportunity form's fields), `quotations`, `products`, `tickets`, `contracts`, `referrals`); `layoutJson` = the layout document (header: title / subtitle fields, avatar, badges; per form tab key: sections → blocks), validated by `modules/drawer-layouts/document/schema.ts` on save; `version` (default 1, +1 per save, optimistic concurrency: a stale save is a 409); `updatedBy`, timestamps. No row = the built-in layout (`frontend-crm/src/components/common/Drawer/layout/defaultLayouts.ts`); Reset deletes the row |
| `DrawerPiece` | A section saved to the builder's Pieces library | `id` (uuid), `module`, `name`, `sectionJson` (one layout section), `createdBy`, `createdAt`; index `(module)`; at most 100 per module; deletes are permanent |

Layouts and pieces reference fields by `fieldKey` (plus the module's system values, e.g. `leadCode`, `rating`) and
addresses by prefix (`primary`, `other`). Saving checks them against the active fields; a field removed later is left
out when the layout is read (the builder says so and the next save drops it).

### 4.15 PDF tables

| Table | Purpose |
| --- | --- |
| `PdfTemplate` | `name`, `module` (`QUOTATION`), `description` (NVARCHAR(MAX), no limit), `isSystem` (seeded, read-only except active; can be deleted, and the boot seed leaves a deleted one deleted, CRM-765), `isActive` (`isDefault` dropped in CRM-451, migration `20270308090000_pdf_no_default_template`: no template is a module default; a module with no active template shows no Print / PDF button), `pageSize`, `orientation` (of the published document), `documentJson` (block document: the **published** one, what prints; its `version` is the document shape, upgraded when read, never rewritten in place: system design §6 "Document versions and upgrades"), `draftJson` NVARCHAR(MAX) NULL (unpublished builder changes, CRM-366; NULL = none; printing never reads it), `draftSavedBy` / `draftSavedAt` (last draft save), `publishedVersionNo` INT default 1 (the `PdfTemplateVersion` that `documentJson` is), `version` (optimistic concurrency), audit/soft-delete. Index `(module, isActive, isDeleted)` |
| `PdfTemplateVersion` | One row per publish (CRM-366): `templateId` FK → `PdfTemplate` (cascade), `versionNo` (UNIQUE with `templateId`), `documentJson` (as published, never upgraded in place), `schemaVersion` (the document's `version`), `note` NVARCHAR(MAX) NULL (typed at Publish; a duplicate's version 1 says what it was copied from), `createdBy`, `createdAt`. Create and duplicate write version 1; a changed built-in layout is written by the seed as the next version (`system`, "Built-in layout updated") |
| `PdfAsset` | Logos: `key` UNIQUE, `fileName`, `mimeType` (PNG/JPEG/WebP), `sizeBytes` (≤ 1 MB), `data` VARBINARY(MAX), `encKeyId` NVARCHAR(8) NULL. `data` is encrypted at rest like `RecordFile` (CRM-342: AES-256-GCM with the `FILES_ENCRYPTION_KEY` key `encKeyId`, AAD `PdfAsset:<id>`; `encKeyId` NULL = stored unencrypted, served as is until `npm run files:encrypt`) |
| `RecordFile` | Files uploaded to a record field (an opportunity's Upload Doc, `Document.documentFileId`, a development project's files via `DevelopmentProjectFile`): `module` (`opportunities`: PDF, PNG/JPEG/WebP, Word, Excel ≤ 10 MB; `development-projects`: those plus TCP, TDL, TXT, CSV, XML, JSON, ZIP, RAR, 7Z ≤ 25 MB), `fileName`, `mimeType` (from the extension; checked against the content where the type has a signature, text types must hold no NUL byte), `sizeBytes` (of the original file), `data` VARBINARY(MAX), `encKeyId` NVARCHAR(8) NULL, `scanStatus` NVARCHAR(10) NULL (CRM-344: `clean` \| `unscanned` \| `infected`, downloads blocked; NULL = stored before scanning; migration `20270217090000_upload_virus_scan`, also on `UserPhoto` and `PdfAsset`), `createdBy`. Uploaded before the record saves, then linked by id. `data` is encrypted at rest (CRM-340, `services/fileCipher.ts`): AES-256-GCM with the `FILES_ENCRYPTION_KEY` key `encKeyId`, stored as IV (12 B) + tag (16 B) + ciphertext, bound to the row by AAD `RecordFile:<id>`; `encKeyId` NULL = stored unencrypted (before `20270214090000_record_file_encryption`, or no key set), served as is until `npm run files:encrypt` encrypts it |
| `PdfSavedItem` | Builder library: a saved `section` or `block` (`contentJson`) shared by a module's templates; soft delete. `isSynced` (copies stay linked, CRM-431), `revision` (bumped by each "Update everywhere"), `updatedBy` / `updatedAt` (migration `20270302090000_pdf_saved_item_sync`) |

### 4.16 `AuditLog`

Every change in the CRM, one row per event (migration `20261121200000_audit_ledger`; writer `services/audit.service.ts`).

**Storage.** An **append-only ledger table** (`WITH (LEDGER = ON (APPEND_ONLY = ON), DATA_COMPRESSION = PAGE)`):
rows can only be inserted. UPDATE and DELETE fail for every login, db_owner included, and
`sys.sp_verify_database_ledger` proves no row was altered. Retention is **indefinite** (owner's decision, 2026-11-21).
`id` is a `BIGINT IDENTITY` clustered key (ever-increasing, so inserts append and `id` order = write order); SQL Server
adds two hidden columns (`ledger_start_transaction_id`, `ledger_start_sequence_number`), declared in the Prisma model
with `@ignore` so schema diffs stay empty.

| Group | Columns |
| --- | --- |
| What | `category` (`DATA` / `CONFIG` / `SECURITY`), `action` (`CREATE`, `UPDATE`, `DELETE`, `RESTORE`, `REVERT`, `STATUS_CHANGE`, `CONVERT`, `FOLLOW_UP` (a recorded lead or opportunity follow-up), `EMAIL_CHECK` (an email check changed an address's result on a record: `{ verificationStatus: { from, to }, email, reason, runId? }`), `IMPORT`, `MASS_ACTION` (a mass update run ended, entity `MassAction`: `{ entity, action, summary, outcome, total, processed, succeeded, skipped, failed, message? }`, DAT-03; a leaver record transfer (SEC-11) has `entity: 'leaver'` plus `{ leaver, leaverName, leaverUserId, scope, owners, modules }` and is also written on the leaver's `User` trail, once with `outcome: 'queued'` when it starts and once when it ends, also when it is cancelled while still queued or while nobody processed it), `LOGIN`, `LOGIN_FAILED`, `LOGOUT`, `ACCESS_DENIED`, `SET_DEFAULT`, `DUPLICATE`, `PDF_GENERATED`, `PRINT` (the browser's Print window was opened on a page, entity `PagePrint` with id and `module` = the page's module: `{ module, recordId? }`; SECURITY, CRM-731), `EXPORT` (an audit log export: `{ format, rowCount, truncated, fileName, filters }`; since SEC-12 also a list screen's Export, entity `ListExport` with id and `module` = the list's module: `{ module, rows, total, truncated, selection: ids \| view }`), `SECURITY_ALERT` (a security alert rule fired, entity `SecurityAlert` = the alert id: `{ rule, title, subjectKey, eventCount }`; SECURITY, WARNING, CRITICAL for admin access granted; `changedBy` the person whose action raised it or `system`, SEC-12), `SECURITY_ALERT_ACK` / `SECURITY_ALERT_RESOLVE` (an admin acknowledged / resolved it: `{ rule, title, status: { from, to }, note? }`; SECURITY, NOTICE), `LEDGER_VERIFY` (a "Verify integrity" run: `{ result, message, digests, unreadableFiles, upToBlock, durationMs }`), `PASSWORD_CHANGE` (a user changed their own password: `{ passwordChangedAt: { from, to } }` plus `passwordChangeRequired: { from: true, to: false }` when it replaced a temporary one, never a password), `PASSWORD_RESET` (an admin reset a user's password in Admin › Users: `{ passwordChangeRequired: true, generated }`, never a password; keys ending in `Password` are redacted, hence `passwordChangeRequired`), `SESSION_REVOKE` (My Profile sign-out of other sessions: `{ scope: 'one', sessionId }` or `{ scope: 'others', signedOutSessions }`), `ENROL` / `STOP` (calendar sync of one person started / stopped, P2-2b), `TEST_AS_USER` (an admin's "Test connection" acted as one person on their company calendar: entity `IntegrationProvider`, `{ asUsername, ok, code, userStep }`, never a token; SECURITY, NOTICE; as of 2026-11-26, P2-2b review fixes), `IMPERSONATE_START` / `IMPERSONATE_END` (an admin signed in as a user / returned to their own account, Admin › Users › Sign in as, SEC-11c: entity `User` = the user, `changedBy` = the admin, `{ asUsername, asUserId, sessionId, expiresAt }` / `{ asUsername, asUserId, sessionId, durationSeconds }`; SECURITY, WARNING / NOTICE)), `severity` (`INFO` / `NOTICE` / `WARNING` / `CRITICAL`), `module` (CRM module key or admin area: `form-customization`, `pdf-templates`, `document-series`, `cities`, `users`) |
| Which record | `entityType`, `entityId`, `entityCode` (record number at the time; shown only once the module has a document series), `entityLabel` (record name at the time, so renamed / deleted records stay readable) |
| Change | `changedFields` (`\|status\|assignedTo\|` for diffs), `changesJson` (`{ field: { from, to } }` for updates, a snapshot or summary otherwise; sensitive keys stored as `[redacted]`) |
| Who | `changedBy` (username, `system` for jobs), `actorId` (`Users.Id`), `actorRole` (role at the time), `impersonatorId` (`Users.Id`) and `impersonatedBy` (`NVARCHAR(50)` username) of the admin who was signed in as `changedBy` (Sign in as, SEC-11c, migration `20270116090000_audit_impersonator`; null otherwise and on every older row) |
| Where / how | `source` (`UI` = the web app, `API` = any other client, `IMPORT`, `JOB`), `requestId` (same on every row one request / import / job run writes; equals the `X-Request-Id` response header and the log line's `req.id`), `sessionId` (JWT id), `httpMethod`, `route` (`/api/leads/:id`, or `job:<name>`), `page` (the screen, sent by the web app), `ipAddress`, `userAgent` |
| Undo | `revertsId` (the entry an undo / restore reverses: a `REVERT` points at the UPDATE / STATUS_CHANGE it put back, a `RESTORE` at the DELETE; at most one per entry) |

Indexes (all PAGE-compressed): `(createdAt)`, `(entityType, entityId, id)` record timelines, `(changedBy, createdAt)`,
`(module, createdAt)`, `(category, createdAt)`, `(action, createdAt)`, `(requestId)`, `(ipAddress, createdAt)`,
`(revertsId)`, `(impersonatedBy, createdAt)` (everything an admin did as someone else).

**Rules.** Never write a migration that updates or deletes `AuditLog` rows (it fails). New columns can only be added as
NULLable (`ALTER TABLE … ADD … NULL`, as `20270116090000_audit_impersonator` does); dropping or altering one isn't
allowed on a ledger table. When a field key is renamed,
add `old → new` to `FIELD_ALIASES` in `src/modules/audit/audit.format.ts`; readers show the new key. Rows written
before 2026-11-21 were copied in date order with `category` / `module` / `severity` / labels / `actorId` /
`changedFields` / sign-in IPs worked out from the old data; their `source` is null except `JOB` for `system`, and
their request columns are null.

**Integrity.** `sys.sp_generate_database_ledger_digest` (nightly at 00:15 business time, on demand, and at the start of
every check) hashes the ledger up to its latest block; the JSON is written to a file under `AUDIT_DIGEST_DIR` (one
folder per database, never overwritten) and listed in `AuditDigest`. "Verify integrity" runs
`sys.sp_verify_database_ledger` with every digest **file** (never the database copy, which an attacker with database
access could change too). Both procedures need `ALLOW_SNAPSHOT_ISOLATION ON` (migration
`20261123120000_audit_snapshot_isolation`, which runs outside a transaction). Verifying needs `VIEW LEDGER CONTENT`
(`GRANT VIEW LEDGER CONTENT TO <login>` when the app's login isn't db_owner); generating a digest needs no grant.

### 4.17 `TableFilter`

Per-user list filters: `username`, `module`, `kind` (`recent` — last 10 kept — or `saved`), `name` (saved only),
`criteriaJson`, `fingerprint` (hash of normalised criteria, so re-applying bumps the existing recent entry),
`createdAt`, `lastUsedAt`. Hard-deleted (personal UI state). Index `(username, module, kind)`.

### 4.18 `ModuleScorecard`

Admin settings of a list screen's summary cards (Admin › List Scorecards), one row per module (PK `module`; no row =
the screen's built-in cards: Leads' status buckets, Opportunities' one card per sales stage totalling Actual (Before Tax), Quotations' one card per quote stage totalling
Grand Total, Contracts' one card per contract status totalling Contract Value; Contacts, Organizations, Products and Tickets show no cards until an admin saves one). `fieldKey` (a single-choice `select` form field: one card per option), `currencyFieldKey` (optional
`amount` / `number` field totalled per card, or a `builtin.*` key for a total the list works out from the record's
line items, e.g. `builtin.grandTotal`; null = the screen's default total), `optionsJson` (`[{ value, color: "#RRGGBB", hidden? }]` in card
order; values must be options of the field's dropdown), `listViewColor` / `drawerViewColor` (colors also mark the
field in the list column / record drawer; a record's Status always shows as a colored pill on its detail page, in the scorecard color when the scorecard counts by Status; an opportunity's Sales Stage always shows as a pill in its stage's card color, the admin's when their scorecard counts by Sales Stage, else the built-in stage cards' color, in the list column, detail page, drawer and document details, Jira CRM-240), `enabled` (BIT, default 1; 0 = the list shows no cards while the
settings and the two color switches are kept), `allLabel` (NVARCHAR(60), null = the screen's own "All Leads" wording),
`version` (INT, starts at 1, +1 per save; a save naming an older version is refused with 409), `updatedBy`, timestamps. Hard-deleted on "Reset to default". Counting
runs in the browser over the loaded list.

### 4.19 `EmailValidationRun`

One admin bulk email check (Settings › Email Validation). `status` (`queued` | `running` | `completed` |
`cancelled` | `stopped` — provider out of credits / server error), `emailsJson` (lowercased addresses in check
order), `total`, `processed` (index of the next address, so a restart resumes), `validCount` / `riskyCount` /
`invalidCount` / `undecidedCount`, `message` (why it stopped), `startedBy` (username), `createdAt`,
`finishedAt`. `mode` (`single` = one provider call per address; `list` = the provider's List API, for runs of at
least `EMAIL_VERIFICATION_LIST_API_MIN` addresses) and, for list runs, `phase` (`local_checks` | `uploading` |
`provider_running` | `provider_waiting` | `importing`), `providerEmailsJson` (addresses that passed the free checks
and were sent), `providerJobId`, `providerProgress` (0–100), `lastPolledAt`. Each result is written onto every `EntityEmail` row with that address. Kept as history (never
deleted). Index `createdAt`.

### 4.20 `AuditExport`

One CSV / Excel export of the audit log (migration `20261123120100_audit_export_digest`). `id` (uuid, also the
BullMQ job id and the file name on disk under `AUDIT_EXPORT_DIR`), `requestedBy` (username; only they can poll or
download it), `format` (`csv` | `xlsx`), `filtersJson` (the list filters at the time), `status` (`queued` | `running` |
`completed` | `failed` | `expired`), `rowCount`, `truncated` (hit the cap: 1,000,000 CSV / 500,000 Excel), `fileName`
(`audit-log-YYYY-MM-DD-HHmm.csv`, or `audit-log-<username>-…` for one user's activity), `fileSize`, `message` (why it failed), `createdAt`, `finishedAt`. Files are deleted
after 24 h (row → `expired`); an export still `running` after 6 h (a crashed worker) is marked `failed`. Kept as
history. Indexes `(requestedBy, createdAt)`, `(createdAt)`. The export itself is an `AuditLog` `EXPORT` entry.

### 4.21 `AuditDigest`

The saved ledger digests, for the Integrity panel (same migration). `id` (INT identity), `blockId` (BIGINT), `hash`,
`lastCommitTime`, `digestTime`, `digestJson` (SQL Server's JSON as returned), `fileName` (the copy under
`AUDIT_DIGEST_DIR`), `source` (`JOB` nightly | `MANUAL` "Save a digest now" | `VERIFY` start of a check), `createdBy`,
`createdAt`. A digest of a block already saved is not saved again while its file exists. Verification reads the files,
not these rows. Index `(createdAt)`.

### 4.22 `Contract` (support)

Support contracts (Support › Contracts, migration `20261125042148_contracts`). `contractNumber` (UNIQUE, series
module `contract`, legacy prefix `CTR`), `contractTitle`, `status` (default `Not Started`), `contractValue`,
`assignedTo` (the Contract Manager; row-level scope), `organizationName` (uppercase) + `organizationId`, `contact` +
`contactId`, `opportunity` (the opportunity's label when picked, cut to 200 characters with "…" when its product list runs longer, or typed text) + `opportunityId` → `Opportunity`,
`tallySerialNo` (9 digits starting with 7, checked by the API), term (`startDate`, `endDate` DATE, `contractPeriod`, `renewalReminderDate` wall-clock DATETIME2),
`contractTypeJson`, `allocatedVisits` (INT, whole number of visits; shown for Contract Type "No of Visit" by a field rule; a Form
Builder field until migration `20270401090000_custom_fields_built_in`, CRM-603), billing (`invoiceNo`, `invoiceDate`, `billAmount`; `invoiceNo` / `invoiceDate` were `billNumber` / `billDate` until migration
`20270311090000_contract_invoice_fields`, CRM-470: one field with the opportunity's), `description`, `customDataJson`,
audit/soft-delete. `contractValue` / `billAmount` are DECIMAL(18,2), returned as strings by the API. All three links
are `NO ACTION`; organization and contact renames are written through.

Dropdowns (`DropdownCategory.module = 'contracts'`): `contract_title`, `contract_status` (system options `Not Started`,
`Expired`; default `Not Started`), `contract_period` (a value like `2 Years` / `13 Months` sets End Date from Start
Date in the form), `contract_type` (multi-select, stored in `contractTypeJson`).

Indexes: `status`, `assignedTo`, `organizationId`, `contactId`, `opportunityId`, `endDate`, `renewalReminderDate`,
`(isDeleted, createdAt)`, `(isDeleted, assignedTo, createdAt)`, `(isDeleted, createdBy, createdAt)` (CRM-160).

### 4.23 `Referral` (Referred By master)

People and firms who refer business (All › Referrals, migration `20261125230000_referrals`). Uses the Contact form's
fields without Left Job, Phone 3–5, Is Primary Contact, Communication Type, DND and notes: `name`, `companyName`
(optional free text, stored uppercase, ≤ 200; not linked to an organization), `mobile`
(unique among live referrals, checked by the API), `officePhone`, `designation`, `department`, `assignedTo`, `status`
(`Active` / `Inactive`, default `Active`; fixed dropdown `referral_status`), `customDataJson`, audit/soft delete.
Emails live in `EntityEmail.referralId` (cascade). No record number (no document series).

`Lead.referredById`, `Opportunity.referredById` and `Organization.referredById` (CRM-657) point here (NO ACTION) and `referredBy` keeps the referral's name,
written through on a rename (`propagateReferralName`). New values must be an **Active** referral; a referral that
later goes Inactive or is deleted stays on the records that already have it. Rows created before the migration keep
their free-text `referredBy` with `referredById` NULL (`modules/shared/referredBy.ts`).

Indexes: `mobile`, `name`, `assignedTo`, `status`, `(isDeleted, createdAt)`, `(isDeleted, assignedTo, createdAt)`,
`(isDeleted, createdBy, createdAt)` (migration `20270101090000_owner_list_created_by_indexes`, CRM-160).

Migration `20261127110000_referral_company_name` replaced `organizationName` + `organizationId` (an organization picker)
with `companyName`: each referral's organization name was copied into it, then the two columns, their index and
foreign key were dropped. The built-in Form Builder row became `companyName` (Company Name, text, optional), every
field of the referral form moved into one "Referral Details" section, and saved referral drawer layouts and table
filters naming `organizationName` were rewritten to `companyName`.

### 4.24 `Document` (Activities › Documents)

The document an opportunity records in its Documentation section (migration `20261125233000_documents_module`, which
moved it here from columns on `Opportunity` and copied the existing ones). Written by opportunity saves and, since
CRM-693, by the Documents module itself (`document.write.ts`), both through `modules/documents/document.sync.ts`: created when Add Document turns `Yes`, updated when its details change,
deleted when it turns `No`. `opportunityId` (UNIQUE: one per opportunity) → `Opportunity`, `documentNo`,
`documentDate` (DATE), `documentFileId` → `RecordFile` (required by the API; NULL only on a
migrated or imported document that has no file yet), `createdBy` (who added it; on migrated rows the file's uploader), `updatedBy`,
`createdAt`, `updatedAt`. No soft delete of its own: it is listed while its opportunity is live, under the
opportunity's row-level access, and comes back with a restored opportunity. Both links are `NO ACTION`. Remarks (`documentRemarks`) was dropped on 2026-11-26 (migration `20261126210000_document_drop_remarks`).

Indexes: `opportunityId` (unique), `documentFileId`, `createdAt`.

### 4.25 `Activity` and `ActivityAttendee` (activities & calendar)

Calls, meetings, tasks, notes and every other Followup Type (migration `20261126090000_activities`; module
`backend-crm/src/modules/activities`). Unnumbered (no document series).

`Activity`: `followupType` (option of `shared_followup_type`, default `Call`), `subject`, `status` (`activity_status`,
default `Planned`), `assignedTo` (the owner; row-level scope), the linked record (`relatedModule` + `relatedId`, with
its label `relatedTo` (at most 200 characters, cut with `…`) and number `relatedCode` kept for display and search; no
foreign key), `organizationName` + `organizationId` → `Organization` and `contact` + `contactId` → `Contact` (filled
from the linked record, editable, kept when the link is cleared; both `NO ACTION`, renames written through),
schedule (`startAt`, `endAt`, `allDay`, `timeZone` default `Asia/Kolkata`, `location`), `reminder`
(`activity_reminder` label) with the system columns `remindAt` (UTC, null when no reminder applies) and
`reminderSentAt` (set by the reminder job, Phase 1 PR3; cleared when `remindAt` changes), outcome
(`customerResponse`, `remarks`, `completedAt`, `completedBy`), `revision` (+1 on every schedule-relevant change:
subject, type, times, all-day, location, owner, status, attendees added or removed), `customDataJson`,
`origin` (NVARCHAR(20), default `crm`; who made the row: `crm` = the CRM, `followup` = a lead / opportunity follow-up
activity, `calendar` = brought in from a calendar (P2-8), `booking` = booked by a visitor on a public booking page
(Calendar Phase 4, as of 2026-11-26; no schema change); set on insert by the system write path only, never by a form;
migration `20261127130000_followup_activities`, as of 2026-11-26, Calendar Phase 2 P2-4), audit/soft-delete.
Calendar columns (migration `20261128100000_activity_calendar_sync`, as of 2026-11-26, P2-3b; NULL / 0 on existing
rows): `iCalUid` (NVARCHAR(1024), the event's calendar identity), `syncKey` (NVARCHAR(64), sha256 hex of
`iCalUid + '|'`, the indexed key), `organizerEmail` (NVARCHAR(254)), `organizerName` (NVARCHAR(200)),
`externalOrganizer` (BIT, default 0: a meeting someone outside the CRM organizes; the organizer columns are filled
from P2-8), `externalUpdatedAt` (DATETIME2, the last calendar-side change applied; set by the P2-5 pull, as of 2026-11-26, without moving `updatedAt`). Set by the sync engine only (system
write path), never by a form. P2-8 (as of 2026-11-26): a meeting imported from a calendar has `origin = 'calendar'`,
`createdBy = 'calendar-sync'`, `iCalUid` / `syncKey` of the event and the organizer columns; `externalOrganizer = 1`
when a customer organized it (then subject, times, all-day, location, attendees, owner and the video meeting are
locked in the CRM, 409 `EXTERNAL_EVENT_LOCKED`; its conference columns mirror the organizer's `ready` Meet / Teams
link, written with `updatedAt` kept, and the row never joins an `ActivitySeries`). The three organizer columns are now in the audited DTO. A deleted imported row keeps its
`syncKey` (and so its `UX_Activity_syncKey` slot), so the meeting is never imported again; a second colleague's copy
of the same meeting finds the row by `syncKey` and gets an `attendee` link (one activity, two links, D45: the
`syncKey` holder is pre-read, never a caught unique-index error inside the transaction).
Video meeting columns (migration `20261215100000_activity_conference`, as of 2026-11-26, Calendar Phase 3 P3-1; NULL /
0 on existing rows): `conferenceProvider` (NVARCHAR(20): `meet` / `teams` / `zoom` / NULL, the form's Video meeting
choice; the DTO key is `videoMeeting`), `conferenceState` (NVARCHAR(20): `requested` / `ready` / `failed`),
`conferenceJoinUrl` (NVARCHAR(1000): https only, host allow-list `meet.google.com`, `teams.microsoft.com`,
`*.zoom.us`), `conferenceId` (NVARCHAR(200): Meet conference id / Teams online meeting id), `conferenceError`
(NVARCHAR(300): `<code>: <text>`, codes `conference_failed`, `not_created`, `join_url_rejected`, `conference_timeout`,
`provider_unavailable`, `no_event`, `event_refused`), `conferenceRequest` (INT NOT NULL, default 0, constraint `Activity_conferenceRequest_df`: the
request number `n`; a new choice, an owner change or Retry bumps it, and Google's `createRequest.requestId` is
`<requestedId>-c<n>`). A CRM save writes the provider / `requested` / the counter; the push engine and the `conference`
job write the outcome with `updatedAt` kept (never a user edit) and compare-and-set on `conferenceProvider` +
`conferenceRequest`. The same migration sets option meta `videoMeeting: true` on the seeded Followup Types `Meeting`
and `Demo / Presentation` (`DropdownOption.metaJson` via `JSON_MODIFY`, only where the key is missing; admins switch it
per type in Admin › Integrations › What goes to calendars). Index `Activity_conferenceState_updatedAt_idx`
(`conferenceState`, `updatedAt`): the nightly sweep that fails links still `requested` an hour after the last save.

**Follow-up activities** (P2-4, `activities/activity.followUp.ts`): every open lead / opportunity with a next
follow-up has exactly one row with `origin = 'followup'`, `status = 'Planned'`, `relatedModule` / `relatedId` = the
record. The record's `nextFollowupDate` / `nextFollowupTime` stay the source of truth (Lead Rating reads them); the
row mirrors them, is written in the record's own transaction under its lock, and is guarded by the hand-written
filtered unique index `UX_Activity_openFollowUp (relatedModule, relatedId) WHERE origin = N'followup' AND status =
N'Planned' AND isDeleted = 0` (a second open follow-up activity of one record is refused; the save rolls back and is
retried once). Completed / Cancelled follow-up activities stay as the record's follow-up history. Its `createdBy` is
the record's creator (so whoever can see the record sees it).

Schedule rules (API): `startAt` / `endAt` are UTC instants; `endAt` ≥ `startAt` and at most 31 days after it; a Note
has neither (and no reminder or attendees). All-day activities store business-timezone midnight of the first day →
midnight after the last day (exclusive). An omitted end defaults to the type's duration (option meta
`durationMinutes`, else 30 minutes). Completing sets `completedAt` / `completedBy`; leaving Completed clears them.

`ActivityAttendee` (owned child, `ON DELETE CASCADE` from `Activity`): `kind` (`user` | `contact` | `email`),
`username` / `contactId` → `Contact` (`NO ACTION`) / `email`, `name` (display snapshot: user's full name, contact
name, or the email's name part; contact renames are written through), `responseStatus` (`needsAction` | `accepted` |
`tentative` | `declined`, default `needsAction`), `respondedAt`, `sortOrder`, `createdAt`. Saves sync attendees by
identity: unchanged rows aren't rewritten and replies of attendees who stay are kept.

Indexes: `Activity` `(isDeleted, startAt)`, `(isDeleted, assignedTo, startAt)` (calendar ranges),
`(relatedModule, relatedId)` (a record's Activities tab), `organizationId`, `contactId`, `status`,
`(reminderSentAt, remindAt)` (reminder sweep), `(isDeleted, createdAt)`, `(isDeleted, assignedTo, createdAt)`,
`(isDeleted, createdBy, createdAt)` (CRM-160), `(conferenceState, updatedAt)` (P3-1 nightly sweep of video links still `requested`);
`ActivityAttendee` `activityId`, `username`, `contactId`, `email`, plus three hand-written **filtered unique** indexes
(one row per colleague, contact and outside email of an activity): `UX_ActivityAttendee_user (activityId, username)
WHERE username IS NOT NULL`, `UX_ActivityAttendee_contact (activityId, contactId) WHERE contactId IS NOT NULL`,
`UX_ActivityAttendee_email (activityId, email) WHERE kind = 'email'`; and `UX_Activity_openFollowUp` on `Activity`
(above) and `UX_Activity_syncKey (syncKey) WHERE syncKey IS NOT NULL` (one activity per calendar event identity,
soft-deleted rows included, so a meeting removed from the CRM is never imported again; P2-3b) on `Activity` (not in
`schema.prisma`, as Prisma can't express a filtered index: `prisma migrate diff` from the schema never shows them, so
don't drop them in a later migration).

**Recurring activities** (migration `20261215110000_recurring_activities`, as of 2026-11-26, Calendar Phase 4;
`activities/activity.series.ts`). Phase 1 R12 holds: a series is stored as **one `Activity` row per occurrence**, never
as an RRULE master, so reminders (`remindAt` / `reminderSentAt` claim), the `startAt`-bounded range queries, busy
times, the 31-day cap and the calendar push keep working on single rows. `Activity` gains `seriesId` (→
`ActivitySeries`, `NO ACTION`; null on a single activity), `originalStartAt` (the rule slot the row fills, UTC; kept when
the occurrence alone is moved), `seriesIndex` (1-based position from the series' first day; rows a split or a new
rule leaves alone are renumbered, null on a day the rule doesn't have) and `seriesException`
(BIT, default 0: changed on its own, series edits leave it). Index `(seriesId, startAt)` (series edits, the nightly
sync window) and the hand-written filtered unique `UX_Activity_seriesOccurrence (seriesId, originalStartAt) WHERE
seriesId IS NOT NULL` (one row per slot, **soft-deleted rows included**, so the nightly extension never re-creates a
deleted occurrence; created through `sp_executesql` because its columns are added in the same batch). An occurrence a
series rewrite removes (the rule no longer has its day, or another row fills its slot) is soft-deleted **and detached**
(`seriesId`, `originalStartAt`, `seriesIndex` set to null), so its slot is free again if the rule returns to that day;
a user's own delete keeps its series columns (as of 2026-11-26, review fixes). The code pairs
occurrences by business day of `originalStartAt` (at most one row per series and day).

**`ActivitySeries`**: `id`, `assignedTo` (owner of every occurrence), rule columns `frequency` (`daily` | `weekly` |
`monthly`, NVARCHAR(10)), `interval` (1–99), `weekdays` (weekly: ISO weekday csv, `"1,3"`), `monthlyMode` (`day` |
`weekday`), `monthDay` (1–31; months without it are skipped), `setPos` (1–4, -1 = last), `setWeekday` (1–7), end
`untilDay` (NVARCHAR(10) `YYYY-MM-DD`, inclusive) or `count` (1–366) or neither (no end); anchor `startDay`
(occurrence 1), `startTime` (NVARCHAR(5) `HH:mm`, null when all-day), `allDay`, `durationMinutes`, `spanDays`
(all-day length); `timeZone` (BUSINESS_TIMEZONE); `templateJson` (NVARCHAR(MAX): the fields every occurrence copies:
type, subject, owner, related record, organization, contact, location, reminder, remarks, `videoMeeting` (the P3-1
choice `meet` / `teams` / null only: never a join URL, conference id, state or request number), attendees, custom fields);
`materializedThrough` (the last business day occurrences were created through, today + 90 after a run);
`endedAt` (no more occurrences will be created: ended, split, cancelled, deleted or the count / until reached);
`splitFromId` (the series a "This and following" edit split it from; no FK); `revision`; `createdBy` / `updatedBy` /
timestamps; soft delete (`isDeleted`, `deletedAt`). Indexes `(isDeleted, endedAt, materializedThrough)` (the nightly
extension: live series not ended whose horizon is behind, least recently written first, so a series that fails is
retried after the others) and `(assignedTo)`. Audited as `ActivitySeries` (module
`activities`).

**`ActivityExternalLink`** (migration `20261128100000_activity_calendar_sync`, as of 2026-11-26, Calendar Phase 2
P2-3b; module `backend-crm/src/modules/calendar-sync`): one activity as seen in one connected calendar, and the
durable push outbox. Owned by `Activity` (`ON DELETE CASCADE`); `connectionId` → `CalendarConnection` (`NO ACTION`:
stopped rows are kept and their links become `detached`). Not audited (the activity's own audit covers the change;
sync-made activity changes are audited under route `job:calendar-sync:<provider>`).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | `uuid()` |
| `activityId`, `connectionId` | NVARCHAR(50) | Unique together |
| `provider` | NVARCHAR(30) | The connection's provider |
| `role` | NVARCHAR(10), default `organizer` | `organizer` \| `attendee` (P2-5). P2-8 (as of 2026-11-26): an `attendee` link is an invited colleague's own copy of the meeting, made by the import or lazily by the `rsvp` job (found by iCalUID); its `baseJson` is `{ "self": "<reply>" }`, the last reply both sides agreed on; `lastErrorCode` `rsvp_refused` / `rsvp_failed` when the calendar refused a CRM reply. When the activity is handed to that colleague, their attendee link becomes their (fresh, `pending`) organizer link, so there is still one link per calendar |
| `state` | NVARCHAR(20), default `pending` | `pending` \| `synced` \| `error` \| `cancelled` \| `removed_remote` \| `unsupported` \| `detached`. An error on a link whose event is gone keeps `cancelled` / `removed_remote` (with `lastErrorCode`), so the next try restores rather than patches |
| `invites` | NVARCHAR(10), default `send` | `send` \| `withhold` (a private copy without attendees: saved by someone other than the owner, D41, or copied by the first-sync backfill with guests, D23; `send` again when the owner presses Send invitations, P2-3c) |
| `heldAttendeesJson` | NVARCHAR(MAX) NULL | Guests a non-owner added to an event that invites (also while the link is `detached`), or that were not on the event when someone other than the new owner re-assigned the activity: held until the owner sends them (D41). JSON array of keys (as of 2026-11-26, P2-3c): `user:<username>` / `contact:<contactId>` (lower-cased) for CRM people, so a contact who gets an email later stays held, and lower-cased addresses for typed emails and entries written before P2-3c; the push resolves them to today's addresses. Null after Send invitations |
| `generation` | INT, default 0 | Re-create counter |
| `requestedId` | NVARCHAR(64) | Google event id we ask for / Graph `transactionId`: `crm` + 40 hex of sha256(activityId:connectionId:generation), so a retried create never duplicates |
| `externalEventId`, `externalEventKey` | NVARCHAR(1024) / NVARCHAR(64) | The provider's event id and its sha256 hex (the indexed key) |
| `iCalUid`, `etag`, `htmlLink`, `providerUpdatedAt` | | The event's identity, last etag (`If-Match`), "open in calendar" link (owner / editors only) |
| `baseJson`, `crmSyncedAt` | NVARCHAR(MAX) / DATETIME2 | `{ crm, provider }`: the last state both sides agreed on (three-way merge on a 412) |
| `dirtyAt` | DATETIME2 NULL | **Outbox**: set inside the activity write's own transaction, cleared by the push with compare-and-set |
| `nextAttemptAt`, `attempts` | | Backoff after a failure / gate (null = now) |
| `lastErrorCode`, `lastErrorMessage` (≤ 300), `lastWarning` (≤ 500), `lastConflictAt`, `lastSyncedAt` | | Status shown in `ActivityView.calendar`; the message to the owner / editors only. P2-5 (as of 2026-11-26): `lastErrorCode = 'too_long'` on a `synced` link whose event is longer than 31 days in the calendar (its time isn't taken); `lastWarning` starting `Follow-ups keep a time` after a follow-up was made all-day there (shown for 7 days after `Activity.externalUpdatedAt`; a push drops it once older, or at once when the CRM moved the follow-up itself) |
| `createdAt`, `updatedAt` | | A link made by the first-sync backfill has `createdAt` = its connection's `backfilledAt` (the run stamp, the same across runs; P2-3c: how the drawer says "copied when your calendar was connected") |

Indexes: unique `(activityId, connectionId)`, `(connectionId, state)`, `(dirtyAt, nextAttemptAt)` (the outbox sweep:
`dirtyAt IS NOT NULL AND dirtyAt < now − 2 min AND (nextAttemptAt IS NULL OR nextAttemptAt <= now)`), and the
hand-written filtered unique `UX_ActivityExternalLink_event (connectionId, externalEventKey) WHERE externalEventKey IS
NOT NULL` (one link per provider event and connection). A unique-index clash is never caught inside a transaction
(D45).

Dropdowns (`DropdownCategory.module = 'activities'`): `activity_status` (fixed system options `Planned`, `Completed`,
`Cancelled`; default `Planned`) and `activity_reminder` (fixed system options; value = label, e.g. `15 minutes before`;
the minutes live in code, `ACTIVITY_REMINDER_MINUTES`). Activities share `shared_followup_type` (see §4.14) and
have their own Customer Response list `activity_customer_response`. An activity related to a lead or an opportunity
offers that record's list instead (`lead_customer_response` / `opportunity_customer_response`, see §4.14); stored as
text; activities read none of the option meta (no Rating, no Sales Stage check, no follow-up cleared).

### 4.26 `Notification` and `EmailLog`

Migration `20261126120000_notifications` (Calendar Phase 1 PR3; new tables only, nothing else changed). Module
`backend-crm/src/modules/notifications`, mail layer `src/services/mail.service.ts`. Both are personal / system logs
like `TableFilter`: **not audited**, hard-deleted by the nightly retention job (00:20, 1000 rows per batch).

`Notification`: one in-app notification for one user (the navbar bell). `id` (uuid), `username` (recipient),
`kind` (`activity_reminder` | `activity_assigned` | `activity_invited` | `contract_renewal` | `calendar_sync_issue` |
`booking_created` (Phase 4, to a booking link's owner, dedupe `booking_created:<bookingId>`, always delivered) |
`records_transferred` (SEC-11 leaver record transfer: "<n> records from <leaver> were moved to you" to each new owner when
the run ends, no record link, dedupe `records_transferred:<runId>:<username>`, always delivered) | `security_alert`
(SEC-12: a security alert rule fired, to every active non-group Monitoring admin, entityModule `audit-log` + the alert
id, dedupe `security_alert:<alertId>:<username>`, always delivered) | `new_sign_in` (CRM-712: a sign-in from a new browser, to
the owner of the account, entityModule `profile`), NVARCHAR(40)), `title`
(≤ 200), `body` (≤ 500, nullable), `entityModule` (`activities` | `contracts` | `admin-integrations` | `audit-log`) + `entityId` (the record it is about),
`dueAt` (UTC instant it is about: the activity's start, the renewal reminder), `actor` (username who caused it, or
`system`), `dedupeKey` (**UNIQUE**, ≤ 200: one row per event and recipient, e.g.
`activity_reminder:<activityId>:<remindAtMs>:<username>`; a retried job or a second worker can't notify twice),
`readAt` (null while unread), `createdAt`. Indexes: `(username, readAt)` (unread count), `(username, createdAt)` (the
list, keyset-paged on `createdAt`, `id`), `createdAt` (purge). Inserts read the existing keys first and go in chunks of
150 rows (SQL Server has no `skipDuplicates` and a 2,100-parameter limit); a P2002 race counts as already sent.

`EmailLog`: one row per outgoing email, the idempotency claim, the email queue and the log of what the CRM mailed
whom (Admin › Email › Email Queue). `id` (uuid), `kind` (`morning_summary` | `morning_summary_test` | `pulse_summary` | `user_invite` |
`password_reset_link` | `outbound_test` | `template_test` | …), `templateKey` (≤ 40, nullable: the `EmailTemplate`
it was rendered from), `toUsername` (nullable, when the recipient is a CRM user), `toEmail` (≤ 120), `fromEmail`
(≤ 120, nullable: the sender it went out as), `subject` (≤ 200), `dedupeKey` (**UNIQUE**, ≤ 200, e.g.
`morning_summary:<YYYY-MM-DD>:<username>`; one-off sends get a unique key), `status` (`queued` | `sending` | `sent` |
`failed` | `skipped`, the last when mail was turned off), `provider` (`gmail` | `smtp`, nullable), `error` (≤ 500, the
provider / connection message or why it was skipped / held, never credentials), `messageId` (≤ 250), `attempts` (INT,
default 0), `bodyEnc` (NVARCHAR(MAX), nullable: the message sealed with secretBox, AAD `EmailLog:<dedupeKey>:body`,
kept until sent so it can be retried; never kept for set-password links), `nextAttemptAt` (nullable: when the queue
may send or retry it), `lastAttemptAt`, `createdAt`, `sentAt`. Indexes: `createdAt` (purge), `(kind, createdAt)`,
`(status, nextAttemptAt)` (the queue; migration `20261229100000_outbound_email`). **Claim:** a send inserts its row
as `sending`; when the key exists (P2002) the send belongs to another run unless that row is `failed` with fewer than
`MAX_SEND_ATTEMPTS` (5) attempts or `skipped`, which is taken over by a conditional update on the status and attempts
read; the row then becomes `sent` or `failed` (with `nextAttemptAt` after 1 min, 5 min, 30 min, 2 h when the error may
pass). The queue claims `queued` / `failed` rows the same way. See system-design §5.2a.

**Retention** (env, read by the nightly job): `Notification` rows that are read and older than
`NOTIFICATION_RETENTION_DAYS` (default 90), and any row older than twice that; `EmailLog` rows older than
`EMAIL_LOG_RETENTION_DAYS` (default 180).

### 4.26a `OutboundEmailSetting` and `EmailTemplate` (Admin › Email)

Migrations `20261229100000_outbound_email`, `20261231090000_outbound_email_smtp` (CRM-149). Module `backend-crm/src/modules/email`. Admin settings: changes are
audited (`EmailSettings` / `EmailTemplate`, CONFIG).

`OutboundEmailSetting`: one row (`id` 1). `provider` (`gmail` | `smtp`, default `gmail`), `enabled` (BIT, default 0:
the company switch), `senderEmail` / `senderName` / `replyTo` (≤ 120, nullable), `dailyLimit` (INT, default 1500,
1–2000), the SMTP server entered on the page: `smtpHost` (≤ 255, nullable: null = the server's `SMTP_*` environment
settings), `smtpPort` (INT, default 587), `smtpSecure` (BIT, default 0: STARTTLS required; 1 = TLS from the first
byte, 465), `smtpUser` (≤ 255, nullable), `smtpPassEnc` (NVARCHAR(MAX), nullable: the SMTP password sealed with
secretBox, AAD `OutboundEmailSetting:1:smtpPass`; never returned, logged or audited), `lastTestAt` / `lastTestOk` /
`lastTestMessage` (≤ 300: the last Check connection / Send test email), `updatedBy`, `createdAt`, `updatedAt`. Gmail
uses the Google service account key sealed in `IntegrationProvider` (`google`). No row, or no `smtpHost` = SMTP from
the environment.

`EmailTemplate`: an admin's wording of a system email; no row = the built-in wording (`email.templates.ts`). `key`
(PK, ≤ 40: `user_invite` | `password_reset` | `password_reset_self` | `account_locked` | `morning_summary` |
`security_alert` (SEC-12) | `new_sign_in` (CRM-712)),
`subject` (≤ 200), `heading` (≤ 200), `body`, `afterButton`, `footer` (NVARCHAR(MAX), long text: no limit),
`buttonLabel` (≤ 80), `updatedBy`, `createdAt`, `updatedAt`. Plain text with `{{mergeField}}` tags, escaped when
rendered.

### 4.27 `Holiday` (Admin › Holidays)

Migration `20261126150000_holidays` (new table only). Module `backend-crm/src/modules/holidays`. The company holiday
list an admin keeps in Admin › Holidays (added one by one or imported from a spreadsheet). Active holidays show on
everyone's calendar as amber all-day entries, and the activity Start / End fields warn when a day is a holiday.

`id` (uuid), `occasion` (≤ 100, spaces collapsed), `holidayDate` (DATE), `status` (`Active` | `Inactive`, default
`Active`: the same Status options and label as Referrals; only Active holidays reach the calendar), `createdBy`,
`updatedBy`, `createdAt`, `updatedAt`. **UNIQUE** `(holidayDate, occasion)`: the same holiday can't be added or
imported twice (the database's case-insensitive collation also treats `holi` and `Holi` as one). Index
`(status, holidayDate)` for the calendar read. Hard delete (no soft delete or undo); every create, edit, status change
and delete is in the audit log (entity `Holiday`, module `holidays`, category CONFIG) with the holiday's values.
Migration `20261126170000_holidays_initial_list` loads the 21 holidays of 2024 and 2025 from the old CRM (Active,
added by `system`, skipping any already there). Migration `20261126190000_holiday_drop_type` drops the short-lived
`holidayType` column (Public / Optional / Company) and its default: the option was removed from Admin › Holidays.
Migration `20261126200000_holiday_repeats_yearly` adds `repeatsYearly` (BIT, default 0): the holiday falls on the same
day and month every year. Such a row keeps its day and month in `holidayDate` with the placeholder year **1904**
(`YEARLY_ANCHOR_YEAR`: a leap year, so 29 Feb fits, and below the 2000–2100 range of one-off holidays, so the unique
index covers both kinds without clashing); the API shows it as `MM-DD`. The calendar read expands yearly rows onto
each year asked for (29 Feb falls on 28 Feb in other years). A one-off holiday that a yearly one of the same occasion
already covers is refused as a duplicate; a yearly one may be added while one-off copies exist, and the calendar
shows such a day once.

### 4.28 `IntegrationProvider` (Admin › Integrations)

Migration `20261126220000_integrations` (new table only; Calendar Phase 2 P2-1); columns reshaped for admin-managed
calendar connections by `20261128090000_calendar_admin_connect` (P2-2b, as of 2026-11-26). Module
`backend-crm/src/modules/integrations`. One row per external provider an admin has saved; no row = not set up, and
every provider starts switched off. The Google key and the Microsoft / Zoom secrets are stored **only** here, sealed.

| Column | Type | Notes |
| --- | --- | --- |
| `provider` | NVARCHAR(30) PK | `google` \| `microsoft` \| `zoom` |
| `enabled` | BIT, default 0 | People on this provider's domains are enrolled only while on; switching on needs a passing app-level test; Zoom stays off until Phase 3 |
| `clientId` | NVARCHAR(200) NULL | Google: the service account's numeric `client_id`, taken from the uploaded key; Microsoft / Zoom: the app's client id. Not secret |
| `secretsEnc` | NVARCHAR(MAX) NULL | Sealed JSON: Google `{ serviceAccountKey }` (the whole key file as text), Microsoft `{ clientSecret }`, Zoom `{ clientSecret, webhookSecret? }`: `enc:v1:<keyId>:<iv>:<tag>:<ct>`, AES-256-GCM, AAD `IntegrationProvider:<provider>:secrets` ([system design §3.6](system-design.md#36-security-model)). Never returned, logged or audited |
| `keyId` | NVARCHAR(8) NULL | Key that sealed `secretsEnc` (`npm run integrations:reencrypt` moves rows to the active key) |
| `secretHintsJson` | NVARCHAR(MAX) NULL | Non-secret hints: Google `{ serviceAccountKey: { clientEmail, clientId, projectId, privateKeyId, updatedAt, updatedBy } }`; Microsoft / Zoom `{ clientSecret: { last4, updatedAt, updatedBy, expiresOn? }, webhookSecret?: {…} }`; also the marker of the last passing app-level test (`appTest`, with the `clientVersion` it passed for) |
| `settingsJson` | NVARCHAR(MAX) NULL | Google `{ domains }`, Microsoft `{ tenantId, domains }`, Zoom `{}`. `domains`: company email domains the provider serves (a domain belongs to at most one provider, checked under the app lock `integration-provider:domains`) |
| `clientVersion` | INT, default 1 | Bumped by any credentials change (key, client id, secret, tenant): part of the in-memory token cache key, so grants made with old credentials are never reused |
| `lastTestAt`, `lastTestOk`, `lastTestMessage` (≤ 300) | | Last "Test connection" result; cleared when credentials change |
| `healthStatus` | NVARCHAR(10), default `unknown` | App-level health found while syncing: `unknown` \| `ok` \| `error` (P2-2b) |
| `healthCode`, `healthAt` | NVARCHAR(50) NULL, DATETIME2 NULL | The app-level error code (`delegation_missing`, `key_invalid`, `invalid_client`, …) and when |
| `updatedBy`, `createdAt`, `updatedAt` | | |

Saves lock the row (`acquireLocks`) and are audited as entity `IntegrationProvider` (module `admin-integrations`,
category CONFIG) with `secretChanged` / `serviceAccountKeyChanged` / `webhookSecretChanged` / `secretCleared` flags instead of values. Company
calendar settings are not here: they are the module setting `ModuleSetting (activities, calendarSync)`; which
Followup Types sync is option meta `calendarSync` on `shared_followup_type` options (missing = on; Task / Note never).

### 4.29 `CalendarConnection` (an employee's company calendar sync state) and `CalendarSyncUser`

Migration `20261127090000_calendar_connections` (Calendar Phase 2 P2-2) created it for per-user OAuth; migration
`20261128090000_calendar_admin_connect` (P2-2b, as of 2026-11-26) turned it into **per-user sync state with no tokens**.
Module `backend-crm/src/modules/calendar-sync`. Rows are created and stopped only by the enrolment reconcile
(`enrolment.ts`), never by the employee. One row per (user, provider, mailbox) identity: an email or provider change
stops the old row and starts a new one; stopped rows are kept for link history (their `ActivityExternalLink` rows
become `detached`; re-activation re-attaches the organizer links of activities ending after yesterday, P2-3b, and the
invitation copies (attendee links) of live activities ending after yesterday as `synced` with no etag, which the next
pull reads back once, P2-8 as of 2026-11-27). No FK to `Users`.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | `uuid()` |
| `username` | NVARCHAR(50) | The CRM user |
| `provider` | NVARCHAR(30) | `google` \| `microsoft` \| `fake` (dev-only test calendar, `CALENDAR_FAKE_PROVIDER`) |
| `accountEmail` | NVARCHAR(254) | The user's company email at enrolment, lower-cased (Google JWT `sub`, Graph `/users/{mailbox}`) |
| `status` | NVARCHAR(20), default `pending` | `pending` (enrolled, not checked yet) \| `ok` \| `error` (a user-level problem) \| `stopped` |
| `statusReason` | NVARCHAR(50) NULL | `error`: `user_not_found`, `user_unavailable`, `calendar_unavailable`, `mailbox_out_of_scope`, `no_mailbox`; `stopped`: `excluded`, `user_inactive`, `email_changed`, `provider_changed`, `provider_removed`, `no_email`, `oauth_retired` (P2-2's OAuth rows; never reactivated) |
| `source` | NVARCHAR(10), default `domain` | How the provider was chosen: `domain` \| `override` |
| `calendarId` | NVARCHAR(200), default `primary` | `primary` (Google) / `''` = default calendar (Graph) |
| `syncCursor`, `syncWindowStart`, `syncWindowEnd`, `fullSyncAt` | | The pull (P2-5, as of 2026-11-26): Google sync token / Graph delta link (never logged; stored only when every change of the run applied, and only over the cursor the pull started from, so a cursor dropped while it ran stays dropped, P2-8 as of 2026-11-27; null = the next pull is a full sync), the full sync's window (now − 7 days … now + 400 days; an Outlook window is re-baselined nightly 30 days after its full sync, i.e. once `syncWindowStart` is older than 37 days), the last full sync |
| `backfilledAt`, `backfillCount` | | The first-sync backfill (as of 2026-11-26, P2-3c): `backfilledAt` = its run stamp, claimed when the first run starts (`WHERE backfilledAt IS NULL`) and reused by a run started again; `backfillCount` = how many activities it copied (links on the row carrying the stamp), written last (`WHERE backfillCount IS NULL`). `backfillCount` null = not done (the `enrolled` job and the poll re-queue it). Never reset, so it runs once per row |
| `lastPulledAt`, `lastPushedAt`, `lastSuccessAt`, `lastCheckedAt` | | Sync health |
| `nextCheckAt` | DATETIME2 NULL | Earliest next health check after a user-level error (backoff 15 min → 1 h → 6 h → 24 h) |
| `lastErrorAt`, `lastErrorCode`, `lastErrorMessage` (≤ 300), `consecutiveFailures` | | `lastErrorMessage`: provider text for admins only (never shown to the employee, never logged at info) |
| `leaseId`, `leaseUntil` | | Per-connection push mutex (P2-3b): claimed with a compare-and-set `UPDATE`, 120 s, extended while a long run works (checked before every provider call, extended when less than 110 s is left; a push that lost it stops); expired ones cleared by the 00:25 calendar nightly |
| `enrolledAt` (was `connectedAt`), `stoppedAt` (was `disconnectedAt`), `stoppedBy` (was `disconnectedBy`) | | Renamed with `sp_rename`, data kept. `stoppedBy`: the admin whose change stopped it, or `system` |
| `createdAt`, `updatedAt` | | |

Dropped by P2-2b: `kind`, `accountId`, `tenantId`, `grantedScopes`, `clientVersion`, `accessTokenEnc`,
`refreshTokenEnc`, `accessTokenExpiresAt`, `refreshTokenExpiresAt`, `keyId`, `tokenVersion`, `importMeetings` (moved to
`CalendarSyncUser`), and the indexes on them. Before dropping, the migration stops live P2-2 rows (`oauth_retired`) and
nulls their tokens, clears Google's stored OAuth client (switched off, `clientVersion` + 1), switches Microsoft off
with `domains: []` (client id, secret and tenant kept) and deletes `calendar_reconnect` notifications.

Indexes: `(username, status)`, `(provider, status)`, `(status, nextCheckAt)`, and two hand-written **filtered unique**
indexes on the live statuses (`WHERE status IN ('pending','ok','error')`): `UX_CalendarConnection_user (username)` (one
live calendar per person) and `UX_CalendarConnection_mailbox (provider, accountEmail)` (one person per mailbox). The
reconcile takes the app lock `calendar-connection:user:<username>`; a unique-index clash is never caught inside the
transaction (D45): another live row on the same mailbox is found before the insert, its owner is reconciled first
(outside the transaction), then this person once more. Audited as entity `CalendarConnection` (audit module
`calendar`) with actions `ENROL` (`{ username, provider, accountEmail, source, trigger, reactivated? }`) / `STOP`
(`{ username, provider, accountEmail, reason, by }`); P2-2's `CONNECT` / `DISCONNECT` stay in history.

**`CalendarSyncUser`** (new in P2-2b): the admin's choices for one employee (Admin › Integrations › People). A row
exists only while something differs from the default (provider by email domain, included, no import).

| Column | Type | Notes |
| --- | --- | --- |
| `username` | NVARCHAR(50) PK | |
| `provider` | NVARCHAR(30) NULL | null = by email domain; `google` \| `microsoft` \| `fake` (only while `CALENDAR_FAKE_PROVIDER` is on) |
| `excluded` | BIT, default 0 | 1 = never synced (live row stopped `excluded`; events already in the calendar stay) |
| `note` | NVARCHAR(200) NULL | Why; shown on the People table |
| `importMeetings` | BIT, default 0 | P2-8 (as of 2026-11-26): "Import customer meetings", set by admins only on the People dialog (409 `MEETING_IMPORT_OFF` while the company switch `allowMeetingImport` is off). With both on, the person's calendar pull imports customer meetings and their CRM replies go to their calendar |
| `updatedBy`, `createdAt`, `updatedAt` | | |

Audited as entity `CalendarSyncUser` (module `admin-integrations`) CREATE / UPDATE / DELETE.

**`CalendarWatchChannel`** (migration `20261215090000_calendar_watch_channels`, as of 2026-11-26, Calendar Phase 2
P2-7; new table only, empty on deploy): one Google push channel (`events.watch`) or Microsoft Graph subscription per
synced person, so changes made in their calendar reach the CRM in seconds ([system design](system-design.md) §5.4
Webhooks). Its own table because a Google renewal overlaps two channels for a while (Google has no renew call).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(64) PK | Our channel id `w<8 hex of sha256(PUBLIC_API_URL)>-<uuid>` (Google `X-Goog-Channel-ID`); a channel made for another public address is replaced |
| `connectionId` | NVARCHAR(50) → `CalendarConnection` | `NO ACTION` (connection rows are never deleted) |
| `provider` | NVARCHAR(30) | `google` \| `microsoft` \| `fake` |
| `externalId` | NVARCHAR(200) NULL | Google `resourceId` / Graph subscription id; NULL on a `failed` row |
| `tokenKeyId` | NVARCHAR(8) | The `INTEGRATIONS_ENCRYPTION_KEY` ring key whose HKDF `webhook` subkey signs the Google channel token / Graph `clientState` (no secret is stored); an old key id → replaced |
| `generation` | INT, default 1 | Graph: + 1 on each re-create (part of the signed `clientState`, so an old subscription's notifications are refused) |
| `expiresAt` | DATETIME2 | The provider's expiry (Google ≤ 7 days, Graph ≤ 10,080 minutes); renewed 3 days before. On a `failed` row: when it was tried |
| `status` | NVARCHAR(20), default `active` | `active` \| `stopped` \| `failed` (the provider refused the watch; retried after 6 h, nightly always) |
| `createdAt` | DATETIME2, default now | `stopped` / `failed` rows are deleted 30 days after it (nightly) |

Indexes: `(connectionId, status)` (a person's channels; People's webhook column), `(externalId)` (Graph notifications
look up by subscription id), `(status, expiresAt)` (renewals, the safety-net poll's healthy set). No filtered index
and no unique index: two `ensure` runs racing for one person can leave two active rows; the next run stops the older
one (no unique-index error to handle, D45). Not audited (system bookkeeping, like `ActivityExternalLink`).

### 4.30 `UserPreference` (My Profile › Notifications)

Migration `20261127100000_user_preferences` (Profile Phase 3, as of 2026-11-26; new table only). Module
`backend-crm/src/modules/preferences`. A user's own notification switches, default reminder and out of office: one row
per user, created on their first save that changes something. **No row = every default** (all switches on, company
default reminder, not out of office), which is the behaviour before this table, so nothing is backfilled or seeded.

| Column | Type | Notes |
| --- | --- | --- |
| `userId` | INT PK, FK → `Users.Id` (CASCADE / NO ACTION) | Deleting a user deletes the row (the app only deactivates users) |
| `notificationsJson` | NVARCHAR(MAX) NULL | The user's own switches per notification type and channel (COM-02, migration `20270213090000_notification_center`): `{ <kind>: { bell?, email?, push? } }` holding only the switches turned **off** (a switch turned back on is removed; NULL = none). Read only for types whose admin setting `notifications.center` allows "People may turn it off"; the bell off turns the whole type off for the user (`notifications/notification.preferences.ts`, `notification.delivery.ts` `channelsFor`). Replaced the four BIT columns `inAppActivityReminder` / `inAppActivityAssigned` / `inAppActivityInvited` / `inAppContractRenewal` (0 values were copied as `{"bell":false}`) |
| `emailMorningSummary` | BIT NOT NULL, default 1 | The 9 AM morning summary email |
| `defaultReminder` | NVARCHAR(30) NULL | Pre-fills Reminder on activities the user creates (client side): an `ACTIVITY_REMINDERS` label, `none` (No reminder), NULL = company default |
| `outOfOfficeFrom`, `outOfOfficeTo` | DATE NULL | Inclusive business-timezone days, stored at UTC midnight like `Holiday` / `Contract` dates; both set or both NULL. At most 365 days; a new or changed range can't end in the past or start more than 365 days ahead (`preferences.rules.ts`). While today is in range: no morning summary, and "Out of office until …" next to the user in pickers and Admin › Users. Bell notifications keep arriving. An ended range stays stored but reads as none |
| `outOfOfficeMessage` | NVARCHAR(200) NULL | Optional; shown as the tooltip of the away label |
| `emailSignature` | NVARCHAR(MAX) NULL | Plain text added under the emails the user sends from a record (COM-01, migration `20270214090000_customer_emails`); may hold merge fields (`{{sender.phone}}`); no limit; NULL = none |
| `homeDashboardId` | NVARCHAR(50) NULL | What the Dashboard page opens on (RPT-01, migration `20270210100000_dashboards`): the `Dashboard.id` of a saved dashboard, or a built-in tab's key (`today`, `sales`, `support`, `team`, `renewals`; `starter`, "the built-in one", means `today`); NULL = the first dashboard of the user's role, else Today. Not a foreign key: a tab or dashboard the user can no longer open falls back the same way, and deleting a dashboard clears it |
| `createdAt`, `updatedAt` | DATETIME2 | |

No extra index: reads are by primary key, by a batch of usernames through the `Users` join (the bell producer, at
most 500 per query), or the full list with the user directory. Saves take the per-user application lock
(`user:id:<id>`, shared with My Profile and Admin › Users) and are audited as `User UPDATE` with the changed columns
(dates as `YYYY-MM-DD`, notification switches as `notification.<kind>.<channel>`); a save that changes nothing writes nothing.

### 4.31 `CompanyFormatSettings` (Admin › Company formats)

Migration `20261127120000_company_formats` (Profile Phase 5, as of 2026-11-26; new table only). Module
`backend-crm/src/modules/company-formats`. How dates, times and numbers are shown across the CRM, its PDFs, the
morning email and new notification texts: one company-wide setting (no per-user locale). **Single row, `id = 1`**,
written by the first save and deleted by "Reset to CRM defaults". **No row = not customized**: every screen keeps the
style it had before this table (each call site has its own legacy pattern, e.g. `24-Oct-2026` in lists, `25 Nov 2026`
in forms and PDFs), so nothing is seeded or backfilled. Formats change display only: no stored value, API field or
export column changes with them.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | INT PK | Always 1 |
| `dateFormat` | NVARCHAR(12), default `DD-MMM-YYYY` | `DD-MMM-YYYY`, `DD MMM YYYY`, `DD/MM/YYYY`, `DD-MM-YYYY`, `MM/DD/YYYY` or `YYYY-MM-DD` (`DATE_FORMATS`) |
| `timeFormat` | NVARCHAR(3), default `12h` | `12h` (`1:07 PM`) or `24h` (`13:07`) |
| `numberGrouping` | NVARCHAR(13), default `indian` | `indian` (12,34,567.89, lakh / crore words) or `international` (1,234,567.89, million / billion words) |
| `updatedBy` | NVARCHAR(50) NULL | Username of the last admin who saved |
| `updatedAt` | DATETIME2 | |

Values are checked by the API (no CHECK constraints, like the rest of the schema); a stored value outside the lists
reads as that field's default (with a warning in the log). The currency is not stored: it stays INR (`₹`, 2 decimals
in documents), and quotations keep their own per-record `currency` code (opportunities are in rupees). The timezone stays
`BUSINESS_TIMEZONE` (env). Saves and resets take the `company-formats` application lock and are audited as
`CompanyFormats UPDATE` (entity id `company-formats`, audit module `company-formats`, CONFIG) with the changed fields
and `customized`; saving the stored values again writes nothing.

### 4.32 `BookingLink` and `BookingLinkBooking` (booking links, Calendar Phase 4)

Migration `20261128120000_booking_links` (as of 2026-11-26; new tables only, no existing data changes; hand-written,
identical to `prisma migrate diff --from-empty` for these tables). Module `backend-crm/src/modules/booking-links`. The
company switch and who may create links live in `ModuleSetting (activities, bookingLinks)` `{ enabled, whoCanCreate }`
(no row = off, everyone).

`BookingLink`: one public scheduling page (`/book/<slug>`) of one employee. **Never hard-deleted** (turned off with
`isActive`), so a slug is never handed to someone else. Audited (`BookingLink` CREATE / UPDATE, module `booking-links`).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `slug` | NVARCHAR(60), **UNIQUE** (`BookingLink_slug_key`, every row) | `<first name>-<title>-<8 random chars>`, generated by the server; "New address" replaces it |
| `ownerUsername` | NVARCHAR(50) | Whose calendar is offered and who owns the booked activities (no FK, as everywhere) |
| `title` | NVARCHAR(120) | |
| `followupType` | NVARCHAR(30), default `Meeting` | Followup Type of the booked activity (not Task / Note) |
| `durationsJson` | NVARCHAR(200) | JSON array of minutes, first = default (1–4 of 10–240) |
| `slotStepMinutes` | INT, default 30 | 15 / 30 / 60 |
| `location` | NVARCHAR(250) NULL | Copied to the activity, shown on the page |
| `videoMeeting` | NVARCHAR(20) NULL | Default video meeting of booked meetings: `meet` \| `teams` \| NULL (none; Zoom never). Saved only when the type offers video and the owner's company calendar creates that kind of link (`409 VIDEO_PROVIDER_NOT_CONNECTED`); copied to the booked activity's `conferenceProvider` (state `requested`, the push makes the link) when both still hold at booking time, else the activity's remarks say why. Migration `20261216110000_booking_video` (as of 2026-11-27; NULL on existing rows, no index: read only with its row) |
| `note` | NVARCHAR(1000) NULL | Shown on the page |
| `availabilityJson` | NVARCHAR(MAX) | `{ "1": [{ "start": "09:00", "end": "13:00" }], … }`, ISO weekday → ≤ 3 ranges in `BUSINESS_TIMEZONE`; an unreadable value reads as "no hours" |
| `bufferBeforeMinutes` / `bufferAfterMinutes` | INT, default 0 | 0–120 |
| `minNoticeMinutes` | INT, default 240 | 0–20160 |
| `horizonDays` | INT, default 30 | 1–60 |
| `maxPerDay` | INT NULL | Bookings of this link per business day; null = no limit |
| `reminder` | NVARCHAR(30) NULL | Activity reminder label of the booked activity |
| `askPhone` / `askCompany` | BIT, default 0 | Extra questions on the page |
| `relatedModule` / `relatedId` | NVARCHAR(30) / NVARCHAR(50) NULL | Optional related record of every booked activity |
| `isActive` | BIT, default 1 | |
| `createdBy`, `updatedBy`, `createdAt`, `updatedAt` | | `updatedAt` is also the link version signed into slot tokens: an edit voids times already shown |

Index `(ownerUsername, isActive)` (the owner's list, the 20-per-person cap).

`BookingLinkBooking`: one booking that came in from the internet (not audited itself: the activity's CREATE entry is,
with route `public:booking`, IP and user agent). `id`, `bookingLinkId` (FK → `BookingLink`, NO ACTION), `activityId` (the
activity created; no FK, activities are soft-deleted), `ownerUsername`, `startAt` / `endAt`, `visitorName` (≤ 100),
`visitorEmail` (≤ 120, lower-cased), `visitorPhone` (≤ 30), `visitorCompany` (≤ 200), `contactId` (the Contact matched by
email, if exactly one live contact had it), `tokenHash` (NVARCHAR(64), sha256 hex of the slot token, **UNIQUE**
`BookingLinkBooking_tokenHash_key`: a token books once; a resubmit by the same email gets the same confirmation, looked up by this hash before the
token's expiry and the busy check, as of 2026-11-26), `createdAt`. Indexes
`(bookingLinkId, startAt)` (bookings per day for `maxPerDay`, counting only activities still live and not cancelled) and
`(bookingLinkId, createdAt)` (the management list, newest first). Kept with the link (no purge yet; visitor details are
also on the activity as an attendee and in its remarks).

### 4.33 `LoggedEmail`, `LoggedEmailCopy`, `LoggedEmailLink`, `LoggedEmailMailbox` (email logging, Calendar Phase 4)

Migration `20261216100000_email_logging` (as of 2026-11-27, with the review fixes; new tables only, no existing data changes; hand-written,
identical to `prisma migrate diff` for these tables plus the filtered index below). Module
`backend-crm/src/modules/email-log`; see [system design §5.5](system-design.md). Named `LoggedEmail*` because `EmailLog`
is the outgoing-mail delivery log (§4.26). Company settings live in `ModuleSetting (activities, emailLogging)`
`{ enabled, defaultForPeople, visibility, retentionMonths, storeSnippets, enabledAt, defaultOnAt }` (no row = off, off,
restricted, 24, true, null, null; the two ISO stamps are written by the server when the switch / the default for people
turns on and bound the logging start).
No FKs to users or records (usernames and record ids, as everywhere); FKs inside the group cascade from `LoggedEmail`.

`LoggedEmail`: one email, stored **once per RFC Message-ID** whichever employees' mailboxes hold it. Not audited.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `messageIdHash` | NVARCHAR(64) NULL | sha256 hex of the trimmed Message-ID + `\n` + the lower-cased sender (the header is sender-controlled, so a reused id from another sender is another email); **filtered UNIQUE** `UX_LoggedEmail_messageIdHash` `WHERE messageIdHash IS NOT NULL` (hand-written; decides concurrent inserts, D45). NULL when the mail has no Message-ID, or when a row with the same hash has a sent time more than 48 h apart (stored as its own email, not merged) |
| `threadId` | NVARCHAR(200) NULL | Provider thread / conversation id of the first copy |
| `subject` | NVARCHAR(300) | `(no subject)` when empty; one line |
| `fromEmail` / `fromName` | NVARCHAR(254) / NVARCHAR(200) NULL | |
| `toJson` / `ccJson` | NVARCHAR(4000) | JSON `[{ email, name? }]`, ≤ 25 addresses kept across both, never Bcc |
| `moreRecipients` | INT, default 0 | Addresses not kept |
| `sentAt` | DATETIME2 | Received time for received mail (Gmail `internalDate`, Graph `receivedDateTime`), sent time for the employee's sent mail; capped at ingestion time + 5 min (a forged future Date header can't escape retention) |
| `direction` | NVARCHAR(3) | `in` / `out` (sender on a company domain) |
| `snippet` | NVARCHAR(500) NULL | Plain text only (entities decoded, tags / control characters stripped); NULL with "Keep a short snippet" off (turning it off clears the stored ones in bounded batches, and the API never returns one while it is off) |
| `hasAttachments` | BIT | Flag only; attachments are never stored |
| `provider` | NVARCHAR(30) | `google` / `microsoft` / `fake` of the first copy |
| `ownerUsername` | NVARCHAR(50) | Mailbox of the first copy |
| `createdAt` | DATETIME2 | |

Indexes `(sentAt)` (retention), `(ownerUsername)`.

`LoggedEmailCopy`: one mailbox that holds the email. `id`, `emailId` (FK → `LoggedEmail`, CASCADE), `username`,
`provider`, `providerMessageId` (NVARCHAR(300)), `providerThreadId` (NVARCHAR(200) NULL), `webLink` (NVARCHAR(1000) NULL,
Graph's link; Gmail's is built from the id), `direction`, `addressed` (BIT, default 0: the mailbox's address is the
sender or in To / Cc, or it is the sender's copy; 0 = received as Bcc or through a list, so it is listed as a participant
only to that employee), `createdAt`. **UNIQUE** `(username, providerMessageId)` (a
re-run never doubles a copy); index `(emailId)`. Visibility `restricted` reads "the caller holds a copy" from here.

`LoggedEmailLink`: one CRM record the email shows on. `id`, `emailId` (FK → `LoggedEmail`, CASCADE), `module`
(NVARCHAR(20): `contacts` / `leads` / `opportunities` / `referrals` (CRM-666)), `recordId` (NVARCHAR(50)), `matchedEmail` (NVARCHAR(120) NULL, the
address that matched; for an opportunity, its contact's address), `sentAt` (copied for the list order),
`createdAt`. **UNIQUE** `(emailId, module, recordId)`; index `(module, recordId, sentAt)` answers a record's Emails tab
newest first.

`LoggedEmailMailbox`: per employee, the admin's switch and the ingestion state. `username` PK; `mode` (NVARCHAR(10) NULL:
`on` / `off` / NULL = company default), `modeUpdatedBy`, `modeUpdatedAt`; `provider`, `accountEmail` (NVARCHAR(254), the
mailbox read); `cursorJson` (NVARCHAR(MAX): Gmail `{ historyId }`, Graph `{ inbox, sent }` delta links, fake
`{ position }`); `status` (default `idle`; `ok` / `error`), `errorLevel` (`user` / `app`), `lastErrorCode`
(NVARCHAR(50)), `lastErrorMessage` (NVARCHAR(300), admin text), `lastErrorAt`, `consecutiveFailures`; `lastRunAt`,
`lastSuccessAt`, `nextRunAt`; `loggedCount`; `loggingSince` (DATETIME2 NULL: when the person's effective switch last
turned on; mail from before max(`loggingSince`, `purgedAt`, the company `enabledAt`, and `defaultOnAt` for people on the
default) is never logged); `leaseId` / `leaseUntil` (one run per mailbox; a purge takes it too); `purgedAt` / `purgedBy`;
`createdAt`, `updatedAt`. Index `(status, nextRunAt)`. Audited: `LoggedEmailMailbox` CREATE / UPDATE (the mode) and PURGE
(module `admin-integrations`). A new table rather than a `CalendarSyncUser` column, so it doesn't touch the calendar
choice rows.

### 4.34 `RecordEvents` (record events outbox, admin plan F-03)

One row per change to a CRM record, written by `audit.service` in the same transaction as the record's audit entry
(migration `20270108090000_record_events`; system-design §5.6). Columns:

- `id` is a BIGINT identity, so id order is commit order.
- `type` is `created`, `updated`, `deleted`, `restored` or `converted`.
- `module`, `entityType`, `entityId` and `auditAction` identify the change. `module` is the audit row's, except a
  sub-opportunity's (`sub-opportunities`, while its audit row says `opportunities`; CRM-640).
- `changedFields` is `|field|field|` and `changesJson` is the redacted diff. Both are set on updates only.
- `actor`, `source` and `requestId` record who made the change and from where.
- `createdAt`.
- Processing state: `status` (`pending`, `processing`, `done` or `failed`), `attempts`, `availableAt` (retry
  backoff), `claimedAt` and `claimedBy` (worker host and pid), `processedAt` and `lastError`.

Indexes: `(status, availableAt, id)` for the claim, `(entityType, entityId, id)` for a record's events, and
`processedAt` for the purge. Done rows are deleted after 30 days and failed rows after 90.

### 4.35 `MassAction` (Admin › Data › Mass Update, DAT-03)

One mass update run: change the owner of, set a field on, or soft-delete every record of a module that a Filter
dialog selection kept (migration `20270111090000_mass_actions`; system-design §5.7). Columns:

- `id` NVARCHAR(50) uuid, also the BullMQ job id and the `requestId` of every audit entry the run writes.
- `module` NVARCHAR(40): the module key (`leads` … `referrals`), or `leaver` for a leaver record transfer
  (Admin › Users, SEC-11: several modules in one run); `action` NVARCHAR(20): `transfer` | `update` | `delete`
  (`leaver`: always `transfer`).
- `criteriaJson` NVARCHAR(MAX): the Filter dialog criteria (`{ conditions }`) the records were picked by.
- `paramsJson` NVARCHAR(MAX): transfer `{ assignTo, assignToName }`, update `{ fieldKey, fieldType, isCustom, value }`
  (the value as written: option values, `YYYY-MM-DD`, numbers as text, `null` / `[]` / `false` to clear), delete `{}`;
  leaver `{ kind: 'leaver', leaverUserId, leaver (username), leaverName, scope: open | all, parts: [{ module, assignTo,
  assignToName }], ownerNames (the names a record may hold for the leaver: the username, and the full name unless
  another user has it), selectedAt (ISO: when the records were picked, the series items' cut-off) }` (`criteriaJson`
  is then `{ "conditions": {} }`).
- `summary` NVARCHAR(300): the run in words for the history list ("Change Assigned To to Asha Rao on 128 leads").
- `idsJson` NVARCHAR(MAX): the matching record ids, frozen when the run was created, ordered by id (≤ 10,000). A leaver
  run holds `"<module>:<id>"` items, modules in the order leads, opportunities, quotations, contracts, tickets,
  organizations, contacts, referrals, activities, ids ascending in each, then
  `"activity-series:<seriesId>"` per repeating activity series (≤ 50,000 in all).
- `status` NVARCHAR(20): `queued` | `running` | `completed` | `cancelled` | `failed`.
- `total`, `processed` (index of the next id in `idsJson`, so a resumed run carries on there), `succeeded`, `skipped`,
  `failed` INT.
- `detailsJson` NVARCHAR(MAX), default `[]`: the first 500 failures and skips, `{ id, label, reason, kind }` (leaver
  runs add `module`; a record a duplicate rule refused adds `matches`, the 409's `DuplicateMatchDto[]` as the
  requester could see them, served to the requester only).
- `message` NVARCHAR(500) NULL: why the run failed, or who cancelled it.
- `cancelRequested` BIT: Cancel on a running run; it stops before its next chunk.
- `originJson` NVARCHAR(MAX) NULL: the starting request's audit origin (IP, browser, screen, session).
- `requestedById` INT, `requestedBy` NVARCHAR(50): the admin who started it (every record is written as them).
- `createdAt`, `startedAt` NULL, `finishedAt` NULL, `heartbeatAt` NULL (written after every chunk and every 15 s; a
  running run whose heartbeat is older than 2 minutes is picked up again), `claimToken` NVARCHAR(36) NULL (set by the runner
  that claims the run; its progress and finish writes require it, so a runner whose run was taken over writes nothing
  more).
- `source` NVARCHAR(20), default `admin` (migration `20270310090000_mass_action_source`, Jira CRM-467): `admin` for runs
  of Admin › Data › Mass Update and Admin › Users (one queued / running at a time across the app), `list` for a list's
  Bulk action › Bulk update (one at a time per `requestedById`, beside the admin runs; the runner needs only the
  module's Edit right). A list run's `paramsJson` is `{ changes: [{ fieldKey, fieldType, isCustom, value }],
  assignTo?, assignToName? }` and its `criteriaJson` `{ "conditions": {} }` (the ids are the list's selection). Index
  `(requestedById, status)`.
- `undoOfId` NVARCHAR(50) NULL (migration `20270311090000_mass_action_undo`, Jira CRM-469): on an undo run (`action:
  'undo'`, `paramsJson` `{ undoAction: 'update' | 'transfer' | 'delete' }`), the run it puts back; index `(undoOfId)`. A
  run with a queued, running or completed undo can't be undone again.
- `subjectUserId` INT NULL (migration `20270114090000_mass_action_subject_user`): a leaver run's user (the leaver whose
  records it moves), so Admin › Users shows that user's latest transfer; null for every other run. A plain id like
  `requestedById` (no foreign key).
- `moduleCountsJson` NVARCHAR(MAX) NULL (same migration): a leaver run's per-module counts `{ module: { succeeded,
  skipped, failed, moved? } }` (`moved`: series occurrences moved one by one under a series item, on top of its items), written with every progress write, so they stay exact past the 500 kept details and across a
  resume (the end audit entry and the owners' bells read them); null for every other run.

Indexes: `(status)` for the one-active-run check and the resume, `(createdAt)` for the history, `(subjectUserId)` for a
user's latest transfer. Kept as history
(never deleted). No foreign keys: the records and the user are referenced by id / username, as in the audit log.

### 4.36 `SecurityAlert` (Admin › Audit Log › Alerts, SEC-12)

One security alert a rule of the company setting `security.alertRules` raised (migration
`20270120090000_security_alerts`, as of 2026-12-04; module `backend-crm/src/modules/security-alerts`; system-design
§3.6). Columns:

- `id` INT IDENTITY (clustered).
- `rule` NVARCHAR(40): `failed_sign_ins` | `mass_deletes` | `large_export` | `many_records` | `new_device` (CRM-712) | `admin_granted` | `virus_found` (CRM-344, CRITICAL, one per detection).
- `subjectKey` NVARCHAR(200): what the rule counted by: the IP, the username, `<username>:<module>` (exports; `audit-log`
  for the Audit Log's own export), the person (one admin grant) or `<via>:<event id>` (a grant to several people).
- `dedupeKey` NVARCHAR(300) **UNIQUE**: `<rule>:<subject lower-cased>:<floor(now / cooldown)>`, or
  `admin_granted:<event uuid>`. The cooldown itself is a sliding check before the insert (no alert of the rule and
  subject younger than the cooldown, or the rule's window when longer, on the `(rule, subjectKey, createdAt)` index):
  the clock-aligned bucket key only absorbs two processes (the sweep in every API / worker process, the sign-in
  counter) raising at the same moment; the second insert fails with P2002 and is ignored.
- `severity` NVARCHAR(10): `WARNING`, or `CRITICAL` for `admin_granted`.
- `title` NVARCHAR(300): "6 failed sign-ins from 203.0.113.5 in 10 minutes", "72 records deleted by asha in 10
  minutes", "Leads export of 4,812 rows by ravi", "Admin access granted: Ravi Kumar is now Sales Admin (Data)".
- `detailsJson` NVARCHAR(MAX): what was counted, per rule (ip / usernames, username / modules, the export's module and
  rows, the granted users at most 20 and their count), the rule's threshold and window, and up to 20 sample `AuditLog`
  ids (strings).
- `eventCount` INT, `windowStart` / `windowEnd` DATETIME2: how many events in which window (an export or a grant: the
  moment it happened, both ends equal).
- `status` NVARCHAR(15), default `open`: `open` | `acknowledged` | `resolved`; `acknowledgedBy` NVARCHAR(50) /
  `acknowledgedAt`, `resolvedBy` NVARCHAR(50) / `resolvedAt` (null until then).
- `note` NVARCHAR(MAX) NULL: the resolution note (long text: no limit).
- `createdAt`.

Indexes: `(status, createdAt)` (the Alerts tab's status pills, newest first, and the open count), `(createdAt)` (the
All pill), `(rule, subjectKey, createdAt)` (the raise's cooldown check: the latest alert of a rule and subject).
**Lifecycle:** inserted by `securityAlertService.raise` outside any transaction, then audited and announced
(bell, email); acknowledged and resolved by conditional UPDATEs (`WHERE id = … AND status = <the status read>`, re-read
and retried when another admin moved it meanwhile, so the audit entry's `from` is the real one) in one transaction
with their audit entry; kept as history (never deleted, no retention job; a handful of rows a day at most, because of
the cooldown). Not a ledger table (its status changes): who raised, acknowledged and resolved each alert is also in
`AuditLog`. No foreign keys: usernames as in the audit log.

### 4.37 `DbSizeSnapshot`, `SystemHealthWarning`, `RestoreDrill` (Admin › System Health, DAT-07 / DAT-08)

Migration `20270121090000_system_health` (as of 2026-12-04; module `backend-crm/src/modules/system-health`;
system-design §3.6a). The live figures on the page (file sizes, biggest tables, backup history) are read from SQL
Server's own views and `msdb` on every visit (cached 60 s in the API process) and are not stored; these three tables
hold only what SQL Server doesn't keep.

**`DbSizeSnapshot`**: one row per day (UTC date) of the database size.

- `id` INT IDENTITY (clustered); `day` DATE **UNIQUE**.
- `dataAllocatedBytes`, `dataUsedBytes` BIGINT: the data (ROWS) files' size and the pages in use
  (`FILEPROPERTY(name, 'SpaceUsed')`), bytes. The size limit (the SQL Server Express cap: 10 GB, 50 GB from SQL Server 2025; or an admin's own) is on the data in use.
- `logAllocatedBytes` BIGINT: the log file's size (doesn't count towards the cap).
- `auditRows` BIGINT: `AuditLog` rows at the time (partition stats, or `COUNT_BIG(*)` without VIEW DATABASE STATE).
- `createdAt`, `updatedAt`.

**Lifecycle:** the hourly check upserts today's row (the last reading of the day wins) and deletes rows older than 400
days. The page reads the last 90 days (history line) and the projection uses the last 30 (growth per day, days until
full; at least 7 days of span).

**`SystemHealthWarning`**: a storage or backup warning the hourly check raised.

- `id` INT IDENTITY (clustered).
- `kind` NVARCHAR(20): `storage` | `backup`; `level` NVARCHAR(20): `warning` (70%) | `critical` (85%) for storage,
  `stale` for backup.
- `dedupeKey` NVARCHAR(100) **UNIQUE**: `storage:<level>:<floor(now / 7 days)>` or `backup:stale:<floor(now / 1 day)>`.
  The quiet period itself is a sliding check before the insert on the `(kind, createdAt)` index (no warning of the
  kind at the same or a higher level in the last 7 days / 24 hours; a rise from warning to critical goes out at once);
  the bucket key only absorbs two processes raising at the same moment (P2002, ignored).
- `title` NVARCHAR(300): "Database is 72% full (36 GB of 50 GB)", "No full backup for 31 hours", "No full backup on
  record".
- `detailsJson` NVARCHAR(MAX): the reading (`percentUsed`, `usedBytes`, `allocatedBytes`, `limitBytes`, `limitSource`
  (CRM-259; older rows have none) / `lastFullFinishedAt`, `ageHours`, `maxAgeHours`; `database`).
- `recipients` INT: how many Monitoring admins the bell went to. `createdAt`.

Index `(kind, createdAt)`: the quiet-period check and the page's last 10 warnings of a kind. Kept as history (a few rows
a week at most; no retention job).

**`RestoreDrill`**: a restore drill an admin logged.

- `id` INT IDENTITY (clustered); `performedOn` DATE (not in the future in IST, not before 2020).
- `result` NVARCHAR(10): `passed` | `failed`.
- `backupFinishedAt` DATETIME2 NULL: finish time (UTC) of the backup that was restored, picked from the history.
- `restoreMinutes` INT NULL (0 – 10,080).
- `stepsJson` NVARCHAR(MAX): JSON array of the checklist step keys done (`pick_backup`, `verify`, `restore_copy`,
  `check_data`, `app_smoke`, `time_it`, `drop_copy`).
- `note` NVARCHAR(MAX) NULL: long text, no limit.
- `recordedBy` NVARCHAR(50): the admin's username. `createdAt`.

Index `(performedOn)`: the last 10 drills, newest first, and the overdue check (no drill, or the last one more than 90
days ago). Inserted with its `AuditLog` CREATE (`RestoreDrill`) in one transaction; never edited or deleted. No foreign
keys: usernames as in the audit log.

### 4.38 `DuplicateDismissal` (Admin › Data › Duplicates, DAT-02)

"Not duplicates" marks of the duplicate finder (migration `20270123090000_duplicate_finder`). The finder (admin area Data
only) stops listing a group when every pair of its members is marked, and leaves out a value an admin chose to ignore.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK (uuid) | |
| `module` | NVARCHAR(20) | `leads`, `contacts` or `organizations` |
| `kind` | NVARCHAR(10) | `pair` or `value` |
| `idLow`, `idHigh` | NVARCHAR(50) NULL | `pair` only: the two record ids, sorted, so a pair has one row (no FK: the records are kept, a merge or delete leaves the row harmless) |
| `ruleId` | NVARCHAR(60) NULL | `value`: required, the rule that ignores the value. `pair`: the rule it was marked from (informational) |
| `valueKey` | NVARCHAR(450) NULL | `value` only: the ignored group's key as the scan compares it, trimmed and lower-cased (`+919811234567`, an email, a company name key; as wide as `Organization.nameKey`). A phone not yet in E.164 form is refused, so a later phone backfill can't orphan the mark |
| `dismissedBy` | NVARCHAR(50) | Username |
| `dismissedAt` | DATETIME2, default now | |

Indexes: `(module, idLow)`, `(module, idHigh)` (the finder's pair check per page), `(dismissedAt)` (the Dismissed tab,
newest first). **Filtered unique indexes** (raw SQL, not in `schema.prisma`; expect them in `prisma migrate diff`):
`UX_DuplicateDismissal_pair (module, idLow, idHigh) WHERE kind = 'pair'` and `UX_DuplicateDismissal_value (module,
ruleId, valueKey) WHERE kind = 'value'`. The ack `matchRef` is not stored: it is keyed from `JWT_SECRET`, so a secret
rotation would orphan every row. Writes take the app lock `duplicate-dismissal:<module>` and are audited
(`DuplicateDismissal` DUPLICATE_DISMISS / DUPLICATE_UNDISMISS, an ignored value only as a short sha256 prefix).

### 4.39 `RecordMerge`, `RecordMergeMove` (Admin › Data › Duplicates, merge and undo, DAT-02)

The record merge (migration `20270124090000_record_merge`, hand-written SQL). A merge of two leads, contacts or
organizations keeps one (the **survivor**) and hides the other (the **loser**: `isDeleted = 1` and `mergedIntoId` = the
survivor). `RecordMerge` is the merge's record; `RecordMergeMove` is its manifest, the list of every row the merge moved,
deleted or changed, which the undo reads. Neither table has a foreign key, CHECK or trigger (`UPDATE … OUTPUT … INTO`
can't write into a table with any of them).

**`RecordMerge`**

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK (uuid) | The `mergeId` of the API and of the audit entries' `_merge` |
| `requestId`, `originJson` | NVARCHAR(50), NVARCHAR(MAX) NULL | The request's audit origin; job phases and sweeps run under it with source `JOB` |
| `undoRequestId`, `undoOriginJson` | NVARCHAR(50) NULL, NVARCHAR(MAX) NULL | The same for the undo request |
| `module` | NVARCHAR(20) | `leads`, `contacts` or `organizations` |
| `survivorId`, `loserId` | NVARCHAR(50) | No FK (records are kept; the merge is a history row) |
| `status` | NVARCHAR(12) | `running`, `done`, `failed`, `undoing`, `undone`, `undo_failed` |
| `mode`, `phase` | NVARCHAR(6), NVARCHAR(12) NULL | `inline` / `job`; job phases `move`, `finish`, `undo_move`, `undo_finish` |
| `picksJson` | NVARCHAR(MAX) | The validated request (picks, phones, emails, `renameNameLinks`) and what later phases and the undo need: both records' codes and labels at merge time, the follow-up action, acknowledged duplicate warnings, the undo's ticked columns |
| `fieldsJson` | NVARCHAR(MAX) | The survivor's DTO diff `[{ key, label, before, after }]` (merge details) |
| `survivorBeforeJson`, `loserSnapshotJson` | NVARCHAR(MAX) | Both records' DTOs at merge time; the loser's is how a dropped value stays readable, and re-creates an email the survivor no longer has on undo |
| `countsJson` | NVARCHAR(MAX) NULL | `{ "<Table>.<column>": n }` from the manifest |
| `estimatedRows`, `movedRows` | INT, default 0 | The preview's estimate; manifest rows written (progress of a job; the undo refuses with `MERGE_UNDO_INCOMPLETE` when the manifest count differs) |
| `mergeAuditId`, `loserAuditId`, `undoAuditId` | BIGINT NULL | The MERGE (survivor), MERGED_INTO (loser) and REVERT (undo) `AuditLog` ids |
| `requestedBy`, `createdAt`, `finishedAt` | NVARCHAR(50), DATETIME2, DATETIME2 NULL | |
| `undoneAt`, `undoneBy` | DATETIME2 NULL, NVARCHAR(50) NULL | |
| `sweptAt` | DATETIME2 NULL | When the second straggler sweep ran (≥ 20 s after `finishedAt`) |
| `error` | NVARCHAR(1000) NULL | A failed job's message |
| `claimToken`, `heartbeatAt` | NVARCHAR(50) NULL, DATETIME2 NULL | The job runner holding the run, as on `MassAction` (§4.35) |

Indexes: `(module, createdAt)` (history), `(survivorId)`, `(loserId)` (a record's merges, the running check),
`(status, heartbeatAt)` (resume ticker). **Filtered unique** (raw SQL, not in `schema.prisma`):
`UX_RecordMerge_active_loser (loserId) WHERE status IN ('running', 'undoing')`, so two merges of one loser can't run at
once.

**`RecordMergeMove`** (append-only)

| Column | Type | Notes |
| --- | --- | --- |
| `id` | BIGINT IDENTITY PK | `OUTPUT … INTO` needs a key the database makes |
| `mergeId` | NVARCHAR(50) | |
| `kind` | NVARCHAR(10) | `repoint` (a link moved to the survivor), `deleted` (a colliding row deleted, full row in `rowJson`), `field` (a column changed: survivor fields, demoted primary contacts, the parent-cycle fix, email flags / order, attendee replies, the lead follow-up's cancel or relink), `json` (a series template), `text` (a name-only link renamed) |
| `tableName`, `rowId`, `columnName` | NVARCHAR(40), NVARCHAR(50), NVARCHAR(40) | |
| `oldValue`, `newValue` | NVARCHAR(MAX) NULL | Raw ids / text for `repoint` and `text`; JSON (dates tagged `{"$date": …}`) for `field`; the JSON written for `json` |
| `oldName`, `oldCode` | NVARCHAR(400) NULL, NVARCHAR(50) NULL | The denormalised label / `relatedCode` the same statement overwrote; for EntityEmail repoints the address |
| `rowJson` | NVARCHAR(MAX) NULL | A `deleted` row's full row; a `json` row's prior JSON |
| `createdAt` | DATETIME2, default now | |

Index `(mergeId, tableName)`. Rows are written by the move statements themselves (`UPDATE … OUTPUT deleted.…,
inserted.… INTO RecordMergeMove`), so a row can't move without being logged; the rest by `createMany`.

### 4.40 `ImportRun` (Admin › Data › Import history, DAT-04)

One bulk import (migration `20270125090000_import_runs`; `imports/importRun.store.ts`; system-design §5 *Import flow*).
`id` is the import id, which is also the audit `requestId` of every entry the import wrote: the records it created or
updated are read back from `AuditLog` (kept forever), so there is no per-row manifest table. The row is the history of
Admin › Data › Import history, the job status once the BullMQ job is gone (an inline import, a job older than a day,
Redis down), and from DAT-04 PR D the state of "Undo this import". Wizard imports (`POST /api/import/:entity`) and
Admin › Users › Bulk add (SEC-11b, `entity = 'users'`, listed read-only) both write one. No backfill: the history starts
at deploy; a job queued before it gets its row when a worker picks it up (`ensureRun`). Every write after the insert is
an `updateMany` by id (and status), so a write to a missing row does nothing. No foreign keys: the importer is an id and
a username, as on `MassAction`. Kept as history (no purge in v1: rows are small, cell values are never stored).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | The import id (a uuid from the API, or the Bulk add dialog's `importId`) |
| `entity` | NVARCHAR(30) | The wizard module (`leads` … `activities`) or `users` |
| `fileName` | NVARCHAR(255) NULL | As uploaded |
| `mode` | NVARCHAR(10), default `add` | `add` \| `update` (update mode: DAT-04 PR B) |
| `onWarn` | NVARCHAR(10), default `skip` | `skip` \| `create`: what rows matching a Warn duplicate rule did |
| `matchBy`, `addUnmatched` | NVARCHAR(10) NULL, BIT default 0 | Update mode: the match key (`number`, `email`, `mobile`, `name`) and "Also add rows that match no record" |
| `mappingId`, `mappingName` | NVARCHAR(50) NULL, NVARCHAR(120) NULL | The saved mapping applied (DAT-04 PR E) |
| `mappingJson` | NVARCHAR(MAX) NULL | `{ fieldKey: header }` snapshot of the wizard's column mapping, when sent |
| `headersKey` | NVARCHAR(64) NULL | sha256 (hex) of the file's headers, normalised as the wizard compares them (lower case, spaces and `_ - . /` folded), de-duplicated and sorted: recalls the last mapping for the same columns (PR E) |
| `status` | NVARCHAR(20) | `queued`, `running`, `completed`, `cancelled`, `failed`, `interrupted` |
| `total`, `processed`, `created`, `updated`, `unchanged`, `skipped`, `failed`, `warnedCreated` | INT, default 0 | Rows sent, rows got through, and the outcomes (`skipped`: possible duplicates, plus unmatched rows in update mode; `warnedCreated`: of `created`, rows created despite possible duplicates). Live while running, final once ended. User imports add each batch's counts |
| `detailsJson` | NVARCHAR(MAX) NULL | The first 500 failed / skipped rows in row order, `{ rowNumber, outcome, reasons[], matches? }` (PR B adds `{ rowNumber, recordId, code }` for updated rows while under the cap); the counts cover all. Nothing here names another record (D4: other admins read it without an access check): duplicate `reasons` are neutral ("Possible duplicate of an existing record (Mobile)", "Matches an existing record (Mobile)") and `matches` keep the rule, field, module and the row's own value, plus the matched `id` only when the importer could open it (never served) |
| `message` | NVARCHAR(500) NULL | Why it failed, was interrupted or was cancelled before it started |
| `originJson` | NVARCHAR(MAX) NULL | The upload request's audit origin (IP, browser, screen, session) |
| `requestedById`, `requestedBy` | INT, NVARCHAR(50) | The importer (every row is written as them) |
| `createdAt`, `startedAt`, `finishedAt` | DATETIME2, NULL, NULL | `finishedAt` also on `interrupted` (the undo window, PR D, counts from it) |
| `heartbeatAt` | DATETIME2 NULL | Written with the progress (at most every 2 s); a `queued` / `running` run silent for 5 minutes with no live BullMQ job is marked `interrupted` by the sweep |
| `undoStatus` | NVARCHAR(20) NULL | PR D: `queued`, `running`, `undone`, `partly_undone`, `undo_failed` |
| `undoRequestId`, `undoOriginJson` | NVARCHAR(50) NULL, NVARCHAR(MAX) NULL | The undo request's audit requestId and origin (every undo entry carries them; the requestId of the first undo is kept when a partly undone import is undone again) |
| `undoOptionsJson` | NVARCHAR(500) NULL | `{ deleteChanged }`, plus `cancel: true`, `cancelledBy`, `cancelledById` and `cancelOrigin` (the canceller's actor, role, session, IP and any "Sign in as" admin; no user agent, so it fits) once Cancel was asked for while it ran |
| `undoItemsJson` | NVARCHAR(MAX) NULL | The frozen item list a resumed undo carries on from (`u:<auditId>` updates to put back, newest first, then `c:<recordId>:<createAuditId>` records to delete); NULL once finished |
| `undoProcessed`, `undoTotal` | INT, default 0 | Undo cursor and size |
| `undoCountsJson` | NVARCHAR(1000) NULL | `{ deleted, reverted, partial, kept, already, failed }` |
| `undoDetailsJson` | NVARCHAR(MAX) NULL | The first 500 `{ item, label, outcome, reason }` |
| `undoRequestedBy`, `undoRequestedAt`, `undoFinishedAt` | NVARCHAR(50) NULL, DATETIME2 NULL, DATETIME2 NULL | |
| `undoClaimToken`, `undoHeartbeatAt` | NVARCHAR(50) NULL, DATETIME2 NULL | The undo runner holding the run and its heartbeat, as on `RecordMerge` (§4.39) |

Indexes: `(createdAt)` (history, newest first), `(entity, createdAt)` (one module's imports), `(requestedBy, entity,
createdAt)` (one person's imports; the mapping recall of PR E), `(status)` (the interrupted sweep), `(undoStatus)` (the
undo resume of PR D).

### 4.41 `ImportMapping` (import wizard saved column mappings, DAT-04 PR E)

Named column mappings of the import wizard (migration `20270126090000_import_mappings`; `imports/importMappings.service.ts`;
api-plan §2.6 `/import/mappings`). Personal ones belong to their owner (UI state, not audited); shared ones are published
by Data admins, used by everyone who may import the module, and audited as CONFIG (entity `ImportMapping`). A user's
last mapping for the same columns is not stored here: it is read from their `ImportRun` rows (`mappingJson` by
`headersKey`). Mappings key on form field keys (`customFields.<key>` included), so a Form Builder relabel keeps them;
fields gone from the form are dropped when one is applied. No foreign keys (owner by username). At most 20 personal per
user per module and 50 shared per module (service).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `entity` | NVARCHAR(30) | The wizard module (`leads` … `activities`) |
| `name` | NVARCHAR(120) | Unique per owner and module (unique key); a shared name is also unique among the module's shared mappings (service) |
| `shared` | BIT, default 0 | Offered to everyone who may import the module |
| `ownerUsername` | NVARCHAR(50) | Who saved it |
| `headersKey` | NVARCHAR(64) | sha256 of the headers it was saved from, as `ImportRun.headersKey`: a file with the same columns gets it automatically |
| `headersJson` | NVARCHAR(MAX) | The header list (JSON) |
| `mappingJson` | NVARCHAR(MAX) | `{ fieldKey: header }` (JSON) |
| `optionsJson` | NVARCHAR(500) NULL | `{ mode, matchBy, addUnmatched, onWarn }`: the wizard choices saved with it |
| `createdAt`, `updatedAt` | DATETIME2 | `updatedAt` is set on edits only (not when an import uses it): the optimistic-lock token of PATCH (409 `STALE_WRITE`) |
| `lastUsedAt` | DATETIME2 | Bumped by an import that applied it (`mappingId`); lists sort by it |

Indexes: unique `(ownerUsername, entity, name)`; `(entity, shared)` (a module's shared mappings).

### 4.42 `ExportFieldSet` (Admin › Data › Export fields, DAT-05 PR B)

Named, ordered column lists per module for the server-built CSV / Excel list exports (migration
`20270128090000_export_field_sets`; `exports/exportFieldSets.service.ts`; api-plan §2.12). Kept by Data admins, offered
to everyone with the module's Export permission in the Export dialog, audited as CONFIG (entity `ExportFieldSet`,
module `exports`). No foreign keys. At most 20 per module (service).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `module` | NVARCHAR(30) | CrmModuleKey (`leads` … `referrals`) |
| `name` | NVARCHAR(120) | Unique per module (unique key) |
| `fieldKeysJson` | NVARCHAR(MAX) | Ordered column keys (JSON array): a built-in field's `fieldKey`, `customFields.<key>` for an admin-created field, or `record.number` / `record.createdAt` / `record.createdBy` / `record.updatedAt` / `record.updatedBy`. Keys whose field left the form stay saved and are skipped when exporting; new keys must be on the form (400) |
| `isDefault` | BIT, default 0 | What Export preselects; at most one per module (setting one clears the others, service) |
| `createdBy`, `updatedBy` | NVARCHAR(50) | Usernames |
| `createdAt`, `updatedAt` | DATETIME2 | `updatedAt` is the optimistic-lock token of PATCH (409 `STALE_WRITE`) |

Indexes: unique `(module, name)`.

### 4.43 `AssignmentRule`, `AssignmentCursor` (Admin › Automation › Auto-assignment, AUT-02)

Ordered auto-assignment rules per module (migration `20270129090000_auto_assignment`; `auto-assignment/autoAssign.rules.ts`;
api-plan §2.15). Used only while the module's auto-assignment is on (company setting `automation.autoAssignment`).
Audited as CONFIG (entity `AssignmentRule`, module `auto-assignment`).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `module` | NVARCHAR(30) | `leads`, `tickets` |
| `name` | NVARCHAR(120) | |
| `sortOrder` | INT | Order the rules are tried in (ascending) |
| `isActive` | BIT, default 1 | An inactive rule is skipped (and shown as skipped in the run log) |
| `conditionsJson` | NVARCHAR(MAX) | F-02 condition tree; no conditions = every record |
| `onlyDuringBusinessHours` | BIT, default 0 | Skipped while the business is closed (ORG-02) |
| `method` | NVARCHAR(20) | `user` \| `roundRobin` \| `leastOpen` \| `queue` (ticket rules: nobody, the ticket waits in the team's queue) |
| `assignee` | NVARCHAR(50) NULL | `user`: the username |
| `poolJson` | NVARCHAR(MAX) NULL | `roundRobin` / `leastOpen`: `{ users, groupIds }` (security groups with their active sub-groups) |
| `teamId` | INT NULL | Ticket rules (CRM-436, migration `20270304090000_assignment_rule_team`): the helpdesk team the ticket goes to (`SecurityGroups.id`). No FK: a team removed or archived later stops applying (a `queue` rule then hands on to the next rule) |
| `createdBy`, `updatedBy`, `createdAt`, `updatedAt` | | `updatedAt` is the optimistic-lock token of PATCH (409 `STALE_WRITE`) |

Indexes: `(module, sortOrder)`. At most 100 rules per module (service).

`AssignmentCursor`: one row per round-robin / fewest-open rule, `ruleId` PK (FK → `AssignmentRule`, ON DELETE CASCADE),
`lastUsername` (the person it picked last), `updatedAt`. Read and written under the app lock
`assignment-rule:<id>` inside the record's create transaction; deleted when the rule's people or method change.

### 4.44 `RuleRun` (rule run log, F-05)

One row per engine run on a record: `engine = 'assignment'` (AUT-02), written in the record's transaction
(`auto-assignment/autoAssign.engine.ts` `writeAssignmentRun`), and `engine = 'workflow'` (AUT-01, §4.53), written after
the rule's actions ran (`workflows/workflow.engine.ts`; only for rules whose conditions held), and `engine = 'schedule'`
(RPT-04, §4.54), one row per scheduled report run (`report-schedules/schedule.runner.ts`). Never edited; rows older than 180 days are deleted by
the nightly `crm-events` purge. No foreign keys: the log outlives a deleted rule or record.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | BIGINT IDENTITY PK | Keyset of the run log |
| `engine`, `module` | NVARCHAR(30) | `assignment`, `leads` |
| `entityType`, `entityId` | NVARCHAR(50) | `Lead` and the lead's id |
| `ruleId`, `ruleName` | NVARCHAR(50) / (120) NULL | The rule that decided (null: none did) |
| `outcome` | NVARCHAR(20) | Assignment: `rule` \| `fallback` \| `creator`. Workflow: `done` \| `partial` \| `failed` \| `capped` (over the rule's daily cap; one row a day) \| `stopped` (after a wait) \| `skipped` (conditions not met or already ran once, CRM-637). Schedule: `done` \| `partial` \| `failed` \| `skipped` |
| `result` | NVARCHAR(200) NULL | Assignment: the username picked. Workflow: `2 of 3 actions done, 1 failed`. Schedule: `3 of 4 people emailed, 1 failed` |
| `detailJson` | NVARCHAR(MAX) | Assignment: `{ trials: [{ ruleId, name, outcome, conditions: [{ text, matched }], matchesAll, method, pool, passedOver, picked }], businessOpen, fallback }`. Workflow: `{ trigger, record (number · name), depth, conditions: [{ path, field, op, matched }], actions: [{ type, status: done \| skipped \| failed, message }], cap?, branch?, resumed?, waitingUntil?, startedBy? }`. Schedule (entity and rule = the `ReportSchedule`, module = the report's or `dashboards`): `{ trigger: JOB, dueAt, target, results: [{ username, status: sent \| skipped \| failed, message }], left, problem }` |
| `trigger` | NVARCHAR(10) NULL | Audit source of the write: `UI` \| `API` \| `IMPORT` \| `JOB` (workflows: `JOB`; a run someone started with Run workflow: `UI`, `actor` = that person) |
| `actor` | NVARCHAR(50) | Who created the record (workflows: `workflow`) |
| `createdAt` | DATETIME2 | |

Indexes: `(entityType, entityId, id)` ("Why was this assigned?"), `(ruleId, id)` (a rule's runs), `(engine, module, id)`
(the run log), `(createdAt)` (the purge).

### 4.45 `Connector`, `ConnectorUsage` (Admin › Integrations › All integrations, INT-07)

`Connector`: one row per connector set up on the All integrations tab (`modules/integrations/connector.catalog.ts` HUB_CONNECTORS;
QuickEmailVerification and IndiaMART). Google, Microsoft and Zoom stay in `IntegrationProvider`. Also created by the first usage
flush of a connector still on a server key (then it holds only run facts). Migration `20270130090000_connectors`.

| Column | Type | Notes |
| --- | --- | --- |
| `key` | NVARCHAR(40) PK | `quickemailverification`, `indiamart`; `web-push` holds the generated browser-push VAPID key pair (`secretsEnc` `{ privateKey }`, `settingsJson` `{ publicKey }`, COM-02; not shown on the hub) |
| `enabled` | BIT, default 1 | Off: the connector makes no calls (QEV: only the free checks run; IndiaMART: no pulls). IndiaMART's row is created off and switched on by the first key save |
| `secretsEnc` | NVARCHAR(MAX) NULL | secretBox-sealed JSON (AAD `Connector:<key>:secrets`), e.g. `{ apiKey }`; never returned |
| `keyId` | NVARCHAR(8) NULL | Key id of `secretsEnc` (rotation) |
| `secretHintsJson` | NVARCHAR(MAX) NULL | `{ apiKey: { last4, updatedAt, updatedBy } }` |
| `settingsJson` | NVARCHAR(MAX) NULL | Non-secret settings. IndiaMART: `{ pullMinutes (5–60), owner, queryTypes (W \| B \| P \| WA \| BIZ), productMap: [{ text, category }] }` (`indiamart.settings.ts`; unreadable → defaults) |
| `lastRunAt`, `lastOkAt`, `lastErrorAt` | DATETIME2 NULL | Written by the once-a-minute usage flush |
| `lastError` | NVARCHAR(300) NULL | Fixed code + short provider text, key masked |
| `updatedBy`, `createdAt`, `updatedAt` | | |

`ConnectorUsage`: calls per connector per UTC day, PK `(connector, day)`; `calls`, `errors` INT. Counted in memory and
upserted once a minute; the hub sums the last 30 days. Rows older than 400 days are deleted by the nightly `crm-events`
purge.

### 4.46 `ConnectorRun`, `ConnectorItem` (IndiaMART pulls, INT-01)

Migration `20270201090000_indiamart_leads` (also adds the system option `IndiaMART` to `shared_lead_source`).

`ConnectorRun`: one call to a lead-source connector (`modules/integrations/indiamart.pull.ts`): `id` uuid, `connector`
NVARCHAR(40), `trigger` (`schedule` \| `manual` = Pull now \| `test` = a key test, nothing added), `triggeredBy` NULL
(the admin), `status` (`running` \| `ok` \| `failed` \| `interrupted`), `windowStart` / `windowEnd` (the window asked
for), `startedAt`, `finishedAt` NULL, counts `fetched`, `created`, `linked`, `skipped`, `failed` INT, `error`
NVARCHAR(300) NULL (fixed code + text, never the key). Indexes `(connector, startedAt)`, `(connector, status,
windowEnd)`. Every call is claimed under one application lock, so the next window starts from the latest `ok` pull and
the 5-minute gap holds across processes. A `running` row older than 15 minutes becomes `interrupted`. Runs older than
90 days with no items left are deleted by the nightly purge.

`ConnectorItem`: one enquiry by the provider's id, unique `(connector, externalId)` (IndiaMART `UNIQUE_QUERY_ID`), so
it is handled once however often windows overlap: written in the same transaction as the lead or note it made.
`runId` (FK, cascade; the run that last handled it), `receivedAt` (QUERY_TIME), `kind` (QUERY_TYPE), `senderName`,
`summary` (product or subject), `outcome` (`created` \| `linked` = a note on a matching record \| `skipped` \|
`failed`), `recordModule` / `recordId` NULL, `error` NVARCHAR(300) NULL, `attempts` INT (failed enquiries are retried
by the next pulls up to 5 times; "Retry" resets it), `payloadJson` NVARCHAR(MAX) NULL (the enquiry, kept only while
it failed), `createdAt`, `updatedAt`. Indexes `(runId)`, `(connector, outcome, attempts)`, `(createdAt)`. Deleted 400
days after their last update (IndiaMART serves 365).

### 4.47 `WebForm`, `WebFormSubmission` (Admin › Web Forms, SAL-05)

Migration `20270203090000_web_forms`.

`WebForm`: a web-to-lead form (`modules/web-forms`): `id` uuid, `slug` NVARCHAR(60) unique (`<name>-<8 random>`,
server-made, the page is `/web-forms/<slug>`), `name` (the admin's), `title` (the heading visitors see), `intro`
NVARCHAR(MAX) NULL, `fieldsJson` NVARCHAR(MAX) (`[{ key, required }]`: built-in lead field keys, `message` (into the
Description) and `custom:<fieldKey>`; `name` always first and required), `submitLabel`, `successMessage` NVARCHAR(MAX)
NULL, `leadSource` (an active `shared_lead_source` option), `owner` NULL (username: owner of its leads, or
auto-assignment's fallback), `consentText` NVARCHAR(MAX) NULL (a tick box is asked when set), `sendThankYou` BIT,
`isActive` BIT, `createdBy`, `updatedBy`, `createdAt`, `updatedAt`. Deleting a form keeps its submissions.

`WebFormSubmission`: one submission (the submissions log): `formId` NULL (FK, `SET NULL` when the form is deleted),
`formName` (kept), `submittedAt`, `outcome` (`created` \| `linked` = a note on a matching record \| `skipped` \|
`failed`), `recordModule` / `recordId` NULL, `error` NVARCHAR(300) NULL, `attempts`, `name`, `email`, `phone`,
`valuesJson` NVARCHAR(MAX) (the answers by field key, for the log and Retry), `utmSource` / `utmMedium` /
`utmCampaign` / `utmTerm` / `utmContent`, `pageUrl`, `referrer`, `consentText` NVARCHAR(MAX) NULL (the text ticked),
`ipAddress`, `userAgent`, `thankYouSent` BIT, `updatedAt`. Written in the same transaction as the lead or note it made.
Indexes `(formId, submittedAt)`, `(submittedAt)`, `(outcome)`. Deleted after 400 days by the nightly purge.

### 4.48 `DevelopmentProject`, `DevelopmentProjectRequirement`, `DevelopmentProjectFile`, `DevelopmentProjectVersion`, `DevelopmentProjectComment` (Support › Development Projects, CRM-306)

Migration `20270209090000_development_projects` (Jira CRM-307). A Tally customization job: Support opens it, a
developer sends versions, Support tests them, and the creator closes it (version loop, emails and closing come in later
steps, CRM-309 to CRM-311).

`DevelopmentProject`: `id` uuid, `projectNumber` UNIQUE (`DP-0001`, or the `developmentProject` document series),
`status` (default `Project Created`; system options of `dev_project_status`, set by the project's actions, never the
form), `organizationName` / `organizationId` NULL (FK Organization), `contact` / `contactId` NULL (FK Contact),
`contactNumber`, `contactEmail`, `projectAmount` DECIMAL(18,2) NULL, `advanceReceived` (`Yes` / `No`, default `No`),
`advanceAmount` DECIMAL(18,2) NULL (only while Yes; never above the Project Amount), `tallyRelease` NULL
(`dev_project_tally_release` option), `expectedCloseDate` DATE NULL, `tallySerialNo` NULL, `assignedTo` (the Developer,
a username), `requirementNotes` NVARCHAR(MAX) NULL, `customDataJson`, `createdBy` (the Support creator, who closes it),
`updatedBy`, `createdAt`, `updatedAt`, `isDeleted`, `deletedAt`. Balance Due is worked out (`projectAmount −
advanceAmount`), not stored. Indexes `status`, `assignedTo`, `organizationId`, `contactId`, `expectedCloseDate`,
`(isDeleted, createdAt)`, `(isDeleted, assignedTo, createdAt)`, `(isDeleted, createdBy, createdAt)`. Organization /
contact renames write through (`nameSync`); record merge repoints both links.

`DevelopmentProjectRequirement`: one line of the Customization Requirement Checklist: `projectId` (FK, cascade),
`sortOrder`, `text` NVARCHAR(MAX), `status` (`Open` → `Delivered` → `Done`, default `Open`), `createdBy`, `createdAt`,
`updatedAt`.

`DevelopmentProjectFile`: a file on one of the project's file fields: `projectId` (FK, cascade), `fileId` (FK
`RecordFile`, no action), `category` (`sample_data` \| `last_running_tdl` \| `excel_template`), `createdBy`,
`createdAt`; UNIQUE `(projectId, fileId)` (per category since CRM-311, below). Removing a file from the project deletes the link only.

The migration gives roles with the admin panel full Development Projects access and adds two starting roles when
missing: **Support Team** (projects: view / edit all, create, export; organizations and contacts: view all, create) and
**Developer Team** (projects: view Own, nothing else). Own = Developer (`assignedTo`) or creator.
Migration `20270209100000_dev_project_rights` (CRM-312) adds the module's own rights: **Test & close** (`test`) to
admin-panel roles and Support Team, **Send versions** (`develop`) to Developer Team.

Migration `20270209110000_dev_project_versions` (CRM-309, the version loop):

- `DevelopmentProject` gains `statusReason` NVARCHAR(MAX) NULL (why it is On Hold / Cancelled), `statusBeforeHold`
  NULL (where Resume goes back to), `deployedOn` DATE NULL and `deploymentNotes` NVARCHAR(MAX) NULL (Mark deployed).
- `DevelopmentProjectRequirement` gains `deliveredInVersion` INT NULL: the version number that delivered the line
  (Delivered, then Done when that version passes; back to NULL / Open on Issues found or when it is Replaced).
- `DevelopmentProjectVersion`: `projectId` (FK, cascade), `versionNumber` (UNIQUE per project, 1, 2 …), `comment`
  NVARCHAR(MAX), `isFinal`, `result` (`Waiting` → `Passed` \| `Issues found`, or `Replaced` when a newer version
  arrives first), `testNotes` NVARCHAR(MAX) NULL, `testedBy`, `testedAt`, `createdBy`, `createdAt`.
- `DevelopmentProjectFile` gains `versionId` NULL (FK version, no action: the project's cascade removes both) and the
  categories `version_tcp`, `version_screenshot`, `version_document`, `test_file`; the form's fields read only rows
  without a version.
- `DevelopmentProjectComment`: the Discussion tab: `projectId` (FK, cascade), `body` NVARCHAR(MAX), `isQuestion`,
  `replyToId` NULL (the question it answers), `answeredAt` / `answeredBy` NULL (set by the first reply from someone
  else), `createdBy`, `createdAt`; index `(projectId, createdAt)`.

Migration `20270209120000_dev_project_closing` (CRM-311, Close Project and Reopen):

- `DevelopmentProject` gains `closureDate` DATE NULL, `finalCustomizationList` NVARCHAR(MAX) NULL (one line per
  item), `finalRemarks` NVARCHAR(MAX) NULL (all three kept after Reopen, so closing again starts from them) and
  `reopenReason` NVARCHAR(MAX) NULL (why it was last reopened).
- `DevelopmentProjectFile` gains the categories `close_user_manual`, `close_final_tcp`, `close_final_sample_data`;
  its UNIQUE `(projectId, fileId)` becomes UNIQUE `(projectId, category, fileId)` (the Final TCP may be the TCP of the
  version that passed) and the `(projectId, category)` index is dropped (the new key starts with it).

### 4.49 `Report` (the Reports page, RPT-02)

Saved reports (migration `20270210090000_reports`; `modules/reports`; api-plan §2.20): a table or summary report on one
module, run through that module's list engine, so a reader only sees the records their role lets them view. Personal
work like a saved list filter, so not audited (exporting one is, as a list export). No foreign keys.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `name` | NVARCHAR(120) | Unique per owner (unique key) |
| `description` | NVARCHAR(MAX) | Long text, no limit |
| `module` | NVARCHAR(30) | CrmModuleKey (`leads` … `development-projects`; not Documents, which have no form) |
| `definitionJson` | NVARCHAR(MAX) | `reports/report.definition.ts`: `{ kind: 'table', columns, conditions, childTotals, sortBy, sortOrder, view, chart, chartBy, chartMeasure }` (column keys as `ExportFieldSet.fieldKeysJson`; a field of a related module, any number of links away, is `rel.<path token>.<key>`, CRM-406) or `{ kind: 'summary', groups: [{ fieldKey, bucket? }], measures: [{ fn, fieldKey }], conditions, childTotals, view, chart }`. `view` (RPT-07) is `table`, `chart` or `both`; `chart` one of `bar`, `column`, `stacked`, `line`, `area`, `pie`, `donut`, `funnel`, `number`; a table report's `chartBy` (`{ fieldKey, bucket? }`) and `chartMeasure` (`{ fn, fieldKey }`) are what its chart counts by and totals. A summary saved before RPT-07 has no `view` and may hold `chart: 'none'`: it is read as it looked (`none` = `view: 'table'`; else `both`, with Bar on a date grouping as `column` and Pie as `donut`); no data migration. `conditions` is a condition engine tree (RPT-05: `{ match, conditions: [rule | group] }`); a row saved before it holds the Filter dialog's `criteria` instead, read as one Match all group. A key `rel.<link field key>.<key>` (RPT-06) names a field of the record that link field points to (`rel.organizationName.billingCity`), in columns, the sort, groups and conditions. `childTotals` (RPT-08; absent on older rows = none) are the report's totals of child records, `[{ id, module, link, fn: count / sum / avg / min / max, fieldKey?, conditions?, label? }]`: the records of `module` whose field `link` points to each record, counted or totalled; `child.<id>` names one as a column, the sort, a total and in conditions. Keys whose field left the form are skipped when running; saving needs keys on the form (400) |
| `sharedRoleIdsJson` | NVARCHAR(MAX) NULL | `Roles.id` values (JSON array) whose users may open and run it, read only; NULL = only the owner |
| `owner` | NVARCHAR(50) | Username of who saved it: the only one who may change or delete it |
| `createdAt`, `updatedAt` | DATETIME2 | `updatedAt` is the optimistic-lock token of PUT (409 `STALE_WRITE`) |

Indexes: unique `(owner, name)`.

### 4.50 `Dashboard`, `DashboardPersonalLayout`, `UserGoal` (the Dashboard page, RPT-01)

Saved dashboards (migration `20270210100000_dashboards`, Jira CRM-322; `modules/dashboards`; api-plan §2.21): a page of
widgets, which people know as dashlets. Each shows one saved report (§4.49) or standard report, or records by a report
definition of its own, as a number, a chart or a list, or is a built-in widget that draws itself. Widgets run with the
viewer's own access, so one role dashboard shows each person their own records. What is built in, the five tabs (Today,
Sales, Support, Team, Renewals; system-design §8.33) and the "Standard reports" (`starter`), is in code
(`dashboard.tabs.ts`, `dashboard.definition.ts`): a row stands for it only once somebody arranged it for themselves, so
that their `DashboardPersonalLayout` has something to hang on. Not audited (like saved reports). `Dashboard` has no
foreign keys.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid; scope `screen`: what it stands for (`today`, `sales`, `support`, `team`, `renewals` or `starter`) |
| `name` | NVARCHAR(120) | Not unique |
| `description` | NVARCHAR(MAX) NULL | Long text, no limit |
| `scope` | NVARCHAR(10) | `personal` (only the owner sees and changes it), `role` (shown to `roleIdsJson`; admins with the Users & roles area see and change every one) or `screen` (something built in that somebody arranged for themselves: never listed, opened or changed as a dashboard; the row carries people's own versions and nothing of it is shown). Fixed once saved |
| `owner` | NVARCHAR(50) | Username of who made it; '' for scope `screen` |
| `roleIdsJson` | NVARCHAR(MAX) NULL | Role dashboards: `Roles.id` values (JSON array) whose users see it; NULL = none yet (only the admins) |
| `widgetsJson` | NVARCHAR(MAX) | `dashboards/dashboard.definition.ts`: `[{ id, source: { kind: 'saved' \| 'standard', reportId } \| { kind: 'builtin', widgetKey } \| { kind: 'own', module, definition (as `Report.definitionJson`, §4.49) }, view: 'number' \| 'chart' \| 'list', title (NULL = the name of what it shows), size: 'small' \| 'medium' \| 'wide' \| 'large', under (it stands under the one before it), period: { preset, from, to } (a time of its own; NULL = see followsPeriod), followsPeriod, periodField (NULL = worked out), people (its own; NULL = the page's), rows (of its list; NULL = as many as it is made for), options: { parts, measure, conditions, columns } (built-in widgets; NULL = as they come), locked }]`, at most 24, in page order; `[]` for scope `screen`. A key that is missing reads as its default. `locked` (role dashboards only, CRM-596): the widget stays on everyone's own arrangement. A widget whose report was deleted, or whose records aren't open to the viewer, shows as unavailable; one whose `widgetKey` the library doesn't have is left out |
| `defaultPeriod` | NVARCHAR(20) NULL | The period the page opens it on until the viewer picks another (CRM-596): `today`, `this_week`, `this_month`, `last_month`, `this_quarter`, `last_quarter`, `this_year`, `last_7_days`, `last_30_days` or `last_90_days`; NULL = all time |
| `createdAt`, `updatedAt` | DATETIME2 | `updatedAt` is the optimistic-lock token of PUT (409 `STALE_WRITE`) |

Indexes: `(owner)`, `(scope)`.

**`DashboardPersonalLayout`** (migration `20270327090000_dashboard_personal_layouts`, Jira CRM-596): one user's own
arrangement of a built-in tab, of the standard reports, or of a role dashboard they can't change
(`dashboard.personal.ts`). While the row exists its owner sees it in place of the default, with a role dashboard's locked
widgets always in it; "Reset to default" deletes it. It stays when their role stops opening the tab or the dashboard, and
is theirs again when it does.

| Column | Type | Notes |
| --- | --- | --- |
| `dashboardId` | NVARCHAR(50) PK, FK → `Dashboard.id` | A tab's key, `starter` or a role dashboard. ON DELETE CASCADE: goes with its dashboard |
| `owner` | NVARCHAR(50) PK | Username of whose arrangement it is |
| `widgetsJson` | NVARCHAR(MAX) | Like `Dashboard.widgetsJson`: the widgets the user kept, added, changed, moved and resized. A `locked` entry keeps only its place (`under` included) and width; what it shows, and for which time, people and conditions, is read from the dashboard |
| `createdAt`, `updatedAt` | DATETIME2 | `updatedAt` goes out as `layoutAt` and is the optimistic-lock token of PUT `/:id/layout` (409 `STALE_WRITE` for a second window) |

Primary key `(dashboardId, owner)`: one arrangement per user and dashboard.

**`UserGoal`** (migration `20270402090000_user_goals`, Jira CRM-606; `dashboard.goals.ts`): a person's monthly goal for
one figure, shown on the Dashboard page. A goal stands until it is changed: a row says from which month it applies, and a
month's goal is the newest row at or before it, so earlier months keep the goal they had. Not audited (`setBy` and
`updatedAt` say who set it and when).

| Column | Type | Notes |
| --- | --- | --- |
| `userId` | INT PK, FK → `Users.Id` | ON DELETE CASCADE: goes with the user |
| `metric` | NVARCHAR(30) PK | `won` (value of the deals won), `leads` (new leads) or `activities` (activities done), as the Team screen counts them |
| `month` | NVARCHAR(7) PK | `YYYY-MM`, the first month it applies to |
| `target` | DECIMAL(18,2) NULL | The goal of a month (rupees for `won`, a whole number for the others); NULL = no goal from that month on |
| `setBy` | NVARCHAR(50) | Username of the manager or admin who set it |
| `updatedAt` | DATETIME2 | |

Primary key `(userId, metric, month)`: one row per person, figure and starting month (a second save in the same month
updates it).

### 4.51 `PushSubscription` (browser notifications, COM-02)

Migration `20270213090000_notification_center` (Jira CRM-338; `modules/push`; api-plan §2.23). One row per browser a
user turned browser notifications on in (My Profile › Notifications › Browser notifications). Not audited.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `userId` | INT, FK → `Users.Id` (CASCADE / NO ACTION) | Owner of the browser |
| `endpointHash` | CHAR(64) UNIQUE | sha256 of `endpoint`: a browser that subscribes again (or moves to another user on a shared PC) updates its row |
| `endpoint` | NVARCHAR(MAX) | The push service URL the browser gave (https) |
| `p256dh`, `auth` | NVARCHAR(200) / NVARCHAR(100) | The browser's encryption keys |
| `deviceLabel` | NVARCHAR(100) | "Chrome on Windows" and the like, from the User-Agent |
| `createdAt` | DATETIME2 | |
| `lastSentAt` | DATETIME2 NULL | Last successful send |
| `failures` | INT, default 0 | Failed sends in a row; reset by a success. The row is deleted when the push service answers 404 / 410 (the browser dropped it) or after 10 failures |

Index: `(userId)`. The VAPID key pair used to sign sends is in `Connector` row `web-push` (§4.45) unless the server
sets `WEB_PUSH_PUBLIC_KEY` / `WEB_PUSH_PRIVATE_KEY`.

### 4.52 `CustomerEmailTemplate`, `RecordEmail` (customer emails, COM-01)

Migration `20270214090000_customer_emails` (Jira CRM-339; `modules/customer-emails`; api-plan §2.24). Not audited
(like saved reports); no foreign keys.

`CustomerEmailTemplate`: a template for the Send email dialog.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `name` | NVARCHAR(120) | Not unique |
| `module` | NVARCHAR(40) | `general` (any record) or `leads` / `opportunities` / `quotations` / `contacts` / `tickets` / `referrals` (CRM-666); decides which merge fields it may use |
| `folder` | NVARCHAR(80) NULL | Free label grouping templates in the list and the picker |
| `subject` | NVARCHAR(200) | May hold merge fields |
| `body` | NVARCHAR(MAX) | Plain text with merge fields; long text, no limit |
| `shared` | BIT, default 0 | 0 = personal (only `owner` sees and changes it); 1 = everyone picks it, Channels admins change it |
| `owner` | NVARCHAR(50) | Username of who made it |
| `updatedBy`, `createdAt`, `updatedAt` | | |

Indexes: `(owner)`, `(shared)`. An unknown merge field is refused on save.

`RecordEmail`: one email sent from a record's Send email; what the record's Emails tab lists.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `module`, `recordId` | NVARCHAR(40) / NVARCHAR(50) | The record it was sent from |
| `emailLogId` | NVARCHAR(50) NULL | The `EmailLog` row of the send (kind `customer_email`): its status is the email's status; gone after the log's 180-day retention |
| `sentBy` | NVARCHAR(50) | Username |
| `fromEmail`, `fromName` | NVARCHAR(254) / NVARCHAR(200) NULL | The address it went out as (the company sender, or the user's own Gmail mailbox) and the display name |
| `toJson`, `ccJson` | NVARCHAR(4000) | JSON string arrays (lower-cased), at most 20 addresses together |
| `subject` | NVARCHAR(200) | |
| `body` | NVARCHAR(MAX) | The text as sent (merge fields filled in, signature included); no limit |
| `attachmentsJson` | NVARCHAR(4000) NULL | JSON `[{ fileName, size }]`; the files themselves are not kept (only sealed in `EmailLog.bodyEnc` until sent) |
| `templateId` | NVARCHAR(50) NULL | The template it started from (not a foreign key) |
| `createdAt` | DATETIME2 | |

Index: `(module, recordId, createdAt)`. A record's merge or delete leaves its rows (they stay with the old id).
Emails a workflow sends (AUT-01) have `sentBy = 'workflow'`.

### 4.53 `WorkflowRule`, `WorkflowFire` (Admin › Automation › Workflows, AUT-01)

Migration `20270215090000_workflow_rules` (Jira CRM-341; `modules/workflows`; api-plan §2.25, system-design §8.37).

`WorkflowRule`: "when X happens to a record of `module` and the conditions hold, do these actions". Audited as
CONFIG on `WorkflowRule` (module `workflows`).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `module` | NVARCHAR(30) | A Mass Update module: leads, contacts, organizations, opportunities, quotations, contracts, tickets, referrals, activities, products; or development-projects (CRM-638), sub-opportunities (CRM-640) |
| `name` | NVARCHAR(120) | |
| `description` | NVARCHAR(MAX) NULL | Long text, no limit |
| `isActive` | BIT, default 1 | |
| `sortOrder` | INT | Order the module's rules run in (drag to reorder) |
| `trigger` | NVARCHAR(20) | `created` \| `updated` \| `saved` (created or updated) \| `fieldChanged` \| `ownerChanged` \| `converted` \| `deleted` \| `restored` \| `date` \| `schedule` (CRM-630 added the last six but `date`) |
| `triggerJson` | NVARCHAR(MAX) NULL | `fieldChanged`: `{ fields }`; `date`: `{ field, days (0–365), direction: before \| after, hour (0–23) }`; `schedule`: `{ frequency: daily \| workdays \| weekly \| monthly, dayOfPeriod, hour (0–23) }` |
| `conditionsJson` | NVARCHAR(MAX) | F-02 condition tree; no conditions = every record the trigger hands over |
| `actionsJson` | NVARCHAR(MAX) | 1–10 actions in order (shapes: api-plan §2.25): `setField`, `updateRelated`, `assign`, `createActivity`, `addNote`, `createRecord`, `sendEmail`, `notify`, `webhook` (a signed webhook keeps a random `signingId` and key id, never the secret). Settings added by CRM-632 (and `createRecord`'s `copy` / `products`, CRM-645) are filled with their defaults when an older row is read |
| `elseActionsJson` | NVARCHAR(MAX) NULL | "Otherwise" actions, same shapes (CRM-636, migration `20270408090000_workflow_flow`); null = none |
| `stopLater` | BIT, default 0 | 1: when the conditions hold, the module's later rules skip the change (CRM-636) |
| `runOnce` | BIT, default 0 | 1: at most once per record |
| `dailyCap` | INT, default 500 | Most runs a business day (1–10,000); runs someone started (Run workflow) don't count |
| `logSkipped` | BIT, default 0 | 1: a run whose conditions don't hold (no "Otherwise") is logged as `skipped` (CRM-637, migration `20270409090000_workflow_tools`) |
| `settingsJson` | NVARCHAR(MAX), null | Built-in rules only (CRM-642; `id` = `builtin-…`, `workflow.builtIn.ts`): the admin's settings of the rule's step, `{ <setting>: option value \| [{ from, to }] \| whole number }`; null = the built-in ones. Their `actionsJson` is `[]` (migration `20270411090000_workflow_built_in_rules`). Migration `20270412090000_dev_project_reminder_rules` (CRM-644, data only) stores the two development project reminder rules switched off where the removed setting `developmentProjects.reminders` had them off |
| `createdBy`, `updatedBy`, `createdAt`, `updatedAt` | | `updatedAt` guards saves (409 `STALE_WRITE`) |

Indexes: `(module, isActive, sortOrder)` (an event's rules), `(trigger, isActive)` (the date and schedule sweep).

`WorkflowFire`: what a rule already ran on, written before its actions run (so two workers never both run it).

| Column | Type | Notes |
| --- | --- | --- |
| `ruleId` | NVARCHAR(50) | FK → `WorkflowRule`, ON DELETE CASCADE |
| `entityId` | NVARCHAR(50) | The record |
| `key` | NVARCHAR(20) | `once` (a "once per record" rule), or the record date a date rule handled / the day a scheduled rule ran (`YYYY-MM-DD`) |
| `firedAt` | DATETIME2 | |

PK `(ruleId, entityId, key)`. A rule's markers are deleted when its trigger or "once per record" changes. Entity `*`
(CRM-636): the rule's own marker for a sweep day it handled in full (key = that day), which the catch-up of missed days
reads.

`WorkflowWait` (migration `20270408090000_workflow_flow`, CRM-636): a run paused by a Wait action, or (CRM-637) a
queued manual run (Run workflow on several records, Run on existing records).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `ruleId` | NVARCHAR(50) | FK → `WorkflowRule`, ON DELETE CASCADE |
| `entityId` | NVARCHAR(50) | The record |
| `branch` | NVARCHAR(4) | `then` \| `else` (a paused run) \| `run` (a queued manual run of the whole rule, `nextAction` 0) |
| `nextAction` | INT | Index in the branch of the first action still to run |
| `resumeAt` | DATETIME2 | When it goes on (the record events drain, every 10 s, claims it by deleting the row) |
| `recheck` | BIT, default 1 | Go on only while the conditions still choose the branch |
| `runKey` | NVARCHAR(100) | The run it continues (dedupe keys) |
| `trigger` | NVARCHAR(60) | The run's trigger label, for the log |
| `depth` | INT | Its chain step |
| `startedBy` | NVARCHAR(50) NULL | Who started a manual run (CRM-637, migration `20270409090000_workflow_tools`); null for a trigger's run |
| `createdAt` | DATETIME2 | |

Indexes: `(resumeAt)`, `(ruleId)`. A rule's rows are deleted when its actions change or it is turned off.

`WorkflowCursor` (migration `20270407090000_workflow_cursor`, CRM-632): whose turn is next for a round-robin Assign.

| Column | Type | Notes |
| --- | --- | --- |
| `ruleId` | NVARCHAR(50) | FK → `WorkflowRule`, ON DELETE CASCADE |
| `slot` | NVARCHAR(30) | `assign:<action index>` |
| `lastUsername` | NVARCHAR(50) | The person given the last record |
| `updatedAt` | DATETIME2 | |

PK `(ruleId, slot)`. A rule's cursors are deleted when its actions change (the turns start again from the first).

### 4.54 `ReportSchedule` (scheduled reports, RPT-04)

A saved or standard report (PDF, Excel or CSV) or a dashboard (PDF) emailed every day, every working day, on a weekday
or on a day of the month, at an hour of the business time zone, to people and the members of roles (Jira CRM-343,
migration `20270217090000_report_schedules`). The report or dashboard is the owner's (`createdBy`); each recipient's file
is run as that recipient. Written by `report-schedules/schedule.service.ts`, audited as CONFIG on `ReportSchedule`;
the `crm-scheduled-reports` sweep claims a due row by a conditional update of `nextRunAt` and logs each run in
`RuleRun` (`engine = 'schedule'`, §4.44). No foreign keys: a deleted report or dashboard turns the schedule off at its
next run.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `name` | NVARCHAR(120) | |
| `targetKind` | NVARCHAR(20) | `report` \| `dashboard` |
| `reportSource` | NVARCHAR(20) NULL | `saved` \| `standard` (null for a dashboard) |
| `targetId` | NVARCHAR(50) | `Report.id`, a standard report's id, or `Dashboard.id` |
| `format` | NVARCHAR(10) | `pdf` \| `xlsx` \| `csv` (a dashboard: `pdf`) |
| `frequency` | NVARCHAR(20) | `daily` \| `workdays` (Admin › Business Hours and holidays) \| `weekly` \| `monthly` |
| `dayOfPeriod` | INT NULL | weekly: 1 (Monday) … 7; monthly: 1–28, or 31 for the last day |
| `hour` | INT | 0–23, business time zone |
| `recipientsJson` | NVARCHAR(MAX) | `{ users: string[] (≤ 50), roleIds: number[] (≤ 20) }` |
| `skipEmpty` | BIT | No email to a person whose file has no records |
| `isActive` | BIT | |
| `nextRunAt` | DATETIME2 NULL | Next send time (UTC); null while off |
| `lastRunAt`, `lastOutcome`, `lastResult` | DATETIME2 / NVARCHAR(20) / NVARCHAR(500) NULL | The last run: `done` \| `partial` \| `failed` \| `skipped` and its summary |
| `createdBy`, `updatedBy` | NVARCHAR(50) | Owner / last editor |
| `createdAt`, `updatedAt` | DATETIME2 | `updatedAt` set by edits only (runs don't move it), the 409 STALE_WRITE check |

Indexes: `(isActive, nextRunAt)` (the sweep), `(createdBy)` (a person's schedules and the 50 limit),
`(targetKind, targetId)`.

### 4.55 `ApprovalProcess`, `ApprovalRequest`, `ApprovalTask` (Admin › Automation › Approvals, AUT-03)

Migration `20270228090000_approvals` (Jira CRM-419; `modules/approvals`; api-plan §2.27, system-design §8.43).

**`ApprovalProcess`**: a module's approval processes, in `sortOrder`; the first active one whose conditions hold is a
record's. Audited on `ApprovalProcess` (module `approvals`).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `module` | NVARCHAR(30) | leads, contacts, organizations, opportunities, sub-opportunities, quotations, contracts, tickets, referrals, development-projects, activities, products (CRM-655) |
| `name`, `description` | NVARCHAR(120), NVARCHAR(MAX) NULL | |
| `isActive`, `sortOrder` | BIT, INT | Index `(module, isActive, sortOrder)` |
| `conditionsJson` | NVARCHAR(MAX) | F-02 condition tree; empty = every record |
| `stepsJson` | NVARCHAR(MAX) | `[{ manager, users, roleIds, groupIds, mode: any \| all }]`, 1–5 (CRM-650; steps saved before it hold `type: manager \| users \| roles \| groups` and are read as the matching list) |
| `reminderHours`, `escalateHours` | INT NULL | Business hours; null = never |
| `escalateTo` | NVARCHAR(50) NULL | Username; null = each waiting approver's manager |
| `fallbackApprover` | NVARCHAR(50) NULL | Asked when a step finds nobody; null = `whenNobody` decides |
| `whenNobody` | NVARCHAR(10) DEFAULT `'admins'` | `admins` \| `skip`: a step that finds nobody (and no fallback) asks the Automation admins, or is skipped. Migration `20270413090000_approval_when_nobody` (CRM-651) |
| `exemptAdmins` | BIT DEFAULT 0 | 1: the process passes over what a full admin who reports to nobody saves. Migration `20270426090000_combined_discount_policy` (CRM-699) |
| `holdsJson` | NVARCHAR(MAX) NULL | JSON array of what a record it applies to can't do until approved: `pdf`, `email`, `convert`, `closedWon`, `quoteStage` (the module's own only); null = all of the module's. Migration `20270414090000_approval_status` (CRM-653) |
| `createdBy`, `updatedBy`, `createdAt`, `updatedAt` | | `updatedAt` is the stale-write token |

**`ApprovalRequest`**: one request per record and submission, kept as the record's approval history.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `processId`, `processName` | NVARCHAR(50), NVARCHAR(120) | No foreign key: the history outlives the process |
| `module`, `entityType`, `entityId`, `recordLabel` | | Index `(entityType, entityId, submittedAt)` |
| `openKey` | NVARCHAR(120) UNIQUE | `<module>:<entityId>` while pending, the row's id afterwards: one pending request per record, and the record lock's lookup |
| `status` | NVARCHAR(20) | `pending` \| `approved` \| `rejected` \| `recalled` \| `cancelled`. Indexes `(status, stepStartedAt)`, `(submittedBy, status)`, `(processId, status)` |
| `stepsJson`, `step`, `stepStartedAt` | | The process's steps when asked; the step being decided (from 1) and when it started |
| `remindedAt`, `escalatedAt` | DATETIME2 NULL | The sweep's claims for the current step |
| `fingerprint` | NVARCHAR(MAX) | JSON of the values the entry conditions read; the same values need no second approval |
| `reasonsJson` | NVARCHAR(MAX) | The entry conditions that held, as sentences |
| `discountsJson` | NVARCHAR(MAX) NULL | The reasons that are discounts over the policy, as figures (`DiscountOver[]`, api-plan §2.27); `[]` = none; null = made before migration `20270506090000_approval_discounts` (CRM-736), and filled on first reading while an opportunity's request still waits (`fillFigures`, CRM-740) |
| `submittedBy`, `submittedAt`, `closedAt`, `closedBy`, `closeComment` | | `closedBy` = `approval` when the engine ended it |
| `returnStage` | NVARCHAR(50) NULL | Opportunities: the Sales Stage a won deal goes back to unless it is approved; null when the request moved no stage. Migration `20270421090000_approval_pending_stage` (CRM-682), which also adds the system Sales Stage option Approval Pending |

**`ApprovalTask`**: one person asked on a step. `requestId` FK (cascade), `step`, `approver`, `status` (`waiting` \|
`approved` \| `rejected` \| `closed`), `source` (`step` \| `fallback` \| `admins` \| `escalation`), `comment` NVARCHAR(MAX) NULL,
`createdAt`, `decidedAt`. Indexes `(approver, status)`, `(requestId, step)`.

**`ApprovalStatus`** (CRM-652, migration `20270414090000_approval_status`): a record's Approval Status, kept by the
approvals engine (`approval.status.ts`). One row per record an approval applies to; no row = none applies. Each change
is also a `STATUS_CHANGE` audit row on the record (field `approvalStatus`). Switching approvals off deletes every row.

| Column | Type | Notes |
| --- | --- | --- |
| `module`, `entityId` | NVARCHAR(30), NVARCHAR(50) | PK `(module, entityId)` |
| `status` | NVARCHAR(30) | `Needs Approval` \| `Waiting for Approval` \| `Approved` \| `Rejected` \| `Recalled`. Index `(module, status)` |
| `processId` | NVARCHAR(50) NULL | The process behind it (its holds decide what the record can't do) |
| `requestId` | NVARCHAR(50) NULL | The request it comes from (none for Needs Approval, which an opportunity never has: migration `20270422090000_opportunity_needs_approval`, CRM-684) |
| `updatedAt` | DATETIME2 | |

The migration fills it, while approvals are on, from each record's last request that wasn't cancelled.

### 4.56 `SlaPolicy`, `TicketSla` (Admin › Service setup › SLA Policies, AUT-04)

Migration `20270305090000_sla_policies` (Jira CRM-437; `modules/sla`; api-plan §2.30, system-design §8.46).

**`SlaPolicy`**: the SLA policies, in `sortOrder`; the first active one whose conditions a ticket meets is the ticket's.
Audited on `SlaPolicy` (module `sla-policies`).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `name`, `description` | NVARCHAR(120), NVARCHAR(MAX) NULL | |
| `isActive`, `sortOrder` | BIT, INT | Index `(isActive, sortOrder)` |
| `conditionsJson` | NVARCHAR(MAX) | F-02 condition tree on the ticket (plus `organizationContractType`); empty = every ticket |
| `firstResponseMinutes`, `resolutionMinutes` | INT NULL | Business minutes; null = no target (at least one is set) |
| `pauseStatusesJson` | NVARCHAR(MAX) | JSON list of Ticket Status values that stop the clock |
| `escalateTo` | NVARCHAR(50) NULL | Username the ticket goes to on its first breach; null = stays |
| `escalatePriority` | NVARCHAR(20) NULL | Ticket Priority set on its first breach; null = stays |
| `createdBy`, `updatedBy`, `createdAt`, `updatedAt` | | `updatedAt` is the stale-write token |

**`TicketSla`**: a ticket's SLA timer, one row per ticket a policy covers (`ticketId` PK and FK to `Ticket`, cascade).
Instants are UTC.

| Column | Type | Notes |
| --- | --- | --- |
| `policyId`, `policyName` | NVARCHAR(50), NVARCHAR(120) | No foreign key; index `(policyId)` |
| `firstResponseMinutes`, `resolutionMinutes` | INT NULL | The targets when the policy was last applied |
| `startedAt` | DATETIME2 | Ticket creation, or when a policy first covered an older ticket |
| `pausedAt`, `pausedMinutes` | DATETIME2 NULL, INT | The pause running now; business minutes stood still so far (pauses and closed time) |
| `responseDueAt`, `responseWarnAt`, `respondedAt` | DATETIME2 NULL | First response due, its 75% point, when the status first left New |
| `resolveDueAt`, `resolveWarnAt`, `resolvedAt` | DATETIME2 NULL | Resolution due (index), its 75% point, when resolved or closed (cleared on reopen) |
| `responseWarnedAt`, `responseBreachedAt`, `resolveWarnedAt`, `resolveBreachedAt` | DATETIME2 NULL | The sweep's stamps (a late answer stamps the breach at the save) |
| `escalatedAt` | DATETIME2 NULL | When the breach actions ran (once) |
| `nextCheckAt` | DATETIME2 NULL | The sweep's next moment for this timer (index); null = nothing to do or paused |
| `updatedAt` | DATETIME2 | The sweep's claim token |

### 4.57 `HelpdeskMailbox`, `TicketEmail`, `TicketEmailAttachment` (email to ticket, SVC-02)

Migration `20270306090000_email_to_ticket` (Jira CRM-439; `modules/email-to-ticket`; system-design §8.47). The switches
are on `SecurityGroups` (`emailToTicket`, `emailAcknowledge`, §4.1d).

**`HelpdeskMailbox`**: where the reading of a team's support mailbox stands, one row per team with the switch on
(`teamId` PK and FK to `SecurityGroups`, cascade). Created or reset (cursor cleared, `startedAt` now) when the switch
turns on or the team's address changes; deleted when it turns off or the group stops being a team.

| Column | Type | Notes |
| --- | --- | --- |
| `provider`, `mailbox` | NVARCHAR(20) NULL, NVARCHAR(120) | The provider that served the last run; the address read (lower case) |
| `startedAt` | DATETIME2 | Mail received before this is never read |
| `cursorJson` | NVARCHAR(MAX) NULL | The mail adapter's cursor (Gmail history id / Graph delta links), saved only after a run stored its messages |
| `status` | NVARCHAR(10), default `idle` | `idle`, `ok`, `error` |
| `lastErrorCode`, `lastErrorMessage` | NVARCHAR(40) NULL, NVARCHAR(500) NULL | Email logging's failure codes plus `no_provider`; the admin sentence |
| `consecutiveFailures` | INT | Backoff, and only the first failure of a streak tells anyone |
| `lastRunAt`, `lastSuccessAt`, `nextRunAt` | DATETIME2 NULL | `nextRunAt` indexed (due mailboxes) |
| `leaseId`, `leaseUntil` | NVARCHAR(50) NULL, DATETIME2 NULL | One run per mailbox at a time (10 minutes) |
| `ticketsOpened`, `repliesAdded`, `skipped` | INT | Running totals since the switch turned on |
| `updatedAt` | DATETIME2 | |

**`TicketEmail`**: the emails of a ticket (FK `ticketId` → `Ticket`, cascade; index `(ticketId, sentAt)`). Not audited
(the ticket's own CREATE / UPDATE is).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `teamId` | INT NULL | The team whose mailbox received it (no FK) |
| `direction`, `kind` | NVARCHAR(3), NVARCHAR(20) | `in` / `out`; `opened`, `reply`, `reopened`, `acknowledgement` |
| `fromEmail`, `fromName` | NVARCHAR(254), NVARCHAR(200) NULL | |
| `toJson`, `ccJson` | NVARCHAR(4000) | `[{ email, name? }]`, at most 25 each |
| `subject` | NVARCHAR(300) | |
| `body` | NVARCHAR(MAX) | Plain text, the new part of the message only (quoted history cut); long text, no limit |
| `sentAt` | DATETIME2 | |
| `messageIdHash` | NVARCHAR(64) NULL | sha256 of Message-ID + sender (email logging's); filtered unique `UX_TicketEmail_messageIdHash` |
| `internetIdHash` | NVARCHAR(64) NULL | sha256 of the Message-ID as sent (In-Reply-To / References lookups; index) |
| `providerKey` | NVARCHAR(100) NULL | `<teamId>:<sha256 of the provider message id>`; filtered unique `UX_TicketEmail_providerKey` (a re-read stores nothing) |
| `providerThreadId` | NVARCHAR(200) NULL | Gmail thread / Graph conversation; index `(teamId, providerThreadId)` |
| `emailLogId` | NVARCHAR(50) NULL | The `EmailLog` row of a sent acknowledgement (its delivery status) |
| `createdAt` | DATETIME2 | |

**`TicketEmailAttachment`**: the files of a received email (FK `emailId` → `TicketEmail`, cascade). A kept file is a
`RecordFile` with module `tickets` (FK `fileId`, no action; encrypted and virus scanned like every stored file), opened
by whoever can see the ticket.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | NVARCHAR(50) PK | uuid |
| `fileId` | NVARCHAR(50) NULL | The kept file; null when not kept |
| `fileName`, `mimeType`, `sizeBytes` | NVARCHAR(200), NVARCHAR(100), INT | |
| `skipped` | NVARCHAR(20) NULL | Why it wasn't kept: `too_large`, `too_many`, `blocked_type`, `infected`, `not_scanned`, `unreadable` |

### 4.58 `RecentView` (record pickers' recently viewed, CRM-496; dashboard "Recently opened", CRM-598)

A user's recently opened records: what a form's record picker shows when it opens, the Organizations list's
Recently Viewed pill and the Dashboard page's "Recently opened" widget. One row per user per record (unique
`(userId, module, recordId)`), `viewedAt` bumped on each view; the API keeps the newest 50 per user per module. FK
`userId` → `Users` (cascade: a deleted user's rows go). No FK to the record (nine modules): readers keep only live
records the user may open; a purge or merge removes the rows.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | INT IDENTITY PK | |
| `userId` | INT | FK → `Users.Id` |
| `module` | NVARCHAR(40) | The pickers' modules (`organizations`, `contacts`, `opportunities`, `products`, `referrals`) and, for the dashboard widget only, `leads`, `quotations`, `tickets`, `contracts` |
| `recordId` | NVARCHAR(64) | The record's id |
| `viewedAt` | DATETIME2 | Default now; index `(userId, module, viewedAt)`; index `(module, recordId)` for the purge |

Migration `20270317090000_recent_views`.

### 4.59 `CustomFieldValue` (indexed copy of custom field values, code review P2, CRM-524)

Custom field values live in each record's `customDataJson`, which forms and APIs read and write. A list filter or sort
on a custom field parsed that JSON on every row (`OPENJSON`), so this table keeps an indexed copy that the list engine
(`criteriaSql.ts` / `listQuery.ts`) filters, counts and sorts through instead. **Never written by the app**: an
`AFTER INSERT, UPDATE, DELETE` trigger `<Table>_customFieldValues` on each of the 11 tables with custom data
(Organization, Contact, Referral, Lead, Product, Opportunity, Quotation, Ticket, Contract, DevelopmentProject, Activity)
rewrites a record's rows in the same transaction as the write, whatever makes it (forms, imports, bulk updates, merges,
dropdown and field key renames, scripts, raw SQL). An update that doesn't set `customDataJson` (or `id`) skips it; a
hard delete removes the rows. The rows come from one inline function, `dbo.customFieldValueRows(@json)`.

| Column | Type | Notes |
| --- | --- | --- |
| `entity` | NVARCHAR(40) | The record's table (`Lead`, `Opportunity`, …) |
| `recordId` | NVARCHAR(50) | The record's id (no FK: 11 tables) |
| `fieldKey` | NVARCHAR(80) | The JSON key (custom field key); keys over 80 characters aren't copied |
| `seq` | INT | `-1`: the key's value; `0, 1, …`: the elements of a list (multi-select) or an object under it |
| `jsonType` | TINYINT | OPENJSON's type: 0 null, 1 string, 2 number, 3 true / false, 4 array, 5 object |
| `value` | NVARCHAR(MAX) NULL | Exactly what OPENJSON reads (a list or object as its JSON text) |
| `valueKey` | NVARCHAR(400) NULL | `LEFT(LTRIM(RTRIM(value)), 400)`: the indexed key "is one of" / "is" filters seek |

PK `(entity, recordId, fieldKey, seq)` (clustered: a record's value is one seek); index `(entity, fieldKey, valueKey)`.
No computed column or filtered index, so writes to the record tables need no particular `SET` options. A malformed
`customDataJson` gives no rows (as `ISJSON` guarded reads gave NULL); a key repeated in one document keeps one value.
Migration `20270318090000_custom_field_values` creates the table, the function and the triggers and copies every
existing record (about 40 s per 100,000 records with 10 custom values each on SQL Server Express). To rebuild the copy
by hand, run the migration's last block (the `DELETE` and the 11 `INSERT … CROSS APPLY dbo.customFieldValueRows`).

### 4.60 `SearchGram` (global search trigram index, code review P1, CRM-522)

Global search matches any part of a name, email, number or code (`LIKE '%text%'`), which no ordinary index can serve,
so every search read the searched columns of every row of 8 tables. This table holds each **trigram** (three-character
piece, lowercased) of those columns: a record can contain the typed text only if it holds every trigram of it, so
search first asks this table for the few records that hold them all and then runs its usual `contains` test on those
only (`indexCandidates` in `search.service.ts`; system design §7 "Global search"). Results don't change. The same idea
as PostgreSQL's `pg_trgm`. **Never written by the app**: `AFTER INSERT, UPDATE, DELETE` triggers `<Table>_searchGrams`
keep it in the same transaction as the write; an update that sets none of the indexed columns (or `id`) skips them.

Every text column of a field Admin › Global Search can switch on (search.catalog.ts, CRM-574) is indexed, whether it is
switched on or not, so the setting never needs a re-index: migration `20270324090000_search_grams_more_fields` added
the ones that weren't searched before (Lead designation … partnerCompany, Opportunity referredBy … panNumber, Quotation
mailingName / billingCity, Organization shippingCity / tanNumber / msmeRegnNumber, Contact designation / department,
Ticket natureOfCall, Product contractTitle), redefining those tables' triggers and re-indexing their rows.
`search.index.test.ts` switches every field on and fails when a searched column isn't indexed.

| Table | Indexed columns (`entity`, `source` '') |
| --- | --- |
| Lead | `name`, `organizationName`, `tradeName`, `mailingName`, `gstNumber`, `leadCode`, `designation`, `department`, `primaryCity`, `referredBy`, `partnerCompany` |
| Opportunity | `organizationName`, `contact`, `contactEmail`, `invoiceNo`, `opportunityCode`, `referredBy`, `partnerCompany`, `leadGivenBy`, `panNumber` |
| Quotation | `organizationName`, `contact`, `preparedFor`, `contactEmail`, `gstNumber`, `quotationCode`, `mailingName`, `billingCity` |
| Organization | `organizationName`, `tradeName`, `mailingName`, `sapCodeTallyId`, `billingCity`, `gstNumber`, `panNumber`, `cinNo`, `accountCode`, `shippingCity`, `tanNumber`, `msmeRegnNumber` |
| Contact | `name`, `organizationName`, `contactCode`, `designation`, `department` |
| Ticket | `ticketSubject`, `organizationName`, `contact`, `contactEmail`, `ticketNumber`, `natureOfCall` |
| Contract | `contractTitle`, `organizationName`, `contact`, `opportunity`, `tallySerialNo`, `invoiceNo`, `contractNumber` |
| Product | `productName`, `manufacturer`, `productCategory`, `productCode`, `contractTitle` |
| EntityEmail | `email`, indexed under its Lead / Organization / Contact (`source` = the EntityEmail id) |
| SubOpportunity | `invoiceNo`, `subOpportunityCode`, indexed under its parent Opportunity (`source` = the sub-opportunity id) |

| Column | Type | Notes |
| --- | --- | --- |
| `entity` | NVARCHAR(40) | The table search returns (`Lead`, `Opportunity`, …) |
| `recordId` | NVARCHAR(50) | That record's id (no FK: 8 tables) |
| `source` | NVARCHAR(50) | `''` for the record's own columns; the EntityEmail / SubOpportunity id for the pieces that row adds |
| `gram` | NVARCHAR(3) `COLLATE Latin1_General_BIN2` | One lowercased trigram (binary collation, so `'abc'` and `'ABC'` never meet) |

PK `(entity, recordId, source, gram)` (clustered: a record's pieces are rewritten with one seek); index
`(entity, gram)`. The pieces come from one inline function, `dbo.searchGrams(@text NVARCHAR(400))`; every indexed column
must stay 400 characters or shorter (`search.index.test.ts` checks it, and that every column a text search reads is
indexed). Text with a character outside printable ASCII (`ß`, `é`, Devanagari…) gets the marker `NCHAR(1)` x 3 instead,
because the database's collation can match it in ways trigrams can't follow (`ß` = `ss`); search always reads records
with the marker. Migration `20270319090000_search_grams` creates the table, function and triggers and indexes every
existing record (about 11 trigrams per lead name; 1.09 million rows for 100,000 leads). To rebuild it by hand, run the
migration's last block (the `DELETE` and the `INSERT … CROSS APPLY dbo.searchGrams` statements).

**Page-compressed** (CRM-758, migration `20270510090000_search_gram_compression`). The table is the largest in the
database by far (about 70% of it on the audit's test data: 12.1 million rows for 160,000 records), and SQL Server
Express holds at most 10 GB of data and keeps 1.4 GB of it in memory. Its rows repeat the table name and the record id
for every piece, so both indexes are rebuilt `WITH (DATA_COMPRESSION = PAGE)`: 1,494 MB freshly rebuilt without
compression (2.6 GB as it had grown) became 279 MB. New rows are compressed as they are written, and `TRUNCATE` /
`DELETE` keep the setting. What it costs: rewriting one record's pieces takes about 1.4 ms longer (2.8 ms to 4.2 ms);
search times stayed within the difference between two runs. Row compression (845 MB, no measurable cost) was the other
choice. Rules that follow:

- Prisma's schema can't express compression, so `prisma migrate diff` neither shows nor removes it. A migration that
  **drops and creates** one of the two indexes (or the primary key) must create it `WITH (DATA_COMPRESSION = PAGE)`;
  `search.index.test.ts` fails otherwise.
- Every edition compresses from SQL Server 2016 SP1 on; on an older server the migration leaves the table as it is.
- To check: `SELECT i.name, p.data_compression_desc FROM sys.indexes i JOIN sys.partitions p ON p.object_id = i.object_id
  AND p.index_id = i.index_id WHERE i.object_id = OBJECT_ID('dbo.SearchGram')`.
- Writes fragment the indexes again over time (60,000 record rewrites grew the compressed table from 279 to 325 MB).
  `ALTER INDEX ALL ON dbo.SearchGram REBUILD` at a quiet hour takes that back and keeps the compression.


### 4.61 `PulseSpan`, `PulseDay`, `DailyGoal` (Pulse, epic CRM-685, CRM-686)

What people have open in the CRM and for how long (system design §8.65). Tables of their own, never the audit log, which
is kept for ever: nothing is written before an admin switches Pulse on. Migration `20270423090000_pulse`. FK `userId` →
`Users` (cascade: a deleted user's rows go) on `PulseSpan`, `PulseDay` and `DailyGoal`.

**`PulseSpan`**: one stretch of time on one page or record. Beats of the open web app make the last one longer; another
page, another record or a change between active and idle starts a new one. Kept `keep.detailDays` (90 by default).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | INT IDENTITY PK | |
| `userId`, `day` | INT, DATE | `day` = the business day it is on. Indexes `(userId, day, startedAt)` for a person's day and `(day, userId)` for everybody's today and the retention delete |
| `startedAt`, `endedAt` | DATETIME2 | By the server's clock |
| `state` | NVARCHAR(10) | `active` \| `idle` |
| `page` | NVARCHAR(200) | The screen's path, without its query (`/` when the setting doesn't record pages) |
| `module` | NVARCHAR(40) | The record's module, else the part of the CRM the page belongs to (`pulse.places.ts`) |
| `recordId` | NVARCHAR(64) NULL | The record open there. No FK: a purged record's stretches stay, without its name |

**`PulseDay`** (PK `(userId, day)`): the totals of a finished day: `activeSeconds`, `idleSeconds`, `recordsOpened`
(different ones), `firstAt`, `lastAt`, and the active seconds per clock hour (`hoursJson`) and per module (`modulesJson`).
Written at night, or by the first read that finds a day without them. Kept 366 days, longer when the details are.

**`DailyGoal`** (PK `(userId, metric, day)`, migration `20270502090000_daily_goals`, CRM-713; `pulse.goals.ts`): a person's
goal for a working day. `metric` NVARCHAR(20) `calls` \| `meetings` \| `followUps`, `day` DATE the first day it applies to,
`target` INT NULL (null = no goal from then on), `setBy` the username, `updatedAt`. As in `UserGoal`, a day's goal is the
newest row at or before it. FK `userId` → `Users`, cascade.

### 4.62 `RecordOpen`, `UserDevice` (security alerts for unusual use, CRM-712)

Migration `20270501090000_unusual_use_alerts`. FK `userId` → `Users`, cascade (both). System design §3.6.

**`RecordOpen`** (clustered PK `(day, userId, module, recordId)`, index `(userId)`): a record a person opened on a day of the
business calendar, once each. `module` NVARCHAR(40) and `recordId` NVARCHAR(64) as in `RecentView`, `openedAt` the first time
that day. The day comes first in the key: the sweep reads today's rows as one range, the nightly job deletes days older than
30.

**`UserDevice`** (`id` INT IDENTITY, unique `(userId, tokenHash)`): a browser a person signed in with. `tokenHash` = sha256
of the browser's cookie, `label` NVARCHAR(60) ("Chrome on Windows") and `ipAddress` as of the last sign-in, `firstSeenAt`,
`lastSeenAt`. Deleted 180 days after the last sign-in.

### 4.63 `CustomerHealthMonth` (Customer 360, CRM-718)

Migration `20270503090000_customer_health_months`. PK `(organizationId, month)`, index `(month)`. How a customer's health
stood in a month: `month` CHAR(7) `YYYY-MM` of the business calendar, `level` NVARCHAR(10) `risk` \| `watch` \| `good` \|
`new`. The nightly job writes the rows of the current month, so a month that is over keeps the level of its last day (system
design §8.67). An organization that is no customer has no row. FK `organizationId` → `Organization`, cascade: it goes when the
organization is purged. Rows are kept: one small row a customer and month.

### 4.64 `LocationPoint`, `LocationState` (Pulse › Location, CRM-728)

Migration `20270505090000_employee_location`. FK `userId` → `Users`, cascade (both). System design §8.65. Nothing is
written before the person went on from the message about it and said yes in the browser, nor outside business hours.

**`LocationPoint`** (`id` INT IDENTITY; indexes `(userId, at)` for a person's last place and day, `(at)` for the retention
delete): where somebody's device was. `at` DATETIME2 by the server's clock, `latitude` and `longitude` FLOAT, `accuracy` INT
(within how many metres, as the browser says), `asked` BIT (a ping brought it, not the automatic update). Kept
`location.keepDays` (30 by default).

**`LocationState`** (PK `userId`): `noticeAt` when they went on from the message (null = not yet), `signal` NVARCHAR(12) what
their browser said last (`granted` \| `denied` \| `prompt` \| `insecure` \| `unavailable`), `seenAt` and `inFront` when the
CRM was last heard and whether it was in front, `pingedAt` the last ping.

### 4.65 `HandOver` (Employee 360, CRM-747)

Migration `20270507090000_hand_over`. One row for each record that somebody else does while its owner is away (system design
§8.69, §5.12). The record itself carries the deputy in `assignedTo`; the row knows whose it is.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | INT IDENTITY | PK |
| `module`, `recordId` | NVARCHAR(30), NVARCHAR(50) | the record: `leads` \| `opportunities` \| `contracts` \| `tickets` \| `activities` \| `development-projects` |
| `owner`, `deputy` | NVARCHAR(50) | usernames: whose it is, and who does it |
| `fromDay`, `toDay` | DATE | the days away |
| `ownDays` | BIT | they are the owner's days out of office, and follow those when they change |
| `partOf` | INT NULL | the hand-over it goes with: the open deal of a renewal |
| `createdBy`, `createdAt` | NVARCHAR(50), DATETIME2 | who handed it over |
| `endedAt`, `ending`, `endedBy` | DATETIME2, NVARCHAR(10), NVARCHAR(50), all NULL while it lasts | `returned` by itself \| `undone` \| `passed` on to another deputy \| `kept` by who has it now |

Indexes: `(endedAt, owner)`; filtered unique `UX_HandOver_open (module, recordId) WHERE endedAt IS NULL` (hand-written: Prisma has
no filtered index), so a record is with one deputy at a time. No foreign keys: usernames and records of six tables. Rows are kept.

## 5. Index strategy

- **Scoped list composites** match the most common query: "live records I own or created, newest first"
  (`buildAccessScopeWhere` / `accessScopeSql` + default sort). Row-level access is `assignedTo IN (…) OR createdBy IN
  (…)`, so every scoped module (Leads, Opportunities, Quotations, Organizations, Contacts, Tickets, Contracts,
  Activities, Referrals) has both halves, `(isDeleted, assignedTo, createdAt)` and `(isDeleted, createdBy, createdAt)`,
  and SQL Server can seek each arm of the `OR` instead of scanning (Lead: migration
  `20261231100000_lead_created_by_index`; the rest: `20270101090000_owner_list_created_by_indexes`, CRM-160). Organizations also keep
  `(isDeleted, accountStatus, assignedTo)` for the status + owner filter.
- **`(isDeleted, createdAt)`** serves global-role lists.
- **FK columns** are indexed (SQL Server doesn't do it automatically), which also speeds up name write-through
  `UPDATE … WHERE organizationId = …` and `contactId = …`.
- **Search columns** (`name`, `mobile`, `organizationName`, `gstNumber`, `email`) have plain indexes; code/phone/GST Number
  searches are rewritten as prefix (`startsWith`) or equality matches that can seek, and free-text `contains` searches
  are narrowed through the `SearchGram` trigram index (§4.60) first.
- **Activity ranges** are always bounded on both sides: a calendar or list window `[from, to)` reads
  `startAt >= from − 31 days AND startAt < to` (31 days = the longest an activity may last) and then keeps the ones
  that end after `from`, so `(isDeleted, startAt)` / `(isDeleted, assignedTo, startAt)` seek instead of scanning.
- **Pulse** (CRM-710) counts everybody's planned and completed activities over some days from an index alone:
  `IX_Activity_status_startAt (isDeleted, status, startAt) INCLUDE (assignedTo, endAt, completedAt, completedBy,
  followupType, allDay, origin, relatedModule, seriesId)`, hand-written (Prisma can't model INCLUDE columns). About 24 MB
  for 150,000 activities.
- **Open work** (CRM-762): Employee 360 counts what everybody has to do by person and day in the database
  ([system design](system-design.md) §8.69), from indexes that hold just the columns it counts by, so it reads what is
  open and not every record there ever was. Planned activities from `IX_Activity_status_startAt`, which holds `seriesId`
  for that (a later one of a repeating activity is not open work yet). Follow-ups from
  `IX_Lead_nextFollowupDate (isDeleted, nextFollowupDate) INCLUDE (assignedTo, status, followupType)` and
  `IX_Opportunity_nextFollowupDate (isDeleted, nextFollowupDate) INCLUDE (assignedTo, salesStage, followupType)`, both
  hand-written (migration `20270512090000_open_work_count_indexes`); 5 MB for 50,000 leads, 2 MB for 20,000
  opportunities. Pulse's follow-ups of a person read them as well. Open tickets are counted from the table: an index
  made no difference with 30,000 tickets.
- **Reminder sweep** `(reminderSentAt, remindAt)`: the equality column (`reminderSentAt IS NULL`) comes first, then the
  range on `remindAt`.
- **Security alerts** (SEC-12): the sweep's two queries a minute read `AuditLog` by `(action, createdAt)` (an equality
  then the window's range; the failed sign-ins query also filters `JSON_VALUE(changesJson, '$.reason')` on those rows),
  then `GROUP BY ipAddress` / `changedBy`; the deletes query leaves out series occurrences through an `EXISTS` on the
  existing `[requestId]` index; no new AuditLog index. `SecurityAlert (status, createdAt)` serves the Alerts tab and
  the open count; `(rule, subjectKey, createdAt)` the raise's cooldown check; the unique `dedupeKey` absorbs concurrent
  raises.
- **Notifications** `(username, readAt)` answers the bell's unread count (cached in Redis on top, dropped on every
  change), and
  `(username, createdAt)` its newest-first list; unique `dedupeKey`s on `Notification` and `EmailLog` make deliveries
  idempotent.
- **Calendar connections** (as of 2026-11-26): `(username, status)` serves the user's own list and the People table,
  `(provider, status)` the admin counts, `(keyId)` key rotation; the filtered unique indexes enforce one live
  connection per person and per provider account.
- **Recurring activities** (Calendar Phase 4, as of 2026-11-26): the nightly reads `ActivitySeries (isDeleted,
  endedAt, materializedThrough)` (an equality pair then a range); series edits read occurrences by `(seriesId,
  startAt)`; slot pre-reads and the unique guard use `UX_Activity_seriesOccurrence`. The nightly window mark reads the
  last CRM write of occurrences changed on their own or older than their owner's backfill from `AuditLog (entityType,
  entityId, id)` (D41 / D23; as of 2026-11-26, review round 2).
- **Calendar push outbox** (P2-3b, as of 2026-11-26): `ActivityExternalLink (dirtyAt, nextAttemptAt)` answers the
  5-minute sweep (07:00–21:55) with a seek on `dirtyAt` (most rows have it null); `(connectionId, state)` serves the
  `enrolled` job and stopping / re-attaching a connection; `UX_ActivityExternalLink_event` and `UX_Activity_syncKey`
  index 64-character sha256 keys because the providers' ids (up to 1,024 characters) would exceed SQL Server's
  1,700-byte index key limit.

- **Duplicate rules** (DAT-01, migration `20270122090000_duplicate_rule_indexes`): a rule's check runs inside the save
  under its app locks, so every column a default rule matches on is indexed: new `Lead(gstNumber)`, `Lead(otherPhone)`,
  `Lead(name)` (similar-name rules: `name LIKE 'first word%'`), `Contact(officePhone)`, `Organization(panNumber)`,
  `Organization(tradeName)`; already indexed: `Lead.mobile`,
  `Contact.mobile` / `name`, `Referral.mobile` / `name`, `Organization.gstNumber` / `organizationName`,
  `Product.productName`, `EntityEmail.email` and the partner name unique. Rules on any other form field
  ("Same value", CRM-462), custom fields included, read unindexed columns or `customDataJson` (no index possible): no
  migration; each such rule scans the module's live rows on a save. Product HSN Code and Manufacturer rules (CRM-456): `Product(manufacturer)` was
  indexed already, `Product(hsnCode)` added (migration `20270309090000_product_hsn_code_index`).

- **Duplicate finder** (DAT-02, migration `20270123090000_duplicate_finder`): indexes are **added, never replaced**
  (the DAT-01 ones above stay; the candidate lookups send `isDeleted` as a parameter, which a filtered index would never
  match). New: `IX_EntityEmail_email_owner (email) INCLUDE (leadId, contactId, organizationId)` (raw SQL: the email scan
  groups on `email` as an ordered range and reads the owner from the index), `Organization(nameKey)` /
  `(tradeNameKey)` ("Same company name" groups), `(mergedIntoId)` on Lead / Contact / Organization (merge redirect and
  undo, PR 2), and the `DuplicateDismissal` indexes (§4.38, two of them filtered uniques).

- **Record merge** (DAT-02 PR 2, migration `20270124090000_record_merge`): `RecordMerge (module, createdAt)`,
  `(survivorId)`, `(loserId)`, `(status, heartbeatAt)` and the filtered unique `UX_RecordMerge_active_loser (loserId)
  WHERE status IN ('running', 'undoing')`; `RecordMergeMove (mergeId, tableName)` (undo per table, details paging).
  The moves themselves seek on the existing FK indexes (`organizationId`, `contactId`, `relatedModule/relatedId`, …).

- **Import history** (DAT-04 PR A, migration `20270125090000_import_runs`): `ImportRun (createdAt)`, `(entity,
  createdAt)`, `(requestedBy, entity, createdAt)`, `(status)`, `(undoStatus)` (§4.40). The undo (PR D) reads the
  import's entries through the existing `AuditLog (requestId)` index.

- **Email logging** (Calendar Phase 4, as of 2026-11-26): `LoggedEmailLink (module, recordId, sentAt)` serves the
  record's Emails tab with a seek and an ordered range; `UX_LoggedEmail_messageIdHash` indexes the 64-character sha256 of
  the Message-ID (ids can be long) and is filtered so mail without one doesn't collide; `LoggedEmail (sentAt)` bounds the
  nightly retention delete.

- **Performance audit of 2026-12-31** (CRM-753): `20270508090000_foreign_key_indexes` (CRM-754) indexes the foreign key
  columns that had none: `Lead (convertedOrganizationId)`, `(convertedContactId)`, `(convertedOpportunityId)`,
  `Organization (parentOrganizationId)` and `(dropdownCategoryId)` on `FormFieldDefinition` and `SharedField`.
  `20270509090000_email_owner_indexes` (CRM-755) replaces `EntityEmail`'s four owner indexes by `(owner id, email)`, so
  "has this record an address containing the text" is one covered seek per record in every text search (§4.9).
  Text parameters of up to 4,000 characters reach SQL Server as `NVARCHAR(4000)` whatever their length, so a statement
  keeps one plan (CRM-757, [system design](system-design.md) §3.1 "Text parameters").
  `20270510090000_search_gram_compression` (CRM-758) page-compresses `SearchGram`'s two indexes (§4.60).
  `20270511090000_ticket_number_sort` (CRM-761) stores the ticket number's sort value in `Ticket.ticketNumberSort`
  with `(isDeleted, ticketNumberSort DESC)`, so the Tickets list no longer works it out per row (§4.7).
  `20270512090000_open_work_count_indexes` (CRM-762) gives the counts of open work their indexes (above, "Open work").

## 6. Data lifecycle

| Event | Effect in the database |
| --- | --- |
| Create | Number from `SequenceCounter` → INSERT row → child rows (emails/line items) → `AuditLog` CREATE, one transaction. A lead saved with Assigned To blank while auto-assignment is on gets its owner from the rules first (`AssignmentCursor` turned under its lock) and a `RuleRun` row after the insert (AUT-02) |
| Update | App lock on the record → read → diff → UPDATE → replace children → name write-through to linked rows → `AuditLog` UPDATE |
| Delete | `isDeleted = 1, deletedAt = now` (+ `AuditLog` DELETE); children stay attached. An activity's `remindAt` is also cleared (no reminder for a deleted activity); its attendees stay. The row shows in Admin › Data › Recycle bin (DAT-06) |
| Purge (DAT-06) | Only when `data.recycleBin.purgeAfterDays` is set (default Never): a row deleted longer ago is DELETEd for good, one transaction with `AuditLog` PURGE (`changedBy = 'system'`). Skipped while a foreign key still points at it, and for the survivor of a merge not undone |
| Restore (Admin › Audit Log) | App lock → uniqueness re-checked → `isDeleted = 0, deletedAt = null` (+ `AuditLog` RESTORE with `revertsId`). A restored activity gets its `remindAt` recomputed (a reminder already past stays off). A lead, contact or organization with `mergedIntoId` set is refused (409 `RECORD_MERGED_USE_UNDO`) |
| Merged (DAT-02, PR 2) | A merged-away lead, contact or organization is `isDeleted = 1` **and** `mergedIntoId` = the survivor: hidden like a deleted row (lists, search, lookups, Related, duplicate finder), but not recyclable. The recycle bin (DAT-06) lists `isDeleted = 1 AND mergedIntoId IS NULL` only; the merge's own undo is the only way back |
| Record merge (Admin › Data › Duplicates, DAT-02) | One transaction (≤ 1,500 related rows): app locks on both records (+ primary-contact keys) → INSERT `RecordMerge` (`running`) → loser `isDeleted = 1`, `mergedIntoId`, `mergedAt`, `mergedBy` → colliding attendances / logged-email links deleted → lead follow-up cancelled or relinked → survivor UPDATE (changed columns only) → emails moved by id → every link `UPDATE … OUTPUT … INTO RecordMergeMove` (soft-deleted children too, labels set in the same statement) → series templates, name links, labels → `AuditLog` MERGED_INTO + MERGE → `status = 'done'`. Above the limit the links move in a job (chunks of 500, one transaction each). After commit a straggler sweep re-runs the moves, and again ≥ 20 s later (`sweptAt`). Children get no per-row audit entry (counts on MERGE, rows in the manifest) |
| Merge undone (DAT-02) | One transaction (or job phases): ticked survivor columns put back from the manifest → loser restored (`mergedIntoId = NULL`, duplicate rules with warns accepted) → links still pointing at the survivor moved back (labels back where unchanged), emails by id / address / re-created, deleted rows re-inserted, flags put back where unchanged → follow-ups and labels → `AuditLog` REVERT (survivor, `revertsId` = MERGE) + RESTORE (loser) → `status = 'undone'`. The manifest is kept (no time limit, D5) |
| Duplicate marked "Not duplicates" (Admin › Data › Duplicates) | App lock `duplicate-dismissal:<module>` → INSERT one `DuplicateDismissal` per new pair (or the ignored value) → `AuditLog` DUPLICATE_DISMISS; removing a mark deletes the row → DUPLICATE_UNDISMISS |
| Undo (Admin › Audit Log) | The module's normal Update with the entry's `from` values for fields not changed since; written as `AuditLog` REVERT with `revertsId` |
| Lead conversion | Serializable tx: create/link Organization + Contact, create Opportunity, set lead `status = Converted` + `converted*` columns, audit each |
| City rename | Name written through to every address that references the city id |
| Option value rename / field key rename | Stored values in records, saved filters and PDF template paths follow (`optionValueRename.ts`, `fieldKeyRename.ts`) |
| Activity reminder due | One transaction: claim `Activity.reminderSentAt` (matching `remindAt` and `updatedAt`, writing `updatedAt` back unchanged) + insert the missing `Notification` rows |
| Profile edit / photo (My Profile) | App lock on the user → UPDATE `Users` (or replace the `UserPhoto` row) → `AuditLog` UPDATE; user lookup caches dropped after commit |
| Company logo / financial year start saved (Admin › Company Details, ORG-01) | Upsert the `CompanySettings` row → `AuditLog` CompanySettings UPDATE; `cache:lookups:company-settings` dropped after commit. A new logo changes its version, so PDFs render again with it; numbers already issued keep their financial year |
| Company State saved (Admin › Company Details) | Upsert the `CompanySettings` row → `AuditLog` CompanySettings UPDATE; `cache:lookups:company-settings` dropped after commit; when the state changed, opportunities and quotations with `gstType` NULL are recomputed with the new split (`updatedAt` kept) |
| Company formats saved / reset (Admin › Company formats) | App lock `company-formats` → upsert (or delete) the `CompanyFormatSettings` row → `AuditLog` CompanyFormats UPDATE; `cache:lookups:company-formats` dropped after commit. Nothing else is rewritten: stored notification texts, lead rating reasons and saved PDFs keep the format they were written in |
| Notification preferences (My Profile › Notifications) | App lock on the user → upsert the `UserPreference` row → `AuditLog` User UPDATE; user lookup caches dropped after commit when the out-of-office changed |
| User added / edited (Admin › Users) | App locks (username, email address, reports-to chain, admin roster as needed; the per-user lock on edits) → checks → INSERT / UPDATE `Users` → `AuditLog` CREATE / UPDATE; user lookup caches dropped after commit |
| User bulk added (Admin › Users › Bulk add) | Per row, as User added, plus the app lock `user-import-row:<importId>:<rowNumber>`: a `UserImportRows` row already there → nothing written (reported as added; refused when another admin created its user); else INSERT `Users` + `UserImportRows` + `AuditLog` CREATE in one transaction; after the request's rows: caches once, the invites (each outcome written to `UserImportRows.inviteStatus`), one `AuditLog` IMPORT summary; then (best effort, outside any transaction) the batch's counts are added to its `ImportRun` (§4.40, `entity = 'users'`): `updateMany` with `total` / `processed` / `created` / `failed` incremented, `status = 'completed'`, `finishedAt`, matching `id` + `entity = 'users'` + `requestedById`; if that changed no row, INSERT a `completed` row; on a P2002 (another batch inserted it first) the `updateMany` runs again. A batch sent again adds only the users it added this time |
| Bulk import (wizard, `POST /api/import/:entity`, DAT-04) | No transaction for the run row, and every run write is best effort: INSERT `ImportRun` `queued` before the job is enqueued (the worker's `ensureRun` inserts it if missing; a P2002 = already there) → record writes and `AuditLog` entries with the import id as `requestId`, as Create / Update → `updateMany` by id and open status: `running` (+ `startedAt` / `heartbeatAt`; also from a `failed` row with no `startedAt`, the run of an over-500-row import whose timed-out enqueue landed after all), progress counts + `heartbeatAt` (at most every 2 s, and at the last row), then `completed` / `cancelled` (counts, the first 500 `detailsJson` rows, `finishedAt`) or `failed` (`message`); without Redis and over 500 rows, `failed` at once; Cancel before start → `cancelled` only while `queued`. The every-minute sweep (pages of 20 stale runs, oldest first, at most 10 pages) sets `interrupted` (+ `finishedAt`) on a queued / running run silent for 5 minutes with no live BullMQ job, only while it is still active and stale |
| Undo this import (`POST /api/admin/imports/:id/undo`, DAT-04 PR D) | No transaction across items: one conditional `updateMany` queues it (`undoStatus` NULL / `partly_undone` / `undo_failed` → `queued`, items frozen); the runner claims it (`undoClaimToken`, unclaimed or heartbeat older than 2 minutes) and each item is the module's own transaction (`service.update` as a REVERT, or `bulkRemove([id])`: soft delete + DELETE entry + follow-ups cancelled), re-checked just before; after every item `undoProcessed` / counts / details + `undoHeartbeatAt`, only where `undoClaimToken` is the runner's; the end sets the status, NULLs `undoItemsJson` and the claim, then writes the `IMPORT_UNDO` entry. Cancel: `partly_undone` at once while no live runner holds it, else `cancel` in `undoOptionsJson` |
| User deactivated (Admin › Users) | App lock on the user → `isActive = 0, deactivatedAt = now`, outstanding `UserInvites` revoked → `AuditLog` STATUS_CHANGE; after commit every Redis session of the user is deleted |
| Set-password link sent (Admin › Users) | INSERT `UserInvites` → email sent → older links of the user revoked + `AuditLog` INVITE_SENT (a failed send deletes the new row instead) |
| Set-password link used | App lock on the user → `UserInvites.usedAt` (conditional) + the user's other links revoked + the replaced hash into `PasswordHistory` (not for an invite) + `passwordHash`, `passwordChangedAt`, `invitePending = 0` → `AuditLog` PASSWORD_SET; after commit every Redis session of the user is deleted and a new one opened (`LOGIN`) |
| Nightly retention (00:20) | Hard delete of old `Notification` and `EmailLog` rows (see §4.26); `PulseDay` rows of finished days written, old `PulseSpan` (2,000 a time) and `PulseDay` rows deleted (§4.61); old `LocationPoint` rows (2,000 a time) deleted (§4.64); old `RecordOpen` (5,000 a time) and `UserDevice` rows deleted (§4.62) |
| Pulse beat (CRM-686) | One transaction: app lock `pulse:<userId>` → the day's last `PulseSpan` read → its `endedAt` / `state` UPDATEd and / or the next one INSERTed. Not audited |
| Daily goals saved (CRM-713) | One transaction: the changed `DailyGoal` rows of today UPSERTed. Not audited, as `UserGoal`: the row says who set it |
| Record opened (CRM-712) | No transaction: `RecentView` upserted and `RecordOpen` INSERTed unless it is there. Not audited |
| Sign-in from a browser (CRM-712) | No transaction, after the session exists: `UserDevice` UPDATEd by its hash; none → the person's devices and `LOGIN` entries of 90 days read, `UserDevice` INSERTed, then `Notification` + `EmailLog`, and `SecurityAlert` when the address is new too |
| Security alert raised (SEC-12) | No transaction: INSERT `SecurityAlert` (unique `dedupeKey`; a P2002 = already raised, nothing more) → `AuditLog` SECURITY_ALERT (queued) → `Notification` rows for the Monitoring admins → `EmailLog` rows (queued emails) when the rules say so |
| Security alert acknowledged / resolved (SEC-12) | One transaction: UPDATE `SecurityAlert` … `WHERE id = … AND status IN (…)` (0 rows = changed meanwhile: 409) → `AuditLog` SECURITY_ALERT_ACK / SECURITY_ALERT_RESOLVE |
| List export (SEC-12) | No change to records: `AuditLog` EXPORT on `ListExport` (queued) after the rows are read |
| Hourly storage / backup check (DAT-07 / DAT-08) | No transaction: Redis lock `syshealth:check` → reads `sys.database_files` → upsert `DbSizeSnapshot` (today) → DELETE snapshots older than 400 days → reads `msdb` → per warning: INSERT `SystemHealthWarning` (unique `dedupeKey`; P2002 = already raised) → `AuditLog` CREATE (queued) → `Notification` rows for the Monitoring admins → `EmailLog` rows (queued) when the setting says so |
| Restore drill logged (DAT-08) | One transaction: INSERT `RestoreDrill` → `AuditLog` CREATE |
| Calendar nightly (00:25, P2-3b, as of 2026-11-26) | Reconcile everyone's `CalendarConnection` enrolment, run due health checks, write the admins' `calendar_sync_issue` digest when someone's calendar went to `error` that day (moved from 00:20), the follow-up activity backfill (moved from 00:20), mark `error` links of activities that haven't ended dirty again (`pending`, attempts 0; `cancelled` / `removed_remote` links whose restore was refused are dirtied keeping their state), `integration_secret_expiring` notifications, clear expired `CalendarConnection` leases; since P2-7 webhook channels: create / renew / retry failed, Graph existence check, stop strays (all of them while webhooks are off), delete `stopped` / `failed` rows older than 30 days; since P2-8 (as of 2026-11-26) imported meetings (`origin = 'calendar'`) with no related record that ended before today (business timezone) and are still Planned are set Completed (`completedBy = 'calendar-sync'`, batches of 200, audited system writes, never pushed, nobody notified) |
| Activity saved (P2-3b) | Inside its transaction: the owner's `ActivityExternalLink` inserted or `dirtyAt` set (only with a live connection). After commit: pushed; success writes the link's ids, etag, base and clears `dirtyAt` only if it didn't change meanwhile. A deletion in the calendar cancels the activity (system write) unless it is Completed or a follow-up activity (link `removed_remote`) |
| Calendar enrolment reconcile (P2-2b) | App lock `calendar-connection:user:<username>` → read user, choice, providers → INSERT `pending` / UPDATE to `stopped` → `AuditLog` ENROL / STOP; a new row's first health check runs after commit |
| Public booking (Phase 4) | Company calendar re-read (no transaction) → transaction: app lock `booking:owner:<username>` → `tokenHash` pre-read → CRM activities re-read → day count → INSERT `Activity` (+ attendee, `AuditLog` CREATE by `system`, route `public:booking`) → INSERT `BookingLinkBooking` → INSERT `Notification` `booking_created`; a P2002 aborts and the booking is retried once (D45) |
| Booking link saved | App lock (`booking:links:<owner>` on create, `booking:link:<id>` on change) → INSERT / UPDATE `BookingLink` → `AuditLog`; `cache:booking-link:<slug>` dropped after commit |
| Calendar webhook channel (P2-7) | No transaction: the provider's watch call, then INSERT `CalendarWatchChannel` (`active`, or `failed` when refused); an insert that fails after the provider created the channel stops it there. Renewal UPDATEs `expiresAt` (Graph) or inserts the new row before marking the old `stopped` (Google). A stopped connection row marks its channels `stopped` after the enrolment transaction commits, then stops them at the provider |
| People calendar choice | Upsert / delete `CalendarSyncUser` → `AuditLog` → reconcile the person after commit |
| Email logged (Calendar Phase 4) | No transaction (D45): claim the mailbox lease (UPDATE … WHERE lease free, or INSERT) → per message: INSERT `LoggedEmail` (a `P2002` on `UX_LoggedEmail_messageIdHash` reads the winner) → INSERT `LoggedEmailCopy` / `LoggedEmailLink` (a `P2002` = already there) → cursor, health and lease release in one UPDATE |
| Email logging switch / purge (Admin) | Mode: transaction upsert `LoggedEmailMailbox` (`loggingSince` when it turns on, `cursorJson = NULL` when it turns off) + `AuditLog` CREATE / UPDATE. Settings: the form-config write, then (switch / default off) one `UPDATE … SET cursorJson = NULL`, (snippets off) bounded `UPDATE … SET snippet = NULL` batches. Purge: one upsert taking the lease + `purgedAt` + `cursorJson = NULL`, bounded deletes of the person's copies and of emails left without a copy (outside a transaction), lease release, then `AuditLog` PURGE. A run overtaken by the purge deletes its own copies (same bounded delete) |
| Email retention (00:25 nightly) | Bounded deletes (≤ 20 × 500) of `LoggedEmail` older than the retention months, then of emails without a copy for 24 h (≤ 4 × 500), then, while snippets are off, `snippet = NULL` (≤ 20 × 500); copies and links cascade |

## 7. Migrations and seeding

- Migration history starts with `0_baseline` (the pre-existing `Users` table) and `20261030043331_init`.
- Several migrations are **data migrations** written by hand (e.g. uppercasing organization names, aligning dropdown
  labels with stored values, linking addresses to city ids). Read them before squashing.
- Prisma can't express filtered unique indexes; they live only in migration SQL (live organization names, `20261031000000_organization_name_unique_live`, the three
  `UX_ActivityAttendee_*` indexes of `20261126090000_activities`, `UX_Users_email` of
  `20261127090000_calendar_connections`, and `UX_CalendarConnection_user` / `UX_CalendarConnection_mailbox` of
  `20261128090000_calendar_admin_connect`, which replaced P2-2's `UX_CalendarConnection_user_kind` /
  `UX_CalendarConnection_account`; `UX_Activity_openFollowUp` of `20261127130000_followup_activities`;
  `UX_ActivityExternalLink_event` and `UX_Activity_syncKey` of `20261128100000_activity_calendar_sync`, the latter
  created through `sp_executesql` because its column is added in the same batch); `UX_Activity_seriesOccurrence` of
  `20261215110000_recurring_activities` (also through `sp_executesql`); `UX_LoggedEmail_messageIdHash` of
  `20261216100000_email_logging`, created through `EXEC` after its table. `20261127090000_calendar_connections`
  also lower-cases `Users.email` and stops (THROW 50001, rolled back) when two active non-group users share an
  address: run `npm run calendar:check-emails` before deploying; after a stop, fix the users, run
  `npx prisma migrate resolve --rolled-back 20261127090000_calendar_connections` and deploy again.
- `20270122090000_duplicate_rule_indexes` (DAT-01) adds the eight duplicate-rule indexes of §5, guarded with
  `IF NOT EXISTS` so it can run again.
- `20270104090000_lead_status_in_process` adds the `In Process` system option to `lead_status`, right after `New`
  (an existing "In Process" option of any case is made the system one instead).
- `20270219090000_company_quotation_pdf_template` (CRM-355, fixed in CRM-356) moves each company's quotation PDF
  template from the `sales.quotationSettings` setting onto `Company.quotationPdfTemplateId`; its `ADD` is guarded so
  it can run again. **Rule for data migrations:** `OPENJSON` returns `[key]` / `[value]` (and `JSON_VALUE` of them)
  in `Latin1_General_BIN2`, so comparing them with a table column needs `COLLATE DATABASE_DEFAULT` on both sides or
  SQL Server stops with error 468 (comparisons with string literals are fine). A database where it had failed runs
  `npx prisma migrate resolve --rolled-back 20270219090000_company_quotation_pdf_template`, then deploys again.
- `20270220090000_company_pdf_templates` (CRM-359) moves `Company.quotationPdfTemplateId` into `CompanyPdfTemplate`
  rows (templates that still exist) and drops the column.
- `20270221090000_pdf_template_drafts` (CRM-366) adds `PdfTemplate.draftJson`, `draftSavedBy`, `draftSavedAt`,
  `publishedVersionNo` (1) and the `PdfTemplateVersion` table, and writes every template's current document (deleted
  ones too) as its version 1, by its last editor at its last change. No JSON is parsed.
- `20270420090000_updated_at_milliseconds` (CRM-676) drops the part below a millisecond from the `updatedAt` of
  `ApprovalProcess` and `WorkflowRule` rows that a migration had stamped: the app reads milliseconds, so saving such a
  row answered 409 `STALE_WRITE` every time. The check no longer depends on it (system design §3.5).
- `npm run seed` is idempotent: admin user, Nature of Call master, address master, city master, address→city
  links; demo data (`seed-data/demo/*.json`) only into an empty CRM and only outside production unless
  `SEED_DEMO_DATA=true`. Demo rows are saved through the same services as the forms, so a row that breaks a rule is
  skipped and named in the seed's output. When a rule is added or tightened (GST check digit, phone format, a
  dropdown's values, Referred By naming a Referral), fix the demo rows with it: all of them must be created on an empty
  database (CRM-763: 30 organizations, 3 contacts, 9 leads, 8 opportunities, 1 quotation, 18 tickets).
- `npm run align:backend-names` is a one-off dry-run-by-default script that renames builder-created keys/values to
  match their UI labels on other databases.

## 8. Known issues / future work

- `AuditLog` keeps every row forever (an append-only ledger table, by decision). Growth estimate: ~60 users, a few
  thousand rows a day, a few GB a year after PAGE compression. **SQL Server Express caps database size** (50 GB on
  SQL Server 2025), so production should run SQL Server Standard edition or higher; if retention is ever wanted, a ledger table
  can't be purged in place (drop and recreate with an archive copy).
- Owner/creator columns are usernames without FKs; renaming a username would orphan ownership. Treat usernames as
  immutable until an id-based migration is done.
- `contains` searches on large tables will need full-text indexes eventually.
