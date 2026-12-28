import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { DOCUMENT_DEST, expectedFrontendFiles } from '../../scripts/syncPdfDocument.js';
import { DRAWER_LAYOUT_DEST, expectedDrawerLayoutFiles } from '../../scripts/syncDrawerLayout.js';
import { DISPLAY_FORMATS_DEST, expectedDisplayFormatsFiles } from '../../scripts/syncDisplayFormats.js';
import { CONDITIONS_DEST, expectedConditionsFiles } from '../../scripts/syncConditions.js';
import { expectedMergeFieldsFiles, MERGE_FIELDS_DEST } from '../../scripts/syncMergeFields.js';
import { AUTH_RULES_DEST, expectedAuthRulesFiles } from '../../scripts/syncAuthRules.js';
import { DUPLICATES_DEST, expectedDuplicatesFiles } from '../../scripts/syncDuplicates.js';
import { FILE_NAMES_DEST, expectedFileNamesFiles } from '../../scripts/syncFileNames.js';
import { NUMBERING_DEST, expectedNumberingFiles } from '../../scripts/syncNumbering.js';
import { FIELD_CHECKS_DEST, expectedFieldChecksFiles } from '../../scripts/syncFieldChecks.js';
import { FIELD_MAX_LENGTH } from '../config/fieldLimits.js';
import {
    ACTIVITY_ONLY_FOLLOWUP_TYPES,
    CRM_MODULES,
    CUSTOM_FIELD_TYPES,
    DEFAULT_CATEGORIES,
    DEFAULT_FIELDS,
    FIELD_TYPES,
    FOLLOWUP_TYPE_CATEGORY_KEY,
    MODULE_TABS,
    sectionKeyFromLabel,
} from '../modules/form-configs/formConfig.defaults.js';
import {
    ACTIVITY_MAX_DURATION_DAYS,
    ACTIVITY_NOT_APPLICABLE,
    ACTIVITY_RELATED_MODULE_LABELS,
    ACTIVITY_RELATED_MODULES,
    ACTIVITY_REMINDERS,
    ACTIVITY_STATUSES,
    END_BEFORE_START_MESSAGE,
    NOTE_TYPE,
    START_REQUIRED_MESSAGE,
    TASK_TYPE,
    TOO_LONG_MESSAGE,
    normalizeSchedule,
} from '../modules/activities/activity.schedule.js';
import { MAX_ATTENDEES, NOTE_REMARKS_MESSAGE, PAST_START_MESSAGE, RELATED_RECORD_MESSAGE, activityPastIssues } from '../modules/activities/activity.validator.js';
import * as zonedTime from '../utils/zonedTime.js';
import { FOLLOW_UP_ACTIVITY_LOCKED, FOLLOW_UP_ORIGIN } from '../modules/activities/activity.access.js';
import {
    CONFERENCE_STATES,
    VIDEO_MEETING_LOCKED,
    VIDEO_MEETING_LOCKED_MESSAGE,
    VIDEO_MEETING_META_KEY,
    VIDEO_PROVIDER_LABELS,
    VIDEO_PROVIDER_NOT_CONNECTED,
    VIDEO_PROVIDERS,
} from '../modules/calendar-sync/conference.rules.js';
import {
    BUSY_KINDS,
    BUSY_MAX_RANGE_DAYS,
    BUSY_MAX_USERS,
    BUSY_PERSON_STATUSES,
    BUSY_SUGGEST_DAYS,
    BUSY_SUGGEST_MAX_MINUTES,
    BUSY_SUGGEST_MIN_MINUTES,
    BUSY_WORKING_HOURS,
} from '../modules/calendar-sync/busy.constants.js';
import { ACTIVITY_ONLY_TYPE_MESSAGE, activityOnlyTypeIssues, isActivityOnlyFollowupType } from '../modules/shared/followupTypes.js';
import { INTEGRATION_PROVIDERS, SECRET_EXPIRY_WARNING_DAYS } from '../modules/integrations/integration.constants.js';
import { PEOPLE_ISSUE_FILTERS, PERSON_CALENDAR_NOTE_MAX } from '../modules/integrations/integration.validator.js';
import { SERVICE_ACCOUNT_KEY_MAX_BYTES } from '../modules/calendar-sync/providers/googleServiceAccount.js';
import { BACKFILL_DAY_CHOICES, EVENT_VISIBILITIES, MAX_COMPANY_DOMAINS } from '../modules/integrations/calendarSyncSettings.js';
import { USER_EMAIL_ISSUES, USER_EMAIL_MAX_LENGTH } from '../modules/users/userEmail.service.js';
import {
    ADMIN_INTEGRATIONS_PAGE,
    CALENDAR_CONNECTIONS_PAGE,
    CALENDAR_PROVIDERS,
    CONNECTION_STATUSES,
    ENROLMENT_SOURCES,
    NOT_SYNCED_REASONS,
    OWN_CALENDAR_STATUSES,
} from '../modules/calendar-sync/connection.constants.js';
import { LINK_INVITES, LINK_STATES, PULL_REQUEST_STATUSES } from '../modules/calendar-sync/sync.constants.js';
import { CALENDAR_NOT_SYNCED, CALENDAR_SYNC_NOT_RETRYABLE } from '../modules/calendar-sync/sync.actions.js';
import { WORKER_STATUSES } from '../modules/calendar-sync/workerHeartbeat.js';
import { PERSON_WEBHOOK_STATUSES } from '../modules/calendar-sync/connection.queries.js';
import { PROVIDER_WEBHOOK_STATUSES } from '../modules/integrations/integration.service.js';
import { WEBHOOKS_OFF_REASONS } from '../config/env.js';
import { NOTIFICATION_KINDS } from '../modules/notifications/notification.producer.js';
import { JOB_STATES } from '../modules/jobs/jobs.rules.js';
import { JOBS_PAGE } from '../modules/jobs/jobsLinks.js';
import { AUDIT_LOG_ENTITY_MODULE, AUDIT_LOG_PAGE } from '../modules/security-alerts/alertLinks.js';
import { ALERT_RULE_LIMITS, ALERT_RULES_SETTING } from '../modules/security-alerts/alertRules.setting.js';
import { SECURITY_ALERT_RULE_LABELS, SECURITY_ALERT_RULES, SECURITY_ALERT_STATUSES } from '../modules/security-alerts/rules.js';
import {
    DRILL_OVERDUE_DAYS,
    RESTORE_DRILL_LIMITS,
    RESTORE_DRILL_RESULTS,
    RESTORE_DRILL_STEPS,
    STORAGE_CRITICAL_PERCENT,
    STORAGE_LIMIT_SOURCES,
    STORAGE_WARNING_PERCENT,
} from '../modules/system-health/systemHealth.rules.js';
import { HEALTH_WARNING_LIMITS, HEALTH_WARNINGS_SETTING } from '../modules/system-health/systemHealth.setting.js';
import { PURGE_AFTER_DAYS, RECYCLE_BIN_SETTING } from '../modules/recycle-bin/recycleBin.setting.js';
import { BUSINESS_HOURS_SETTING, MAX_WINDOWS_PER_DAY, WEEKDAYS, defaultBusinessHours } from '../modules/business-hours/businessHours.setting.js';
import * as pulseSetting from '../modules/pulse/pulse.setting.js';
import { PULSE_VIEWS } from '../modules/roles/pulseRights.js';
import { CURRENCIES_SETTING, RATE_SOURCES, REFRESH_HOURS, defaultCurrencySettings } from '../modules/currencies/currencies.setting.js';
import { BASE_CURRENCY, CURRENCY_CATALOG, EXCHANGE_RATE_DECIMALS, MAX_EXCHANGE_RATE, roundRate, SMALL_RATE_DECIMALS } from '../modules/currencies/currency.catalog.js';
import { RATE_SOURCE_LABELS } from '../modules/currencies/rateSources.js';
import * as WF from '../modules/workflows/workflow.constants.js';
import * as AP from '../modules/approvals/approval.constants.js';
import { APPROVALS_SETTING } from '../modules/approvals/approval.setting.js';
import * as DP from '../modules/discount-policy/discountPolicy.core.js';
import { DISCOUNT_POLICY_SETTING } from '../modules/discount-policy/discountPolicy.setting.js';
import * as RS from '../modules/report-schedules/schedule.core.js';
import { BUILT_IN_WIDGET_KEYS } from '../modules/dashboards/dashboard.builtins.js';
import { AUTO_ASSIGNMENT_SETTING, AUTO_ASSIGN_MODULES, defaultAutoAssignment } from '../modules/auto-assignment/autoAssign.setting.js';
import { ASSIGN_METHODS, ASSIGN_METHOD_LABELS } from '../modules/auto-assignment/autoAssign.core.js';
import { CONNECTOR_CATEGORIES, CONNECTOR_CATEGORY_LABELS, HUB_CONNECTORS } from '../modules/integrations/connector.catalog.js';
import {
    INDIAMART_QUERY_TYPES,
    INDIAMART_QUERY_TYPE_LABELS,
    PRODUCT_MAP_MAX,
    PULL_MINUTES_MAX,
    PULL_MINUTES_MIN,
    defaultIndiamartSettings,
} from '../modules/integrations/indiamart.settings.js';
import { SYSTEM_HEALTH_ENTITY_MODULE, SYSTEM_HEALTH_PAGE, SYSTEM_HEALTH_TABS } from '../modules/system-health/systemHealthLinks.js';
import * as bookingConstants from '../modules/booking-links/bookingLink.constants.js';
import { EMAIL_TEMPLATE_KEYS } from '../modules/email/email.templates.js';
import * as webFormFields from '../modules/web-forms/webForm.fields.js';
import { WEB_FORM_ERROR_CODES } from '../modules/web-forms/webForm.public.js';
import { SUBMISSION_KEEP_DAYS } from '../modules/web-forms/webForm.service.js';
import { SUBMISSION_OUTCOMES } from '../modules/web-forms/webForm.validator.js';
import * as emailLogConstants from '../modules/email-log/emailLog.constants.js';
import { EMAIL_LOGGING_SETTING_KEY } from '../modules/email-log/emailLog.settings.js';
import {
    firstFreeUsername,
    normalizeUsername,
    RESERVED_USERNAMES,
    suggestUsername,
    USERNAME_MAX_LENGTH,
    USERNAME_MIN_LENGTH,
    USERNAME_PATTERN,
    usernameIssue,
} from '../modules/user-admin/username.js';
import { isSuperAdminRole, normalizeRole, ROLE_ACCESS_LEVELS, ROLE_NAME_MAX_LENGTH } from '../modules/user-admin/roles.js';
import { GLOBAL_ACCESS_ROLES, LEGACY_ADMIN_ROLES, SUPER_ADMIN_ROLE } from '../modules/roles/roleDefaults.js';
import * as rolePermissions from '../modules/roles/permissions.js';
import { ADMIN_USER_STATUSES, DEPARTMENT_MAX_LENGTH, JOB_TITLE_MAX_LENGTH } from '../modules/user-admin/userAdmin.validator.js';
import { DEFAULT_REMINDER_NONE, NOTIFICATION_CHANNELS, OUT_OF_OFFICE_MAX_DAYS, OUT_OF_OFFICE_MESSAGE_MAX } from '../modules/preferences/preferences.constants.js';
import { isOutOfOfficeOn, outOfOfficeIssues, type OutOfOfficeRange } from '../modules/preferences/preferences.rules.js';

/**
 * Contract between backend-crm and frontend-crm: constants each side keeps its own copy of must agree, or the UI
 * accepts input the API rejects (field limits), renders fields the API doesn't know (field types / modules), or
 * places custom fields in sections the API keys differently (section keys).
 *
 * The frontend modules are loaded at runtime (both are dependency-free) so the backend's `tsc` never compiles
 * frontend files. Skipped, with the reason, only when frontend-crm isn't checked out next to backend-crm.
 */

const FRONTEND_SRC = path.resolve(import.meta.dirname, '../../../frontend-crm/src');
const skip = existsSync(FRONTEND_SRC) ? false : `frontend-crm/src not found at ${FRONTEND_SRC}`;

interface FrontendFieldLimits {
    FIELD_MAX_LENGTH: Record<string, number>;
}

interface FrontendFormConfigTypes {
    CRM_MODULE_KEYS: readonly string[];
    CUSTOM_FIELD_TYPES: readonly string[];
    /** Keyed by every `FieldType` (custom types plus lookup / datetime). */
    FIELD_TYPE_LABELS: Record<string, string>;
    sectionKeyFromLabel(label: string): string;
}

interface FrontendActivityTypes {
    ACTIVITY_ONLY_FOLLOWUP_TYPES: readonly string[];
    ACTIVITY_TYPES: readonly string[];
    TASK_TYPE: string;
    NOTE_TYPE: string;
    ACTIVITY_STATUSES: readonly string[];
    ACTIVITY_REMINDERS: readonly string[];
    ACTIVITY_RELATED_MODULES: readonly string[];
    ACTIVITY_MAX_DURATION_DAYS: number;
}

interface FrontendBusyContract {
    BUSY_KINDS: readonly string[];
    BUSY_PERSON_STATUSES: readonly string[];
    BUSY_MAX_USERS: number;
    BUSY_MAX_RANGE_DAYS: number;
    BUSY_SUGGEST_MIN_MINUTES: number;
    BUSY_SUGGEST_MAX_MINUTES: number;
    BUSY_WORKING_HOURS: string;
    BUSY_SUGGEST_DAYS: number;
}

interface FrontendActivityContract {
    CALENDAR_LINK_STATES: readonly string[];
    CALENDAR_LINK_INVITES: readonly string[];
    FOLLOW_UP_ORIGIN: string;
    FOLLOW_UP_ACTIVITY_LOCKED: string;
    CALENDAR_NOT_SYNCED: string;
    CALENDAR_SYNC_NOT_RETRYABLE: string;
    ACTIVITY_MAX_ATTENDEES: number;
    ACTIVITY_NOT_APPLICABLE: Readonly<Record<string, readonly string[]>>;
    ACTIVITY_RELATED_MODULE_LABELS: Readonly<Record<string, string>>;
    VIDEO_PROVIDERS: readonly string[];
    VIDEO_PROVIDER_LABELS: Readonly<Record<string, string>>;
    CONFERENCE_STATES: readonly string[];
    VIDEO_MEETING_META_KEY: string;
    VIDEO_PROVIDER_NOT_CONNECTED: string;
    VIDEO_MEETING_LOCKED: string;
    VIDEO_MEETING_LOCKED_MESSAGE: string;
}

interface FrontendZonedTime {
    instantToZonedWallClock(instant: Date, timeZone: string): string;
    zonedWallClockToInstant(wall: string, timeZone: string): Date;
    zonedStartOfDay(day: string, timeZone: string): Date;
    zonedDayOf(instant: Date, timeZone: string): string;
    addDays(day: string, days: number): string;
    daysBetween(first: string, last: string): number;
}

interface FrontendScheduleValues {
    followupType: string;
    status?: string;
    allDay: boolean;
    startAt: string;
    endAt: string;
}

interface FrontendActivitySchedule {
    START_REQUIRED_MESSAGE: string;
    END_BEFORE_START_MESSAGE: string;
    TOO_LONG_MESSAGE: string;
    RELATED_RECORD_MESSAGE: string;
    NOTE_REMARKS_MESSAGE: string;
    PAST_START_MESSAGE: string;
    activityScheduleIssues(values: FrontendScheduleValues, timeZone: string): { path: string; message: string }[];
    activityPastIssues(
        values: FrontendScheduleValues,
        initial: Pick<FrontendScheduleValues, 'allDay' | 'startAt'> | undefined,
        now: Date,
        timeZone: string,
    ): { path: string; message: string }[];
    toApiSchedule(values: FrontendScheduleValues, timeZone: string): { allDay: boolean; startAt: string; endAt: string; startDay: string; endDay: string };
}

interface FrontendFollowupTypes {
    ACTIVITY_ONLY_TYPE_MESSAGE: string;
    isActivityOnlyFollowupType(value: string | null | undefined): boolean;
    activityOnlyTypeIssues(value: string | null | undefined, previous?: string | null, path?: string): { path: string; message: string }[];
}

interface FrontendIntegrationTypes {
    INTEGRATION_PROVIDERS: readonly string[];
    BACKFILL_DAY_CHOICES: readonly number[];
    EVENT_VISIBILITIES: readonly string[];
    USER_EMAIL_ISSUES: readonly string[];
    PEOPLE_ISSUE_FILTERS: readonly string[];
    CONNECTION_STATUSES: readonly string[];
    ENROLMENT_SOURCES: readonly string[];
    SERVICE_ACCOUNT_KEY_MAX_BYTES: number;
    PERSON_CALENDAR_NOTE_MAX: number;
    SECRET_EXPIRY_WARNING_DAYS: number;
    MAX_COMPANY_DOMAINS: number;
    USER_EMAIL_MAX_LENGTH: number;
    WORKER_STATUSES: readonly string[];
    WEBHOOKS_OFF_REASONS: readonly string[];
    PROVIDER_WEBHOOK_STATUSES: readonly string[];
    PERSON_WEBHOOK_STATUSES: readonly string[];
}

interface FrontendCalendarConnectionTypes {
    CALENDAR_PROVIDERS: readonly string[];
    OWN_CALENDAR_STATUSES: readonly string[];
    NOT_SYNCED_REASONS: readonly string[];
    NOT_SYNCED_REASON_MESSAGES: Record<string, string>;
    PULL_REQUEST_STATUSES: readonly string[];
}

interface FrontendSafeNextPath {
    safeNextPath(value: string | null | undefined, fallback: string): string;
}

interface FrontendUsername {
    USERNAME_MIN_LENGTH: number;
    USERNAME_MAX_LENGTH: number;
    USERNAME_PATTERN: RegExp;
    RESERVED_USERNAMES: readonly string[];
    normalizeUsername(value: string): string;
    usernameIssue(value: string): string | null;
    suggestUsername(firstName: string | null | undefined, lastName: string | null | undefined): string;
    firstFreeUsername(base: string, taken: ReadonlySet<string>): string;
}

interface FrontendRoleAccess {
    ROLE_ACCESS_LEVELS: readonly string[];
    ROLE_NAME_MAX_LENGTH: number;
    SUPER_ADMIN_ROLE: string;
    normalizeRole(role: string): string;
    isSuperAdminRole(role: string | null | undefined): boolean;
}

/** frontend utils/permissions.ts has the same exports as backend roles/permissions.ts (plus its own record helpers). */
type FrontendPermissions = Omit<typeof rolePermissions, 'YES_NO_ACTIONS'> & { YES_NO_ACTIONS: ReadonlySet<string> };

interface FrontendUserAdminTypes {
    USER_STATUS_FILTERS: readonly string[];
    JOB_TITLE_MAX_LENGTH: number;
    DEPARTMENT_MAX_LENGTH: number;
}

interface FrontendNotificationPreferences {
    NOTIFICATION_CHANNELS: readonly string[];
    DEFAULT_REMINDER_NONE: string;
    OUT_OF_OFFICE_MAX_DAYS: number;
    OUT_OF_OFFICE_MESSAGE_MAX: number;
    isOutOfOfficeOn(range: OutOfOfficeRange | null | undefined, day: string): boolean;
    outOfOfficeIssues(next: OutOfOfficeRange, today: string, previous?: OutOfOfficeRange | null): { path: string; message: string }[];
}

type BookingConstants = typeof import('../modules/booking-links/bookingLink.constants.js');

async function loadFrontend<T>(relativePath: string): Promise<T> {
    return (await import(pathToFileURL(path.join(FRONTEND_SRC, relativePath)).href)) as T;
}

describe('backend ↔ frontend contract', { skip }, () => {
    it('frontend lib/pdf-document is an exact copy of the PDF document model (run npm run sync:pdf-document)', () => {
        const expected = expectedFrontendFiles();
        assert.deepEqual(readdirSync(DOCUMENT_DEST).sort(), Object.keys(expected).sort());
        for (const [name, content] of Object.entries(expected)) {
            assert.equal(readFileSync(path.join(DOCUMENT_DEST, name), 'utf8'), content, `${name} is out of date`);
        }
    });

    it('frontend lib/drawer-layout is an exact copy of the drawer layout model (run npm run sync:drawer-layout)', () => {
        const expected = expectedDrawerLayoutFiles();
        assert.deepEqual(readdirSync(DRAWER_LAYOUT_DEST).sort(), Object.keys(expected).sort());
        for (const [name, content] of Object.entries(expected)) {
            assert.equal(readFileSync(path.join(DRAWER_LAYOUT_DEST, name), 'utf8'), content, `${name} is out of date`);
        }
    });

    it('frontend lib/display-formats is an exact copy of the company display formats core (run npm run sync:display-formats)', () => {
        const expected = expectedDisplayFormatsFiles();
        assert.deepEqual(readdirSync(DISPLAY_FORMATS_DEST).sort(), Object.keys(expected).sort());
        for (const [name, content] of Object.entries(expected)) {
            assert.equal(readFileSync(path.join(DISPLAY_FORMATS_DEST, name), 'utf8'), content, `${name} is out of date`);
        }
    });

    it('frontend lib/conditions is an exact copy of the condition engine core (run npm run sync:conditions)', () => {
        const expected = expectedConditionsFiles();
        assert.deepEqual(readdirSync(CONDITIONS_DEST).sort(), Object.keys(expected).sort());
        for (const [name, content] of Object.entries(expected)) {
            assert.equal(readFileSync(path.join(CONDITIONS_DEST, name), 'utf8'), content, `${name} is out of date`);
        }
    });

    it('frontend lib/file-names is an exact copy of the document file names core (run npm run sync:file-names)', () => {
        const expected = expectedFileNamesFiles();
        assert.deepEqual(readdirSync(FILE_NAMES_DEST).sort(), Object.keys(expected).sort());
        for (const [name, content] of Object.entries(expected)) {
            assert.equal(readFileSync(path.join(FILE_NAMES_DEST, name), 'utf8'), content, `${name} is out of date`);
        }
    });

    it('frontend lib/numbering is an exact copy of the document numbering core (run npm run sync:numbering)', () => {
        const expected = expectedNumberingFiles();
        assert.deepEqual(readdirSync(NUMBERING_DEST).sort(), Object.keys(expected).sort());
        for (const [name, content] of Object.entries(expected)) {
            assert.equal(readFileSync(path.join(NUMBERING_DEST, name), 'utf8'), content, `${name} is out of date`);
        }
    });

    it('frontend lib/duplicates is an exact copy of the duplicate rules core (run npm run sync:duplicates)', () => {
        const expected = expectedDuplicatesFiles();
        assert.deepEqual(readdirSync(DUPLICATES_DEST).sort(), Object.keys(expected).sort());
        for (const [name, content] of Object.entries(expected)) {
            assert.equal(readFileSync(path.join(DUPLICATES_DEST, name), 'utf8'), content, `${name} is out of date`);
        }
    });

    it('frontend lib/field-checks is an exact copy of the per-field validation core (run npm run sync:field-checks)', () => {
        const expected = expectedFieldChecksFiles();
        assert.deepEqual(readdirSync(FIELD_CHECKS_DEST).sort(), Object.keys(expected).sort());
        for (const [name, content] of Object.entries(expected)) {
            assert.equal(readFileSync(path.join(FIELD_CHECKS_DEST, name), 'utf8'), content, `${name} is out of date`);
        }
    });

    it('utils/organizationName.ts is byte-identical in backend and frontend', () => {
        const backend = readFileSync(path.resolve(import.meta.dirname, '../utils/organizationName.ts'), 'utf8');
        const frontend = readFileSync(path.join(FRONTEND_SRC, 'utils/organizationName.ts'), 'utf8');
        assert.equal(frontend, backend, 'frontend-crm/src/utils/organizationName.ts differs from backend-crm/src/utils/organizationName.ts: copy the change across');
    });

    it('frontend lib/merge-fields is an exact copy of the merge field core (run npm run sync:merge-fields)', () => {
        const expected = expectedMergeFieldsFiles();
        assert.deepEqual(readdirSync(MERGE_FIELDS_DEST).sort(), Object.keys(expected).sort());
        for (const [name, content] of Object.entries(expected)) {
            assert.equal(readFileSync(path.join(MERGE_FIELDS_DEST, name), 'utf8'), content, `${name} is out of date`);
        }
    });

    it('frontend lib/auth-rules is an exact copy of the sign-in rules core (run npm run sync:auth-rules)', () => {
        const expected = expectedAuthRulesFiles();
        assert.deepEqual(readdirSync(AUTH_RULES_DEST).sort(), Object.keys(expected).sort());
        for (const [name, content] of Object.entries(expected)) {
            assert.equal(readFileSync(path.join(AUTH_RULES_DEST, name), 'utf8'), content, `${name} is out of date`);
        }
    });

    it('fieldLimits.ts has identical keys and values', async () => {
        const frontend = await loadFrontend<FrontendFieldLimits>('config/fieldLimits.ts');
        const sorted = (limits: Record<string, number>) => Object.fromEntries(Object.entries(limits).sort(([a], [b]) => a.localeCompare(b)));
        assert.deepEqual(sorted(frontend.FIELD_MAX_LENGTH), sorted(FIELD_MAX_LENGTH));
    });

    it('CRM modules match, in the same (navbar) order', async () => {
        const frontend = await loadFrontend<FrontendFormConfigTypes>('types/formConfig.types.ts');
        assert.deepEqual([...frontend.CRM_MODULE_KEYS], [...CRM_MODULES]);
    });

    it('field types match', async () => {
        const frontend = await loadFrontend<FrontendFormConfigTypes>('types/formConfig.types.ts');
        assert.deepEqual([...frontend.CUSTOM_FIELD_TYPES], [...CUSTOM_FIELD_TYPES]);
        // FIELD_TYPE_LABELS is a Record<FieldType, …>, so its keys are exactly the frontend's FieldType union.
        assert.deepEqual(Object.keys(frontend.FIELD_TYPE_LABELS).sort(), [...FIELD_TYPES].sort());
    });

    it('sectionKeyFromLabel produces the same keys', async () => {
        const frontend = await loadFrontend<FrontendFormConfigTypes>('types/formConfig.types.ts');
        const labels = [
            ...new Set([
                ...DEFAULT_FIELDS.map((f) => f.sectionLabel),
                ...Object.values(MODULE_TABS).flatMap((tabs) => tabs.map((t) => t.label)),
                'PIPELINE & FOLLOW-UP',
                '  Address   Information  ',
                'Compliance/Legal (India)',
                '__Leading_and_trailing__',
                'Ünïcødé — Section',
                '123 Starts With Digits',
                '',
                '!!!',
                'x'.repeat(120),
            ]),
        ];
        for (const label of labels) {
            assert.equal(frontend.sectionKeyFromLabel(label), sectionKeyFromLabel(label), `label: ${JSON.stringify(label)}`);
        }
    });

    it('frontend types/activity.types.ts matches the activity constants', async () => {
        const frontend = await loadFrontend<FrontendActivityTypes>('types/activity.types.ts');
        assert.deepEqual([...frontend.ACTIVITY_ONLY_FOLLOWUP_TYPES], [...ACTIVITY_ONLY_FOLLOWUP_TYPES]);
        assert.equal(frontend.TASK_TYPE, TASK_TYPE);
        assert.equal(frontend.NOTE_TYPE, NOTE_TYPE);
        assert.deepEqual([...frontend.ACTIVITY_STATUSES], [...ACTIVITY_STATUSES]);
        assert.deepEqual([...frontend.ACTIVITY_REMINDERS], [...ACTIVITY_REMINDERS]);
        assert.deepEqual([...frontend.ACTIVITY_RELATED_MODULES], [...ACTIVITY_RELATED_MODULES]);
        assert.equal(frontend.ACTIVITY_MAX_DURATION_DAYS, ACTIVITY_MAX_DURATION_DAYS);
        // The activity form's fallback Followup Type list is the seeded shared_followup_type list.
        const seeded = DEFAULT_CATEGORIES.find((category) => category.key === FOLLOWUP_TYPE_CATEGORY_KEY);
        assert.ok(seeded, `${FOLLOWUP_TYPE_CATEGORY_KEY} is seeded`);
        assert.deepEqual([...frontend.ACTIVITY_TYPES].sort(), seeded.options.map((option) => (typeof option === 'string' ? option : option.value)).sort());
        // Fields each type hides (the form's relaxedFields, the API's notApplicableKeys) and the "Related To" labels.
        const contract = frontend as unknown as FrontendActivityContract;
        assert.deepEqual(contract.ACTIVITY_NOT_APPLICABLE, ACTIVITY_NOT_APPLICABLE);
        assert.equal(contract.ACTIVITY_MAX_ATTENDEES, MAX_ATTENDEES);
        assert.deepEqual(contract.ACTIVITY_RELATED_MODULE_LABELS, ACTIVITY_RELATED_MODULE_LABELS);
        // Follow-up activities (P2-4): their origin and the 409 code of a locked-field write.
        assert.equal(contract.FOLLOW_UP_ORIGIN, FOLLOW_UP_ORIGIN);
        assert.equal(contract.FOLLOW_UP_ACTIVITY_LOCKED, FOLLOW_UP_ACTIVITY_LOCKED);
        // Calendar sync (P2-3b): ActivityView.calendar's state / invites vocabulary.
        assert.deepEqual([...contract.CALENDAR_LINK_STATES], [...LINK_STATES]);
        assert.deepEqual([...contract.CALENDAR_LINK_INVITES], [...LINK_INVITES]);
        // Video meetings (P3-1): providers, states, the option meta switch and the 409 codes the form maps.
        assert.deepEqual([...contract.VIDEO_PROVIDERS], [...VIDEO_PROVIDERS]);
        assert.deepEqual(contract.VIDEO_PROVIDER_LABELS, VIDEO_PROVIDER_LABELS);
        assert.deepEqual([...contract.CONFERENCE_STATES], [...CONFERENCE_STATES]);
        assert.equal(contract.VIDEO_MEETING_META_KEY, VIDEO_MEETING_META_KEY);
        assert.equal(contract.VIDEO_PROVIDER_NOT_CONNECTED, VIDEO_PROVIDER_NOT_CONNECTED);
        assert.equal(contract.VIDEO_MEETING_LOCKED, VIDEO_MEETING_LOCKED);
        assert.equal(contract.VIDEO_MEETING_LOCKED_MESSAGE, VIDEO_MEETING_LOCKED_MESSAGE);
        // The drawer's calendar actions (P2-3c): their 409 codes.
        assert.equal(contract.CALENDAR_NOT_SYNCED, CALENDAR_NOT_SYNCED);
        assert.equal(contract.CALENDAR_SYNC_NOT_RETRYABLE, CALENDAR_SYNC_NOT_RETRYABLE);
        // Busy times (P2-6): kinds, person statuses and the request limits the form's strip works within.
        const busy = frontend as unknown as FrontendBusyContract;
        assert.deepEqual([...busy.BUSY_KINDS], [...BUSY_KINDS]);
        assert.deepEqual([...busy.BUSY_PERSON_STATUSES], [...BUSY_PERSON_STATUSES]);
        assert.equal(busy.BUSY_MAX_USERS, BUSY_MAX_USERS);
        assert.equal(busy.BUSY_MAX_RANGE_DAYS, BUSY_MAX_RANGE_DAYS);
        assert.equal(busy.BUSY_SUGGEST_MIN_MINUTES, BUSY_SUGGEST_MIN_MINUTES);
        assert.equal(busy.BUSY_SUGGEST_MAX_MINUTES, BUSY_SUGGEST_MAX_MINUTES);
        assert.equal(busy.BUSY_WORKING_HOURS, BUSY_WORKING_HOURS);
        assert.equal(busy.BUSY_SUGGEST_DAYS, BUSY_SUGGEST_DAYS);
    });

    it('frontend utils/zonedTime.ts converts times exactly as the backend', async () => {
        const frontend = await loadFrontend<FrontendZonedTime>('utils/zonedTime.ts');
        // The business timezone, a DST zone (gap and overlap days), a half-hour DST zone and UTC.
        const zones = ['Asia/Kolkata', 'America/New_York', 'Europe/London', 'Australia/Lord_Howe', 'UTC'];
        const instants = ['2026-11-25T05:00:00.000Z', '2026-03-08T07:30:00.000Z', '2026-11-01T05:30:00.000Z', '2026-10-25T00:59:00.000Z', '2026-12-31T23:59:00.000Z'];
        const walls = ['2026-11-25T10:30', '2026-03-08T02:30', '2026-11-01T01:30', '2026-03-29T01:15', '2026-04-05T01:45', '2026-01-01T00:00'];
        const days = ['2026-11-25', '2026-03-08', '2026-11-01', '2026-02-28', '2028-02-29'];
        for (const zone of zones) {
            for (const iso of instants) {
                const instant = new Date(iso);
                assert.equal(frontend.instantToZonedWallClock(instant, zone), zonedTime.instantToZonedWallClock(instant, zone), `${iso} in ${zone}`);
                assert.equal(frontend.zonedDayOf(instant, zone), zonedTime.zonedDayOf(instant, zone), `${iso} in ${zone}`);
            }
            for (const wall of walls) {
                assert.equal(frontend.zonedWallClockToInstant(wall, zone).toISOString(), zonedTime.zonedWallClockToInstant(wall, zone).toISOString(), `${wall} in ${zone}`);
            }
            for (const day of days) {
                assert.equal(frontend.zonedStartOfDay(day, zone).toISOString(), zonedTime.zonedStartOfDay(day, zone).toISOString(), `${day} in ${zone}`);
            }
        }
        for (const day of days) {
            for (const n of [-400, -1, 0, 1, 31, 366]) assert.equal(frontend.addDays(day, n), zonedTime.addDays(day, n), `${day} + ${n}`);
            assert.equal(frontend.daysBetween(day, '2026-11-25'), zonedTime.daysBetween(day, '2026-11-25'), day);
        }
    });

    it('frontend utils/activitySchedule.ts applies the API schedule rules with the same messages', async () => {
        const frontend = await loadFrontend<FrontendActivitySchedule>('utils/activitySchedule.ts');
        assert.equal(frontend.START_REQUIRED_MESSAGE, START_REQUIRED_MESSAGE);
        assert.equal(frontend.END_BEFORE_START_MESSAGE, END_BEFORE_START_MESSAGE);
        assert.equal(frontend.TOO_LONG_MESSAGE, TOO_LONG_MESSAGE);
        assert.equal(frontend.RELATED_RECORD_MESSAGE, RELATED_RECORD_MESSAGE);
        assert.equal(frontend.NOTE_REMARKS_MESSAGE, NOTE_REMARKS_MESSAGE);
        assert.equal(frontend.PAST_START_MESSAGE, PAST_START_MESSAGE);

        const tz = 'Asia/Kolkata';
        // The form's values → the API input (toApiSchedule) → the API's issues must equal the form's own issues.
        const cases: FrontendScheduleValues[] = [
            { followupType: 'Meeting', allDay: false, startAt: '2026-11-25T10:30', endAt: '2026-11-25T11:30' },
            { followupType: 'Meeting', allDay: false, startAt: '2026-11-25T10:30', endAt: '2026-11-25T09:30' },
            { followupType: 'Meeting', allDay: false, startAt: '2026-11-25T10:30', endAt: '2026-12-26T10:31' },
            { followupType: 'Meeting', allDay: false, startAt: '2026-11-25T10:30', endAt: '2026-12-26T10:30' },
            { followupType: 'Call', allDay: false, startAt: '2026-11-25T10:30', endAt: '' },
            { followupType: 'Meeting', allDay: true, startAt: '2026-11-25', endAt: '2026-11-26' },
            { followupType: 'Meeting', allDay: true, startAt: '2026-11-25', endAt: '2026-11-24' },
            { followupType: 'Meeting', allDay: true, startAt: '2026-11-01', endAt: '2026-12-01' },
            { followupType: 'Meeting', allDay: true, startAt: '2026-11-01', endAt: '2026-12-02' },
            { followupType: 'Task', allDay: false, startAt: '2026-11-25T10:30', endAt: '2026-11-25T09:00' },
            { followupType: 'Task', allDay: true, startAt: '2026-11-25', endAt: '' },
            { followupType: 'Note', allDay: false, startAt: '', endAt: '' },
        ];
        for (const values of cases) {
            const input = frontend.toApiSchedule(values, tz);
            const api = normalizeSchedule(
                {
                    followupType: values.followupType,
                    allDay: input.allDay,
                    startAt: input.startAt || undefined,
                    endAt: input.endAt || undefined,
                    startDay: input.startDay || undefined,
                    endDay: input.endDay || undefined,
                },
                tz,
                30,
            ).issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
            assert.deepEqual(frontend.activityScheduleIssues(values, tz), api, JSON.stringify(values));
        }

        // Past starts: Planned only, today is fine all day, 5 minutes' grace, an unchanged start passes.
        const now = new Date('2026-11-25T05:00:00.000Z'); // 10:30 IST
        const pastCases: { values: FrontendScheduleValues; initial?: Pick<FrontendScheduleValues, 'allDay' | 'startAt'> }[] = [
            { values: { followupType: 'Call', status: 'Planned', allDay: false, startAt: '2026-11-25T10:26', endAt: '' } },
            { values: { followupType: 'Call', status: 'Planned', allDay: false, startAt: '2026-11-25T10:24', endAt: '' } },
            { values: { followupType: 'Call', status: 'Completed', allDay: false, startAt: '2026-11-20T10:00', endAt: '' } },
            { values: { followupType: 'Meeting', status: 'Planned', allDay: true, startAt: '2026-11-25', endAt: '' } },
            { values: { followupType: 'Meeting', status: 'Planned', allDay: true, startAt: '2026-11-24', endAt: '' } },
            { values: { followupType: 'Call', status: 'Planned', allDay: false, startAt: '2026-11-20T10:00', endAt: '' }, initial: { allDay: false, startAt: '2026-11-20T10:00' } },
            { values: { followupType: 'Meeting', status: 'Planned', allDay: true, startAt: '2026-11-20', endAt: '' }, initial: { allDay: true, startAt: '2026-11-20' } },
        ];
        for (const { values, initial } of pastCases) {
            const input = frontend.toApiSchedule(values, tz);
            const startAt = values.allDay ? zonedTime.zonedStartOfDay(input.startDay, tz) : new Date(input.startAt);
            const before = initial
                ? initial.allDay
                    ? { allDay: true, startAt: zonedTime.zonedStartOfDay(initial.startAt, tz).toISOString(), startDay: initial.startAt }
                    : { allDay: false, startAt: zonedTime.zonedWallClockToInstant(initial.startAt, tz).toISOString(), startDay: '' }
                : undefined;
            const api = activityPastIssues({ followupType: values.followupType, status: values.status ?? 'Planned', allDay: values.allDay, startAt }, before, now, tz).map(
                (issue) => ({ path: issue.path.join('.'), message: issue.message }),
            );
            assert.deepEqual(frontend.activityPastIssues(values, initial, now, tz), api, JSON.stringify(values));
        }
    });

    it('frontend utils/followupTypes.ts applies the same Task / Note rule', async () => {
        const frontend = await loadFrontend<FrontendFollowupTypes>('utils/followupTypes.ts');
        assert.equal(frontend.ACTIVITY_ONLY_TYPE_MESSAGE, ACTIVITY_ONLY_TYPE_MESSAGE);
        const cases: [string | null | undefined, string | null | undefined][] = [
            ['Task', undefined],
            [' note ', undefined],
            ['Task', 'Task'],
            ['task', 'Task'],
            ['Note', 'Call'],
            ['Call', undefined],
            ['', undefined],
            [null, 'Note'],
        ];
        for (const [value, previous] of cases) {
            assert.equal(frontend.isActivityOnlyFollowupType(value), isActivityOnlyFollowupType(value), JSON.stringify(value));
            const expected = activityOnlyTypeIssues(value, previous).map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
            assert.deepEqual(frontend.activityOnlyTypeIssues(value, previous), expected, JSON.stringify([value, previous]));
        }
    });

    it('frontend types/integration.types.ts matches the integrations constants', async () => {
        const frontend = await loadFrontend<FrontendIntegrationTypes>('types/integration.types.ts');
        assert.deepEqual([...frontend.INTEGRATION_PROVIDERS], [...INTEGRATION_PROVIDERS]);
        assert.deepEqual([...frontend.BACKFILL_DAY_CHOICES], [...BACKFILL_DAY_CHOICES]);
        assert.deepEqual([...frontend.EVENT_VISIBILITIES], [...EVENT_VISIBILITIES]);
        assert.deepEqual([...frontend.USER_EMAIL_ISSUES], [...USER_EMAIL_ISSUES]);
        assert.deepEqual([...frontend.PEOPLE_ISSUE_FILTERS], [...PEOPLE_ISSUE_FILTERS]);
        assert.deepEqual([...frontend.CONNECTION_STATUSES], [...CONNECTION_STATUSES]);
        assert.deepEqual([...frontend.ENROLMENT_SOURCES], [...ENROLMENT_SOURCES]);
        assert.equal(frontend.SERVICE_ACCOUNT_KEY_MAX_BYTES, SERVICE_ACCOUNT_KEY_MAX_BYTES);
        assert.equal(frontend.PERSON_CALENDAR_NOTE_MAX, PERSON_CALENDAR_NOTE_MAX);
        assert.equal(frontend.SECRET_EXPIRY_WARNING_DAYS, SECRET_EXPIRY_WARNING_DAYS);
        assert.equal(frontend.MAX_COMPANY_DOMAINS, MAX_COMPANY_DOMAINS);
        assert.equal(frontend.USER_EMAIL_MAX_LENGTH, USER_EMAIL_MAX_LENGTH);
        assert.deepEqual([...frontend.WORKER_STATUSES], [...WORKER_STATUSES]);
        assert.deepEqual([...frontend.WEBHOOKS_OFF_REASONS], [...WEBHOOKS_OFF_REASONS]);
        assert.deepEqual([...frontend.PROVIDER_WEBHOOK_STATUSES], [...PROVIDER_WEBHOOK_STATUSES]);
        assert.deepEqual([...frontend.PERSON_WEBHOOK_STATUSES], [...PERSON_WEBHOOK_STATUSES]);
    });

    it('frontend components/integrations/calendarConnections.types.ts matches the calendar connection constants', async () => {
        const frontend = await loadFrontend<FrontendCalendarConnectionTypes>('components/integrations/calendarConnections.types.ts');
        assert.deepEqual([...frontend.CALENDAR_PROVIDERS], [...CALENDAR_PROVIDERS]);
        assert.deepEqual([...frontend.OWN_CALENDAR_STATUSES], [...OWN_CALENDAR_STATUSES]);
        assert.deepEqual([...frontend.NOT_SYNCED_REASONS], [...NOT_SYNCED_REASONS]);
        assert.deepEqual(Object.keys(frontend.NOT_SYNCED_REASON_MESSAGES).sort(), [...NOT_SYNCED_REASONS].sort(), 'every reason has a sentence');
        assert.deepEqual([...frontend.PULL_REQUEST_STATUSES], [...PULL_REQUEST_STATUSES]);
    });

    it('Jobs Monitor: frontend job lists, route and page match the jobs module', async () => {
        const frontend = await loadFrontend<{ JOB_STATES: readonly string[]; JOB_STATE_LABELS: Record<string, string> }>('types/jobs.types.ts');
        assert.deepEqual([...frontend.JOB_STATES], [...JOB_STATES]);
        assert.deepEqual(Object.keys(frontend.JOB_STATE_LABELS).sort(), [...JOB_STATES].sort(), 'every list has a label');
        const constants = readFileSync(path.join(FRONTEND_SRC, 'config/constants.ts'), 'utf8');
        assert.ok(constants.includes(`ADMIN_JOBS: '${JOBS_PAGE}'`), 'ROUTES.ADMIN_JOBS');
        assert.ok(existsSync(path.join(FRONTEND_SRC, `app${JOBS_PAGE}/page.tsx`)), 'the Jobs Monitor page exists');
    });

    it('frontend notification kinds, the Connected accounts route and the admin page match', async () => {
        const frontend = await loadFrontend<{ NOTIFICATION_KINDS: readonly string[] }>('types/notification.types.ts');
        assert.deepEqual([...frontend.NOTIFICATION_KINDS], [...NOTIFICATION_KINDS]);
        const constants = readFileSync(path.join(FRONTEND_SRC, 'config/constants.ts'), 'utf8');
        assert.ok(constants.includes(`PROFILE_CONNECTED_ACCOUNTS: '${CALENDAR_CONNECTIONS_PAGE}'`), 'ROUTES.PROFILE_CONNECTED_ACCOUNTS');
        const target = new URL(CALENDAR_CONNECTIONS_PAGE, 'http://crm.invalid');
        assert.ok(existsSync(path.join(FRONTEND_SRC, `app${target.pathname}/page.tsx`)), 'the Connected accounts page exists');
        const tab = target.searchParams.get('tab');
        assert.ok(tab, 'Connected accounts is a My Profile tab');
        const profileView = readFileSync(path.join(FRONTEND_SRC, 'components/profile/ProfileView.tsx'), 'utf8');
        assert.ok(profileView.includes(`key: '${tab}'`), `My Profile has a '${tab}' tab`);
        // Old bookmarks still land somewhere.
        assert.ok(existsSync(path.join(FRONTEND_SRC, 'app/connected-calendars/page.tsx')), 'the old /connected-calendars redirect exists');
        // calendar_sync_issue opens Admin › Integrations (notificationHref).
        assert.ok(constants.includes(`ADMIN_INTEGRATIONS: '${ADMIN_INTEGRATIONS_PAGE}'`), 'ROUTES.ADMIN_INTEGRATIONS');
        assert.ok(existsSync(path.join(FRONTEND_SRC, `app${ADMIN_INTEGRATIONS_PAGE}/page.tsx`)), 'the admin integrations page exists');
    });

    it('the login page follows ?next= back to CRM paths only', async () => {
        const { safeNextPath } = await loadFrontend<FrontendSafeNextPath>('utils/safeNextPath.ts');
        assert.equal(safeNextPath(CALENDAR_CONNECTIONS_PAGE, '/dashboard'), CALENDAR_CONNECTIONS_PAGE);
        for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', '/login', '', null, '/a\nb', '/.//evil.example', '/%2e//evil.example', '/a/..//evil.example', '/./\\evil.example']) {
            assert.equal(safeNextPath(bad, '/d'), '/d', String(bad));
        }
    });

    it('frontend utils/username.ts applies the same username rules with the same messages', async () => {
        const frontend = await loadFrontend<FrontendUsername>('utils/username.ts');
        assert.equal(frontend.USERNAME_MIN_LENGTH, USERNAME_MIN_LENGTH);
        assert.equal(frontend.USERNAME_MAX_LENGTH, USERNAME_MAX_LENGTH);
        assert.equal(frontend.USERNAME_PATTERN.source, USERNAME_PATTERN.source);
        assert.equal(frontend.USERNAME_PATTERN.flags, USERNAME_PATTERN.flags);
        assert.deepEqual([...frontend.RESERVED_USERNAMES], [...RESERVED_USERNAMES]);
        const values = ['', '  ', 'ab', 'abc', ' Palak.Sharma ', 'r.k-sharma_2', '.rahul', '-x1', 'a b', 'राहुल', 'rahul@x', 'a'.repeat(50), 'a'.repeat(51), 'ABC', 'system', ' System ', 'systems'];
        for (const value of values) {
            assert.equal(frontend.normalizeUsername(value), normalizeUsername(value), JSON.stringify(value));
            assert.equal(frontend.usernameIssue(value), usernameIssue(value), JSON.stringify(value));
        }
    });

    it('frontend utils/username.ts suggests the same username as bulk add derives for a blank one', async () => {
        const frontend = await loadFrontend<FrontendUsername>('utils/username.ts');
        const names: [string | null | undefined, string | null | undefined][] = [
            ['Rajesh', 'Kumar'],
            ['Asha', null],
            [undefined, 'Rao'],
            ['', ''],
            ['  Mary Ann ', "D'Souza"],
            ['José', 'Müller-Lüdenscheidt'],
            ['Ñandú', 'Çelik'],
            ['--Ravi--', '__x__'],
            ['राहुल', 'Sharma'],
            ['राहुल', 'शर्मा'],
            ['A'.repeat(30), 'B'.repeat(30)],
            ['a'.repeat(49), 'z'],
            ['a'.repeat(50), '-b'],
            ['R.K.', 'Sharma'],
            ['Anne-Marie', 'O’Brien'],
            ['ＡＢＣ', '①②'],
        ];
        for (const [first, last] of names) {
            assert.equal(frontend.suggestUsername(first, last), suggestUsername(first, last), JSON.stringify([first, last]));
        }
        const cases: [string, string[]][] = [
            ['', []],
            ['', ['']],
            ['rajesh.kumar', []],
            ['rajesh.kumar', ['rajesh.kumar']],
            ['rajesh.kumar', ['rajesh.kumar', 'rajesh.kumar2', 'rajesh.kumar3']],
            ['a'.repeat(50), ['a'.repeat(50)]],
            ['a'.repeat(48) + '.b', ['a'.repeat(48) + '.b']],
            ['a'.repeat(49) + '.', ['a'.repeat(49) + '.']],
            ['x'.repeat(49), ['x'.repeat(49), ...Array.from({ length: 12 }, (_, i) => 'x'.repeat(i + 2 >= 10 ? 48 : 49) + String(i + 2))]],
        ];
        for (const [base, taken] of cases) {
            assert.equal(frontend.firstFreeUsername(base, new Set(taken)), firstFreeUsername(base, new Set(taken)), JSON.stringify([base, taken.length]));
        }
    });

    it('frontend utils/roleAccess.ts names and matches roles exactly as the API does', async () => {
        const frontend = await loadFrontend<FrontendRoleAccess>('utils/roleAccess.ts');
        assert.deepEqual([...frontend.ROLE_ACCESS_LEVELS], [...ROLE_ACCESS_LEVELS]);
        assert.equal(frontend.ROLE_NAME_MAX_LENGTH, ROLE_NAME_MAX_LENGTH);
        assert.equal(frontend.SUPER_ADMIN_ROLE, SUPER_ADMIN_ROLE);
        const roles = [
            ...LEGACY_ADMIN_ROLES,
            ...GLOBAL_ACCESS_ROLES,
            'admin',
            'SUPER ADMIN',
            'Super  Admin',
            'super-admin',
            ' Admin',
            'Director - Operations',
            'director — operations',
            'Director − Operations',
            'Sales Executive',
            'Field Engineer',
            '',
        ];
        for (const role of roles) {
            assert.equal(frontend.normalizeRole(role), normalizeRole(role), role);
            assert.equal(frontend.isSuperAdminRole(role), isSuperAdminRole(role), role);
        }
    });

    it('frontend utils/permissions.ts has the modules, actions and permission rules of Admin › Roles', async () => {
        const frontend = await loadFrontend<FrontendPermissions>('utils/permissions.ts');
        const be = rolePermissions;
        assert.deepEqual([...frontend.ACCESS_LEVELS], [...be.ACCESS_LEVELS]);
        assert.deepEqual([...frontend.PERMISSION_ACTIONS], [...be.PERMISSION_ACTIONS]);
        assert.deepEqual(frontend.PERMISSION_ACTION_LABELS, be.PERMISSION_ACTION_LABELS);
        assert.deepEqual([...frontend.YES_NO_ACTIONS].sort(), [...be.YES_NO_ACTIONS].sort());
        assert.deepEqual([...frontend.PERMISSION_MODULE_KEYS], [...be.PERMISSION_MODULE_KEYS]);
        assert.deepEqual(frontend.PERMISSION_MODULES, be.PERMISSION_MODULES);
        assert.deepEqual(frontend.FULL_PERMISSIONS, be.FULL_PERMISSIONS);
        assert.deepEqual(frontend.OWN_RECORDS_PERMISSIONS, be.OWN_RECORDS_PERMISSIONS);
        for (const level of be.ACCESS_LEVELS) assert.deepEqual(frontend.uniformPermissions(level), be.uniformPermissions(level), level);

        for (const def of be.PERMISSION_MODULES) {
            for (const action of def.actions) {
                assert.deepEqual([...frontend.levelsFor(def, action)], [...be.levelsFor(def, action)], `${def.key}.${action}`);
                for (const level of be.ACCESS_LEVELS) assert.equal(frontend.levelLabel(action, level), be.levelLabel(action, level), `${action} ${level}`);
            }
        }

        const samples: unknown[] = [
            null,
            {},
            'nope',
            { leads: { view: 'own', edit: 'all', delete: 'all', create: 'own', import: 'all' } },
            { contacts: { view: 'none', edit: 'all', create: 'all' }, products: { view: 'own', edit: 'own' } },
            { partnerCompanies: { view: 'all', export: 'own' }, documents: { view: 'all', edit: 'all' }, bogus: { view: 'all' } },
            { referrals: { view: 'all', edit: 'own', delete: 'sometimes' } },
        ];
        for (const sample of samples) {
            const normalized = be.normalizePermissions(sample);
            assert.deepEqual(frontend.normalizePermissions(sample), normalized, JSON.stringify(sample));
            for (const adminPanel of [true, false]) {
                assert.equal(frontend.accessSummary(adminPanel, normalized), be.accessSummary(adminPanel, normalized), JSON.stringify(sample));
            }
            for (const def of be.PERMISSION_MODULES) {
                assert.equal(
                    frontend.describeModulePermissions(def, normalized[def.key]),
                    be.describeModulePermissions(def, normalized[def.key]),
                    `${def.key} ${JSON.stringify(sample)}`,
                );
            }
        }
    });

    it('frontend utils/notificationPreferences.ts matches the notification channels and out-of-office rules', async () => {
        const frontend = await loadFrontend<FrontendNotificationPreferences>('utils/notificationPreferences.ts');
        assert.deepEqual([...frontend.NOTIFICATION_CHANNELS], [...NOTIFICATION_CHANNELS]);
        assert.equal(frontend.DEFAULT_REMINDER_NONE, DEFAULT_REMINDER_NONE);
        assert.equal(frontend.OUT_OF_OFFICE_MAX_DAYS, OUT_OF_OFFICE_MAX_DAYS);
        assert.equal(frontend.OUT_OF_OFFICE_MESSAGE_MAX, OUT_OF_OFFICE_MESSAGE_MAX);

        const today = '2026-11-26';
        const cases: [OutOfOfficeRange, (OutOfOfficeRange | null)?][] = [
            [{ from: today, to: today }],
            [{ from: '2026-12-01', to: '2027-11-30' }], // 365 days
            [{ from: '2026-12-01', to: '2027-12-01' }], // 366 days
            [{ from: '2026-12-05', to: '2026-12-01' }],
            [{ from: '2026-11-20', to: '2026-11-25' }], // past end, new
            [{ from: '2026-11-20', to: '2026-11-25' }, { from: '2026-11-20', to: '2026-11-25' }], // past end, unchanged
            [{ from: '2026-11-20', to: '2026-11-25' }, { from: '2026-11-20', to: '2026-11-24' }], // past end, changed
            [{ from: '2026-11-20', to: today }], // start in the past, end today
            [{ from: '2027-11-26', to: '2027-11-27' }], // start exactly a year ahead
            [{ from: '2027-11-27', to: '2027-11-28' }], // start beyond a year
            [{ from: '2028-01-10', to: '2026-11-20' }],
            [{ from: '2026-02-30', to: '2026-03-01' }],
            [{ from: '', to: '' }],
        ];
        for (const [next, previous] of cases) {
            assert.deepEqual(frontend.outOfOfficeIssues(next, today, previous), outOfOfficeIssues(next, today, previous), JSON.stringify({ next, previous }));
        }
        const range = { from: '2026-12-01', to: '2026-12-05' };
        for (const day of ['2026-11-30', '2026-12-01', '2026-12-05', '2026-12-06']) {
            assert.equal(frontend.isOutOfOfficeOn(range, day), isOutOfOfficeOn(range, day), day);
        }
        assert.equal(frontend.isOutOfOfficeOn(null, today), false);
    });

    it('frontend types/userAdmin.types.ts matches the Admin › Users limits and status filter', async () => {
        const frontend = await loadFrontend<FrontendUserAdminTypes>('types/userAdmin.types.ts');
        assert.deepEqual([...frontend.USER_STATUS_FILTERS], [...ADMIN_USER_STATUSES]);
        assert.equal(frontend.JOB_TITLE_MAX_LENGTH, JOB_TITLE_MAX_LENGTH);
        assert.equal(frontend.DEPARTMENT_MAX_LENGTH, DEPARTMENT_MAX_LENGTH);
    });
    it('frontend types/emailLog.types.ts matches the email logging constants', async () => {
        type EmailLogConstants = typeof emailLogConstants;
        const frontend = await loadFrontend<
            Pick<EmailLogConstants, 'EMAIL_LOG_MODULES' | 'MAILBOX_MODES' | 'EMAIL_VISIBILITIES' | 'RETENTION_MONTH_CHOICES' | 'NOT_LOGGED_REASONS'> & {
                EMAIL_LOGGING_SETTING_KEY: string;
                EMAIL_VISIBILITY_LABELS: Record<string, string>;
                NOT_LOGGED_LABELS: Record<string, string>;
            }
        >('types/emailLog.types.ts');
        assert.deepEqual([...frontend.EMAIL_LOG_MODULES], [...emailLogConstants.EMAIL_LOG_MODULES]);
        assert.deepEqual([...frontend.MAILBOX_MODES], [...emailLogConstants.MAILBOX_MODES]);
        assert.deepEqual([...frontend.EMAIL_VISIBILITIES], [...emailLogConstants.EMAIL_VISIBILITIES]);
        assert.deepEqual(Object.keys(frontend.EMAIL_VISIBILITY_LABELS), [...emailLogConstants.EMAIL_VISIBILITIES]);
        assert.deepEqual([...frontend.RETENTION_MONTH_CHOICES], [...emailLogConstants.RETENTION_MONTH_CHOICES]);
        assert.deepEqual([...frontend.NOT_LOGGED_REASONS], [...emailLogConstants.NOT_LOGGED_REASONS]);
        assert.deepEqual(Object.keys(frontend.NOT_LOGGED_LABELS), [...emailLogConstants.NOT_LOGGED_REASONS]);
        assert.equal(frontend.EMAIL_LOGGING_SETTING_KEY, EMAIL_LOGGING_SETTING_KEY);
    });
    it('frontend types/bookingLink.types.ts matches the booking-link constants', async () => {
        const frontend = await loadFrontend<BookingConstants & { BOOKING_CREATOR_SCOPE_LABELS: Record<string, string>; BOOKING_WEEKDAY_LABELS: Record<string, string> }>(
            'types/bookingLink.types.ts',
        );
        assert.deepEqual([...frontend.BOOKING_CREATOR_SCOPES], [...bookingConstants.BOOKING_CREATOR_SCOPES]);
        assert.deepEqual(Object.keys(frontend.BOOKING_CREATOR_SCOPE_LABELS).sort(), [...bookingConstants.BOOKING_CREATOR_SCOPES].sort());
        assert.deepEqual([...frontend.BOOKING_WEEKDAYS], [...bookingConstants.BOOKING_WEEKDAYS]);
        assert.deepEqual(Object.keys(frontend.BOOKING_WEEKDAY_LABELS), [...bookingConstants.BOOKING_WEEKDAYS]);
        assert.deepEqual([...frontend.BOOKING_SLOT_STEPS], [...bookingConstants.BOOKING_SLOT_STEPS]);
        assert.deepEqual([...frontend.BOOKING_VIDEO_PROVIDERS], [...bookingConstants.BOOKING_VIDEO_PROVIDERS]);
        assert.deepEqual(frontend.BOOKING_ERROR_CODES, bookingConstants.BOOKING_ERROR_CODES);
        for (const key of [
            'BOOKING_DURATION_MIN_MINUTES',
            'BOOKING_DURATION_MAX_MINUTES',
            'BOOKING_MAX_DURATIONS',
            'BOOKING_MAX_WINDOWS_PER_DAY',
            'BOOKING_MAX_BUFFER_MINUTES',
            'BOOKING_MAX_NOTICE_MINUTES',
            'BOOKING_MAX_HORIZON_DAYS',
            'BOOKING_MAX_PER_DAY',
            'BOOKING_MAX_LINKS_PER_OWNER',
            'BOOKING_TITLE_MAX',
            'BOOKING_LOCATION_MAX',
            'BOOKING_VISITOR_NAME_MAX',
            'BOOKING_VISITOR_COMPANY_MAX',
            'BOOKING_VISITOR_MESSAGE_MAX',
        ] as const) {
            assert.equal(frontend[key], bookingConstants[key], key);
        }
        const constants = readFileSync(path.join(FRONTEND_SRC, 'config/constants.ts'), 'utf8');
        assert.ok(constants.includes("BOOK: (slug: string) => `/book/${encodeURIComponent(slug)}`"), 'ROUTES.BOOK is the DTO path /book/<slug>');
        assert.ok(existsSync(path.join(FRONTEND_SRC, 'app/book/[slug]/page.tsx')), 'the public booking page exists');
    });

    it('frontend types/securityAlert.types.ts matches the security alert rules, statuses and setting (SEC-12)', async () => {
        const frontend = await loadFrontend<{
            SECURITY_ALERT_RULES: readonly string[];
            SECURITY_ALERT_RULE_LABELS: Record<string, string>;
            SECURITY_ALERT_STATUSES: readonly string[];
            ALERT_RULES_SETTING_KEY: string;
            ALERT_RULE_LIMITS: Record<string, { min: number; max: number | null }>;
        }>('types/securityAlert.types.ts');
        assert.deepEqual([...frontend.SECURITY_ALERT_RULES], [...SECURITY_ALERT_RULES]);
        assert.deepEqual(frontend.SECURITY_ALERT_RULE_LABELS, SECURITY_ALERT_RULE_LABELS);
        assert.deepEqual([...frontend.SECURITY_ALERT_STATUSES], [...SECURITY_ALERT_STATUSES]);
        assert.equal(frontend.ALERT_RULES_SETTING_KEY, ALERT_RULES_SETTING.key);
        // The failed sign-ins maximum is the server's sign-in limiter (LOGIN_RATE_LIMIT_MAX): the frontend leaves it to the API.
        const { failedSignInsThreshold, ...limits } = frontend.ALERT_RULE_LIMITS;
        const { failedSignInsThreshold: serverFailed, ...serverLimits } = ALERT_RULE_LIMITS;
        assert.deepEqual(limits, serverLimits);
        assert.equal(failedSignInsThreshold.min, serverFailed.min);
        assert.ok(failedSignInsThreshold.max === null || failedSignInsThreshold.max === serverFailed.max, 'failed sign-ins maximum');
        // The bell opens the Alerts tab (notificationHref), and the email template key is in the frontend union.
        assert.ok(existsSync(path.join(FRONTEND_SRC, `app${AUDIT_LOG_PAGE}/page.tsx`)), 'the Audit Log page exists');
        const emailTypes = readFileSync(path.join(FRONTEND_SRC, 'types/emailAdmin.types.ts'), 'utf8');
        assert.ok(emailTypes.includes("'security_alert'"), 'EmailTemplateKey has security_alert');
        const notificationTypes = readFileSync(path.join(FRONTEND_SRC, 'types/notification.types.ts'), 'utf8');
        assert.ok(notificationTypes.includes(`'${AUDIT_LOG_ENTITY_MODULE}'`), 'NotificationEntityModule has audit-log');
    });

    it('frontend types/systemHealth.types.ts matches the storage thresholds, restore drill checklist and warning setting (DAT-07 / DAT-08)', async () => {
        const frontend = await loadFrontend<{
            STORAGE_WARNING_PERCENT: number;
            STORAGE_CRITICAL_PERCENT: number;
            STORAGE_LIMIT_SOURCES: readonly string[];
            RESTORE_DRILL_STEPS: readonly { key: string; label: string }[];
            RESTORE_DRILL_RESULT_LABELS: Record<string, string>;
            DRILL_OVERDUE_DAYS: number;
            RESTORE_MINUTES_MAX: number;
            RESTORE_DRILL_MIN_DAY: string;
            HEALTH_WARNINGS_SETTING_KEY: string;
            HEALTH_WARNING_LIMITS: Record<string, { min: number; max: number }>;
            SYSTEM_HEALTH_TABS: readonly string[];
        }>('types/systemHealth.types.ts');
        assert.equal(frontend.STORAGE_WARNING_PERCENT, STORAGE_WARNING_PERCENT);
        assert.equal(frontend.STORAGE_CRITICAL_PERCENT, STORAGE_CRITICAL_PERCENT);
        assert.deepEqual([...frontend.STORAGE_LIMIT_SOURCES], [...STORAGE_LIMIT_SOURCES]);
        assert.deepEqual(
            frontend.RESTORE_DRILL_STEPS.map((s) => ({ key: s.key, label: s.label })),
            RESTORE_DRILL_STEPS.map((s) => ({ key: s.key, label: s.label })),
        );
        assert.deepEqual(Object.keys(frontend.RESTORE_DRILL_RESULT_LABELS), [...RESTORE_DRILL_RESULTS]);
        assert.equal(frontend.DRILL_OVERDUE_DAYS, DRILL_OVERDUE_DAYS);
        assert.equal(frontend.RESTORE_MINUTES_MAX, RESTORE_DRILL_LIMITS.restoreMinutes.max);
        assert.equal(frontend.RESTORE_DRILL_MIN_DAY, RESTORE_DRILL_LIMITS.earliestDate);
        assert.equal(frontend.HEALTH_WARNINGS_SETTING_KEY, HEALTH_WARNINGS_SETTING.key);
        assert.deepEqual(frontend.HEALTH_WARNING_LIMITS, HEALTH_WARNING_LIMITS);
        assert.deepEqual([...frontend.SYSTEM_HEALTH_TABS], [...SYSTEM_HEALTH_TABS]);
        // The bell opens the page (notificationHref), and the email template key is in the frontend union.
        assert.ok(existsSync(path.join(FRONTEND_SRC, `app${SYSTEM_HEALTH_PAGE}/page.tsx`)), 'the System Health page exists');
        const constants = readFileSync(path.join(FRONTEND_SRC, 'config/constants.ts'), 'utf8');
        assert.ok(constants.includes(`ADMIN_SYSTEM_HEALTH: '${SYSTEM_HEALTH_PAGE}'`), 'ROUTES.ADMIN_SYSTEM_HEALTH');
        const emailTypes = readFileSync(path.join(FRONTEND_SRC, 'types/emailAdmin.types.ts'), 'utf8');
        assert.ok(emailTypes.includes("'system_health'"), 'EmailTemplateKey has system_health');
        const notificationTypes = readFileSync(path.join(FRONTEND_SRC, 'types/notification.types.ts'), 'utf8');
        assert.ok(notificationTypes.includes(`'${SYSTEM_HEALTH_ENTITY_MODULE}'`), 'NotificationEntityModule has system-health');
    });

    it('frontend types/webForm.types.ts matches the web forms API (SAL-05)', async () => {
        const frontend = await loadFrontend<{
            WEB_FORM_NAME_KEY: string;
            WEB_FORM_MESSAGE_KEY: string;
            WEB_FORM_CUSTOM_PREFIX: string;
            WEB_FORM_MAX_FIELDS: number;
            WEB_FORM_SUBMISSION_KEEP_DAYS: number;
            WEB_FORM_SUBMISSION_OUTCOMES: readonly string[];
            WEB_FORM_ERROR_CODES: Record<string, string>;
        }>('types/webForm.types.ts');
        assert.equal(frontend.WEB_FORM_NAME_KEY, webFormFields.NAME_KEY);
        assert.equal(frontend.WEB_FORM_MESSAGE_KEY, webFormFields.MESSAGE_KEY);
        assert.equal(frontend.WEB_FORM_CUSTOM_PREFIX, webFormFields.CUSTOM_PREFIX);
        assert.equal(frontend.WEB_FORM_MAX_FIELDS, webFormFields.MAX_FORM_FIELDS);
        assert.equal(frontend.WEB_FORM_SUBMISSION_KEEP_DAYS, SUBMISSION_KEEP_DAYS);
        assert.deepEqual([...frontend.WEB_FORM_SUBMISSION_OUTCOMES], [...SUBMISSION_OUTCOMES]);
        assert.deepEqual(frontend.WEB_FORM_ERROR_CODES, WEB_FORM_ERROR_CODES);
        const emailTypes = readFileSync(path.join(FRONTEND_SRC, 'types/emailAdmin.types.ts'), 'utf8');
        for (const key of EMAIL_TEMPLATE_KEYS) assert.ok(emailTypes.includes(`'${key}'`), `EmailTemplateKey has ${key}`);
        const proxy = readFileSync(path.join(FRONTEND_SRC, 'proxy.ts'), 'utf8');
        assert.ok(proxy.includes('web-forms'), 'the public web form page is open to signed-out visitors');
        assert.ok(existsSync(path.join(FRONTEND_SRC, 'app/web-forms/[slug]/page.tsx')), 'the public web form page exists');
    });

    it('frontend types/recycleBin.types.ts matches the recycle bin setting (DAT-06)', async () => {
        const frontend = await loadFrontend<{ RECYCLE_BIN_SETTING_KEY: string; PURGE_AFTER_DAYS: { min: number; max: number } }>('types/recycleBin.types.ts');
        assert.equal(frontend.RECYCLE_BIN_SETTING_KEY, RECYCLE_BIN_SETTING.key);
        assert.deepEqual(frontend.PURGE_AFTER_DAYS, PURGE_AFTER_DAYS);
    });

    it('frontend types/businessHours.types.ts matches the business hours setting (ORG-02)', async () => {
        const frontend = await loadFrontend<{
            BUSINESS_HOURS_SETTING_KEY: string;
            MAX_WINDOWS_PER_DAY: number;
            WEEKDAYS: readonly string[];
            defaultBusinessHours: () => unknown;
        }>('types/businessHours.types.ts');
        assert.equal(frontend.BUSINESS_HOURS_SETTING_KEY, BUSINESS_HOURS_SETTING.key);
        assert.equal(frontend.MAX_WINDOWS_PER_DAY, MAX_WINDOWS_PER_DAY);
        assert.deepEqual([...frontend.WEEKDAYS], [...WEEKDAYS]);
        assert.deepEqual(frontend.defaultBusinessHours(), defaultBusinessHours());
    });
    it('frontend types/pulse.types.ts matches the Pulse setting (CRM-685)', async () => {
        const frontend = await loadFrontend<Record<string, unknown>>('types/pulse.types.ts');
        assert.equal(frontend.PULSE_SETTING_KEY, pulseSetting.PULSE_SETTING.key);
        for (const choices of ['IDLE_AFTER_CHOICES', 'ATTENTION_IDLE_CHOICES', 'ATTENTION_LATE_CHOICES', 'ATTENTION_ON_TIME_CHOICES', 'DETAIL_DAYS_CHOICES', 'LOCATION_EVERY_CHOICES', 'LOCATION_DAYS_CHOICES'] as const) {
            assert.deepEqual(frontend[choices], pulseSetting[choices], choices);
        }
    });
    it('frontend types/role.types.ts has the Pulse rights of a role (CRM-711)', async () => {
        const frontend = await loadFrontend<{ PULSE_VIEWS: readonly string[] }>('types/role.types.ts');
        assert.deepEqual([...frontend.PULSE_VIEWS], [...PULSE_VIEWS]);
    });

    it('frontend types/currency.types.ts matches the currencies setting and rate sources (ORG-04)', async () => {
        const frontend = await loadFrontend<{
            CURRENCIES_SETTING_KEY: string;
            RATE_SOURCES: readonly string[];
            RATE_SOURCE_LABELS: Record<string, string>;
            REFRESH_HOURS: readonly number[];
            defaultCurrencySettings: () => unknown;
        }>('types/currency.types.ts');
        assert.equal(frontend.CURRENCIES_SETTING_KEY, CURRENCIES_SETTING.key);
        assert.deepEqual([...frontend.RATE_SOURCES], [...RATE_SOURCES]);
        assert.deepEqual(frontend.RATE_SOURCE_LABELS, RATE_SOURCE_LABELS);
        assert.deepEqual([...frontend.REFRESH_HOURS], [...REFRESH_HOURS]);
        assert.deepEqual(frontend.defaultCurrencySettings(), defaultCurrencySettings());
    });
    it('frontend lib/currencies.ts matches the currency catalog (ORG-04)', async () => {
        const frontend = await loadFrontend<{
            BASE_CURRENCY: string;
            CURRENCY_CATALOG: readonly { code: string; name: string; symbol: string }[];
            MAX_EXCHANGE_RATE: number;
            EXCHANGE_RATE_DECIMALS: number;
            SMALL_RATE_DECIMALS: number;
            roundRate: (value: number) => number;
        }>('lib/currencies.ts');
        assert.equal(frontend.BASE_CURRENCY, BASE_CURRENCY);
        assert.deepEqual(
            frontend.CURRENCY_CATALOG.map((c) => ({ code: c.code, name: c.name, symbol: c.symbol })),
            CURRENCY_CATALOG.map((c) => ({ code: c.code, name: c.name, symbol: c.symbol })),
        );
        assert.equal(frontend.MAX_EXCHANGE_RATE, MAX_EXCHANGE_RATE);
        assert.equal(frontend.EXCHANGE_RATE_DECIMALS, EXCHANGE_RATE_DECIMALS);
        assert.equal(frontend.SMALL_RATE_DECIMALS, SMALL_RATE_DECIMALS);
        for (const rate of [84.251234, 1, 0.999999, 0.0053219, 0.56789123, 1234.567]) assert.equal(frontend.roundRate(rate), roundRate(rate));
    });
    it('frontend types/autoAssignment.types.ts matches the auto-assignment setting and methods (AUT-02)', async () => {
        const frontend = await loadFrontend<{
            AUTO_ASSIGNMENT_SETTING_KEY: string;
            AUTO_ASSIGN_MODULES: readonly string[];
            ASSIGN_METHODS: readonly string[];
            ASSIGN_METHOD_LABELS: Record<string, string>;
            defaultAutoAssignment: () => unknown;
        }>('types/autoAssignment.types.ts');
        assert.equal(frontend.AUTO_ASSIGNMENT_SETTING_KEY, AUTO_ASSIGNMENT_SETTING.key);
        assert.deepEqual([...frontend.AUTO_ASSIGN_MODULES], [...AUTO_ASSIGN_MODULES]);
        assert.deepEqual([...frontend.ASSIGN_METHODS], [...ASSIGN_METHODS]);
        assert.deepEqual(frontend.ASSIGN_METHOD_LABELS, ASSIGN_METHOD_LABELS);
        assert.deepEqual(frontend.defaultAutoAssignment(), defaultAutoAssignment());
    });
    it('frontend types/workflow.types.ts matches the workflow modules, triggers, actions and limits (AUT-01)', async () => {
        const frontend = await loadFrontend<Record<string, unknown>>('types/workflow.types.ts');
        assert.deepEqual(frontend.WORKFLOW_MODULES, [...WF.WORKFLOW_MODULES]);
        assert.deepEqual(frontend.WORKFLOW_TRIGGERS, [...WF.WORKFLOW_TRIGGERS]);
        assert.deepEqual(frontend.WORKFLOW_ACTIONS, [...WF.WORKFLOW_ACTIONS]);
        assert.deepEqual(frontend.CONVERT_MODULES, [...WF.CONVERT_MODULES]);
        assert.deepEqual(frontend.DELETED_RECORD_ACTIONS, [...WF.DELETED_RECORD_ACTIONS]);
        assert.deepEqual(frontend.RUN_OUTCOMES, [...WF.RUN_OUTCOMES]);
        for (const key of ['SET_FIELD_SOURCES', 'ASSIGN_MODES', 'WEBHOOK_METHODS', 'CREATE_RECORD_MODULES', 'WAIT_UNITS', 'RUN_BRANCHES'] as const) assert.deepEqual(frontend[key], [...WF[key]], key);
        for (const key of [
            'MAX_ACTIONS',
            'MAX_WATCHED_FIELDS',
            'MAX_DATE_OFFSET_DAYS',
            'MAX_DUE_DAYS',
            'DEFAULT_DAILY_CAP',
            'MAX_DAILY_CAP',
            'MAX_NOTIFY_USERS',
            'MAX_NOTIFY_ROLES',
            'MAX_EMAIL_ADDRESSES',
            'MAX_ROUND_ROBIN_USERS',
            'MAX_WEBHOOK_HEADERS',
            'MAX_TODAY_OFFSET_DAYS',
            'MAX_CREATE_FIELDS',
            'MAX_WAIT_HOURS',
            'MAX_WAIT_DAYS',
            'MAX_MANUAL_RECORDS',
        ] as const)
            assert.equal(frontend[key], WF[key], key);
    });
    it('frontend types/approval.types.ts and the Approvals page match the approval modules, steps, statuses and limits (AUT-03)', async () => {
        const frontend = await loadFrontend<Record<string, unknown>>('types/approval.types.ts');
        assert.equal(frontend.APPROVALS_SETTING_KEY, APPROVALS_SETTING.key);
        for (const key of ['APPROVAL_MODULES', 'STEP_MODES', 'WHEN_NOBODY', 'REQUEST_STATUSES', 'TASK_SOURCES', 'APPROVAL_STATUS_VALUES', 'HOLD_ACTIONS'] as const) assert.deepEqual(frontend[key], [...AP[key]], key);
        assert.deepEqual(frontend.MODULE_HOLDS, AP.MODULE_HOLDS, 'MODULE_HOLDS');
        for (const key of ['APPROVAL_STATUS_FIELD', 'APPROVAL_STATUS_LABEL'] as const) assert.equal(frontend[key], AP[key], key);
        for (const key of ['MAX_STEPS', 'MAX_STEP_USERS', 'MAX_STEP_ROLES', 'MAX_STEP_GROUPS', 'MAX_WAIT_HOURS'] as const) assert.equal(frontend[key], AP[key], key);
        // Approval notifications open this page.
        const constants = readFileSync(path.join(FRONTEND_SRC, 'config/constants.ts'), 'utf8');
        assert.ok(constants.includes(`APPROVALS: '${AP.APPROVALS_PAGE}'`), 'ROUTES.APPROVALS');
        assert.ok(existsSync(path.join(FRONTEND_SRC, `app${AP.APPROVALS_PAGE}/page.tsx`)), 'the Approvals page');
    });
    it('frontend types/discountPolicy.types.ts matches the discount policy setting and default (CRM-696)', async () => {
        const frontend = await loadFrontend<Record<string, unknown> & { defaultDiscountPolicy: () => unknown }>('types/discountPolicy.types.ts');
        assert.equal(frontend.DISCOUNT_POLICY_SETTING_KEY, DISCOUNT_POLICY_SETTING.key);
        assert.deepEqual(frontend.defaultDiscountPolicy(), DP.defaultDiscountPolicy());
    });
    it('frontend types/reportSchedule.types.ts matches the scheduled report targets, formats, frequencies and limits (RPT-04)', async () => {
        const frontend = await loadFrontend<Record<string, unknown>>('types/reportSchedule.types.ts');
        for (const key of ['SCHEDULE_TARGETS', 'REPORT_SOURCES', 'SCHEDULE_FORMATS', 'SCHEDULE_FREQUENCIES', 'RUN_OUTCOMES'] as const) assert.deepEqual(frontend[key], [...RS[key]], key);
        for (const key of ['LAST_DAY_OF_MONTH', 'MAX_MONTH_DAY', 'MAX_SCHEDULES_PER_USER', 'MAX_RECIPIENT_USERS', 'MAX_RECIPIENT_ROLES'] as const) assert.equal(frontend[key], RS[key], key);
    });
    it('frontend types/dashboardScreens.types.ts is the text of the dashboard screens contract, and the widget library has the same keys', async () => {
        const text = (file: string) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
        assert.equal(text(path.join(FRONTEND_SRC, 'types/dashboardScreens.types.ts')), text(path.resolve(import.meta.dirname, '../modules/dashboards/screens/screen.types.ts')));
        const { BUILT_IN_WIDGET_KEYS: frontendKeys } = await loadFrontend<{ BUILT_IN_WIDGET_KEYS: readonly string[] }>('types/dashboard.types.ts');
        assert.deepEqual(frontendKeys, [...BUILT_IN_WIDGET_KEYS]);
    });
    it('frontend types/pulseScreens.types.ts is the text of the Pulse screens contract (CRM-688)', () => {
        const text = (file: string) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
        assert.equal(text(path.join(FRONTEND_SRC, 'types/pulseScreens.types.ts')), text(path.resolve(import.meta.dirname, '../modules/pulse/pulse.types.ts')));
    });
    it('frontend types/pulseLocation.types.ts is the text of the Pulse location contract (CRM-728)', () => {
        const text = (file: string) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
        assert.equal(text(path.join(FRONTEND_SRC, 'types/pulseLocation.types.ts')), text(path.resolve(import.meta.dirname, '../modules/pulse/location/location.types.ts')));
    });
    it('frontend types/customer360.types.ts is the text of the Customer 360 contract (CRM-717)', () => {
        const text = (file: string) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
        assert.equal(text(path.join(FRONTEND_SRC, 'types/customer360.types.ts')), text(path.resolve(import.meta.dirname, '../modules/customer-360/customer360.types.ts')));
    });
    it('frontend types/employee360.types.ts is the text of the Employee 360 contract (CRM-744)', () => {
        const text = (file: string) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
        assert.equal(text(path.join(FRONTEND_SRC, 'types/employee360.types.ts')), text(path.resolve(import.meta.dirname, '../modules/employee-360/employee360.types.ts')));
    });
    it('frontend types/integration.types.ts matches the connector catalog (INT-07)', async () => {
        const frontend = await loadFrontend<{
            CONNECTOR_CATEGORIES: readonly string[];
            CONNECTOR_CATEGORY_LABELS: Record<string, string>;
            HUB_CONNECTORS: readonly string[];
            INDIAMART_QUERY_TYPES: readonly string[];
            INDIAMART_QUERY_TYPE_LABELS: Record<string, string>;
            PULL_MINUTES_MIN: number;
            PULL_MINUTES_MAX: number;
            PRODUCT_MAP_MAX: number;
            defaultIndiamartSettings: () => unknown;
        }>('types/integration.types.ts');
        assert.deepEqual([...frontend.CONNECTOR_CATEGORIES], [...CONNECTOR_CATEGORIES]);
        assert.deepEqual(frontend.CONNECTOR_CATEGORY_LABELS, CONNECTOR_CATEGORY_LABELS);
        assert.deepEqual([...frontend.HUB_CONNECTORS], [...HUB_CONNECTORS]);
        // IndiaMART settings (INT-01).
        assert.deepEqual([...frontend.INDIAMART_QUERY_TYPES], [...INDIAMART_QUERY_TYPES]);
        assert.deepEqual(frontend.INDIAMART_QUERY_TYPE_LABELS, INDIAMART_QUERY_TYPE_LABELS);
        assert.deepEqual([frontend.PULL_MINUTES_MIN, frontend.PULL_MINUTES_MAX, frontend.PRODUCT_MAP_MAX], [PULL_MINUTES_MIN, PULL_MINUTES_MAX, PRODUCT_MAP_MAX]);
        assert.deepEqual(frontend.defaultIndiamartSettings(), defaultIndiamartSettings());
    });
});
