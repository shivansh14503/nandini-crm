import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { DEFAULT_CATEGORIES, type DefaultOption } from '../form-configs/formConfig.defaults.js';
import { QUOTE_STAGES } from './quotation.validator.js';
import {
    QUOTE_STAGE_FOR_SALES_STAGE,
    QUOTE_STAGE_VALUES,
    REVISED_QUOTE_STAGE,
    opportunityHasQuotations,
    quoteStageForSalesStage,
    reviseEarlierQuotations,
    syncQuotationsToSalesStage,
} from './quotation.stageRules.js';

interface Row {
    id: string;
    opportunityId: string;
    quoteStage: string;
    isDeleted: boolean;
}

type Where = { id?: { not?: string; in?: string[] }; opportunityId?: string; isDeleted?: boolean; quoteStage?: { notIn: string[] } };

const matches = (row: Row, where: Where) =>
    (where.opportunityId === undefined || row.opportunityId === where.opportunityId) &&
    (where.isDeleted === undefined || row.isDeleted === where.isDeleted) &&
    (!where.quoteStage || !where.quoteStage.notIn.includes(row.quoteStage)) &&
    (!where.id?.not || row.id !== where.id.not) &&
    (!where.id?.in || where.id.in.includes(row.id));

/** In-memory quotations behind the calls stageRules makes (locks always granted). */
function fakeTx(rows: Row[]) {
    const locked: string[] = [];
    const tx = {
        $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
            locked.push(...(JSON.parse(String(values[0])) as string[]));
            return [{ result: 0 }];
        },
        quotation: {
            findMany: async ({ where }: { where: Where }) => rows.filter((r) => matches(r, where)).map(({ id, quoteStage }) => ({ id, quoteStage })),
            count: async ({ where }: { where: Where }) => rows.filter((r) => matches(r, where)).length,
            updateMany: async ({ where, data }: { where: Where; data: { quoteStage: string } }) => {
                const hit = rows.filter((r) => matches(r, where));
                for (const r of hit) r.quoteStage = data.quoteStage;
                return { count: hit.length };
            },
        },
    };
    return { tx: tx as unknown as TransactionClient, locked };
}

const user = { username: 'asha' } as AuthUser;
const stageOf = (rows: Row[], id: string) => rows.find((r) => r.id === id)?.quoteStage;

describe('Quote Stage rules (CRM-102)', () => {
    let audits: AuditEntry[];
    beforeEach(() => {
        audits = [];
        mock.method(auditService, 'recordMany', async (_tx: unknown, entries: AuditEntry[]) => void audits.push(...entries));
    });
    afterEach(() => mock.restoreAll());

    it('maps the opportunity Sales Stages to Quote Stages', () => {
        assert.equal(quoteStageForSalesStage('Negotiation'), 'Negotiation');
        assert.equal(quoteStageForSalesStage('On Hold'), 'On Hold');
        assert.equal(quoteStageForSalesStage(' Closed Won '), 'Confirmed');
        assert.equal(quoteStageForSalesStage('Closed Lost'), 'Closed Lost');
        for (const stage of ['Qualification', 'Demo', 'Proposal/Price Quote', 'PO', '', null]) assert.equal(quoteStageForSalesStage(stage), null, String(stage));
    });

    it('moves the opportunity quotations except revised and deleted ones, with an audit entry each', async () => {
        const rows: Row[] = [
            { id: 'q1', opportunityId: 'o1', quoteStage: 'Draft', isDeleted: false },
            { id: 'q2', opportunityId: 'o1', quoteStage: REVISED_QUOTE_STAGE, isDeleted: false },
            { id: 'q3', opportunityId: 'o1', quoteStage: 'Delivered', isDeleted: true },
            { id: 'q4', opportunityId: 'o2', quoteStage: 'Draft', isDeleted: false },
            { id: 'q5', opportunityId: 'o1', quoteStage: 'Negotiation', isDeleted: false },
        ];
        const { tx, locked } = fakeTx(rows);
        assert.equal(await syncQuotationsToSalesStage(tx, 'o1', 'Closed Won', user), 2);
        assert.deepEqual(rows.map((r) => r.quoteStage), ['Confirmed', REVISED_QUOTE_STAGE, 'Delivered', 'Draft', 'Confirmed']);
        assert.ok(locked.includes('crm:quotation:id:q1') && locked.includes('crm:quotation:id:q5'));
        assert.deepEqual(
            audits.map((a) => [a.entityId, a.changes]),
            [
                ['q1', { quoteStage: { from: 'Draft', to: 'Confirmed' }, reason: 'Opportunity moved to Closed Won' }],
                ['q5', { quoteStage: { from: 'Negotiation', to: 'Confirmed' }, reason: 'Opportunity moved to Closed Won' }],
            ],
        );
    });

    it('leaves quotations alone for a Sales Stage without a Quote Stage, and skips ones already there', async () => {
        const rows: Row[] = [{ id: 'q1', opportunityId: 'o1', quoteStage: 'On Hold', isDeleted: false }];
        const { tx } = fakeTx(rows);
        assert.equal(await syncQuotationsToSalesStage(tx, 'o1', 'Demo', user), 0);
        assert.equal(await syncQuotationsToSalesStage(tx, 'o1', 'On Hold', user), 0);
        assert.equal(stageOf(rows, 'q1'), 'On Hold');
        assert.equal(audits.length, 0);
    });

    it('a new quotation revises the earlier ones on its opportunity', async () => {
        const rows: Row[] = [
            { id: 'q1', opportunityId: 'o1', quoteStage: 'Negotiation', isDeleted: false },
            { id: 'q2', opportunityId: 'o1', quoteStage: REVISED_QUOTE_STAGE, isDeleted: false },
            { id: 'q9', opportunityId: 'o1', quoteStage: 'Draft', isDeleted: false },
        ];
        const { tx } = fakeTx(rows);
        assert.equal(await opportunityHasQuotations(tx, 'o1'), true);
        assert.equal(await opportunityHasQuotations(tx, 'o2'), false);
        assert.equal(await reviseEarlierQuotations(tx, 'o1', 'q9', 'QT-0009', user), 1);
        assert.deepEqual(rows.map((r) => r.quoteStage), [REVISED_QUOTE_STAGE, REVISED_QUOTE_STAGE, 'Draft']);
        assert.deepEqual(audits[0]?.changes, { quoteStage: { from: 'Negotiation', to: REVISED_QUOTE_STAGE }, reason: 'Revised by QT-0009' });
    });

    it('keeps every stage the rules use as a system option, so an admin cannot remove it', () => {
        const systemValues = (key: string) =>
            new Set(
                (DEFAULT_CATEGORIES.find((c) => c.key === key)?.options ?? [])
                    .filter((o): o is DefaultOption => typeof o !== 'string' && Boolean(o.isSystem))
                    .map((o) => o.value),
            );
        const salesStages = systemValues('opportunity_sales_stage');
        const quoteStages = systemValues('quote_stage');
        for (const [sales, quote] of Object.entries(QUOTE_STAGE_FOR_SALES_STAGE)) {
            assert.ok(salesStages.has(sales), `Sales Stage ${sales} is a system option`);
            assert.ok(quoteStages.has(quote), `Quote Stage ${quote} is a system option`);
        }
        assert.ok(quoteStages.has('Draft') && quoteStages.has(REVISED_QUOTE_STAGE));
        for (const stage of quoteStages) assert.ok((QUOTE_STAGES as readonly string[]).includes(stage), `${stage} is in QUOTE_STAGES`);
    });

    it('offers exactly the six automatic stages, every one a system option (CRM-246)', () => {
        const options = (DEFAULT_CATEGORIES.find((c) => c.key === 'quote_stage')?.options ?? []).map((o) => (typeof o === 'string' ? { value: o } : o));
        assert.deepEqual(options.map((o) => o.value), [...QUOTE_STAGE_VALUES]);
        assert.ok(options.every((o) => (o as DefaultOption).isSystem));
        assert.deepEqual([...QUOTE_STAGES], [...QUOTE_STAGE_VALUES]);
        assert.equal(REVISED_QUOTE_STAGE, 'Revised');
    });
});
