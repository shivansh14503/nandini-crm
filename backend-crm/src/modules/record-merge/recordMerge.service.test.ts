import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { contactChecks } from './adapters/contact.merge.js';
import { leadChecks } from './adapters/lead.merge.js';
import { organizationChecks } from './adapters/organization.merge.js';
import type { MergeRow } from './adapters/types.js';
import type { TransactionClient } from '../../config/prisma.js';
import type { HttpError } from '../../utils/httpError.js';
import { assertRetryable, mergeModeFor, relatedOf, relationLabel, suggestSurvivor, toRecordMergeDto } from './recordMerge.service.js';
import { mergeStore, type RecordMergeRow } from './recordMerge.store.js';

/** DAT-02 PR 2: merge checks, the suggested survivor, the mode and the merge DTO. */

const at = (iso: string) => new Date(iso);

describe('module checks', () => {
    it('leads: a converted lead only survives; two converted leads are refused', () => {
        assert.deepEqual(leadChecks({ status: 'New' }, { status: 'New' }).blockers, []);
        assert.deepEqual(leadChecks({ status: 'Converted' }, { status: 'New' }).blockers, []);
        assert.equal(leadChecks({ status: 'New' }, { status: 'Converted' }).blockers[0].code, 'MERGE_CONVERTED_LOSER');
        assert.equal(leadChecks({ status: 'Converted' }, { status: 'Converted' }).blockers[0].code, 'MERGE_BOTH_CONVERTED');
    });

    it('contacts: different organizations, and a primary contact that may leave its organization', () => {
        const warnings = contactChecks({ organizationId: 'O1', organizationName: 'Acme' }, { organizationId: 'O2', organizationName: 'Beta', isPrimaryContact: true }).warnings;
        assert.deepEqual(
            warnings.map((w) => w.code),
            ['DIFFERENT_ORGANIZATIONS', 'PRIMARY_CONTACT_LOST'],
        );
        assert.deepEqual(contactChecks({ organizationId: 'O1', organizationName: 'Acme' }, { organizationId: 'O1', organizationName: 'Acme' }).warnings, []);
    });

    it('organizations: different outside-system keys', () => {
        const warnings = organizationChecks({ sapCodeTallyId: 'T1', organizationName: 'A' } as unknown as MergeRow, { sapCodeTallyId: 'T2', organizationName: 'B' } as unknown as MergeRow).warnings;
        assert.equal(warnings[0].code, 'EXTERNAL_ID_DROPPED');
        assert.match(warnings[0].message, /T2 of B/);
    });
});

describe('suggestSurvivor', () => {
    const a = { row: { id: 'A', createdAt: at('2026-02-01'), status: 'New' }, related: 1 };
    const b = { row: { id: 'B', createdAt: at('2026-01-01'), status: 'New' }, related: 1 };
    it('prefers the converted lead, then more related rows, then the older record', () => {
        assert.equal(suggestSurvivor('leads', a, { ...b, row: { ...b.row, status: 'Converted' } }), 'B');
        assert.equal(suggestSurvivor('leads', { ...a, related: 5 }, b), 'A');
        assert.equal(suggestSurvivor('contacts', a, b), 'B');
    });
});

describe('mergeModeFor', () => {
    it('runs inline up to 1,500 rows', () => {
        assert.equal(mergeModeFor(1500), 'inline');
        assert.equal(mergeModeFor(1501), 'job');
    });
});

describe('toRecordMergeDto', () => {
    it('names both records from the plan and adds details only when asked', () => {
        const run = {
            id: 'M1',
            module: 'leads',
            survivorId: 'S',
            loserId: 'L',
            status: 'done',
            mode: 'inline',
            phase: null,
            estimatedRows: 3,
            movedRows: 4,
            countsJson: '{"Activity.relatedId":3}',
            picksJson: JSON.stringify({ survivorCode: 'LD-1', survivorLabel: 'Asha', loserCode: 'LD-2', loserLabel: 'Asha K', warnings: [] }),
            fieldsJson: '[{"key":"name","before":"Asha","after":"Asha K"}]',
            loserSnapshotJson: '{"name":"Asha K"}',
            survivorBeforeJson: '{}',
            requestedBy: 'palak',
            createdAt: at('2026-12-01T10:00:00Z'),
            finishedAt: at('2026-12-01T10:00:01Z'),
            undoneAt: null,
            undoneBy: null,
            error: null,
        } as unknown as RecordMergeRow;
        const list = toRecordMergeDto(run, new Map([['palak', 'Palak K']]));
        assert.deepEqual(list.survivor, { id: 'S', code: 'LD-1', label: 'Asha' });
        assert.equal(list.requestedByName, 'Palak K');
        assert.deepEqual(list.counts, { 'Activity.relatedId': 3 });
        assert.ok(!('fields' in list));
        const details = toRecordMergeDto(run, new Map(), true);
        assert.deepEqual(details.loserSnapshot, { name: 'Asha K' });
        assert.equal((details.fields as unknown[]).length, 1);
    });
});

describe('merge counts with labels', () => {
    it('names every manifest count key and sorts the largest first', () => {
        assert.equal(relationLabel('organizations', 'Opportunity.organizationId'), 'Opportunities');
        assert.equal(relationLabel('contacts', 'EntityEmail.contactId'), 'Emails');
        assert.equal(relationLabel('organizations', 'Lead.organizationName'), 'Leads naming it as Organization');
        assert.equal(relationLabel('leads', 'ActivitySeries.templateJson'), 'Recurring activity templates');
        assert.equal(relationLabel('leads', 'Unknown.column'), 'Unknown.column');
        assert.deepEqual(
            relatedOf('organizations', { 'Contact.organizationId': 2, 'Opportunity.organizationId': 5, 'Ticket.organizationId': 0 }).map((r) => [r.relation, r.count]),
            [
                ['Opportunity.organizationId', 5],
                ['Contact.organizationId', 2],
            ],
        );
        assert.deepEqual(relatedOf('leads', null), []);
    });
});

describe('unfinished merges block the records (RECORD_MERGE_UNFINISHED)', () => {
    const db = (found: { id: string; status: string } | null, seen: unknown[] = []) =>
        ({
            recordMerge: {
                findFirst: async (args: unknown) => {
                    seen.push(args);
                    return found;
                },
            },
        }) as unknown as TransactionClient;

    it('a failed merge of L into S blocks merging S into T until it is retried or undone', async () => {
        await assert.rejects(mergeStore.assertNoneActive(db({ id: 'M1', status: 'failed' }), ['S', 'T']), (err: HttpError) => err.statusCode === 409 && err.code === 'RECORD_MERGE_UNFINISHED');
        await assert.rejects(mergeStore.assertNoneActive(db({ id: 'M1', status: 'undo_failed' }), ['S', 'T']), (err: HttpError) => err.code === 'RECORD_MERGE_UNFINISHED');
        await assert.rejects(mergeStore.assertNoneActive(db({ id: 'M1', status: 'running' }), ['S', 'T']), (err: HttpError) => err.code === 'RECORD_MERGE_RUNNING');
        await mergeStore.assertNoneActive(db(null), ['S', 'T']);
    });

    it('looks for failed runs too, leaving out the run itself', async () => {
        const seen: { where: { status: { in: string[] }; NOT?: unknown } }[] = [];
        await mergeStore.assertNoneActive(db(null, seen), ['S'], 'M1');
        assert.deepEqual(seen[0].where.status.in, ['running', 'undoing', 'failed', 'undo_failed']);
        assert.deepEqual(seen[0].where.NOT, { id: 'M1' });
    });
});

describe('assertRetryable', () => {
    const run = (status: string) => ({ id: 'M1', module: 'organizations', status, survivorId: 'S', loserId: 'L' });
    const db = (rows: Record<string, { isDeleted: boolean; mergedIntoId: string | null } | null>, other: { id: string; status: string } | null = null) =>
        ({
            organization: { findUnique: async ({ where }: { where: { id: string } }) => rows[where.id] ?? null },
            recordMerge: { findFirst: async () => other },
        }) as unknown as TransactionClient;
    const merged = { isDeleted: true, mergedIntoId: 'S' };

    it('refuses a failed merge whose survivor was deleted or merged since (MERGE_RETRY_STALE)', async () => {
        const stale = (err: HttpError) => err.statusCode === 409 && err.code === 'MERGE_RETRY_STALE';
        await assert.rejects(assertRetryable(db({ S: { isDeleted: true, mergedIntoId: null }, L: merged }), run('failed')), stale);
        await assert.rejects(assertRetryable(db({ S: { isDeleted: true, mergedIntoId: 'T' }, L: merged }), run('failed')), stale);
        await assert.rejects(assertRetryable(db({ S: { isDeleted: false, mergedIntoId: null }, L: { isDeleted: false, mergedIntoId: null } }), run('failed')), stale);
    });

    it('refuses a failed undo when one of the records was merged since', async () => {
        await assert.rejects(assertRetryable(db({ S: { isDeleted: false, mergedIntoId: null }, L: { isDeleted: false, mergedIntoId: 'X' } }), run('undo_failed')), (err: HttpError) => err.code === 'MERGE_RETRY_STALE');
    });

    it('refuses while another run touches the records, and allows an intact pair', async () => {
        const intact = { S: { isDeleted: false, mergedIntoId: null }, L: merged };
        await assert.rejects(assertRetryable(db(intact, { id: 'M2', status: 'running' }), run('failed')), (err: HttpError) => err.code === 'RECORD_MERGE_RUNNING');
        await assertRetryable(db(intact), run('failed'));
        await assertRetryable(db({ S: { isDeleted: false, mergedIntoId: null }, L: { isDeleted: false, mergedIntoId: null } }), run('undo_failed'));
    });
});
