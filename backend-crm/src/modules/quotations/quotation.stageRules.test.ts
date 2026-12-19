import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { DEFAULT_CATEGORIES, type DefaultOption } from '../form-configs/formConfig.defaults.js';
import { QUOTE_STAGES } from './quotation.validator.js';
import {
    BUILT_IN_QUOTE_STAGES,
    QUOTE_STAGE_RULES,
    QUOTE_STAGE_RULE_FOR_SALES_STAGE,
    QUOTE_STAGE_RULE_META_KEY,
    QUOTE_STAGE_VALUES,
    REVISED_QUOTE_STAGE,
    closedQuoteStages,
    loadQuoteStageConfig,
    opportunityHasQuotations,
    quoteStageConfigFrom,
    quoteStageForSalesStage,
    reviseEarlierQuotations,
    startingQuoteStage,
    syncQuotationsToSalesStage,
    type QuoteStageRule,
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

interface StageOption {
    value: string;
    metaJson: string | null;
    isDefault: boolean;
}

/** The Quote Stage dropdown's options, as the built-in ones unless renamed / removed. */
const stageOptions = (renamed: Partial<Record<QuoteStageRule, string | null>> = {}): StageOption[] =>
    QUOTE_STAGE_RULES.filter((rule) => renamed[rule] !== null).map((rule) => ({
        value: renamed[rule] ?? BUILT_IN_QUOTE_STAGES[rule],
        metaJson: JSON.stringify({ [QUOTE_STAGE_RULE_META_KEY]: rule }),
        isDefault: rule === 'draft',
    }));

/** Approval Status rows of quotations and the processes behind them (CRM-654). */
interface Approval {
    statuses: { entityId: string; status: string; processId: string | null }[];
    processes: { id: string; holdsJson: string | null }[];
}

/**
 * In-memory quotations behind the calls stageRules makes (locks always granted). `options`: the Quote Stage dropdown
 * (undefined: no dropdown in the database).
 */
function fakeTx(rows: Row[], options: StageOption[] | undefined = stageOptions(), approval: Approval = { statuses: [], processes: [] }) {
    const locked: string[] = [];
    const tx = {
        approvalStatus: {
            findMany: async ({ where }: { where: { module: string; entityId: { in: string[] } } }) =>
                approval.statuses.filter((s) => where.module === 'quotations' && where.entityId.in.includes(s.entityId)),
        },
        approvalProcess: {
            findMany: async ({ where }: { where: { id: { in: string[] } } }) => approval.processes.filter((p) => where.id.in.includes(p.id)),
        },
        dropdownCategory: {
            findUnique: async () => (options ? { deletedAt: null, options } : null),
        },
        $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
            locked.push(...(JSON.parse(String(values[0])) as string[]));
            return [{ result: 0 }];
        },
        quotation: {
            findMany: async ({ where }: { where: Where }) => rows.filter((r) => matches(r, where)).map(({ id, quoteStage }) => ({ id, quoteStage, quotationCode: id.toUpperCase() })),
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
        assert.equal((await syncQuotationsToSalesStage(tx, 'o1', 'Closed Won', user)).moved, 2);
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

    it("follows the admin's own stages when the built-in rule has them (CRM-642)", async () => {
        const rows: Row[] = [{ id: 'q1', opportunityId: 'o1', quoteStage: 'Draft', isDeleted: false }];
        const { tx } = fakeTx(rows);
        const pairs = [
            { from: 'Demo', to: 'Negotiation' },
            { from: 'PO', to: 'No such stage' },
        ];
        // Closed Won is not listed, a stage that is no longer an option moves nothing.
        assert.deepEqual(await syncQuotationsToSalesStage(tx, 'o1', 'Closed Won', user, pairs), { stage: null, moved: 0 });
        assert.deepEqual(await syncQuotationsToSalesStage(tx, 'o1', 'PO', user, pairs), { stage: null, moved: 0 });
        assert.deepEqual(await syncQuotationsToSalesStage(tx, 'o1', 'Demo', user, pairs), { stage: 'Negotiation', moved: 1 });
        assert.equal(stageOf(rows, 'q1'), 'Negotiation');
    });

    it('leaves quotations alone for a Sales Stage without a Quote Stage, and skips ones already there', async () => {
        const rows: Row[] = [{ id: 'q1', opportunityId: 'o1', quoteStage: 'On Hold', isDeleted: false }];
        const { tx } = fakeTx(rows);
        assert.equal((await syncQuotationsToSalesStage(tx, 'o1', 'Demo', user)).moved, 0);
        assert.equal((await syncQuotationsToSalesStage(tx, 'o1', 'On Hold', user)).moved, 0);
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

    it('follows renamed Quote Stage options by their rule, not their name (CRM-239)', async () => {
        const options = stageOptions({ draft: 'New', confirmed: 'Won', revised: 'Superseded' });
        const config = quoteStageConfigFrom(options);
        assert.equal(startingQuoteStage(config), 'New');
        assert.equal(quoteStageForSalesStage('Closed Won', config), 'Won');
        assert.deepEqual(closedQuoteStages(config), ['Won', 'Closed Lost', 'Superseded']);

        const rows: Row[] = [
            { id: 'q1', opportunityId: 'o1', quoteStage: 'New', isDeleted: false },
            { id: 'q2', opportunityId: 'o1', quoteStage: 'Superseded', isDeleted: false },
            { id: 'q9', opportunityId: 'o1', quoteStage: 'New', isDeleted: false },
        ];
        const { tx } = fakeTx(rows, options);
        assert.equal(await reviseEarlierQuotations(tx, 'o1', 'q9', 'QT-0009', user), 1);
        assert.deepEqual(rows.map((r) => r.quoteStage), ['Superseded', 'Superseded', 'New']);
        assert.equal((await syncQuotationsToSalesStage(tx, 'o1', 'Closed Won', user)).moved, 1);
        assert.deepEqual(rows.map((r) => r.quoteStage), ['Superseded', 'Superseded', 'Won']);
    });

    it('turns a rule off when its option was deleted, and starts at the default without Draft', async () => {
        const options = stageOptions({ draft: null, revised: null, on_hold: null });
        options[0]!.isDefault = true;
        const config = quoteStageConfigFrom(options);
        assert.equal(startingQuoteStage(config), 'Negotiation');
        assert.equal(quoteStageForSalesStage('On Hold', config), null);
        assert.deepEqual(closedQuoteStages(config), ['Confirmed', 'Closed Lost']);

        const rows: Row[] = [{ id: 'q1', opportunityId: 'o1', quoteStage: 'Negotiation', isDeleted: false }];
        const { tx } = fakeTx(rows, options);
        assert.equal(await reviseEarlierQuotations(tx, 'o1', 'q9', 'QT-0009', user), 0);
        assert.equal((await syncQuotationsToSalesStage(tx, 'o1', 'On Hold', user)).moved, 0);
        assert.equal(stageOf(rows, 'q1'), 'Negotiation');
        assert.equal(audits.length, 0);
        // Nothing to start at: Draft.
        assert.equal(startingQuoteStage(quoteStageConfigFrom([])), 'Draft');
    });

    it('uses the built-in stages before the dropdown exists, and ignores options without a readable rule', async () => {
        const { tx } = fakeTx([], undefined);
        assert.deepEqual([...(await loadQuoteStageConfig(tx)).byRule.values()], [...QUOTE_STAGE_VALUES]);
        const config = quoteStageConfigFrom([
            { value: 'Custom', metaJson: null, isDefault: false },
            { value: 'Broken', metaJson: '{', isDefault: false },
            { value: 'Bad rule', metaJson: JSON.stringify({ [QUOTE_STAGE_RULE_META_KEY]: 'nope' }), isDefault: false },
            ...stageOptions(),
        ]);
        assert.deepEqual([...config.byRule.values()], [...QUOTE_STAGE_VALUES]);
    });

    it('offers the six automatic stages, unlocked, each carrying its rule (CRM-239)', () => {
        const options = (DEFAULT_CATEGORIES.find((c) => c.key === 'quote_stage')?.options ?? []).map((o) => (typeof o === 'string' ? { value: o } : o) as DefaultOption);
        assert.deepEqual(options.map((o) => o.value), [...QUOTE_STAGE_VALUES]);
        assert.ok(options.every((o) => !o.isSystem));
        assert.deepEqual(options.map((o) => o.meta?.[QUOTE_STAGE_RULE_META_KEY]), [...QUOTE_STAGE_RULES]);
        assert.deepEqual([...QUOTE_STAGES], [...QUOTE_STAGE_VALUES]);
        assert.equal(REVISED_QUOTE_STAGE, 'Revised');
    });

    it('keys the Sales Stage mapping off system Sales Stage options', () => {
        const salesStages = new Set(
            (DEFAULT_CATEGORIES.find((c) => c.key === 'opportunity_sales_stage')?.options ?? [])
                .filter((o): o is DefaultOption => typeof o !== 'string' && Boolean(o.isSystem))
                .map((o) => o.value),
        );
        for (const sales of Object.keys(QUOTE_STAGE_RULE_FOR_SALES_STAGE)) assert.ok(salesStages.has(sales), `Sales Stage ${sales} is a system option`);
    });
});

describe('Quote Stage held until the quotation is approved (CRM-654)', () => {
    beforeEach(() => mock.method(auditService, 'recordMany', async () => undefined));
    afterEach(() => mock.restoreAll());
    const rows = (): Row[] => [
        { id: 'q1', opportunityId: 'o1', quoteStage: 'Draft', isDeleted: false },
        { id: 'q2', opportunityId: 'o1', quoteStage: 'Draft', isDeleted: false },
    ];

    it('refuses to move a quotation that is not approved on to Negotiation or Confirmed, naming it', async () => {
        const list = rows();
        const { tx } = fakeTx(list, undefined, { statuses: [{ entityId: 'q2', status: 'Waiting for Approval', processId: 'p1' }], processes: [{ id: 'p1', holdsJson: null }] });
        await assert.rejects(syncQuotationsToSalesStage(tx, 'o1', 'Negotiation', user), (err: Error & { code?: string }) => {
            assert.equal(err.code, 'APPROVAL_REQUIRED');
            assert.match(err.message, /quotation Q2 is waiting for approval/);
            return true;
        });
        assert.deepEqual(list.map((r) => r.quoteStage), ['Draft', 'Draft']);
    });

    it('lets it go on hold or lost, and moves approved quotations', async () => {
        const approval = { statuses: [{ entityId: 'q1', status: 'Approved', processId: 'p1' }, { entityId: 'q2', status: 'Rejected', processId: 'p1' }], processes: [{ id: 'p1', holdsJson: null }] };
        const held = rows();
        assert.equal((await syncQuotationsToSalesStage(fakeTx(held, undefined, approval).tx, 'o1', 'On Hold', user)).moved, 2);
        const approved = rows();
        const onlyApproved = { ...approval, statuses: [approval.statuses[0]] };
        assert.equal((await syncQuotationsToSalesStage(fakeTx(approved, undefined, onlyApproved).tx, 'o1', 'Closed Won', user)).moved, 2);
    });

    it('moves it when its process does not hold the Quote Stage', async () => {
        const list = rows();
        const { tx } = fakeTx(list, undefined, { statuses: [{ entityId: 'q2', status: 'Needs Approval', processId: 'p1' }], processes: [{ id: 'p1', holdsJson: '["pdf","email"]' }] });
        assert.equal((await syncQuotationsToSalesStage(tx, 'o1', 'Negotiation', user)).moved, 2);
    });
});
