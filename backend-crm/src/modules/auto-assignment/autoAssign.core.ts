import {
    describeRule,
    evaluateConditions,
    isConditionGroup,
    type ConditionContext,
    type ConditionField,
    type ConditionGroup,
    type ConditionNode,
    type ConditionRule,
} from '../conditions/core/conditions.js';

/**
 * Auto-assignment engine core (admin plan AUT-02, Jira CRM-265): which rule decides a new record's owner and whom it
 * picks. The rules are tried in order; the first active one whose conditions hold (and, when it says so, while the
 * business is open) picks from its people, passing over anyone inactive or out of office. A rule whose people are all
 * away hands on to the next rule. A ticket rule can also name a helpdesk team: the ticket goes to it, with the person
 * picked or (`queue`) with nobody yet. Every step is written down (`AssignmentDecision.trials`) for the run log (F-05):
 * "Why was this assigned?". Database access comes in through `AssignmentDeps`, so the core is unit tested directly.
 */

export const ASSIGN_METHODS = ['user', 'roundRobin', 'leastOpen', 'queue'] as const;
export type AssignMethod = (typeof ASSIGN_METHODS)[number];

export const ASSIGN_METHOD_LABELS: Readonly<Record<AssignMethod, string>> = {
    user: 'One person',
    roundRobin: 'Take turns (round robin)',
    leastOpen: 'Fewest open records',
    queue: 'Nobody yet (the team’s queue)',
};

/** Methods that pick a person from several (they keep a turn). */
const TURN_METHODS: ReadonlySet<AssignMethod> = new Set(['roundRobin', 'leastOpen']);

export interface AssignmentPool {
    users: string[];
    /** Security groups; their active sub-groups' members count too. */
    groupIds: number[];
}

export interface AssignmentRuleDef {
    id: string;
    name: string;
    isActive: boolean;
    conditions: ConditionGroup;
    onlyDuringBusinessHours: boolean;
    method: AssignMethod;
    assignee: string | null;
    pool: AssignmentPool;
    /** Ticket rules: the helpdesk team the ticket goes to. Required by `queue` (nobody is assigned). */
    teamId?: number | null;
}

/** A person a rule may pick, as the engine found them. */
export interface Candidate {
    username: string;
    /** False: no user has this username (deleted, or a typo in an old rule). */
    exists?: boolean;
    active: boolean;
    outOfOffice: boolean;
    /** leastOpen: their open records. */
    openCount?: number;
}

export type PassOverReason = 'inactive' | 'out_of_office' | 'unknown';

export interface PassedOver {
    username: string;
    reason: PassOverReason;
}

/** What happened at one rule. */
/** `no_team`: a `queue` rule whose helpdesk team is gone or archived. */
export type TrialOutcome = 'inactive' | 'closed_hours' | 'not_matched' | 'nobody_available' | 'no_team' | 'picked';

export interface ConditionTrace {
    text: string;
    matched: boolean;
}

export interface RuleTrial {
    ruleId: string;
    name: string;
    outcome: TrialOutcome;
    /** How each condition came out (not for inactive rules, nor rules skipped outside business hours). */
    conditions: ConditionTrace[];
    /** No conditions: the rule takes every record. */
    matchesAll: boolean;
    method?: AssignMethod;
    /** The people considered, in turn order, and those passed over. */
    pool?: string[];
    passedOver?: PassedOver[];
    /** Empty for `queue`: the ticket waits in the team's queue. */
    picked?: string;
    /** The helpdesk team the rule sent the ticket to. */
    team?: string;
}

export type DecisionOutcome = 'rule' | 'fallback' | 'creator';

export interface AssignmentDecision {
    outcome: DecisionOutcome;
    /** Who gets the record; empty when a rule leaves a ticket in its team's queue. */
    username: string;
    /** The helpdesk team the deciding rule sent the ticket to. */
    team?: { id: number; name: string };
    rule: { id: string; name: string } | null;
    trials: RuleTrial[];
    businessOpen: boolean | null;
    /** The fallback owner and why they weren't used (inactive), when it came to that. */
    fallback?: { username: string; used: boolean; reason?: PassOverReason };
    /** roundRobin / leastOpen: the turn to store for the deciding rule. */
    cursor?: { ruleId: string; username: string };
}

export interface AssignmentDeps {
    fields: readonly ConditionField[];
    context: ConditionContext;
    /** Whether the business is open now (only asked when a rule needs it). */
    isOpen: () => Promise<boolean>;
    /** The rule's people (one person for `user`), each with their state. */
    candidates: (rule: AssignmentRuleDef) => Promise<Candidate[]>;
    /** The person the rule picked last (roundRobin / leastOpen). */
    lastPicked: (rule: AssignmentRuleDef) => Promise<string | null>;
    /** The rule's helpdesk team when it still is one (active); null otherwise. Asked only for rules with a `teamId`. */
    team?: (rule: AssignmentRuleDef) => Promise<{ id: number; name: string } | null>;
    /** The fallback owner (null: none), with their state. */
    fallback: Candidate | null;
    /** Who created the record: the owner when nothing else applies. */
    creator: string;
}

const key = (username: string) => username.trim().toLowerCase();

/** The node at `path` (indexes into nested groups). */
function nodeAt(root: ConditionGroup, path: readonly number[]): ConditionNode | undefined {
    let node: ConditionNode | undefined = root;
    for (const i of path) {
        if (!node || !isConditionGroup(node)) return undefined;
        node = node.conditions[i];
    }
    return node;
}

const countRules = (group: ConditionGroup): number => group.conditions.reduce((n, c) => n + (isConditionGroup(c) ? countRules(c) : 1), 0);

/** The conditions of `rule`: whether they hold for `record`, and each one in words. */
export function traceConditions(
    conditions: ConditionGroup,
    record: unknown,
    fields: readonly ConditionField[],
    context: ConditionContext,
): { matched: boolean; matchesAll: boolean; trace: ConditionTrace[] } {
    if (countRules(conditions) === 0) return { matched: true, matchesAll: true, trace: [] };
    const result = evaluateConditions(conditions, record, fields, context);
    const trace = result.rules.map((r) => {
        const node = nodeAt(conditions, r.path);
        const text = node && !isConditionGroup(node) ? describeRule(node as ConditionRule, fields) : r.field;
        return { text, matched: r.matched };
    });
    return { matched: result.matched, matchesAll: false, trace };
}

/** Why `c` can't take the record, or null when they can. */
export const unavailable = (c: Candidate): PassOverReason | null => (c.exists === false ? 'unknown' : !c.active ? 'inactive' : c.outOfOffice ? 'out_of_office' : null);

/** `usernames` in turn order: sorted, starting just after `last` (the first when `last` is null or gone). */
export function turnOrder(usernames: readonly string[], last: string | null): string[] {
    const sorted = [...new Map(usernames.map((u) => [key(u), u])).values()].sort((a, b) => key(a).localeCompare(key(b)));
    if (!last || sorted.length === 0) return sorted;
    const lastKey = key(last);
    const next = sorted.findIndex((u) => key(u) > lastKey);
    const start = next === -1 ? 0 : next;
    return [...sorted.slice(start), ...sorted.slice(0, start)];
}

/**
 * Whom a rule picks from its candidates: the person (`user`), the next in turn (`roundRobin`), or whoever has the
 * fewest open records, ties going to the next in turn (`leastOpen`). Null when nobody is available.
 */
export function pickCandidate(
    method: AssignMethod,
    candidates: readonly Candidate[],
    last: string | null,
): { picked: string | null; order: string[]; passedOver: PassedOver[] } {
    const byKey = new Map(candidates.map((c) => [key(c.username), c]));
    const order = method === 'user' ? candidates.map((c) => c.username) : turnOrder(candidates.map((c) => c.username), last);
    const passedOver: PassedOver[] = [];
    const available: Candidate[] = [];
    for (const username of order) {
        const c = byKey.get(key(username)) as Candidate;
        const reason = unavailable(c);
        if (reason) passedOver.push({ username: c.username, reason });
        else available.push(c);
    }
    if (available.length === 0) return { picked: null, order, passedOver };
    if (method !== 'leastOpen') return { picked: available[0].username, order, passedOver };
    let best = available[0];
    for (const c of available) if ((c.openCount ?? 0) < (best.openCount ?? 0)) best = c;
    return { picked: best.username, order, passedOver };
}

/** Runs the rules for one record. Never throws for a rule's own sake: the caller logs what came out. */
export async function decideAssignment(rules: readonly AssignmentRuleDef[], record: unknown, deps: AssignmentDeps): Promise<AssignmentDecision> {
    const trials: RuleTrial[] = [];
    let businessOpen: boolean | null = null;
    const open = async () => (businessOpen ??= await deps.isOpen());

    for (const rule of rules) {
        const base = { ruleId: rule.id, name: rule.name, conditions: [] as ConditionTrace[], matchesAll: false };
        if (!rule.isActive) {
            trials.push({ ...base, outcome: 'inactive' });
            continue;
        }
        if (rule.onlyDuringBusinessHours && !(await open())) {
            trials.push({ ...base, outcome: 'closed_hours' });
            continue;
        }
        const { matched, matchesAll, trace } = traceConditions(rule.conditions, record, deps.fields, deps.context);
        if (!matched) {
            trials.push({ ...base, conditions: trace, matchesAll, outcome: 'not_matched' });
            continue;
        }
        const team = rule.teamId && deps.team ? await deps.team(rule) : null;
        if (rule.method === 'queue') {
            // Nobody is picked: the ticket waits in the team's queue. Without its team the rule hands on.
            if (!team) {
                trials.push({ ...base, conditions: trace, matchesAll, method: rule.method, outcome: 'no_team' });
                continue;
            }
            trials.push({ ...base, conditions: trace, matchesAll, method: rule.method, outcome: 'picked', picked: '', team: team.name });
            return { outcome: 'rule', username: '', team, rule: { id: rule.id, name: rule.name }, trials, businessOpen };
        }
        const candidates = await deps.candidates(rule);
        const last = TURN_METHODS.has(rule.method) ? await deps.lastPicked(rule) : null;
        const { picked, order, passedOver } = pickCandidate(rule.method, candidates, last);
        const trial: Omit<RuleTrial, 'outcome'> = { ...base, conditions: trace, matchesAll, method: rule.method, pool: order, passedOver };
        if (!picked) {
            trials.push({ ...trial, outcome: 'nobody_available' });
            continue;
        }
        trials.push({ ...trial, outcome: 'picked', picked, ...(team ? { team: team.name } : {}) });
        return {
            outcome: 'rule',
            username: picked,
            ...(team ? { team } : {}),
            rule: { id: rule.id, name: rule.name },
            trials,
            businessOpen,
            ...(TURN_METHODS.has(rule.method) ? { cursor: { ruleId: rule.id, username: picked } } : {}),
        };
    }

    if (deps.fallback) {
        const reason = deps.fallback.exists === false ? 'unknown' : deps.fallback.active ? null : 'inactive';
        if (!reason) return { outcome: 'fallback', username: deps.fallback.username, rule: null, trials, businessOpen, fallback: { username: deps.fallback.username, used: true } };
        return { outcome: 'creator', username: deps.creator, rule: null, trials, businessOpen, fallback: { username: deps.fallback.username, used: false, reason } };
    }
    return { outcome: 'creator', username: deps.creator, rule: null, trials, businessOpen };
}
