import { SUPER_ADMIN_ROLE } from '../roles/roleDefaults.js';
import { WORKFLOW_USER } from '../audit/auditUsers.js';
import { MASS_MODULE_KEYS } from '../mass-actions/massAction.modules.js';
import type { AuthUser } from '../../types/user.types.js';

/**
 * Workflow rules (admin plan AUT-01, Jira CRM-341): the modules, triggers, actions and limits. Free of database
 * imports, so the pure core and its tests can read it.
 */

/**
 * Modules a workflow can watch: the Mass Update modules, development projects (CRM-638) and sub-opportunities
 * (CRM-640); their services make every write, with the record's rules.
 */
export const WORKFLOW_MODULES = [...MASS_MODULE_KEYS, 'development-projects', 'sub-opportunities'] as const;
export type WorkflowModule = (typeof WORKFLOW_MODULES)[number];

/**
 * What can set a rule off (CRM-630 added owner changes, lead converted, deleted, restored and the schedule). Record
 * events come from the outbox (F-03); `date` and `schedule` rules from the 15-minute sweep.
 */
export const WORKFLOW_TRIGGERS = ['created', 'updated', 'saved', 'fieldChanged', 'ownerChanged', 'converted', 'deleted', 'restored', 'date', 'schedule'] as const;
export type WorkflowTriggerType = (typeof WORKFLOW_TRIGGERS)[number];

/** Triggers the sweep runs (the rest come from record events). */
export const TIMED_TRIGGERS = ['date', 'schedule'] as const satisfies readonly WorkflowTriggerType[];

/** Modules whose records are converted (Convert Lead). */
export const CONVERT_MODULES = ['leads'] as const;

/** Modules whose records are never deleted (sub-opportunities, CRM-618): no "deleted" or "restored" rules. */
export const UNDELETABLE_MODULES = ['sub-opportunities'] as const satisfies readonly WorkflowModule[];

/** What a rule on a deleted record may do: the record is in the recycle bin, so nothing writes to it or emails from it. */
export const DELETED_RECORD_ACTIONS = ['notify', 'webhook'] as const;

/** How often a scheduled rule runs: the scheduled reports' choices (RPT-04), with their timing rules. */
export { LAST_DAY_OF_MONTH, MAX_MONTH_DAY, SCHEDULE_FREQUENCIES, type ScheduleFrequency, type ScheduleTiming } from '../report-schedules/schedule.core.js';

export const WORKFLOW_ACTIONS = ['setField', 'updateRelated', 'assign', 'createActivity', 'addNote', 'createRecord', 'sendEmail', 'notify', 'webhook', 'wait'] as const;
export type WorkflowActionType = (typeof WORKFLOW_ACTIONS)[number];

/** Where "Set a field" takes its value (CRM-632): a fixed value, another field of the record, or today plus N days. */
export const SET_FIELD_SOURCES = ['value', 'field', 'today'] as const;
export type SetFieldSource = (typeof SET_FIELD_SOURCES)[number];
/** "Change the owner" to one person, to the next of several in turn, or to the related organization's / contact's owner. */
export const ASSIGN_MODES = ['user', 'roundRobin', 'relatedOwner'] as const;
export type AssignMode = (typeof ASSIGN_MODES)[number];
export const WEBHOOK_METHODS = ['POST', 'PUT', 'PATCH'] as const;
export type WebhookMethod = (typeof WEBHOOK_METHODS)[number];
/** Typed addresses (To and CC each) a workflow email may carry. */
export const MAX_EMAIL_ADDRESSES = 20;
/** People a round robin takes turns between. */
export const MAX_ROUND_ROBIN_USERS = 50;
export const MAX_WEBHOOK_HEADERS = 10;
/** A signed webhook whose key the server no longer has (or has none: INTEGRATIONS_ENCRYPTION_KEY unset). */
export const SIGNING_KEY_MISSING = "Signed calls need the server's encryption key (INTEGRATIONS_ENCRYPTION_KEY), and this secret's key is not set. Turn on a new secret in the rule.";
/** "Today plus N days" reaches this far either way. */
export const MAX_TODAY_OFFSET_DAYS = 3650;
/**
 * Modules "Create a record" can add a record to (CRM-635): saved through their service from field values the way an
 * import row is. Opportunities and contracts since CRM-645: an opportunity takes its line items from the products the
 * action names and / or the record it is copied from; quotations (an opportunity's, with currency and terms) are not
 * created by rules. Activities have their own actions (Create an activity, Add a note).
 */
export const CREATE_RECORD_MODULES = ['leads', 'contacts', 'organizations', 'opportunities', 'contracts', 'tickets', 'referrals'] as const;
export type CreateRecordModule = (typeof CREATE_RECORD_MODULES)[number];
/** A Wait action (CRM-636) pauses the rest of its branch this many hours or days (up to a year). */
export const WAIT_UNITS = ['hours', 'days'] as const;
export type WaitUnit = (typeof WAIT_UNITS)[number];
export const MAX_WAIT_HOURS = 24 * 365;
export const MAX_WAIT_DAYS = 365;
/** Paused runs one rule may hold; past it a run that reaches a Wait fails there. */
export const MAX_PENDING_WAITS = 10_000;
/** Paused (and queued) runs one pass takes up (every 10 seconds, with the record events drain). */
export const WAIT_RESUME_BATCH = 50;
/** A pass starts no new run after this long, so the record events behind it never wait long. */
export const RESUME_MAX_MS = 5_000;
/** The branches of a rule: its actions when the conditions hold, and "Otherwise" (CRM-636). */
export const RUN_BRANCHES = ['then', 'else'] as const;
export type RunBranch = (typeof RUN_BRANCHES)[number];
/** `WorkflowWait.branch` of a queued manual run (CRM-637): the whole rule, run on the record when its turn comes. */
export const QUEUED_RUN = 'run';
/** Records one "Run workflow" (a list's selection, or "Run on existing records") queues at most. */
export const MAX_MANUAL_RECORDS = 10_000;
/** The log's trigger label of a run someone started (Run workflow, CRM-637). */
export const MANUAL_TRIGGER = 'manual';
/** Days back a date or scheduled rule catches up after the workers were down (#6), never before its last save. */
export const CATCH_UP_DAYS = 3;
/** Field values one "Create a record" sets. */
export const MAX_CREATE_FIELDS = 30;
/** Modules whose new record takes line items: the products "Create a record" names (CRM-645). */
export const CREATE_WITH_PRODUCTS = ['opportunities'] as const satisfies readonly CreateRecordModule[];
/** Products one "Create a record" adds as line items. */
export const MAX_CREATE_PRODUCTS = 20;
/**
 * The records a new record can be copied from ("Copy from this record", CRM-645), per new record's module: a contract
 * from an opportunity (its customer, the opportunity, its invoice, a contract per Contract Title of its products), an
 * opportunity from an opportunity (its customer and line items) or from a contract (a renewal: the customer and the
 * contract's product with its Tally serial).
 */
export const CREATE_COPY_SOURCES: Readonly<Partial<Record<CreateRecordModule, readonly WorkflowModule[]>>> = {
    contracts: ['opportunities'],
    opportunities: ['opportunities', 'contracts'],
};

export const DATE_DIRECTIONS = ['before', 'after'] as const;
export type DateDirection = (typeof DATE_DIRECTIONS)[number];

/** Rules per module, actions per rule, fields a "field changed" trigger watches. */
export const MAX_RULES_PER_MODULE = 100;
export const MAX_ACTIONS = 10;
export const MAX_WATCHED_FIELDS = 20;
/** A date rule fires up to this many days before / after its date. */
export const MAX_DATE_OFFSET_DAYS = 365;
/** A workflow's change may set off other rules, at most this many steps deep (the first rule is step 1). */
export const MAX_CHAIN_DEPTH = 3;
export const DEFAULT_DAILY_CAP = 500;
export const MAX_DAILY_CAP = 10_000;
/** Records one date or scheduled rule handles per sweep (the rest wait for the next sweep the same day). */
export const DATE_SWEEP_BATCH = 500;
/** Records a scheduled rule looks at in one day: the first this many that meet its conditions. */
export const SCHEDULE_MAX_RECORDS = 10_000;
/** People a "Notify people" action names directly, and roles. */
export const MAX_NOTIFY_USERS = 50;
export const MAX_NOTIFY_ROLES = 20;
/** An activity a workflow creates is due up to this many days after the run. */
export const MAX_DUE_DAYS = 365;
export const WEBHOOK_TIMEOUT_MS = 10_000;
export const WEBHOOK_URL_MAX = 2000;

/** Every change a workflow makes is this user's (audit `changedBy`); it reads records with full access. */
export const WORKFLOW_ACTOR: AuthUser = { id: 0, username: WORKFLOW_USER, role: SUPER_ADMIN_ROLE };

/** The run log engine name (RuleRun.engine). */
export const WORKFLOW_ENGINE = 'workflow';

/**
 * `skipped`: the rule didn't run on the record (its conditions didn't hold, or it runs once and already ran), logged
 * for a rule with "Log runs that don't match" and for every run someone started (CRM-637).
 */
export const RUN_OUTCOMES = ['done', 'partial', 'failed', 'capped', 'stopped', 'skipped'] as const;
export type RunOutcome = (typeof RUN_OUTCOMES)[number];
