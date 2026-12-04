import type { prisma, TransactionClient } from '../../config/prisma.js';
import { isGstRegistrationType } from '../shared/registrationType.js';
import { FIELD_CATALOG } from './core/catalog.js';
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
 * The rule fields (FIELD_CATALOG keys) of an input, DTO or row. Emails may be a string, a list of strings or a list of
 * `{ email }`. An organization's GSTIN counts only for a GST registration type (as `gstFor` stores it) when the source
 * says which type it is.
 */
export function subjectValues(module: DupModule, source: unknown): Record<string, unknown> {
    const record = asObject(source);
    const values: Record<string, unknown> = {};
    for (const field of Object.keys(FIELD_CATALOG[module])) {
        if (record[field] !== undefined) values[field] = record[field];
    }
    if (module === 'organizations' && 'registrationType' in record && !isGstRegistrationType(record.registrationType as string | null | undefined)) {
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

/**
 * The rule fields of a stored record (deleted or not) plus its owner columns, or null when there is none. Used on
 * restore (the values are the stored ones) and by the check endpoint on edit (the stored values are `previous`).
 */
export async function loadRecordValues(db: Db, module: DupModule, id: string): Promise<StoredRecordValues | null> {
    switch (module) {
        case 'leads': {
            const row = await db.lead.findUnique({
                where: { id },
                select: {
                    mobile: true, otherPhone: true, gstNumber: true, organizationName: true, name: true, assignedTo: true, createdBy: true, isDeleted: true,
                    convertedContactId: true, convertedOrganizationId: true, emailAddress: emailList,
                },
            });
            if (!row) return null;
            const { emailAddress, assignedTo, createdBy, isDeleted, convertedContactId, convertedOrganizationId, ...rest } = row;
            return { values: { ...rest, emailAddress: flat(emailAddress) }, owner: { assignedTo, createdBy }, isDeleted, links: { convertedContactId, convertedOrganizationId } };
        }
        case 'contacts': {
            const row = await db.contact.findUnique({
                where: { id },
                select: { mobile: true, officePhone: true, name: true, assignedTo: true, createdBy: true, isDeleted: true, emailAddress: emailList },
            });
            if (!row) return null;
            const { emailAddress, assignedTo, createdBy, isDeleted, ...rest } = row;
            return { values: { ...rest, emailAddress: flat(emailAddress) }, owner: { assignedTo, createdBy }, isDeleted, links: {} };
        }
        case 'organizations': {
            const row = await db.organization.findUnique({
                where: { id },
                select: { organizationName: true, tradeName: true, gstNumber: true, panNumber: true, assignedTo: true, createdBy: true, isDeleted: true, corporateEmails: emailList },
            });
            if (!row) return null;
            const { corporateEmails, assignedTo, createdBy, isDeleted, ...rest } = row;
            return { values: { ...rest, corporateEmails: flat(corporateEmails) }, owner: { assignedTo, createdBy }, isDeleted, links: {} };
        }
        case 'partnerCompanies': {
            const row = await db.partnerCompany.findUnique({
                where: { id },
                select: { partnerName: true, gstNumber: true, panNumber: true, assignedTo: true, createdBy: true, isDeleted: true },
            });
            if (!row) return null;
            const { assignedTo, createdBy, isDeleted, ...rest } = row;
            return { values: rest, owner: { assignedTo, createdBy }, isDeleted, links: {} };
        }
        case 'referrals': {
            const row = await db.referral.findUnique({
                where: { id },
                select: { mobile: true, name: true, assignedTo: true, createdBy: true, isDeleted: true, emailAddress: emailList },
            });
            if (!row) return null;
            const { emailAddress, assignedTo, createdBy, isDeleted, ...rest } = row;
            return { values: { ...rest, emailAddress: flat(emailAddress) }, owner: { assignedTo, createdBy }, isDeleted, links: {} };
        }
        case 'products': {
            const row = await db.product.findUnique({ where: { id }, select: { productName: true, createdBy: true, isDeleted: true } });
            if (!row) return null;
            const { createdBy, isDeleted, ...rest } = row;
            return { values: rest, owner: { assignedTo: null, createdBy }, isDeleted, links: {} };
        }
    }
}
