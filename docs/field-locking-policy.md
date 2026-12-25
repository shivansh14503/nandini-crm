# Form builder: field locking policy

Status: **implemented** (2026-11-12). Defaults: `formConfig.defaults.ts` (`req` = 🔒 required, `lock` = 🔒 not required, `soft` = ⭐). Migration: `20261112020000_relax_default_required_fields`. Policy tests: `formConfig.defaults.test.ts`.

## The three tiers

| Tier | Meaning in the form builder | Who enforces "required" |
|---|---|---|
| 🔒 **Locked** | Can be relabelled, moved, resized. Can't be made optional, hidden or deleted. | Hard-coded backend validator (+ DB `NOT NULL` where relevant) |
| ⭐ **Default required** | Required out of the box, but an admin can make it optional or hide it. | Form config `isRequired` (server-side via `customFieldValidator.checkModulePayload`) |
| ○ **Free** | Optional by default; admin can make it required, hide or delete. | Form config `isRequired` |

**Test for 🔒:** if an admin hid this field or made it optional, would anything *other than the form* break? A field is locked if it is any of:

1. **Identity**: the record's display name (lists, drawers, search, lookups, PDFs) or its unique key.
2. **Relation**: links to another module (conversion, lookups, cascading names).
3. **Ownership**: drives access scoping (`buildAccessScopeWhere` uses `assignedTo`).
4. **Logic**: stages, numbering, dates the system reads, PDF data with no fallback.
5. **Conditional**: the backend requires it in some cases (e.g. GST for registered types), so it must never be hidden.

Everything that is only "we want reps to fill this" is ⭐, not 🔒.

**Rule for every built-in field, whatever its tier:** its `fieldKey`, `fieldType` and dropdown list are fixed. Today a built-in select can be switched to multi-select or pointed at another dropdown (`formConfig.service.ts` `updateField`), which would break single-value columns such as lead Status or drop its system options (New / Converted). That should be blocked for all `isSystem` fields.

## Per-module classification

Legend for **Current**: 🔒R = locked + required, 🔒 = locked not required, — = free.
Fields not listed are ○ Free today and stay ○ Free.

### Leads

| Field | Current | Final | Why |
|---|---|---|---|
| Name | 🔒R | 🔒 | Identity |
| Mobile | 🔒R | ⭐ | Lead duplicate check is informational only (never blocks a save) |
| GST Number | 🔒 | 🔒 | Conditional (registration type) |
| Lead Source | 🔒R | ⭐ | Reporting preference |
| Referred By | 🔒 | 🔒 | Conditional: shown, and required, only when Lead Source is CA or Reference (system options). Relation: an active Referral, picked in the Referral Search popup |
| Partner Company | 🔒 | 🔒 | Conditional: shown, and required, only when Lead Source is Partner (organization picker worded as a Partner Company Search, its Customer Type filter locked to Partner and Nature of Partner in place of Nature of Business; filters in the order Partner Company Name, Nature of Partner, Type of Entity, Customer Type, Assigned to) |
| Lead Type | 🔒R | ⭐ | Classification preference (Inbound / Outbound / …; not the Rating) |
| Status | — | ○ (list fixed) | Defaults to `New` when omitted; Convert sets `Converted` |
| Next Followup Date | 🔒R | 🔒R | Locked again (2026-11-21): every open lead is rated from its next follow-up, date and time ([lead-rating-rules.md](lead-rating-rules.md)); a closing status clears it |
| Assigned to | 🔒R | 🔒 | Ownership / access scope |
| Product Category | 🔒R | ⭐ | Classification preference |
| Add Description | 🔒R | ⭐ | Note-taking preference |

### Contacts

| Field | Current | Final | Why |
|---|---|---|---|
| Name | 🔒R | 🔒 | Identity |
| Mobile | 🔒R | 🔒 | Unique key: the backend rejects a second contact with the same mobile |
| Company Name | ○ | ○ | Free text (replaced the Organization Name picker, 2026-11-27) |
| Assigned to | 🔒R | 🔒 | Ownership |

### Organizations

| Field | Current | Final | Why |
|---|---|---|---|
| Organization Name | 🔒R | 🔒 | Identity |
| Mailing Name | 🔒 | ○ | Backend falls back to Organization Name when empty |
| Nature of Business | 🔒R | ⭐ | Classification |
| Type of Entity | 🔒R | ⭐ | Classification |
| Customer Type | 🔒R | ⭐ | Classification |
| Account Status | 🔒 | ○ (list fixed) | Defaults to `Active` when omitted; bulk Active/Inactive action is separate |
| Assigned to (Account Executive) | 🔒R | 🔒 | Ownership |
| Registration Type | 🔒R | 🔒 | Drives GST requirement |
| GST Number | 🔒 | 🔒 | Conditional |
| Nature of Partner | 🔒 | 🔒 | Conditional: shown, and required, only when Customer Type is Partner (list `partner_nature`) |
| Billing Street / City / State / PIN / Country | 🔒R | ⭐ | Address completeness; quotations keep their own required billing address |

### Opportunities

| Field | Current | Final | Why |
|---|---|---|---|
| Organization name | 🔒R | 🔒 | Relation |
| Contact | 🔒R | 🔒 | Relation (its Contact Search picker lists contacts still in their job only: the Left Job filter is locked to No, and typing doesn't suggest contacts who left) |
| Lead Given By | 🔒R | ⭐ | Attribution; conversion and import fill it automatically |
| Type | 🔒R | ⭐ | Classification |
| Lead Source | 🔒R | ⭐ | Reporting |
| Referred By | 🔒 | 🔒 | Conditional: shown, and required, only when Lead Source is CA or Reference (system options). Relation: an active Referral, picked in the Referral Search popup |
| Partner Company | 🔒 | 🔒 | Conditional: shown, and required, only when Lead Source is Partner (organization picker worded as a Partner Company Search, its Customer Type filter locked to Partner and Nature of Partner in place of Nature of Business; filters in the order Partner Company Name, Nature of Partner, Type of Entity, Customer Type, Assigned to) |
| Sales Stage | 🔒R | 🔒 | Logic: pipeline stage, filters, conversion sets it |
| Next Followup Date | 🔒R | ⭐ | Same as leads |
| Assigned to | 🔒R | 🔒 | Ownership |
| Product Category | 🔒R | ⭐ | Classification |
| Add Description | 🔒R | ⭐ | Notes |
| Commission | 🔒R | ⭐ | Business preference. Fixed Yes / No options; new records (form, Convert Lead, imports, API) start on the admin's default option, or empty when none is set (CRM-495) |
| Commission Amount | 🔒 | 🔒 | Conditional: shown and required (above 0) only when Commission is Yes |
| Commission Type | 🔒 | 🔒 | Conditional: shown and required when Commission is Yes. Fixed Self / Other, not editable: set from the amount (Self up to 1,000, Other above) |
| Account Name, Account No, Bank Name, IFSC Code, PAN Number | 🔒 | 🔒 | Conditional: the commission payee's bank details, shown when Commission Type is Other (an amount above 1,000) and then all required; IFSC / PAN format checked |

### Quotations

| Field | Current | Final | Why |
|---|---|---|---|
| Company | 🔒R | 🔒 | Logic: PDF letterhead / company details |
| Quotation Date | 🔒R | 🔒 | Logic: PDF, validity |
| Validation Period | 🔒R | ⭐ | Printed on PDF only; Valid Until is entered on its own |
| Valid Until | 🔒R | 🔒 | Logic: expiry, PDF |
| Quote Stage | 🔒R | 🔒 | Logic: stage on list / PDF |
| Prepared For | 🔒R | 🔒 | PDF addressee |
| Assigned to | 🔒R | 🔒 | Ownership |
| Terms & Condition | 🔒R | ⭐ | Printed on PDF; blank when empty |
| Payment Terms | 🔒R | ⭐ | Printed on PDF; blank when empty |
| Contact | 🔒R | 🔒 | Relation (typing doesn't suggest contacts who left their job, as in every contact picker) |
| Billing Street / City / State / PIN / Country | 🔒R | 🔒 | PDF "bill to"; tax state |

### Products

| Field | Current | Final | Why |
|---|---|---|---|
| Product Name | 🔒R | 🔒 | Identity (line items, PDFs) |

### Tickets

| Field | Current | Final | Why |
|---|---|---|---|
| Ticket Subject | 🔒 | 🔒 | Identity (optional, but always visible) |
| Problem Reported | 🔒R | 🔒 | Identity fallback: the list shows Subject, or Problem Reported when there's no subject |
| Organization Name | 🔒R | 🔒 | Relation |
| Contact Person Name | 🔒R | 🔒 | Relation (its Contact Search picker lists contacts still in their job only: the Left Job filter is locked to No, and typing doesn't suggest contacts who left) |
| Nature Of Call | 🔒R | ⭐ | Classification (lookup list) |
| Ticket Priority | 🔒R | ⭐ | Only used for sorting; no SLA logic depends on it |
| Ticket Status | — | ○ (list fixed) | Defaults to `New` when omitted |
| Support Mode | 🔒R | ⭐ | Classification |
| Due Date | 🔒R | 🔒 | Logic: overdue / SLA |
| Assigned to | 🔒R | 🔒 | Ownership |

### Contracts

New module (2026-11-25), shipped with these tiers (no "Current" column). Fields not listed are ○ Free: Opportunity,
Tally Serial No, Contract Start / End Date, Renewal Reminder Date, Description.

| Field | Tier | Why |
|---|---|---|
| Contract Title | 🔒 required | Identity: the list and drawer title |
| Status | 🔒 required | Logic: status cards and Expiring in 30 Days; defaults to `Not Started` when omitted |
| Contract Manager (Assigned to) | 🔒 required | Ownership / access scope |
| Organization Name | 🔒 required | Relation |
| Contact Person | 🔒 required | Relation (its Contact Search picker lists contacts still in their job only: the Left Job filter is locked to No, and typing doesn't suggest contacts who left) |
| Contract Value | ⭐ | Business preference; the status cards total it (blank adds nothing) |
| Contract Period | ⭐ | Business preference; a length such as `1 Year` also fills End Date in the form |
| Contract Type | ⭐ | Classification |
| Invoice No / Invoice Date / Bill Amount | ⭐ | Billing completeness |

### Activities

New module (2026-11-25, Calendar Phase 1), shipped with these tiers (no "Current" column; one tab, Overview).
Fields not listed are ○ Free: Organization Name, Contact, End, All Day, Reminder, Location, Attendees, Customer
Response, Remarks. Contact's picker, like every contact picker (Opportunity, Ticket, Contract, Convert Lead's Select
Existing Contact), lists contacts still in their job only: its Contact Search popup's Left Job filter is locked to No,
and typing doesn't suggest contacts who left. Quotation's Contact, which has no popup, filters its suggestions the same
way.

| Field | Tier | Why |
|---|---|---|
| Followup Type | 🔒 required | Logic: Task / Note change which fields apply, the default length and the calendar icon. Same field, key and list (`shared_followup_type`) as on leads and opportunities |
| Subject | 🔒 required | Identity: the list, drawer and calendar title |
| Status | 🔒 required | Logic: Planned activities get reminders and can be overdue; defaults to `Planned` when omitted |
| Assigned to | 🔒 required | Ownership / access scope (with attendees) |
| Related To | 🔒 | Relation: the record's Activities tab and the organization / contact defaults depend on it |
| Start | 🔒 | Logic: required by the API for every type but Note, so it must never be hidden |

Fields that don't apply to a Followup Type are never required for it, whatever their tier or `isRequired`: a Note has
no Start, End, All Day, Reminder, Location, Attendees, Customer Response or Status (saved as Completed); a Task has no
End, Location, Attendees or Customer Response (`ACTIVITY_NOT_APPLICABLE` in `activity.schedule.ts`). The API passes
them to `checkModulePayload` as `notApplicableKeys` (skipped like hidden fields, on create too; unlike
`notRequired`, which opportunities use for a follow-up the save clears and which still checks a sent value); the form
leaves them out through `relaxedFields`. Only the system types hide fields; an admin-added Followup Type shows them all.

A new lead or opportunity never requires Customer Response, whatever its `isRequired`: it reports on a follow-up, and
a new record has none yet, so the create forms don't show it (`NOT_REQUIRED_ON_CREATE` in `formConfig.defaults.ts`,
mirrored in `frontend-crm/src/utils/formConfig.ts`). Create, the API and CSV imports pass it as `notRequired`; the
create forms leave it out through `relaxedFields`. Required still applies when a follow-up is recorded on an edit
(CRM-270).

An edit of a lead or an opportunity records a follow-up only with a Customer Response (CRM-605 leads, CRM-608
opportunities): the edit form opens it empty, and left empty the edit changes details only, so Form Builder's Required
on Customer Response, Remarks and Next Followup Date applies only to an edit that records a follow-up (or closes the
record). Remarks typed need a response. On opportunities a changed Sales Stage (to an open stage) needs a response too;
Closed Won / Closed Lost need none (at Closed Lost one of the responses ticked for it in Response Rules may be picked, as what the deal was lost on; else its last one stays). Remarks is required only as Form Builder says (CRM-608): the lead, opportunity and
Convert Lead forms no longer force its asterisk in code.

### Referrals

| Field | Current | Final | Why |
|---|---|---|---|
| Name | 🔒R | 🔒 | Identity (Referred By shows it) |
| Mobile | 🔒R | 🔒 | Unique key: the backend rejects a second referral with the same mobile |
| Organization Name | 🔒R | 🔒 | Relation |
| Status | 🔒R | ⭐ (list fixed) | Defaults to `Active`; only Active referrals can be picked as Referred By |
| Assigned to | 🔒R | 🔒 | Ownership (who may change the referral) |

## Summary

- Locked today: **~69** fields (every required field is locked: `isCoreLocked = req || lock`).
- Final: **36 🔒 Locked**, **31 ⭐ Default required**, and Mailing Name / Account Status move to ○ Free.
- Contracts (2026-11-25) added 5 🔒 and 6 ⭐ fields.
- Referrals (2026-11-25) added 9 fields: 5 locked today (required: Name, Mobile, Organization Name, Status, Assigned
  to) and 1 ⭐ (Email Address); final 4 🔒, 2 ⭐ (Status, Email Address), and 3 ○ Free (Office Phone, Designation,
  Department). On 2026-11-27 Organization Name became Company Name, a free (○) text field: 4 locked today.
- Activities (2026-11-25) added 15 fields: 6 🔒 (4 required, 2 not) and 9 ○ Free.

## Implementation steps

1. **Defaults** (`formConfig.defaults.ts`): split `req` into `lock` (🔒, hard) and `req` (⭐, default `isRequired` only). The seed already re-syncs `isCoreLocked` on existing rows (`formConfig.seed.ts`). When a release locks a field that was free, the seed also resets its `isRequired` to the default and clears `convertIsRequired` (an admin can't turn a locked field's Required off, so an earlier choice would stick; lock-only fields such as Referred By are required by their own rule only). A core-locked Convert Lead input is put back on Convert Lead (`isVisibleInConvert`).
2. **Validators**: make every ⭐ field optional in its module validator (`lead.validator.ts`, `organization.validator.ts`, …) and let `checkModulePayload` enforce `isRequired` from the form config. This includes the lead-conversion schema (`lead.validator.ts` ~L120–156), which re-requires organization and opportunity fields.
3. **Database**: these ⭐ fields are `NOT NULL` columns today and need a migration to become nullable:
   - Lead: `mobile`, `leadSource`, `productCategoryJson`, `remarks`, `leadType`, `nextFollowupDate`
   - Opportunity: `leadGivenBy`, `type`, `leadSource`, `nextFollowupDate`, `remarks`, `commission`, `productCategoryJson`
   - Quotation: `validationPeriod`, `termsAndCondition`, `paymentTerms`
   - Ticket: `natureOfCall`, `ticketPriority`, `supportMode`
   - Organization billing columns are already nullable.
4. **Readers of those columns**: list columns, sorting, PDFs, kanban cards, imports and conversion must tolerate empty values. Check that the quotation PDF templates handle empty Terms / Payment Terms / Validation Period cleanly.
5. **Builder guard**: block `fieldType` / dropdown changes on all built-in fields.
6. **Frontend**: the hand-built form schemas (zod) for each module, and the import column configs (`importConfigs.ts` marks some of these `required: true`), must stop hard-requiring ⭐ fields.
