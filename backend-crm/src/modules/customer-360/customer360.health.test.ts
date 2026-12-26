import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import type { JudgedContract } from './customer360.contracts.js';
import type { CustomerFacts } from './customer360.facts.js';
import { healthOf, reasonDto, reasonText, type FoundReason } from './customer360.health.js';
import { byNeed, countsOf, endingMonths, nextEndOf, whyOf, type JudgedCustomer } from './customer360.healthList.js';
import { changesOf, monthBefore } from './customer360.history.js';

const TODAY = '2026-12-26';
const contract = (over: Partial<JudgedContract> = {}): JudgedContract => ({
    id: 'C1',
    assignedTo: 'amit',
    createdBy: 'amit',
    title: 'Tally AMC',
    serial: null,
    yearly: 12000,
    from: '2026-08-01',
    to: '2027-07-31',
    state: 'running',
    daysLeft: 217,
    through: 0.4,
    warn: false,
    quoted: false,
    visits: null,
    renewed: false,
    quoteBy: null,
    renewalDeal: null,
    visitsLeft: 0,
    ...over,
});
/** A customer nothing is wrong with. */
const facts = (over: Partial<CustomerFacts> = {}): CustomerFacts => ({
    id: 'G1',
    name: 'Suvarna Polymers',
    assignedTo: 'amit',
    createdBy: 'amit',
    added: '2022-08-01',
    active: true,
    since: '2022-08-29',
    lastWon: '2026-06-01',
    contracts: [contract()],
    tickets: { open: 2, late: 0 },
    talk: '2026-12-20',
    main: null,
    quotedSince: null,
    ...over,
});
const judged = (over: Partial<CustomerFacts> = {}) => {
    const health = healthOf(facts(over), TODAY);
    return health && [health.level, ...health.reasons.map(({ kind, count }) => `${kind} ${count}`)];
};

describe('who is a customer', () => {
    it('has a contract, or bought something within a year', () => {
        assert.deepEqual(judged(), ['good']);
        assert.deepEqual(judged({ contracts: [], lastWon: '2025-12-26' }), ['good']);
        assert.equal(judged({ contracts: [], lastWon: '2025-12-25' }), null);
        assert.equal(judged({ contracts: [], lastWon: null }), null);
    });

    it('is neither who never bought, nor who is Inactive', () => {
        assert.equal(judged({ since: null }), null);
        assert.equal(judged({ active: false }), null);
    });

    it('is New for a month, whatever there is', () => {
        assert.deepEqual(judged({ since: '2026-11-27', tickets: { open: 3, late: 3 } }), ['new']);
        assert.deepEqual(judged({ since: '2026-11-26', tickets: { open: 3, late: 3 } }), ['risk', 'tickets 3']);
    });
});

describe('how a customer is doing', () => {
    it('is At risk with a contract that ended, or ends within a week, and isn’t quoted', () => {
        assert.deepEqual(judged({ contracts: [contract({ state: 'ended', daysLeft: -12, warn: true })] }), ['risk', 'ended 12']);
        assert.deepEqual(judged({ contracts: [contract({ daysLeft: 7, warn: true })] }), ['risk', 'ending 7']);
        assert.deepEqual(judged({ contracts: [contract({ daysLeft: 8, warn: true })] }), ['watch', 'ending 8']);
        // Quoted, or carried on by another one.
        assert.deepEqual(judged({ contracts: [contract({ state: 'ended', daysLeft: -12 })] }), ['good']);
    });

    it('is Watch with one late ticket, At risk with two', () => {
        assert.deepEqual(judged({ tickets: { open: 4, late: 1 } }), ['watch', 'tickets 1']);
        assert.deepEqual(judged({ tickets: { open: 4, late: 2 } }), ['risk', 'tickets 2']);
    });

    it('is Watch after 30 days without a talk, At risk after 60', () => {
        assert.deepEqual(judged({ talk: '2026-11-27' }), ['good']);
        assert.deepEqual(judged({ talk: '2026-11-26' }), ['watch', 'quiet 30']);
        assert.deepEqual(judged({ talk: '2026-10-27' }), ['risk', 'quiet 60']);
    });

    it('is never At risk for a talk that isn’t in the CRM', () => {
        assert.deepEqual(judged({ talk: null }), ['watch', 'quiet null']);
        assert.deepEqual(judged({ talk: null, added: '2026-12-01' }), ['good']);
    });

    it('asks for the main contact only while others there are talked with', () => {
        const main = { name: 'Sunita Rao', assignedTo: 'amit', createdBy: 'amit', talk: '2026-11-23' };
        assert.deepEqual(judged({ main }), ['watch', 'main 33']);
        assert.deepEqual(judged({ main, talk: '2026-11-23' }), ['watch', 'quiet 33']);
        assert.deepEqual(judged({ main: { ...main, talk: null } }), ['good']);
        assert.deepEqual(judged({ main: { ...main, talk: '2026-11-27' } }), ['good']);
    });

    it('is Watch with a quotation unanswered for two weeks', () => {
        assert.deepEqual(judged({ quotedSince: '2026-12-13' }), ['good']);
        assert.deepEqual(judged({ quotedSince: '2026-12-12' }), ['watch', 'quote 14']);
    });

    it('names the serious reasons first', () => {
        assert.deepEqual(judged({ contracts: [contract({ daysLeft: 19, warn: true })], tickets: { open: 5, late: 2 }, talk: '2026-10-01', quotedSince: '2026-12-01' }), ['risk', 'tickets 2', 'quiet 86', 'ending 19', 'quote 25']);
    });
});

describe('a reason in words', () => {
    it('says what it is about', () => {
        const text = (kind: FoundReason['kind'], count: number | null, name: string | null = null) => reasonText({ kind, count, name });
        assert.deepEqual(
            [text('ended', 1, 'Tally AMC'), text('ending', 19, 'Tally AMC'), text('ending', 0), text('tickets', 1), text('tickets', 3), text('quiet', 74), text('quiet', null), text('main', 33, 'Sunita Rao'), text('quote', 22)],
            ['Tally AMC ended 1 day ago', 'Tally AMC ends in 19 days, not quoted', 'A contract ends today, not quoted', '1 ticket late', '3 tickets late', 'No talk for 74 days', 'No talk logged yet', 'Sunita Rao: no talk for 33 days', 'Quote unanswered for 22 days'],
        );
    });

    beforeEach(() => setSnapshotForTests([{ name: 'Own', adminPanel: false, permissions: { contracts: { view: 'own' } } }]));
    afterEach(() => setSnapshotForTests(null));

    it('names a contract or a person only to who may open them', () => {
        const viewer: AuthUser = { id: 1, username: 'amit', role: 'Own' };
        const reason = (assignedTo: string): FoundReason => ({ kind: 'ended', serious: true, count: 12, name: 'Tally AMC', of: { module: 'contracts', assignedTo, createdBy: assignedTo } });
        assert.deepEqual(reasonDto(reason('amit'), viewer), { kind: 'ended', serious: true, text: 'Tally AMC ended 12 days ago' });
        assert.equal(reasonDto(reason('neha'), viewer).text, 'A contract ended 12 days ago');
    });
});

describe('the list', () => {
    const customer = (name: string, over: Partial<CustomerFacts>, yearly = 0): JudgedCustomer => {
        const one = facts({ id: name, name, ...over });
        return { facts: one, health: healthOf(one, TODAY)!, contracts: one.contracts, owner: 'amit', yearly };
    };
    const customers = [
        customer('good', {}),
        customer('watch', { tickets: { open: 1, late: 1 } }, 90000),
        customer('small', { tickets: { open: 2, late: 2 } }, 1000),
        customer('big', { tickets: { open: 2, late: 2 } }, 5000),
        customer('two', { tickets: { open: 2, late: 2 }, talk: '2026-10-01' }),
        customer('new', { since: '2026-12-20' }),
    ];

    it('has who needs us most first: by the serious reasons, then by what they are worth', () => {
        assert.deepEqual([...customers].sort(byNeed).map(({ facts: { name } }) => name), ['two', 'big', 'small', 'watch', 'good', 'new']);
    });

    it('counts the levels and the reasons', () => {
        assert.deepEqual(countsOf(customers), { attention: 4, risk: 3, watch: 1, good: 1, new: 1 });
        assert.deepEqual(whyOf(customers), [{ kind: 'tickets', count: 4 }, { kind: 'quiet', count: 1 }]);
    });

    it('has the contract that ends first and isn’t carried on', () => {
        assert.deepEqual(nextEndOf([contract(), contract({ to: '2027-01-04', daysLeft: 9, renewed: true }), contract({ to: '2027-02-28', daysLeft: 64 }), contract({ to: null, daysLeft: null })]), { day: '2027-02-28', daysLeft: 64 });
        assert.equal(nextEndOf([]), null);
    });

    it('has the ends of this month and the next five, over the turn of the year', () => {
        const months = endingMonths([contract({ to: '2026-12-25' }), contract({ to: TODAY }), contract({ to: '2027-01-31', quoted: true }), contract({ to: '2027-01-01' }), contract({ to: '2027-05-31', renewed: true }), contract({ to: '2027-06-01' })], TODAY);
        assert.deepEqual(months.map(({ month, quoted, open }) => [month, quoted, open]), [
            ['2026-12', 0, 1],
            ['2027-01', 1, 1],
            ['2027-02', 0, 0],
            ['2027-03', 0, 0],
            ['2027-04', 0, 0],
            ['2027-05', 0, 0],
        ]);
    });
});

describe('what is remembered of a month', () => {
    it('is written once, and again when it changed', () => {
        const { fresh, moved } = changesOf(new Map([['a', 'good'], ['b', 'risk'], ['c', 'watch'], ['d', 'risk']]), new Map([['a', 'good'], ['b', 'good'], ['d', 'watch'], ['gone', 'good']]));
        assert.deepEqual(fresh, [{ organizationId: 'c', level: 'watch' }]);
        assert.deepEqual([...moved], [['risk', ['b', 'd']]]);
    });

    it('is looked up a month back', () => {
        assert.deepEqual([monthBefore('2026-12-26'), monthBefore('2027-01-01'), monthBefore('2026-10-31')], ['2026-11', '2026-12', '2026-09']);
    });
});
