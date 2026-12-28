import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { contractDto, contractNumbers, follows, judgeContracts, offersFor, stateOf, visitsPerContract, yearlyValue, type ContractFacts, type ContractsRead, type DealOffer, type Offer, type Visit } from './customer360.contracts.js';

const TODAY = '2026-12-26';
const contract = (over: Partial<ContractFacts> = {}): ContractFacts => ({
    id: 'C1',
    assignedTo: 'amit',
    createdBy: 'amit',
    title: 'Tally AMC',
    serial: '740000118',
    value: 12000,
    from: '2026-01-05',
    to: '2027-01-04',
    allocatedVisits: null,
    ...over,
});
const offer = (day: string, ...about: string[]): Offer => ({ id: day, day, about: new Set(about) });
const deal = (day: string, ...about: string[]): DealOffer => ({ ...offer(day, ...about), assignedTo: 'amit', createdBy: 'amit' });
const judge = (contracts: ContractFacts[], over: Partial<ContractsRead> = {}, today = TODAY) => judgeContracts({ contracts, quotes: [], deals: [], made: [], planned: [], daysBefore: 15, ...over }, today);

describe('what a contract is worth in a year', () => {
    it('is its value when it runs for about a year or less', () => {
        assert.equal(yearlyValue(contract()), 12000);
        assert.equal(yearlyValue(contract({ from: '2026-01-01', to: '2026-06-30' })), 12000);
        assert.equal(yearlyValue(contract({ from: '2026-01-01', to: '2027-01-31' })), 12000);
    });

    it('is that of twelve months when it runs over years', () => {
        assert.equal(yearlyValue(contract({ value: 36000, from: '2025-08-09', to: '2028-08-08' })), 12000);
        assert.equal(yearlyValue(contract({ value: 36000, from: '2025-01-01', to: '2026-06-30' })), 24000);
    });

    it('is its value when a date is missing, and nothing without a value', () => {
        assert.equal(yearlyValue(contract({ to: '' })), 12000);
        assert.equal(yearlyValue(contract({ value: null })), null);
    });
});

describe('where a contract stands', () => {
    it('goes by its dates, both of them its own', () => {
        assert.equal(stateOf(contract({ to: TODAY }), TODAY), 'running');
        assert.equal(stateOf(contract({ to: '2026-12-25' }), TODAY), 'ended');
        assert.equal(stateOf(contract({ from: TODAY }), TODAY), 'running');
        assert.equal(stateOf(contract({ from: '2026-12-27' }), TODAY), 'upcoming');
        assert.equal(stateOf(contract({ from: '', to: '' }), TODAY), 'running');
    });

    it('is carried on by one with its title that ends later, on its serial', () => {
        const next = contract({ id: 'C2', title: ' tally amc ', from: '2027-01-05', to: '2028-01-04' });
        assert.equal(follows(next, contract()), true);
        assert.equal(follows({ ...next, serial: '' }, contract()), true);
        assert.equal(follows({ ...next, serial: '740000254' }, contract()), false);
        assert.equal(follows({ ...next, title: 'Biz Analyst' }, contract()), false);
        assert.equal(follows(contract(), next), false);
        assert.equal(follows(contract(), contract()), false);
    });
});

describe('the next contract', () => {
    it('is what a quotation is about that was made as this one ends, for a product that makes it', () => {
        const offers = [offer('2026-10-05', 'tally amc'), offer('2026-10-06', 'tally amc'), offer('2026-12-01', 'biz analyst')];
        assert.deepEqual(offersFor(contract(), offers).map(({ day }) => day), ['2026-10-06']);
        assert.deepEqual(offersFor(contract({ to: '' }), offers), []);
    });

    it('is asked for until it is quoted or there', () => {
        const [open] = judge([contract()]);
        assert.deepEqual([open.warn, open.quoted, open.quoteBy, open.daysLeft], [true, false, '2026-12-20', 9]);
        const [quoted] = judge([contract()], { quotes: [offer('2026-12-20', 'tally amc')] });
        assert.deepEqual([quoted.warn, quoted.quoted, quoted.quoteBy], [false, true, null]);
        const [renewed] = judge([contract(), contract({ id: 'C2', from: '2027-01-05', to: '2028-01-04' })]);
        assert.deepEqual([renewed.id, renewed.warn, renewed.quoted, renewed.quoteBy], ['C1', false, false, null]);
    });

    it('asks for attention from 30 days before the end', () => {
        assert.equal(judge([contract({ to: '2027-01-25' })])[0].warn, true);
        assert.equal(judge([contract({ to: '2027-01-26' })])[0].warn, false);
        assert.equal(judge([contract({ to: '' })])[0].warn, false);
    });

    it('knows the open deal it can be quoted from, the latest', () => {
        const [{ renewalDeal }] = judge([contract()], { deals: [deal('2026-12-10', 'tally amc'), deal('2026-11-10', 'tally amc')] });
        assert.equal(renewalDeal?.id, '2026-12-10');
        assert.equal(judge([contract()])[0].renewalDeal, null);
    });
});

describe('the list', () => {
    it('keeps one that ended for 90 days, unless it was renewed', () => {
        assert.equal(judge([contract({ to: '2026-09-27' })]).length, 1);
        assert.equal(judge([contract({ to: '2026-09-26' })]).length, 0);
        assert.deepEqual(judge([contract({ to: '2026-12-01' }), contract({ id: 'C2', from: '2026-12-02', to: '2027-12-01' })]).map(({ id }) => id), ['C2']);
    });

    it('starts with the one that ends first, and has the ended ones last', () => {
        const ids = judge([contract({ id: 'open', title: 'A', to: '' }), contract({ id: 'ended', title: 'B', to: '2026-12-01' }), contract({ id: 'late', title: 'C', to: '2028-01-01' }), contract({ id: 'soon', title: 'D' })]).map(({ id }) => id);
        assert.deepEqual(ids, ['soon', 'late', 'open', 'ended']);
    });

    it('says how much of the time is over', () => {
        const [half] = judge([contract({ from: '2026-12-25', to: '2026-12-28' })]);
        assert.equal(half.through, 0.5);
        assert.equal(judge([contract({ from: '2026-01-01', to: '2026-12-01' })])[0].through, 1);
        assert.equal(judge([contract({ from: '2027-01-01', to: '2027-12-01' })])[0].through, null);
        assert.equal(judge([contract({ from: '' })])[0].through, null);
    });
});

describe('visits', () => {
    const visit = (day: string, contractId: string | null = null): Visit => ({ day, contractId });
    const [first, second] = [contract({ allocatedVisits: 6 }), contract({ id: 'C2', title: 'Cloud', to: '2027-06-30', allocatedVisits: 4 })];

    it('count for the contract they are linked to, else for the one they fall in that ends first', () => {
        const used = visitsPerContract([second, first], [visit('2026-03-01'), visit('2026-04-01', 'C2'), visit('2027-02-01'), visit('2025-12-31')]);
        assert.deepEqual([...used].sort(), [['C1', 1], ['C2', 2]]);
    });

    it('linked to a contract without agreed visits are not taken off another', () => {
        assert.deepEqual([...visitsPerContract([first, contract({ id: 'C3' })], [visit('2026-03-01', 'C3')])], [['C1', 0]]);
    });

    it('are left when they are neither made nor planned, while the contract runs', () => {
        const read = { made: [visit('2026-03-01'), visit('2026-05-01')], planned: [visit('2026-12-30')] };
        const [running] = judge([first], read);
        assert.deepEqual([running.visits, running.visitsLeft], [{ used: 2, agreed: 6 }, 3]);
        const [ended] = judge([contract({ to: '2026-12-01', allocatedVisits: 6 })], read);
        assert.deepEqual([ended.visits, ended.visitsLeft], [{ used: 2, agreed: 6 }, 0]);
    });
});

describe('the numbers', () => {
    const contracts = judge(
        [contract({ allocatedVisits: 6 }), contract({ id: 'C2', title: 'TSS', value: null, to: '2027-03-31' }), contract({ id: 'C3', title: 'Cloud', value: 50000, from: '2027-01-01', to: '2027-12-31' }), contract({ id: 'C4', title: 'Old', value: 9000, to: '2026-12-01' })],
        { made: [{ day: '2026-03-01', contractId: null }] },
    );

    it('are of the running ones', () => {
        assert.deepEqual(contractNumbers(contracts, true), { running: 2, yearly: 12000, visits: { used: 1, agreed: 6 } });
        assert.deepEqual(contractNumbers([], true), { running: 0, yearly: 0, visits: null });
    });

    it('leave the money out for a role that does not open it', () => {
        assert.equal(contractNumbers(contracts, false).yearly, null);
        assert.equal(contractDto(contracts[0], false).yearly, null);
        assert.equal(contractDto(contracts[0], true).yearly, 12000);
    });

    it('keep to themselves whose a contract is and which deal it is quoted from', () => {
        const dto = contractDto(contracts[0], true);
        for (const key of ['assignedTo', 'createdBy', 'quoteBy', 'renewalDeal', 'visitsLeft']) assert.equal(key in dto, false, key);
    });
});
