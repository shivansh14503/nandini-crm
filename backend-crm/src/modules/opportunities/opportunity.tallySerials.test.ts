import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    lineSerialIssues,
    mergeFoundSerials,
    opportunityTallySerial,
    planSerialSync,
    serialRequiredMessage,
    serialsToStore,
    singleSerialMessage,
    splitSerials,
    type RestoreCandidate,
    type SerialOpportunity,
    type SerialRow,
} from './opportunity.tallySerials.js';
import { isClosedWon } from './opportunity.closedWon.js';

const gold = { productId: 'p-gold', productName: 'TallyPrime Gold' };
const amc = { productId: 'p-amc', productName: 'Tally AMC' };

describe('lineSerialIssues (CRM-390 / CRM-391 / CRM-443 / CRM-445)', () => {
    it('checks a typed serial: 9 digits starting with 7', () => {
        const issues = lineSerialIssues([{ ...gold, tallySerialNo: '712345678' }, { ...amc, tallySerialNo: '61234' }], { required: new Set() });
        assert.deepEqual(issues, [{ path: ['lineItems', '1', 'tallySerialNo'], message: 'Tally Serial No must be exactly 9 digits (you entered 5).' }]);
    });

    it('lets a serial saved before the rule keep saving', () => {
        assert.deepEqual(lineSerialIssues([{ ...gold, tallySerialNo: 'TS-0042' }], { required: new Set(['p-gold']), saved: new Set(['TS-0042']) }), []);
    });

    it('asks for the serial at every save, only for products that need one', () => {
        const lines = [gold, amc];
        assert.deepEqual(lineSerialIssues(lines, { required: new Set(['p-gold']) }), [
            { path: ['lineItems', '0', 'tallySerialNo'], message: serialRequiredMessage('TallyPrime Gold') },
        ]);
        assert.equal(serialRequiredMessage('TallyPrime Gold'), 'Tally Serial No is required for TallyPrime Gold.');
    });

    it('takes several serials only for a product with Multiple Tally Serials', () => {
        const line = { ...gold, tallySerialNo: '712345678, 712345679' };
        assert.deepEqual(lineSerialIssues([line], { required: new Set(['p-gold']), multiple: new Set(['p-gold']) }), []);
        assert.deepEqual(lineSerialIssues([line], { required: new Set(['p-gold']) }), [{ path: ['lineItems', '0', 'tallySerialNo'], message: singleSerialMessage('TallyPrime Gold') }]);
        // Each serial is checked.
        assert.equal(lineSerialIssues([{ ...gold, tallySerialNo: '712345678, 61234' }], { required: new Set(), multiple: new Set(['p-gold']) })[0]?.message, 'Tally Serial No must be exactly 9 digits (you entered 5).');
    });
});

describe('splitSerials', () => {
    it('reads comma separated serials, each once', () => {
        assert.deepEqual(splitSerials(' 712345678,712345679 , 712345678,, '), ['712345678', '712345679']);
        assert.deepEqual(splitSerials(null), []);
    });
});

describe('serialsToStore (CRM-392)', () => {
    const won = { salesStage: 'Closed Won', isDeleted: false, organizationId: 'org-1' };

    it('stores each line serial once, in line order, with its product', () => {
        const stored = serialsToStore({
            ...won,
            lineItems: [
                { ...amc, tallySerialNo: '722222222', sortOrder: 1 },
                { ...gold, tallySerialNo: ' 711111111 ', sortOrder: 0 },
                { ...amc, tallySerialNo: '711111111', sortOrder: 2 },
                { ...amc, tallySerialNo: '', sortOrder: 3 },
            ],
        });
        assert.deepEqual(stored, [
            { serialNo: '711111111', productId: 'p-gold', productName: 'TallyPrime Gold' },
            { serialNo: '722222222', productId: 'p-amc', productName: 'Tally AMC' },
        ]);
    });

    it('stores nothing unless the live opportunity is Closed Won with an organization', () => {
        const lineItems = [{ ...gold, tallySerialNo: '711111111' }];
        assert.deepEqual(serialsToStore({ ...won, salesStage: 'PO', lineItems }), []);
        assert.deepEqual(serialsToStore({ ...won, isDeleted: true, lineItems }), []);
        assert.deepEqual(serialsToStore({ ...won, organizationId: null, lineItems }), []);
        assert.equal(isClosedWon('Closed Won '), true);
    });

    it('keeps the serial of an opportunity saved before CRM-390 without line items', () => {
        assert.deepEqual(serialsToStore({ ...won, tallySerialNo: '733333333', lineItems: [] }), [{ serialNo: '733333333', productId: null, productName: null }]);
        // With lines, the lines' serials count (the migration moved the old value onto the first one).
        assert.deepEqual(serialsToStore({ ...won, tallySerialNo: '733333333', lineItems: [gold] }), []);
    });
});

describe('opportunityTallySerial', () => {
    it("is the first line's serial, else the legacy value", () => {
        assert.equal(opportunityTallySerial({ tallySerialNo: '700000000', lineItems: [{ tallySerialNo: '' }, { tallySerialNo: '711111111' }] }), '711111111');
        assert.equal(opportunityTallySerial({ tallySerialNo: ' 700000000 ', lineItems: [] }), '700000000');
        assert.equal(opportunityTallySerial({}), '');
    });
});

/** A live opportunity of organization `org` with one line per serial (code review P5). */
function opp(id: string, org: string | null, serials: string[], salesStage = 'Closed Won', extra: Partial<SerialOpportunity> = {}): SerialOpportunity {
    return {
        id,
        organizationId: org,
        salesStage,
        isDeleted: false,
        tallySerialNo: null,
        lineItems: serials.map((serial, i) => ({ productId: `p-${serial}`, productName: `Product ${serial}`, tallySerialNo: serial, sortOrder: i })),
        ...extra,
    };
}

const row = (id: string, organizationId: string, serialNo: string, opportunityId: string | null, productId: string | null = `p-${serialNo}`): SerialRow => ({
    id,
    organizationId,
    serialNo,
    opportunityId,
    productId,
    productName: productId ? `Product ${serialNo}` : null,
});

const candidate = (o: SerialOpportunity, createdAt: string): RestoreCandidate => ({ ...o, createdAt: new Date(createdAt) });
const byId = (...opps: SerialOpportunity[]) => new Map(opps.map((o) => [o.id, o]));

describe('planSerialSync', () => {
    it('stores the serials of a Closed Won opportunity its organization does not hold yet', () => {
        const a = opp('a', 'org1', ['700000001', '700000002']);
        const plan = planSerialSync(['a'], byId(a), [row('r1', 'org1', '700000001', 'other')], []);
        assert.deepEqual(plan.deleteIds, []);
        assert.deepEqual(plan.create.map((r) => [r.organizationId, r.serialNo, r.opportunityId]), [['org1', '700000002', 'a']]);
    });

    it('takes back the serials of an opportunity that left Closed Won, and restores one another opportunity still carries', () => {
        const a = opp('a', 'org1', ['700000001'], 'Proposal');
        const b = opp('b', 'org1', ['700000001']);
        const plan = planSerialSync(['a'], byId(a), [row('r1', 'org1', '700000001', 'a')], [candidate(b, '2026-01-02'), candidate(a, '2026-01-01')]);
        assert.deepEqual(plan.deleteIds, ['r1']);
        assert.deepEqual(plan.create.map((r) => [r.serialNo, r.opportunityId]), [['700000001', 'b']]);
    });

    it('restores from the oldest other opportunity, never the one giving the serial up', () => {
        const a = opp('a', 'org1', [], 'Closed Won', { isDeleted: true });
        const b = opp('b', 'org1', ['700000001']);
        const c = opp('c', 'org1', ['700000001']);
        const plan = planSerialSync(['a'], byId(a), [row('r1', 'org1', '700000001', 'a')], [candidate(c, '2026-01-03'), candidate(b, '2026-01-02')]);
        assert.deepEqual(plan.create.map((r) => r.opportunityId), ['b']);
    });

    it('works through the batch in order: a later opportunity sees what an earlier one stored', () => {
        const a = opp('a', 'org1', ['700000001']);
        const b = opp('b', 'org1', ['700000001']);
        const plan = planSerialSync(['a', 'b'], byId(a, b), [], []);
        assert.deepEqual(plan.create.map((r) => r.opportunityId), ['a']);
    });

    it('moves nothing twice when a restored serial goes to an opportunity later in the batch', () => {
        const a = opp('a', 'org1', [], 'Lost');
        const b = opp('b', 'org1', ['700000001']);
        const plan = planSerialSync(['a', 'b'], byId(a, b), [row('r1', 'org1', '700000001', 'a')], [candidate(b, '2026-01-01')]);
        assert.deepEqual(plan.deleteIds, ['r1']);
        assert.deepEqual(plan.create.map((r) => [r.serialNo, r.opportunityId]), [['700000001', 'b']]);
    });

    it('updates its own rows when a line changes product, and leaves other opportunities\' rows alone', () => {
        const a = opp('a', 'org1', ['700000001', '700000002']);
        const plan = planSerialSync(['a'], byId(a), [row('r1', 'org1', '700000001', 'a', 'old'), row('r2', 'org1', '700000002', 'other', 'old')], []);
        assert.deepEqual(plan.update, [{ id: 'r1', productId: 'p-700000001', productName: 'Product 700000001' }]);
        assert.deepEqual(plan.create, []);
    });

    it('takes back every row of an opportunity moved to another organization and stores them there', () => {
        const a = opp('a', 'org2', ['700000001']);
        const plan = planSerialSync(['a'], byId(a), [row('r1', 'org1', '700000001', 'a')], []);
        assert.deepEqual(plan.deleteIds, ['r1']);
        assert.deepEqual(plan.create.map((r) => [r.organizationId, r.serialNo]), [['org2', '700000001']]);
    });

    it('takes back the rows of an opportunity that no longer exists', () => {
        const plan = planSerialSync(['gone'], new Map(), [row('r1', 'org1', '700000001', 'gone')], []);
        assert.deepEqual(plan.deleteIds, ['r1']);
        assert.deepEqual(plan.create, []);
    });

    it('stores each serial of a line holding several once, and the legacy value of an opportunity without lines', () => {
        const a = { ...opp('a', 'org1', []), lineItems: [{ productId: 'p', productName: 'P', tallySerialNo: '700000001, 700000002, 700000001', sortOrder: 0 }] };
        const b = opp('b', 'org2', [], 'Closed Won', { tallySerialNo: '700000009' });
        const plan = planSerialSync(['a', 'b'], byId(a, b), [], []);
        assert.deepEqual(plan.create.map((r) => [r.organizationId, r.serialNo]), [['org1', '700000001'], ['org1', '700000002'], ['org2', '700000009']]);
    });
});

describe('mergeFoundSerials (CRM-448 / CRM-569)', () => {
    it('keeps each serial once, in the order found, splitting multi-serial lines', () => {
        const merged = mergeFoundSerials([
            { serialNo: '712345678', ...gold, opportunityId: 'o1' },
            { serialNo: '712345679, 712345678', ...amc, opportunityId: 'o2' },
            { serialNo: ' ', opportunityId: 'o3' },
            { serialNo: '712345680', source: 'CON-0001' },
        ]);
        assert.deepEqual(
            merged.map((r) => [r.serialNo, r.productName, r.opportunityId ?? '', r.source ?? '']),
            [
                ['712345678', 'TallyPrime Gold', 'o1', ''],
                ['712345679', 'Tally AMC', 'o2', ''],
                ['712345680', undefined, '', 'CON-0001'],
            ]
        );
    });

    it('fills a missing product from a later record holding the same serial', () => {
        const [row] = mergeFoundSerials([{ serialNo: '712345678', opportunityId: 'o1' }, { serialNo: '712345678', ...gold, opportunityId: 'o2' }]);
        assert.equal(row.productName, 'TallyPrime Gold');
        assert.equal(row.opportunityId, 'o1');
    });

    it('stops at the limit', () => {
        assert.equal(mergeFoundSerials([{ serialNo: '1, 2, 3' }], 2).length, 2);
    });
});
