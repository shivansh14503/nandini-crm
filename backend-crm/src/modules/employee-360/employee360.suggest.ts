import type { Busy } from '../pulse/pulse.busy.js';
import type { Talkers } from './employee360.customers.js';
import { loadOf } from './employee360.load.js';
import { isAway, lower, type Employee } from './employee360.people.js';
import type { HandedModule, Product, Suggested, Topic } from './employee360.types.js';
import type { OpenItem } from './employee360.work.js';

/**
 * Who best takes over what falls due while somebody is away (CRM-747). First who knows the matter or the customer, then who
 * has the least to do; only people of the same team who are at work that day, may edit such a record, and are free when it has
 * a time. What is suggested to somebody counts as theirs for the next thing, so not everything goes to one. Pure.
 */

/** Somebody knows a product or a topic from this many on. */
const KNOWS_AT_LEAST = 3;
/** A follow-up says when it begins, not how long it takes. */
const USUAL_MS = 30 * 60_000;

export interface Thing {
    item: OpenItem & { module: HandedModule };
    /** The day somebody has to do it: today for what is late. */
    on: string;
    /** Its product categories, or its Nature of Call. */
    about: readonly string[];
}

export interface Candidate {
    employee: Employee;
    team: boolean;
    modules: readonly HandedModule[];
    /** They do such work every day: not somebody of the team who does something else, or whom the others report to. */
    works: boolean;
    /** What they win and what they solve, beside the others. */
    products: readonly Product[];
    topics: readonly Topic[];
}

export interface Known {
    everybody: readonly Employee[];
    today: string;
    openOf: (username: string) => number;
    talkers: Talkers;
    busy: readonly Busy[];
}

interface Span {
    from: Date;
    to: Date;
}

/** When something is, if it is at a time. The time of a ticket is when it must be solved by. */
function spanOf({ module, at, until }: OpenItem): Span | null {
    if (!at || module === 'tickets') return null;
    const from = new Date(at);
    return { from, to: until ? new Date(until) : new Date(from.getTime() + USUAL_MS) };
}

const overlap = (a: Span, b: Span): boolean => a.from < b.to && b.from < a.to;

const most = <T>(list: readonly T[], of: (one: T) => number): T | undefined => list.reduce<T | undefined>((best, one) => (best === undefined || of(one) > of(best) ? one : best), undefined);

/** One suggestion for each of `things`, in their order; null where nobody suits. */
export function suggest(things: readonly Thing[], candidates: readonly Candidate[], { everybody, today, openOf, talkers, busy }: Known): (Suggested | null)[] {
    const team = candidates.filter((one) => one.team);
    const given = new Map<string, { spans: Span[]; count: number; customers: Set<string> }>(team.map(({ employee }) => [lower(employee.username), { spans: [], count: 0, customers: new Set() }]));
    const givenTo = ({ employee }: Candidate) => given.get(lower(employee.username))!;
    const open = (username: string) => openOf(username) + (given.get(lower(username))?.count ?? 0);
    const levelOf = ({ employee }: Candidate) => loadOf(employee, everybody, open, today, true).level;

    const pick = ({ item, on, about }: Thing): (Suggested & { candidate: Candidate }) | null => {
        const span = spanOf(item);
        const able = team.filter((one) => {
            const name = lower(one.employee.username);
            const isFree = !span || !(givenTo(one).spans.some((other) => overlap(span, other)) || busy.some((other) => lower(other.username) === name && other.activityId !== item.id && overlap(span, other)));
            return one.modules.includes(item.module) && !isAway(one.employee, on) && isFree;
        });
        const chosen = (candidate: Candidate, why: Suggested['why'], count: number | null = null, label: string | null = null) => ({ candidate, username: candidate.employee.username, why, count, label });
        // Who has a lot to do already isn't given more, however well they know it.
        const fit = able.filter((one) => levelOf(one) !== 'heavy');
        const keys = new Set(about.map(lower));

        const solvers = fit.flatMap((one) => one.topics.filter(({ key, solved }) => item.module === 'tickets' && keys.has(key) && solved >= KNOWS_AT_LEAST).map((topic) => ({ one, topic })));
        const solver = most(solvers, ({ topic }) => topic.solved);
        if (solver) return solvers.length > 1 && solvers.every(({ topic }) => topic.minutes >= solver.topic.minutes) ? chosen(solver.one, 'fastest') : chosen(solver.one, 'solved', solver.topic.solved);

        const known = item.organizationId ? talkers.get(item.organizationId)?.map(({ username }) => fit.find(({ employee }) => lower(employee.username) === username)).find(Boolean) : undefined;
        if (known) return chosen(known, 'talked');

        const winners = fit.flatMap((one) => one.products.filter(({ key, won, closed, others }) => item.module !== 'tickets' && keys.has(key) && won >= KNOWS_AT_LEAST && 100 * won >= (others ?? 0) * closed).map((product) => ({ one, product })));
        const winner = most(winners, ({ product }) => product.won);
        if (winner) return chosen(winner.one, 'won', winner.product.won, winner.product.label);

        const same = fit.find((one) => item.organizationId !== null && givenTo(one).customers.has(item.organizationId));
        if (same) return chosen(same, 'same');

        const least = most(able.filter(({ works }) => works), ({ employee }) => -open(employee.username));
        return least ? chosen(least, span ? 'free' : levelOf(least) === 'light' ? 'room' : 'least') : null;
    };

    return things.map((thing) => {
        const picked = pick(thing);
        if (!picked) return null;
        const { candidate, ...suggested } = picked;
        const theirs = givenTo(candidate);
        const span = spanOf(thing.item);
        theirs.count += 1;
        if (span) theirs.spans.push(span);
        if (thing.item.organizationId) theirs.customers.add(thing.item.organizationId);
        return suggested;
    });
}
