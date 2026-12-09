# Fields That Link to a Record Can Open It in a New Tab

Project owner's rule since 2026-12-09 (CRM-380). A field whose value is another record with a page of its own
(organization, contact, opportunity, referral, an activity's Related To…) gets the Form Builder **New tab** switch
("Open linked record in new tab"). With it on, a click on the value opens that record's page in a new tab in the list,
the drawer and the record page; with it off the value behaves as before.

1. **Register the field** in `RECORD_LINK_FIELDS` (`backend-crm/src/modules/form-configs/recordLinkFields.ts`): the
   record's key holding the linked id (`idKey`) and the linked module (`module`, or `moduleKey` when the record says
   which). That is what makes the switch appear for it; the API refuses the switch on unlisted fields.
2. **Show the value through the shared pieces** so the switch works there: list cells pass
   `newTab={useNewTabLinkFields(module).has(fieldKey)}` to their `RecordLink`; drawer field blocks, generated
   form-field columns and record page values (`FormField`) pick it up on their own.
3. A field that stores only a name or a username links to no page: don't list it.
4. Admins can make their own linking fields: a custom field of type **Record Link** (CRM-395) stores `{ id, label }`
   and gets its `recordLink` from its `validationRules.linkModule`, so it needs no entry in the list. It can link to
   every module with a record page (CRM-397). A **new module with a record page** must be added to
   `RECORD_LINK_TARGET_MODULES` and given a search in `lookups/recordTargets.ts` (backend), to `RECORD_LINK_TARGETS`
   (frontend) and to `recordHref` (`auditLogUi.tsx`).

See `docs/system-design.md` §8.40.
