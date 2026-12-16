import type { prisma, TransactionClient } from '../../config/prisma.js';
import { isGstRegistrationType } from '../shared/registrationType.js';
import type { DupModule } from './core/rules.js';

/**
 * Duplicate rules (DAT-01): reading the rule fields of a record, from a write's input, a DTO or a stored row.
 */

type Db = TransactionClient | typeof prisma;

/** A record's links a lead conversion made: never reported as duplicates of that lead. */
export interface ConversionLinks {
    convertedContactId?: string | null;
    convertedOrganizationId?: string | null;
}

const asObject = (value: unknown): Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/**
 * The rule fields of an input, DTO or row: its own values by key (the fixed catalog's fields and any other form field
 * a "Same value" rule may be on, CRM-462), plus its custom fields (`customFields`, by their `cf_` keys). Emails may be a
 * string, a list of strings or a list of `{ email }`. A lead's or organization's GST Number counts only for a GST
 * registration type (as `gstFor` stores it) when the source says which type it is.
 */
export function subjectValues(module: DupModule, source: unknown): Record<string, unknown> {
    const record = asObject(source);
    const values: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(asObject(record.customFields))) {
        if (value !== undefined) values[field] = value;
    }
    for (const [field, value] of Object.entries(record)) {
        if (field !== 'customFields' && value !== undefined) values[field] = value;
    }
    if ((module === 'organizations' || module === 'leads') && 'registrationType' in record && !isGstRegistrationType(record.registrationType as string | null | undefined)) {
        values.gstNumber = null;
    }
    return values;
}

/** The conversion links a lead source carries (input, DTO or row), if any. */
export function conversionLinksOf(source: unknown): ConversionLinks {
    const record = asObject(source);
    const pick = (key: string) => (typeof record[key] === 'string' && record[key] ? (record[key] as string) : null);
    return { convertedContactId: pick('convertedContactId'), convertedOrganizationId: pick('convertedOrganizationId') };
}

export interface StoredRecordValues {
    values: Record<string, unknown>;
    owner: { assignedTo: string | null; createdBy: string | null };
    isDeleted: boolean;
    links: ConversionLinks;
}

const emailList = { select: { email: true }, orderBy: { sortOrder: 'asc' } } as const;
const flat = (rows: { email: string }[]) => rows.map((r) => r.email);

/** A JSON column's value (custom data, a multi-select's list), or null when it is blank or malformed. */
function parseJson(text: unknown): unknown {
    if (typeof text !== 'string' || !text.trim()) return null;
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

/** Built-in multi-selects stored as a JSON list in a column of another name. */
export const LIST_COLUMNS: Partial<Record<DupModule, Record<string, string>>> = {
    leads: { productCategory: 'productCategoryJson' },
    contacts: { communicationType: 'communicationTypeJson' },
};

/** A stored row's values by form field key: its columns, its lists, and its custom fields (by `cf_` key). */
function rowValues(module: DupModule, row: Record<string, unknown>): Record<string, unknown> {
    const { customDataJson, ...columns } = row;
    const custom = asObject(parseJson(customDataJson));
    const values: Record<string, unknown> = { ...custom, ...columns };
    for (const [field, column] of Object.entries(LIST_COLUMNS[module] ?? {})) values[field] = parseJson(row[column]);
    return values;
}

/**
 * The rule fields of a stored record (deleted or not) plus its owner columns, or null when there is none. Used on
 * restore (the values are the stored ones) and by the check endpoint on edit (the stored values are `previous`).
 * Every column is read, so a "Same value" rule on any form field (CRM-462) finds its value.
 */
export async function loadRecordValues(db: Db, module: DupModule, id: string): Promise<StoredRecordValues | null> {
    switch (module) {
        case 'leads': {
            const row = await db.lead.findUnique({ where: { id }, include: { emailAddress: emailList } });
            if (!row) return null;
            const { emailAddress, ...rest } = row;
            return {
                values: { ...rowValues(module, rest), emailAddress: flat(emailAddress) },
                owner: { assignedTo: rest.assignedTo, createdBy: rest.createdBy },
                isDeleted: rest.isDeleted,
                links: { convertedContactId: rest.convertedContactId, convertedOrganizationId: rest.convertedOrganizationId },
            };
        }
        case 'contacts': {
            const row = await db.contact.findUnique({ where: { id }, include: { emailAddress: emailList } });
            if (!row) return null;
            const { emailAddress, ...rest } = row;
            return { values: { ...rowValues(module, rest), emailAddress: flat(emailAddress) }, owner: { assignedTo: rest.assignedTo, createdBy: rest.createdBy }, isDeleted: rest.isDeleted, links: {} };
        }
        case 'organizations': {
            const row = await db.organization.findUnique({ where: { id }, include: { corporateEmails: emailList } });
            if (!row) return null;
            const { corporateEmails, ...rest } = row;
            return { values: { ...rowValues(module, rest), corporateEmails: flat(corporateEmails) }, owner: { assignedTo: rest.assignedTo, createdBy: rest.createdBy }, isDeleted: rest.isDeleted, links: {} };
        }
        case 'referrals': {
            const row = await db.referral.findUnique({ where: { id }, include: { emailAddress: emailList } });
            if (!row) return null;
            const { emailAddress, ...rest } = row;
            return { values: { ...rowValues(module, rest), emailAddress: flat(emailAddress) }, owner: { assignedTo: rest.assignedTo, createdBy: rest.createdBy }, isDeleted: rest.isDeleted, links: {} };
        }
        case 'products': {
            const row = await db.product.findUnique({ where: { id } });
            if (!row) return null;
            return { values: rowValues(module, row), owner: { assignedTo: null, createdBy: row.createdBy }, isDeleted: row.isDeleted, links: {} };
        }
        case 'opportunities': {
            const row = await db.opportunity.findUnique({ where: { id } });
            if (!row) return null;
            return { values: rowValues(module, row), owner: { assignedTo: row.assignedTo, createdBy: row.createdBy }, isDeleted: row.isDeleted, links: {} };
        }
        case 'sub-opportunities': {
            // Its owner columns are the parent opportunity's (its access follows the parent, CRM-477).
            const row = await db.subOpportunity.findUnique({ where: { id }, include: { opportunity: { select: { assignedTo: true, createdBy: true } } } });
            if (!row) return null;
            const { opportunity, ...rest } = row;
            return { values: rowValues(module, rest), owner: { assignedTo: opportunity.assignedTo, createdBy: opportunity.createdBy }, isDeleted: rest.isDeleted, links: {} };
        }
    }
}
