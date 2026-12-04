import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { chunkRecord as contactChunkRecord } from '../contacts/contact.import.js';
import { toContactData } from '../contacts/contact.mapper.js';
import type { ContactInput } from '../contacts/contact.validator.js';
import { TARGET_FIELDS } from '../duplicates/core/catalog.js';
import { chunkRecord as organizationChunkRecord } from '../organizations/organization.import.js';
import { ruleValues, toOrganizationData } from '../organizations/organization.service.js';
import type { OrganizationWriteInput } from '../organizations/organization.validator.js';
import { chunkRecord as productChunkRecord } from '../products/product.import.js';
import { toProductData } from '../products/product.mapper.js';
import type { ProductInput } from '../products/product.validator.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { normalizeEmails, type NormalizedEmail } from '../shared/entityEmails.js';
import { defaultRulesFor, validateModuleRules, type DuplicateRule, type DupModule } from '../duplicates/core/rules.js';
import { findDuplicatesBatch, type ChunkRecord } from '../duplicates/duplicate.batch.js';
import { prismaCandidateSource, type CandidateSource } from '../duplicates/duplicate.candidates.js';
import { enforceDuplicateRules, isDuplicateError } from '../duplicates/duplicate.engine.js';
import { runWithDuplicatePolicy, type OnWarn } from '../duplicates/duplicatePolicy.js';
import { memoryDb, type MemoryRow, type MemoryTables } from '../duplicates/testing/fakes.js';
import { failedRowOutcome, type ImportRowOutcome } from './import.processor.js';

/**
 * DAT-01 PR B, the promise of docs/system-design.md §8.17: an import gives the same outcome per row with the bulk save
 * on (`findDuplicatesBatch`, one read per rule target for a chunk plus the chunk's earlier rows in memory) and off
 * (each row's `enforceDuplicateRules` after the rows before it were saved). Both run the real engine over the real
 * Prisma candidate source, on an in-memory database (`memoryDb`); the bulk side reads it as it was before each chunk.
 * Each new row goes through the production mapping: the writers' own `chunkRecord` over `toContactData` /
 * `toOrganizationData` / `toProductData` and `normalizeEmails` (what a later row of the chunk compares with, and what
 * is stored), and organizations' `ruleValues` (the rule values both paths pass). Same fixture, default rules and an
 * admin rule set, "Skip the row" and "Create it anyway": same outcome, same 409 (code, message, matches) and same
 * acknowledged matches for every row.
 *
 * Not covered here: the rest of the bulk writers (`checkBulkRow`'s order of checks, the inserts, the audit plumbing)
 * and `processImport`'s classification run against a real database only; this test calls `findDuplicatesBatch` and
 * `enforceDuplicateRules` directly. The guard at the end makes a target column a writer leaves out of its
 * `ChunkRecord` fail here.
 */

const admin: AuthUser = { id: 1, username: 'asha', role: 'Super Admin' };
const CHUNK = 4;
const emails = (...list: string[]) => list.map((email, i) => ({ email, isPrimary: i === 0, isOptedOut: false, isInvalidBounce: false }));

interface Outcome {
    outcome: ImportRowOutcome;
    code?: string;
    message?: string;
    refs?: string[];
    acknowledged?: (string | null)[];
}

/** A new row as production maps it: the create data (stored), its emails, and the writer's `ChunkRecord`. */
interface Built {
    data: Record<string, unknown>;
    emails: NormalizedEmail[];
    record: ChunkRecord;
}

/** How a module's new row is mapped and stored (the create path / bulk writer's own helpers). */
interface ModuleSpec {
    model: 'contact' | 'organization' | 'product';
    relation: 'contactId' | 'organizationId' | null;
    build(input: Record<string, unknown>, id: string, code: string, createdAt: Date): Built;
    /** The values the create path passes to the duplicate rules. */
    ruleValues(input: Record<string, unknown>): Record<string, unknown>;
}

const SPECS: Partial<Record<DupModule, ModuleSpec>> = {
    contacts: {
        model: 'contact',
        relation: 'contactId',
        build: (input, id, code, createdAt) => {
            const contact = { ...input, assignedTo: 'asha' } as unknown as ContactInput;
            const data = { ...toContactData(contact, { id: null, name: (input.organizationName as string | undefined) ?? 'ACME PRIVATE LIMITED' }), id, contactCode: code, createdBy: 'asha', createdAt, updatedAt: createdAt };
            const list = normalizeEmails(contact.emailAddress);
            return { data, emails: list, record: contactChunkRecord(data, list) };
        },
        ruleValues: (input) => input,
    },
    organizations: {
        model: 'organization',
        relation: 'organizationId',
        build: (input, id, code, createdAt) => {
            const org = input as unknown as OrganizationWriteInput;
            const data = {
                ...toOrganizationData(org, { parentOrganizationId: null, verification: { verifiedAt: null, verifiedBy: null }, assignedTo: 'asha' }),
                id, accountCode: code, createdBy: 'asha', createdAt, updatedAt: createdAt,
            };
            const list = normalizeEmails(org.corporateEmails);
            return { data, emails: list, record: organizationChunkRecord(data, list) };
        },
        ruleValues: (input) => ruleValues(input as unknown as OrganizationWriteInput),
    },
    products: {
        model: 'product',
        relation: null,
        build: (input, id, code, createdAt) => {
            const data = { id, ...toProductData(input as unknown as ProductInput), productCode: code, createdBy: 'asha', createdAt, updatedAt: createdAt };
            return { data, emails: [], record: productChunkRecord(data) };
        },
        ruleValues: (input) => input,
    },
};

const clone = (tables: MemoryTables): MemoryTables => Object.fromEntries(Object.entries(tables).map(([k, rows]) => [k, rows.map((r: object) => ({ ...r }))]));

/** Maps a new row (production mapping); with `tables`, saves it there (and its emails). Returns its `ChunkRecord`. */
function save(tables: MemoryTables | null, module: DupModule, input: Record<string, unknown>, n: number): ChunkRecord {
    const spec = SPECS[module]!;
    const id = `${module}-new-${n}`;
    const { data, emails: list, record } = spec.build(input, id, `NEW-${n}`, new Date(1_000 + n));
    if (tables) {
        // memoryDb sorts `createdAt` as numbers.
        (tables[spec.model] ??= []).push({ ...data, id, isDeleted: false, createdAt: 1_000 + n } as MemoryRow);
        for (const { email } of list) (tables.entityEmail ??= []).push({ email, [spec.relation!]: id });
    }
    return record;
}

function outcomeOf(err: unknown): Outcome {
    if (!isDuplicateError(err)) throw err;
    return { outcome: failedRowOutcome(err), code: err.code, message: err.message, refs: err.duplicates?.matches.map((m) => m.ref) };
}

const created = (acknowledged: { id: string | null }[]): Outcome =>
    acknowledged.length > 0 ? { outcome: 'created_with_warning', acknowledged: acknowledged.map((a) => a.id) } : { outcome: 'created' };

const SHOWN = ['contact', 'organization', 'product'];

/** bulkSave: false: each row's create path, after the rows before it were saved. */
async function rowByRow(module: DupModule, initial: MemoryTables, rows: Record<string, unknown>[], rules: DuplicateRule[], onWarn: OnWarn): Promise<Outcome[]> {
    const { tx, tables } = memoryDb(clone(initial), { shown: SHOWN });
    const spec = SPECS[module]!;
    const out: Outcome[] = [];
    for (const [n, values] of rows.entries()) {
        try {
            const { acknowledged } = await runWithDuplicatePolicy({ onWarn }, () => enforceDuplicateRules(tx, { module, trigger: 'create', values: spec.ruleValues(values) }, admin, { rules }));
            save(tables, module, values, n);
            out.push(created(acknowledged));
        } catch (err) {
            out.push(outcomeOf(err));
        }
    }
    return out;
}

/** bulkSave: true: chunks checked by findDuplicatesBatch against the tables as they were before the chunk. */
async function inBulk(module: DupModule, initial: MemoryTables, rows: Record<string, unknown>[], rules: DuplicateRule[], onWarn: OnWarn) {
    const db = memoryDb(clone(initial), { shown: SHOWN });
    const spec = SPECS[module]!;
    // The real Prisma source, counting its batch reads and its one-row reads (cut batch reads, company names).
    const real = prismaCandidateSource(db.tx);
    const reads = { findAll: 0, find: 0 };
    const source: CandidateSource = {
        find: (req) => (reads.find++, real.find(req)),
        findAll: (req) => (reads.findAll++, real.findAll!(req)),
    };
    const out: Outcome[] = [];
    for (let start = 0; start < rows.length; start += CHUNK) {
        const chunk = rows.slice(start, start + CHUNK);
        const kept: { values: Record<string, unknown>; n: number }[] = [];
        const earlier: ChunkRecord[] = [];
        await runWithDuplicatePolicy({ onWarn }, async () => {
            const batch = await findDuplicatesBatch(db.tx, module, chunk.map(spec.ruleValues), admin, { rules, source });
            for (const [i, values] of chunk.entries()) {
                try {
                    const { acknowledged } = await batch.enforce(i, earlier);
                    // Kept: compared by later rows of the chunk (the writer's ChunkRecord), saved with the chunk.
                    earlier.push(save(null, module, values, start + i));
                    kept.push({ values, n: start + i });
                    out.push(created(acknowledged));
                } catch (err) {
                    out.push(outcomeOf(err));
                }
            }
        });
        for (const { values, n } of kept) save(db.tables, module, values, n);
    }
    return { outcomes: out, lockCalls: db.locks.length, reads };
}

const adminRules = (module: DupModule, change: (rules: DuplicateRule[]) => DuplicateRule[]) => {
    const rules = change(defaultRulesFor(module));
    assert.deepEqual(validateModuleRules(module, rules), []);
    return rules;
};

async function assertParity(module: DupModule, initial: MemoryTables, rows: Record<string, unknown>[], ruleSets: Record<string, DuplicateRule[]>) {
    const seen = new Set<ImportRowOutcome>();
    const reads = { findAll: 0, find: 0 };
    /** Each run's outcomes (both paths agree), by `<rule set>/<onWarn>`. */
    const runs: Record<string, ImportRowOutcome[]> = {};
    for (const [name, rules] of Object.entries(ruleSets)) {
        for (const onWarn of ['refuse', 'accept'] as const) {
            const expected = await rowByRow(module, initial, rows, rules, onWarn);
            runs[`${name}/${onWarn}`] = expected.map((o) => o.outcome);
            const { outcomes, lockCalls, reads: used } = await inBulk(module, initial, rows, rules, onWarn);
            reads.findAll += used.findAll;
            reads.find += used.find;
            assert.deepEqual(outcomes, expected, `${module}, ${name} rules, onWarn ${onWarn}`);
            // One lock call per chunk.
            assert.equal(lockCalls, Math.ceil(rows.length / CHUNK));
            for (const o of expected) seen.add(o.outcome);
        }
    }
    return { seen, reads, runs };
}

const organization = (id: string, organizationName: string, tradeName: string | null, createdAt: number): MemoryRow => ({
    id, accountCode: `ORG-${id}`, organizationName, tradeName, gstNumber: null, panNumber: null, billingCity: null, billingState: null, accountStatus: 'Active',
    assignedTo: 'asha', createdBy: 'asha', isDeleted: false, createdAt,
});

/** Live organizations whose names contain the stem "tec" (`nameSearchTerms` of "Techno …") and sort before "Techno". */
const infotechs = (count: number) => Array.from({ length: count }, (_, i) => organization(`f${i}`, `ALPHA INFOTECH ${String(i).padStart(3, '0')}`, null, 100 + i));

/** `organizations.name` (Same company name) on these columns only. */
const nameRuleOn = (fields: string[]) => adminRules('organizations', (rules) => rules.map((r) => (r.id === 'organizations.name' ? { ...r, targets: [{ ...r.targets[0], fields }] } : r)));

const contact = (id: string, values: Record<string, unknown>, createdAt: number): MemoryRow => ({
    id, contactCode: `CON-${id}`, name: `Contact ${id}`, organizationName: null, mobile: null, officePhone: null, assignedTo: 'asha', createdBy: 'asha', isDeleted: false, createdAt, ...values,
});

describe('import duplicate parity: bulk save and row by row give the same outcome per row', () => {
    afterEach(() => setSnapshotForTests(null));

    it('contacts: phones (exact, legacy form, office phone, open and Converted leads, a crowded number), emails, in-file twins', async () => {
        // More holders of one number than a chunk's batch read takes (6 per row): those rows are read one by one.
        const crowded = Array.from({ length: 30 }, (_, i) => contact(`crowd${i}`, { officePhone: '+919844444444' }, 10 + i));
        const initial: MemoryTables = {
            contact: [
                contact('c1', { mobile: '+919811111111', name: 'Ravi' }, 1),
                contact('c2', { mobile: '9822222222' }, 2),
                contact('c3', { officePhone: '+919833333333' }, 3),
                ...crowded,
            ],
            lead: [
                { id: 'l1', leadCode: 'LD-1', name: 'Lead one', organizationName: 'X', mobile: '+919855555555', otherPhone: null, status: 'New', assignedTo: 'asha', createdBy: 'asha', isDeleted: false, createdAt: 4 },
                { id: 'l2', leadCode: 'LD-2', name: 'Lead two', organizationName: 'Y', mobile: '+919866666666', otherPhone: null, status: 'Converted', assignedTo: 'asha', createdBy: 'asha', isDeleted: false, createdAt: 5 },
            ],
            organization: [{ id: 'o1', accountCode: 'ORG-1', organizationName: 'Acme Private Limited', tradeName: 'Acme', assignedTo: 'asha', createdBy: 'asha', isDeleted: false, createdAt: 6 }],
            entityEmail: [
                { email: 'ravi@x.in', contactId: 'c1' },
                { email: 'lead@x.in', leadId: 'l1' },
                { email: 'info@acme.in', organizationId: 'o1' },
            ],
        };
        const rows = [
            { name: 'A', mobile: '+919811111111' },
            { name: 'B', mobile: '+919822222222' },
            { name: 'C', mobile: '+919833333333' },
            { name: 'D', mobile: '+919844444444' },
            { name: 'E', mobile: '+919855555555' },
            { name: 'F', mobile: '+919866666666' },
            { name: 'G', mobile: '+919877777777' },
            { name: 'H', mobile: '+919877777777' },
            { name: 'I', mobile: '+919888888888', emailAddress: emails('Ravi@x.in') },
            { name: 'J', mobile: '+919899999999', emailAddress: emails('info@acme.in') },
            { name: 'K', mobile: '+919800000001', officePhone: '+919800000009' },
            { name: 'Ravi', mobile: '+919800000002' },
            { name: 'L', mobile: '+919844444444' },
            { name: 'M', mobile: '+919800000003', emailAddress: emails('lead@x.in', 'new@x.in') },
            { name: 'N', mobile: '+919800000004', emailAddress: emails('NEW@x.in') },
            { name: 'O', mobile: '+919800000009' },
            { name: 'Ravi', mobile: '+919800000005' },
        ];
        const { seen, reads } = await assertParity('contacts', initial, rows, {
            default: defaultRulesFor('contacts'),
            admin: adminRules('contacts', (rules) => [
                ...rules.map((r) => (r.id === 'contacts.mobile' ? { ...r, action: 'block' as const } : r)),
                { id: 'r_samename01', label: 'Same name', enabled: true, field: 'name', method: 'exact', targets: [{ module: 'contacts', fields: ['name'], scope: 'live' }], action: 'warn', onUpdate: 'whenChanged', builtIn: false },
            ]),
        });
        assert.deepEqual([...seen].sort(), ['created', 'created_with_warning', 'failed', 'skipped_duplicate']);
        assert.ok(reads.findAll > 0 && reads.find > 0, 'batch reads, and one-row reads for the crowded number');
    });

    it('organizations: legal name floor, "Pvt Ltd" twins and trade names (stored and in-file), GSTIN, PAN, emails', async () => {
        const initial: MemoryTables = {
            organization: [
                { id: 'o1', accountCode: 'ORG-1', organizationName: 'Acme Private Limited', tradeName: 'Acme', gstNumber: '27AAPFU0939F1ZV', panNumber: 'AAPFU0939F', billingCity: null, billingState: null, accountStatus: 'Active', assignedTo: 'asha', createdBy: 'asha', isDeleted: false, createdAt: 1 },
                { id: 'o2', accountCode: 'ORG-2', organizationName: 'Beta Traders', tradeName: 'Beta', gstNumber: null, panNumber: 'BBBBB1234B', billingCity: null, billingState: null, accountStatus: 'Active', assignedTo: 'asha', createdBy: 'asha', isDeleted: false, createdAt: 2 },
            ],
            entityEmail: [{ email: 'info@acme.in', organizationId: 'o1' }],
        };
        const rows = [
            { organizationName: 'ACME PVT LTD' },
            { organizationName: 'Acme' },
            { organizationName: 'Gamma Industries Pvt Ltd' },
            { organizationName: 'Gamma Industries Private Limited' },
            { organizationName: 'Delta Corp', panNumber: 'BBBBB1234B' },
            { organizationName: 'Epsilon', registrationType: 'Registered', gstNumber: '27AAPFU0939F1ZV' },
            { organizationName: 'Zeta', corporateEmails: emails('INFO@acme.in') },
            { organizationName: 'Eta', registrationType: 'Registered', gstNumber: '29ABCDE1234F1Z5' },
            { organizationName: 'Theta', registrationType: 'Registered', gstNumber: '29ABCDE1234F1Z5' },
            { organizationName: 'gamma industries pvt ltd' },
            { organizationName: 'Iota Systems', tradeName: 'Delta Corp' },
            { organizationName: 'Delta Corp' },
            { organizationName: 'Kappa', registrationType: 'Unregistered', gstNumber: '29ABCDE1234F1Z5' },
            { organizationName: 'Lambda', tradeName: 'Iota Systems' },
        ];
        const { seen, reads } = await assertParity('organizations', initial, rows, {
            default: defaultRulesFor('organizations'),
            admin: adminRules('organizations', (rules) => [
                ...rules.map((r) => (r.id === 'organizations.name' ? { ...r, action: 'warn' as const } : r.id === 'organizations.gstin' ? { ...r, action: 'block' as const } : r)),
                { id: 'r_tradename1', label: 'Same trade name', enabled: true, field: 'tradeName', method: 'exact', targets: [{ module: 'organizations', fields: ['tradeName', 'organizationName'], scope: 'live' }], action: 'warn', onUpdate: 'whenChanged', builtIn: false },
            ]),
        });
        assert.deepEqual([...seen].sort(), ['created', 'created_with_warning', 'failed', 'skipped_duplicate']);
        // GSTIN, PAN, email and the legal name floor in batch reads; the company-name rule row by row.
        assert.ok(reads.findAll > 0 && reads.find > 0);
    });

    it('products: name already in use, in-file twins in any case', async () => {
        const initial: MemoryTables = { product: [{ id: 'p1', productCode: 'PRD-1', productName: 'Tally Prime', createdBy: 'asha', isDeleted: false, createdAt: 1 }] };
        const rows = [{ productName: 'tally prime' }, { productName: 'Busy' }, { productName: 'BUSY ' }, { productName: 'Marg' }, { productName: 'Tally Prime Gold' }, { productName: 'busy' }];
        const { seen } = await assertParity('products', initial, rows, {
            default: defaultRulesFor('products'),
            admin: adminRules('products', (rules) => rules.map((r) => ({ ...r, action: 'warn' as const }))),
        });
        assert.deepEqual([...seen].sort(), ['created', 'created_with_warning', 'failed', 'skipped_duplicate']);
    });

    it('organizations: company names among 300+ candidates: the row path\'s one capped list decides on both paths', async () => {
        const rules = { default: defaultRulesFor('organizations'), warn: adminRules('organizations', (rs) => rs.map((r) => (r.id === 'organizations.name' ? { ...r, action: 'warn' as const } : r))) };
        // An in-file "Pvt Ltd" twin sorting after 300 stored candidates: cut from the list, so the second row is created.
        const inFile = [{ organizationName: 'TECHNO SOLUTIONS PVT LTD' }, { organizationName: 'TECHNO SOLUTIONS PRIVATE LIMITED' }];
        const cut = await assertParity('organizations', { organization: infotechs(300) }, inFile, rules);
        assert.deepEqual(cut.runs['default/refuse'], ['created', 'created']);
        // With fewer candidates the twin is in the list, and refused on both paths.
        const found = await assertParity('organizations', { organization: infotechs(5) }, inFile, rules);
        assert.deepEqual(found.runs['default/refuse'], ['created', 'failed']);
        assert.deepEqual(found.runs['warn/refuse'], ['created', 'skipped_duplicate']);

        // The reverse: an earlier row of the file sorting early pushes a stored twin past 300.
        const twin = organization('t1', 'TECHNO SOLUTIONS PVT LTD', null, 900);
        const early = [{ organizationName: 'BETA TECH CORP' }, { organizationName: 'TECHNO SOLUTIONS PRIVATE LIMITED' }];
        const pushed = await assertParity('organizations', { organization: [...infotechs(299), twin] }, early, rules);
        assert.deepEqual(pushed.runs['default/refuse'], ['created', 'created']);
        const kept = await assertParity('organizations', { organization: [...infotechs(298), twin] }, early, rules);
        assert.deepEqual(kept.runs['default/refuse'], ['created', 'failed']);
    });

    it('organizations: one company-name winner over stored and in-file rows, then the rule\'s columns (narrowed by an admin)', async () => {
        const initial: MemoryTables = { organization: [organization('o1', 'GAMMA PRIVATE LIMITED', 'GPL', 1), organization('o2', 'OMEGA HOLDINGS', 'DELTA PVT LTD', 2)] };
        const rows = [
            // An earlier row's exact trade name beats the stored legal "Private Limited" twin.
            { organizationName: 'FOO', tradeName: 'GAMMA PVT LTD' },
            { organizationName: 'GAMMA PVT LTD' },
            // A stored exact trade name beats an earlier row's legal "Private Limited" twin.
            { organizationName: 'DELTA PRIVATE LIMITED' },
            { organizationName: 'DELTA PVT LTD' },
        ];
        const { runs } = await assertParity('organizations', initial, rows, {
            both: defaultRulesFor('organizations'),
            legal: nameRuleOn(['organizationName']),
            trade: nameRuleOn(['tradeName']),
        });
        assert.deepEqual(runs['both/refuse'], ['created', 'failed', 'failed', 'failed']);
        assert.deepEqual(runs['legal/refuse'], ['created', 'created', 'created', 'created']);
        assert.deepEqual(runs['trade/refuse'], ['created', 'failed', 'failed', 'failed']);
    });

    it('every column a rule can target in its own module is in the writer\'s ChunkRecord', () => {
        for (const module of Object.keys(SPECS) as DupModule[]) {
            const { record } = SPECS[module]!.build({}, 'x', 'X-1', new Date(0));
            const targetable = Object.values(TARGET_FIELDS).flatMap((byModule) => byModule[module] ?? []);
            const ruled = defaultRulesFor(module).filter((r) => r.enabled).flatMap((r) => r.targets.filter((t) => t.module === module).flatMap((t) => t.fields));
            for (const field of new Set([...targetable, ...ruled])) assert.ok(field in record.values, `${module}: ${field} missing from the bulk writer's ChunkRecord`);
        }
    });
});
