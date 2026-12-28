import type { GoalTargetInput, GoalTargets } from '@/types/dashboard.types';
import { fmtNumber } from '@/utils/formats';

/** What is typed into the goal boxes, and what it means. Nothing here draws or saves. */

export type GoalMetric = GoalTargets['metrics'][number];
export type GoalPerson = GoalTargets['people'][number];

/** What was typed for one person (or for everyone), by figure. A figure that isn't in it wasn't touched. */
export type TypedGoals = Partial<Record<string, string>>;

/** The largest goal the server takes, unless the metric says so itself. */
const MAX_GOAL = 999_999_999_999;

/** Amounts as people say them, and as the dashboards write them: `12.5L`, `1.2 Cr`, `50k`. */
const STEPS: readonly [RegExp, number][] = [
    [/^k$/, 1e3],
    [/^(l|lacs?|lakhs?)$/, 1e5],
    [/^(cr|crores?)$/, 1e7],
    [/^(m|mn|millions?)$/, 1e6],
    [/^(b|bn|billions?)$/, 1e9],
];
/** Digits with or without grouping, up to a decimal point, and one of those words. */
const GOAL = /^(\d{1,3}(?:,\d{2,3})+|\d+)?(?:\.(\d*))?([a-z]*)$/;

/** The number a text stands for, however large; undefined when it isn't one. */
function numberIn(text: string): number | undefined {
    const [, whole, part, word] = GOAL.exec(text) ?? [];
    if (!whole && !part) return undefined;
    const step = word ? STEPS.find(([name]) => name.test(word))?.[1] : 1;
    // Rounded where floats go wrong: 1.1 lakh is 110000, not 110000.00000000001.
    return step && Number((Number(`${whole?.replaceAll(',', '') ?? 0}.${part || 0}`) * step).toFixed(4));
}

const cleaned = (text: string) => text.toLowerCase().replace(/^\s*(rs\.?|inr)(?=[\s\d])/, '').replace(/[₹\s]/g, '');

/** A box's text as a goal: null for an empty box (or 0), undefined when it doesn't read as one. */
export function readGoal(text: string, { money, max = MAX_GOAL }: Pick<GoalMetric, 'money' | 'max'>): number | null | undefined {
    const clean = cleaned(text);
    if (!clean) return null;
    const value = numberIn(clean);
    if (value === undefined || value > max || !Number.isInteger(Number((money ? value * 100 : value).toFixed(2)))) return undefined;
    return value || null;
}

/** Why a box can't be saved, in a word or two. */
export function goalProblem(text: string, { money, max = MAX_GOAL }: Pick<GoalMetric, 'money' | 'max'>): string {
    const value = numberIn(cleaned(text));
    if (value !== undefined && value > max) return max === MAX_GOAL ? 'Too large' : `At most ${fmtNumber(max, { minDecimals: 0, maxDecimals: 0 })}`;
    return money ? (value === undefined ? 'Not an amount' : 'At most 2 decimals') : value === undefined ? 'Not a number' : 'A whole number';
}

/** A goal as it is typed: digits only. */
export const plainGoal = (goal: number | null) => (goal === null ? '' : String(goal));
/** A goal as it is read: `12,50,000`. The rupee sign is drawn beside it. */
export const groupedGoal = (goal: number | null) => (goal === null ? '' : fmtNumber(goal, { minDecimals: Number.isInteger(goal) ? 0 : 2, maxDecimals: 2 }));

/** What "Same for everyone" puts into the empty boxes, by figure; null where it says nothing that can be used. */
export type Fill = Readonly<Record<string, number | null>>;
export const fillOf = (metrics: readonly GoalMetric[], everyone: TypedGoals): Fill => Object.fromEntries(metrics.map((metric) => [metric.key, readGoal(everyone[metric.key] ?? '', metric) ?? null]));

/** The text of a person's box: what was typed, else the saved goal, else what everyone gets. A box somebody emptied stays empty. */
export const boxText = (saved: number | null, typed: string | undefined, fill: number | null) => typed ?? plainGoal(saved ?? fill);

/** A box, by whose it is and which figure. */
export interface GoalPlace {
    username: string;
    column: number;
}

/** All goals as the boxes say: what changed, the first box that can't be read, what each figure comes to, and how many have none. */
export function goalsNow<K extends string>({ metrics, people }: GoalTargets<K>, typed: Readonly<Record<string, TypedGoals | undefined>>, fill: Fill) {
    const changes: GoalTargetInput<K>[] = [];
    const totals = metrics.map(() => 0);
    const empty = metrics.map(() => 0);
    let unread: GoalPlace | null = null;
    for (const { username, targets } of people) {
        for (const [column, metric] of metrics.entries()) {
            const { key } = metric;
            const saved = targets[column] ?? null;
            const own = typed[username]?.[key];
            const goal = readGoal(boxText(saved, own, fill[key]), metric);
            if (saved === null && own === undefined) empty[column] += 1;
            if (goal === undefined) {
                unread ??= { username, column };
                continue;
            }
            totals[column] += goal ?? 0;
            if (goal !== saved) changes.push({ username, metric: key, target: goal });
        }
    }
    return { changes, totals, empty, unread };
}

/** The cells of a copied block of a spreadsheet; null for a single value, which is pasted like any text. */
export function pastedCells(text: string): string[][] | null {
    const lines = text.replaceAll('\r\n', '\n').replace(/\n$/, '');
    return /[\t\n]/.test(lines) ? lines.split('\n').map((line) => line.split('\t').map((cell) => cell.trim())) : null;
}
