import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Talkers } from './employee360.customers.js';
import type { Employee } from './employee360.people.js';
import { suggest, type Candidate, type Known, type Thing } from './employee360.suggest.js';
import type { HandedModule, Product, Topic } from './employee360.types.js';

/** Who is suggested for what falls due while somebody of Sales is away. */

const DAY = '2027-01-04';
const employee = (username: string, over: Partial<Employee> = {}) => ({ username, name: username, team: { by: 'department', name: 'Sales' }, onLeave: false, away: null, ...over }) as Employee;
const candidate = (username: string, over: Partial<Omit<Candidate, 'employee'>> & { employee?: Partial<Employee> } = {}): Candidate => ({ team: true, modules: ['leads', 'opportunities', 'contracts', 'tickets', 'activities'], works: true, products: [], topics: [], ...over, employee: employee(username, over.employee) });
const thing = (id: string, over: Partial<Thing['item']> = {}, about: string[] = []): Thing => ({ item: { module: 'activities', id, kind: 'activity', owners: ['amit'], organizationId: null, day: DAY, at: null, until: null, late: false, type: null, repeats: false, deal: null, ...over } as Thing['item'], on: DAY, about });
const product = (won: number, closed = won, others: number | null = null): Product => ({ key: 'tally amc', label: 'Tally AMC', won, closed, others });
const topic = (solved: number, minutes: number): Topic => ({ key: 'gst returns', label: 'GST Returns', solved, minutes, others: null });

/** `open`: how much each has to do already. */
function ask(things: Thing[], candidates: Candidate[], { open = {}, talkers = new Map(), busy = [] }: { open?: Record<string, number>; talkers?: Talkers; busy?: Known['busy'] } = {}) {
    const everybody = candidates.map((one) => one.employee);
    return suggest(things, candidates, { everybody, today: '2026-12-28', openOf: (username) => open[username] ?? 0, talkers, busy }).map((one) => one && [one.username, one.why]);
}
const talked = (...usernames: string[]): Talkers => new Map([['G1', usernames.map((username) => ({ username, recent: 1, last: '2026-12-20' }))]]);

describe('who takes over what', () => {
    it('is who knows the matter, then who talked to the customer last, then who wins such deals', () => {
        const ticket = thing('T1', { module: 'tickets', kind: 'ticket', organizationId: 'G1' }, ['GST Returns']);
        const solver = candidate('neha', { topics: [topic(8, 40)] });
        const winner = candidate('ravi', { products: [product(5)] });
        const plain = candidate('asha');
        const people = [plain, winner, solver];
        assert.deepEqual(ask([ticket], people, { talkers: talked('asha') }), [['neha', 'solved']]);
        assert.deepEqual(ask([thing('A1', { organizationId: 'G1' }, ['Tally AMC'])], people, { talkers: talked('gone', 'asha') }), [['asha', 'talked']]);
        assert.deepEqual(ask([thing('A1', { organizationId: 'G2' }, ['Tally AMC'])], people, { talkers: talked('asha') }), [['ravi', 'won']]);
    });

    it('says how many they won or solved, and who does it fastest', () => {
        const amc = thing('O1', { module: 'opportunities' }, ['Tally AMC']);
        const gst = thing('T1', { module: 'tickets' }, ['GST Returns']);
        const known = { everybody: [], today: DAY, openOf: () => 0, talkers: new Map(), busy: [] };
        const [won, solved] = suggest([amc, gst], [candidate('ravi', { products: [product(5)] }), candidate('neha', { topics: [topic(8, 40)] })], known);
        assert.deepEqual(won, { username: 'ravi', why: 'won', count: 5, label: 'Tally AMC' });
        assert.deepEqual(solved, { username: 'neha', why: 'solved', count: 8, label: null });
        assert.deepEqual(ask([gst], [candidate('neha', { topics: [topic(8, 40)] }), candidate('ravi', { topics: [topic(3, 90)] })]), [['neha', 'fastest']]);
    });

    it('doesn’t take a few deals, or fewer than the others win, for knowing the product', () => {
        const amc = thing('O1', { module: 'opportunities' }, ['Tally AMC']);
        assert.deepEqual(ask([amc], [candidate('ravi', { products: [product(2)] }), candidate('neha', { products: [product(3, 10, 60)] })], { open: { ravi: 9, neha: 8 } }), [['neha', 'least']]);
    });

    it('is only somebody of the team who is at work and may edit it', () => {
        const people = [
            candidate('other', { team: false }),
            candidate('away', { employee: { away: { from: DAY, to: DAY } } }),
            candidate('leave', { employee: { onLeave: true } }),
            candidate('reader', { modules: ['leads'] as HandedModule[] }),
        ];
        assert.deepEqual(ask([thing('A1')], people), [null]);
        assert.deepEqual(ask([thing('A1')], [...people, candidate('neha')]), [['neha', 'least']]);
    });

    it('leaves out who is busy then, also with what was just suggested to them', () => {
        const at = (id: string, from: string, until: string | null = null) => thing(id, { at: `${DAY}T${from}:00.000Z`, until: until && `${DAY}T${until}:00.000Z` });
        const people = [candidate('asha'), candidate('neha')];
        const busy = [{ username: 'Asha', from: new Date(`${DAY}T05:00:00Z`), to: new Date(`${DAY}T06:00:00Z`), activityId: 'X' }] as unknown as Known['busy'];
        assert.deepEqual(ask([at('A1', '05:30')], people, { busy }), [['neha', 'free']]);
        assert.deepEqual(ask([at('A1', '06:00')], people, { busy, open: { neha: 1 } }), [['asha', 'free']]);
        assert.deepEqual(ask([at('A1', '08:00', '09:00'), at('A2', '08:30'), at('A3', '08:45')], people), [['asha', 'free'], ['neha', 'free'], null]);
    });

    it('spreads the work, but keeps one customer with one person', () => {
        const people = [candidate('asha'), candidate('neha')];
        assert.deepEqual(ask([thing('A1'), thing('A2'), thing('A3')], people)?.map((one) => one?.[0]), ['asha', 'neha', 'asha']);
        assert.deepEqual(ask([thing('A1', { organizationId: 'G1' }), thing('A2', { organizationId: 'G1' })], people), [['asha', 'least'], ['asha', 'same']]);
    });

    it('gives no more to who has a lot to do, and nothing by itself to who does no such work', () => {
        const people = [candidate('asha', { products: [product(9)] }), candidate('boss', { works: false }), ...['b', 'c', 'd'].map((name) => candidate(name))];
        const open = { asha: 30, b: 10, c: 11, d: 12 };
        assert.deepEqual(ask([thing('O1', { module: 'opportunities' }, ['Tally AMC'])], people, { open })?.map((one) => one?.[0]), ['b']);
    });
});
