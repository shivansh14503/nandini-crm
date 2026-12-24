import type { prisma, TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { CONVERTED_STATUS } from '../leads/lead.validator.js';
import { normaliseValues, phoneMatchVariants } from '../duplicates/match/normalise.js';
import { canAccessRecord, type PermissionModule } from '../shared/accessControl.js';
import { lockedParentIds, PARENT_LOCKED_MESSAGE } from '../sub-opportunities/subOpportunity.core.js';
import type { ImportEntity, ImportRow } from './import.processor.js';

/**
 * Import update mode (DAT-04 PR B): finds the one existing record each row updates, by a key the admin picks (record
 * number, email or mobile). An exact lookup in the import's own module, unlike the
 * duplicate rules (DAT-01), which still run on every write. A row updates a record only when exactly one live record
 * the importer can see and edit has its key; anything else fails the row with a reason that names no record the
 * importer can't open. Mirrored by IMPORT_MATCH_KEYS in frontend-crm/src/components/common/import/types.ts.
 */

export const IMPORT_MATCH_BY = ['number', 'email', 'mobile'] as const;
export type ImportMatchBy = (typeof IMPORT_MATCH_BY)[number];

/** The import-only cell a row's record number comes in (never a form field, never stored). */
export const RECORD_NUMBER_KEY = 'recordNumber';

type Model = 'lead' | 'contact' | 'organization' | 'product' | 'opportunity' | 'ticket' | 'contract' | 'referral';

interface MatchTable {
    model: Model;
    /** The record number column (`number` key). */
    code?: string;
    /** The column shown as the record's name. */
    name: string;
    /** The owner column; null for modules without an owner (products: module Edit is enough). */
    owner: 'assignedTo' | null;
    /** The EntityEmail relation (`email` key). */
    email?: 'lead' | 'contact' | 'organization' | 'referral';
    /** The mobile column (`mobile` key). */
    mobile?: 'mobile';
    /** Records can be merged into another (DAT-02). */
    mergeable?: boolean;
    permission: PermissionModule;
    /** "lead", "contact"… in messages. */
    singular: string;
    /** "Lead Number"… in messages. */
    numberLabel?: string;
}

const TABLES: Partial<Record<ImportEntity, MatchTable>> = {
    leads: { model: 'lead', code: 'leadCode', name: 'name', owner: 'assignedTo', email: 'lead', mobile: 'mobile', mergeable: true, permission: 'leads', singular: 'lead', numberLabel: 'Lead Number' },
    contacts: { model: 'contact', code: 'contactCode', name: 'name', owner: 'assignedTo', email: 'contact', mobile: 'mobile', mergeable: true, permission: 'contacts', singular: 'contact', numberLabel: 'Contact Number' },
    organizations: { model: 'organization', code: 'accountCode', name: 'organizationName', owner: 'assignedTo', email: 'organization', mergeable: true, permission: 'organizations', singular: 'organization', numberLabel: 'Account Number' },
    products: { model: 'product', code: 'productCode', name: 'productName', owner: null, permission: 'products', singular: 'product', numberLabel: 'Product Code' },
    opportunities: { model: 'opportunity', code: 'opportunityCode', name: 'organizationName', owner: 'assignedTo', permission: 'opportunities', singular: 'opportunity', numberLabel: 'Opportunity Number' },
    tickets: { model: 'ticket', code: 'ticketNumber', name: 'ticketSubject', owner: 'assignedTo', permission: 'tickets', singular: 'ticket', numberLabel: 'Ticket Number' },
    contracts: { model: 'contract', code: 'contractNumber', name: 'contractTitle', owner: 'assignedTo', permission: 'contracts', singular: 'contract', numberLabel: 'Contract Number' },
    referrals: { model: 'referral', name: 'name', owner: 'assignedTo', email: 'referral', mobile: 'mobile', permission: 'referrals', singular: 'referral' },
};

/** The keys each module can be matched by, in the order the wizard offers them. Quotations, activities, sub-opportunities and documents: none (create-only). */
export const IMPORT_MATCH_KEYS: Readonly<Record<ImportEntity, readonly ImportMatchBy[]>> = {
    leads: ['number', 'email', 'mobile'],
    contacts: ['number', 'email', 'mobile'],
    organizations: ['number', 'email'],
    products: ['number'],
    opportunities: ['number'],
    tickets: ['number'],
    contracts: ['number'],
    referrals: ['email', 'mobile'],
    quotations: [],
    activities: [],
    'sub-opportunities': [],
    documents: [],
};

export const matchTable = (entity: ImportEntity): MatchTable | undefined => TABLES[entity];

/** "Lead Number", "Email", "Mobile": the key as the wizard names it. */
export function matchKeyLabel(entity: ImportEntity, by: ImportMatchBy): string {
    if (by === 'number') return TABLES[entity]?.numberLabel ?? 'Record Number';
    if (by === 'email') return 'Email';
    return 'Mobile';
}

/** "Leads can be matched by Lead Number, Email or Mobile." / "Quotations can't be updated by import." */
export function matchKeysText(entity: ImportEntity, plural: string): string {
    const keys = IMPORT_MATCH_KEYS[entity].map((by) => matchKeyLabel(entity, by));
    if (keys.length === 0) return `${plural} can't be updated by import, only added.`;
    const list = keys.length === 1 ? keys[0] : `${keys.slice(0, -1).join(', ')} or ${keys[keys.length - 1]}`;
    return `${plural} can be matched by ${list}.`;
}

/** The record a row updates, as matched. */
export interface MatchedRecord {
    id: string;
    code: string | null;
    name: string;
}

export type RowMatch =
    | { kind: 'one'; record: MatchedRecord }
    /** No record has the key (update-only: skipped; with "Also add": created). */
    | { kind: 'none'; reason: string }
    /** The row gives no key. */
    | { kind: 'blank'; reason: string }
    /** Anything that fails the row. */
    | { kind: 'fail'; reason: string };

/** A row's key, normalised for comparing: '' when blank, null when it can't be a key (an invalid mobile number). */
export function rowKey(by: ImportMatchBy, values: Record<string, string>): string | null {
    const raw = by === 'number' ? values[RECORD_NUMBER_KEY] : by === 'email' ? (values.emailAddress || values.corporateEmails || values.email) : values.mobile;
    const cell = (raw ?? '').trim();
    if (!cell) return '';
    if (by === 'email') return normaliseValues('email', cell.split(/[,;]/)[0] ?? '')[0]?.key ?? '';
    if (by === 'mobile') return normaliseValues('phone', cell)[0]?.key ?? null;
    // Record numbers: the SQL collation compares case-insensitively.
    return cell.toLowerCase();
}

/** The row's key as written, for messages. */
function keyCell(by: ImportMatchBy, values: Record<string, string>): string {
    const raw = by === 'number' ? values[RECORD_NUMBER_KEY] : by === 'email' ? (values.emailAddress || values.corporateEmails || values.email) : values.mobile;
    return (raw ?? '').trim();
}

type Db = TransactionClient | typeof prisma;
type Row = Record<string, unknown>;
interface Delegate {
    findMany(args: object): Promise<Row[]>;
}
const delegate = (db: Db, model: Model): Delegate => (db as unknown as Record<string, Delegate>)[model];
const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** Keys per query: well under SQL Server's 2,100 parameters (a mobile has up to 5 stored forms). */
const KEYS_PER_QUERY = 1_000;
const MOBILES_PER_QUERY = 300;

function chunks<T>(items: readonly T[], size: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
    return out;
}

function selectFor(t: MatchTable): Record<string, true> {
    const select: Record<string, true> = { id: true, createdBy: true, isDeleted: true, [t.name]: true };
    if (t.code) select[t.code] = true;
    if (t.owner) select[t.owner] = true;
    if (t.mergeable) select.mergedIntoId = true;
    if (t.model === 'lead') select.status = true;
    return select;
}

/** The live, not converted (leads) records holding each key. */
async function readCandidates(db: Db, t: MatchTable, by: ImportMatchBy, keys: string[]): Promise<Map<string, Row[]>> {
    const byKey = new Map<string, Row[]>();
    const add = (key: string, row: Row) => {
        const list = byKey.get(key) ?? [];
        if (!list.some((r) => r.id === row.id)) list.push(row);
        byKey.set(key, list);
    };
    if (keys.length === 0) return byKey;
    const live: Row = { isDeleted: false, ...(t.model === 'lead' ? { status: { not: CONVERTED_STATUS } } : {}) };

    if (by === 'number') {
        // No `isDeleted` filter: a deleted or merged record is named in the row's reason instead of "no match".
        const column = t.code;
        if (!column) return byKey;
        for (const part of chunks(keys, KEYS_PER_QUERY)) {
            const rows = await delegate(db, t.model).findMany({ where: { [column]: { in: part } }, select: selectFor(t) });
            for (const row of rows) add(String(row[column] ?? '').trim().toLowerCase(), row);
        }
    } else if (by === 'email') {
        if (!t.email) return byKey;
        const relation = t.email;
        for (const part of chunks(keys, KEYS_PER_QUERY)) {
            const rows = (await db.entityEmail.findMany({
                where: { email: { in: part }, [relation]: { is: live } },
                select: { email: true, [relation]: { select: selectFor(t) } },
            } as Parameters<typeof db.entityEmail.findMany>[0])) as unknown as Row[];
            for (const row of rows) {
                const owner = row[relation] as Row | null;
                if (owner) add(String(row.email).trim().toLowerCase(), owner);
            }
        }
    } else if (by === 'mobile') {
        if (!t.mobile) return byKey;
        for (const part of chunks(keys, MOBILES_PER_QUERY)) {
            const variantsOf = part.map((key) => ({ key, variants: phoneMatchVariants(key) }));
            const wanted = [...new Set(variantsOf.flatMap((x) => x.variants))];
            const rows = await delegate(db, t.model).findMany({ where: { ...live, [t.mobile]: { in: wanted } }, select: selectFor(t) });
            for (const row of rows) {
                const stored = str(row[t.mobile]);
                for (const x of variantsOf) if (stored && x.variants.includes(stored)) add(x.key, row);
            }
        }
    }
    return byKey;
}

/** The record numbers of merge survivors, to name them in a merged record's reason. */
async function survivorCodes(db: Db, t: MatchTable, ids: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (!t.code || ids.length === 0) return out;
    for (const part of chunks([...new Set(ids)], KEYS_PER_QUERY)) {
        const rows = await delegate(db, t.model).findMany({ where: { id: { in: part } }, select: { id: true, [t.code]: true } });
        for (const row of rows) out.set(String(row.id), String(row[t.code] ?? ''));
    }
    return out;
}

/**
 * What the import knows across its rows: the keys and records earlier rows used, so two rows never write one record
 * (the second would silently overwrite the first).
 */
export interface MatchFileState {
    /** Normalised key → the first row that used it. */
    keyToRow: Map<string, number>;
    /** Record id → the row that updates it. */
    recordToRow: Map<string, number>;
}

export const newMatchFileState = (): MatchFileState => ({ keyToRow: new Map(), recordToRow: new Map() });

export interface ResolveOptions {
    entity: ImportEntity;
    by: ImportMatchBy;
    user: AuthUser;
    /** Module plural for messages ("leads"). */
    plural?: string;
}

/**
 * The match of each row (by row number), in file order, recording the keys and records used in `state` as it goes.
 * Rows are read in one query per kind of key (per ≤1,000 keys), so a chunk of 25 rows costs one or two reads.
 */
export async function resolveMatches(db: Db, rows: readonly ImportRow[], opts: ResolveOptions, state: MatchFileState): Promise<Map<number, RowMatch>> {
    const { entity, by, user } = opts;
    const t = TABLES[entity];
    const out = new Map<number, RowMatch>();
    if (!t || !IMPORT_MATCH_KEYS[entity].includes(by)) {
        for (const row of rows) out.set(row.rowNumber, { kind: 'fail', reason: `${opts.plural ?? 'These records'} can't be matched by ${matchKeyLabel(entity, by)}.` });
        return out;
    }
    const label = matchKeyLabel(entity, by);
    const keys = rows.map((row) => rowKey(by, row.values));
    const candidates = await readCandidates(db, t, by, [...new Set(keys.filter((k): k is string => Boolean(k)))]);
    const mergedInto = [...candidates.values()].flat().map((row) => str(row.mergedIntoId)).filter((id): id is string => Boolean(id));
    const survivors = await survivorCodes(db, t, mergedInto);
    const lockedParents = t.model === 'opportunity' ? await lockedParentIds(db, user, [...candidates.values()].flat().map((row) => String(row.id))) : new Set<string>();

    rows.forEach((row, i) => {
        const key = keys[i];
        const cell = keyCell(by, row.values);
        if (key === null) {
            out.set(row.rowNumber, { kind: 'fail', reason: `${label} '${cell}' isn't a valid phone number.` });
            return;
        }
        if (key === '') {
            out.set(row.rowNumber, { kind: 'blank', reason: `No ${label} given.` });
            return;
        }
        const earlier = state.keyToRow.get(key);
        if (earlier !== undefined) {
            out.set(row.rowNumber, { kind: 'fail', reason: `Same ${label} as row ${earlier}: one row per record.` });
            return;
        }
        state.keyToRow.set(key, row.rowNumber);

        const found = candidates.get(key) ?? [];
        const live = found.filter((r) => r.isDeleted !== true);
        if (live.length === 0) {
            const gone = found[0];
            const code = gone && t.code ? str(gone[t.code]) : null;
            if (gone && str(gone.mergedIntoId)) {
                const survivor = survivors.get(String(gone.mergedIntoId));
                out.set(row.rowNumber, { kind: 'fail', reason: survivor ? `${code ?? cell} was merged into ${survivor}: use ${survivor}.` : `${code ?? cell} was merged into another ${t.singular}.` });
            } else if (gone) {
                out.set(row.rowNumber, { kind: 'fail', reason: `${code ?? cell} was deleted: restore it first.` });
            } else if (by === 'number') {
                // A new record would get a new number: never created from this row.
                out.set(row.rowNumber, { kind: 'fail', reason: `No ${t.singular} has the ${label} ${cell}.` });
            } else {
                out.set(row.rowNumber, { kind: 'none', reason: `No ${t.singular} has this ${label}.` });
            }
            return;
        }
        if (live.length > 1) {
            const advice = t.code ? ` Use the ${t.numberLabel} instead.` : '';
            out.set(row.rowNumber, { kind: 'fail', reason: `Several ${opts.plural ?? `${t.singular} records`} have this ${label}.${advice}` });
            return;
        }
        const record = live[0];
        const id = String(record.id);
        const owned = { assignedTo: t.owner ? str(record[t.owner]) : null, createdBy: str(record.createdBy) };
        if (t.owner && !canAccessRecord(user, owned, t.permission, 'view')) {
            out.set(row.rowNumber, { kind: 'fail', reason: `This ${label} belongs to a record you can't open.` });
            return;
        }
        const code = t.code ? str(record[t.code]) : null;
        if (t.owner && !canAccessRecord(user, owned, t.permission, 'edit')) {
            out.set(row.rowNumber, { kind: 'fail', reason: `This matches a ${t.singular} you can't edit.` });
            return;
        }
        if (lockedParents.has(id)) {
            out.set(row.rowNumber, { kind: 'fail', reason: PARENT_LOCKED_MESSAGE });
            return;
        }
        if (t.model === 'lead' && str(record.status) === CONVERTED_STATUS) {
            out.set(row.rowNumber, { kind: 'fail', reason: `${code ?? 'This lead'} was converted: update its contact or opportunity instead.` });
            return;
        }
        const earlierRow = state.recordToRow.get(id);
        if (earlierRow !== undefined) {
            out.set(row.rowNumber, { kind: 'fail', reason: `Row ${earlierRow} already updates this ${t.singular}: one row per record.` });
            return;
        }
        state.recordToRow.set(id, row.rowNumber);
        out.set(row.rowNumber, { kind: 'one', record: { id, code, name: str(record[t.name]) ?? '' } });
    });
    return out;
}
