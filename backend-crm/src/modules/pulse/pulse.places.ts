import { normalizePage } from '../../services/auditContext.js';

/**
 * Which part of the CRM a screen is, and which record it shows (Pulse, CRM-686). Pure; unit tested in pulse.places.test.ts.
 * Frontend `components/pulse/places.ts` names the parts.
 */

/** The modules whose records have a page of their own at `/<module>/<id>`. */
export const RECORD_MODULES = [
    'leads',
    'opportunities',
    'sub-opportunities',
    'quotations',
    'organizations',
    'contacts',
    'tickets',
    'contracts',
    'development-projects',
    'activities',
    'documents',
    'products',
    'referrals',
] as const;
export type RecordModule = (typeof RECORD_MODULES)[number];

export const isRecordModule = (value: string): value is RecordModule => (RECORD_MODULES as readonly string[]).includes(value);

/** The other parts of the CRM that have a name; any other page is `other`. */
export const OTHER_PLACES = ['dashboard', 'calendar', 'reports', 'approvals', 'pulse', 'admin', 'email-templates', 'booking-links', 'search', 'profile'] as const;
export const OTHER = 'other';

export interface Place {
    page: string;
    module: string;
    recordId: string | null;
}

export interface OpenRecord {
    module: string;
    id: string;
}

/** Column size of PulseSpan.page. */
const PAGE_MAX = 200;
const RECORD_ID = /^[A-Za-z0-9-]{1,64}$/;
/** What stands where a record's id does, on a page that shows none. */
const NOT_RECORDS = new Set(['new', 'health']);

/**
 * The place of a screen: its path, and the record shown on top of it in a drawer (`record`), which is what the person
 * looks at. With `pages` off only that the CRM is in use.
 */
export function placeOf(page: string, record: OpenRecord | null | undefined, pages = true): Place {
    if (!pages) return { page: '/', module: OTHER, recordId: null };
    const path = (normalizePage(page) ?? '/').slice(0, PAGE_MAX);
    if (record && isRecordModule(record.module) && RECORD_ID.test(record.id)) return { page: path, module: record.module, recordId: record.id };
    const [first = '', second = ''] = path.split('/').slice(1);
    if (isRecordModule(first)) return { page: path, module: first, recordId: second && !NOT_RECORDS.has(second) && RECORD_ID.test(second) ? second : null };
    return { page: path, module: (OTHER_PLACES as readonly string[]).includes(first) ? first : OTHER, recordId: null };
}
