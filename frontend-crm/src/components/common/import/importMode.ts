import type { ImportMatchBy } from '@/services/import.service';
import type { ImportEntityConfig, ImportEntityType, ImportFieldDef } from './types';

/**
 * Import update mode (DAT-04 PR B): rows find the existing record they edit by a key (record number, email, mobile,
 * or a partner company's name). Mirrors backend-crm/src/modules/imports/importMatch.ts (IMPORT_MATCH_KEYS, labels).
 */

export type ImportMode = 'add' | 'update';

/** The keys each module can be matched by, in the order offered. Quotations and activities can only be added. */
export const IMPORT_MATCH_KEYS: Readonly<Record<ImportEntityType, readonly ImportMatchBy[]>> = {
    leads: ['number', 'email', 'mobile'],
    contacts: ['number', 'email', 'mobile'],
    organizations: ['number', 'email'],
    products: ['number'],
    opportunities: ['number'],
    tickets: ['number'],
    contracts: ['number'],
    referrals: ['email', 'mobile'],
    'partner-companies': ['name'],
    quotations: [],
    activities: [],
};

/** The import-only column a row's record number comes in (never stored). */
export const RECORD_NUMBER_KEY = 'recordNumber';

const NUMBER_LABELS: Partial<Record<ImportEntityType, string>> = {
    leads: 'Lead Number',
    contacts: 'Contact Number',
    organizations: 'Account Number',
    products: 'Product Code',
    opportunities: 'Opportunity Number',
    tickets: 'Ticket Number',
    contracts: 'Contract Number',
};

const NUMBER_SAMPLES: Partial<Record<ImportEntityType, [string, string]>> = {
    leads: ['LD-0001', 'LD-0002'],
    contacts: ['CON-0001', 'CON-0002'],
    organizations: ['ORG-0001', 'ORG-0002'],
    products: ['PRD-0001', 'PRD-0002'],
    opportunities: ['OPP-0001', 'OPP-0002'],
    tickets: ['TKT-0001', 'TKT-0002'],
    contracts: ['CTR-0001', 'CTR-0002'],
};

/** The field key each key reads (the record number is an import-only column; organizations keep Corporate Emails). */
export function matchFieldKey(entity: ImportEntityType, by: ImportMatchBy): string {
    if (by === 'number') return RECORD_NUMBER_KEY;
    if (by === 'email') return entity === 'organizations' ? 'corporateEmails' : 'emailAddress';
    return by === 'mobile' ? 'mobile' : 'partnerName';
}

/** "Lead Number", "Email", "Mobile", "Partner Name". */
export function matchKeyLabel(entity: ImportEntityType, by: ImportMatchBy): string {
    if (by === 'number') return NUMBER_LABELS[entity] ?? 'Record Number';
    if (by === 'email') return 'Email';
    if (by === 'mobile') return 'Mobile';
    return 'Partner Name';
}

export const canUpdateByImport = (entity: ImportEntityType) => IMPORT_MATCH_KEYS[entity].length > 0;

const BLANK_HINT = /\s*·?\s*Blank → [^·]*$/;

/**
 * The wizard's fields for an update import: the key first (a record number column when matched by number), required;
 * every other field optional, since a blank cell keeps the record's current value. With "Also add rows that match no
 * record", fields the form requires are marked as needed for new rows (the server enforces them on the rows it adds).
 * An update-only import also needs the key on every row. Pure.
 */
export function updateModeConfig(config: ImportEntityConfig, entity: ImportEntityType, by: ImportMatchBy, addUnmatched: boolean): ImportEntityConfig {
    const keyField = matchFieldKey(entity, by);
    const label = matchKeyLabel(entity, by);
    const fields: ImportFieldDef[] = config.fields
        .filter((f) => f.key !== RECORD_NUMBER_KEY)
        .map((f) => {
            if (f.key === keyField) return { ...f, required: !addUnmatched, hint: 'Finds the record to update' };
            const base = (f.hint ?? '').replace(BLANK_HINT, '');
            const notes = [base, addUnmatched && f.required ? 'Needed for new rows' : '', 'Blank keeps the current value'].filter(Boolean);
            return { ...f, required: false, hint: notes.join(' · ') };
        });
    if (by === 'number') {
        const singular = config.singular.toLowerCase();
        fields.unshift({
            key: RECORD_NUMBER_KEY,
            label,
            required: !addUnmatched,
            aliases: ['number', 'record number', 'code', 'id', `${singular} number`, `${singular} no`, `${singular} code`, `${singular} id`, label.toLowerCase()],
            sample: NUMBER_SAMPLES[entity] ?? ['', ''],
            hint: 'Finds the record to update',
            importOnly: true,
        });
    }
    // An update row runs the edit form's rules on the server; the create form's cross-field rules don't apply.
    return { ...config, fields, rowRules: undefined };
}

/** The key field of an update import (mapped on the mapping step). */
export const matchFieldOf = (config: ImportEntityConfig, entity: ImportEntityType, by: ImportMatchBy): ImportFieldDef | undefined =>
    config.fields.find((f) => f.key === matchFieldKey(entity, by));
