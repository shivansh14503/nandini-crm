import type { ReportDrillMark, SummaryGroupColumn, SummaryReportResult, SummaryRow } from '@/types/report.types';
import { fmtNumber } from '@/utils/formats';
import { exactFigure, shortFigure } from '../../kit/numbers';

/** What the marks of a report's chart stand for, worked out once for every form it can take. */

/** What the marks are as long as: the report's first total, or how many records there are. */
export interface Plotted {
    /** `Sum of Grand Total`, `Records`. */
    label: string;
    money: boolean;
    /** Nothing but whole numbers. */
    whole: boolean;
    /** Parts of it add up to the whole: a count or a sum, not an average. */
    adds: boolean;
}

export function plottedOf({ measures: [first] }: Pick<SummaryReportResult, 'measures'>): Plotted {
    return first ? { label: first.label, money: first.money, whole: false, adds: first.fn === 'sum' } : { label: 'Records', money: false, whole: true, adds: true };
}

/** As much of a figure as a mark's label needs: `₹12.4L`, `1,204`, `3.5`. */
export const shortText = (value: number, { money, whole }: Plotted) => (money || whole ? shortFigure(value, money) : fmtNumber(value, { maxDecimals: Math.abs(value) >= 100 ? 0 : 1 }));
/** All of it, for the tooltip. */
export const exactText = (value: number, { money, whole }: Plotted) => (money || whole ? exactFigure(value, money) : fmtNumber(value, { maxDecimals: 2 }));

/** One group of the report. */
export interface ReportPoint {
    /** The value its records have; '' = none. */
    key: string;
    label: string;
    /** Null = there is nothing to work it out from: not the same as 0. */
    value: number | null;
    count: number;
}

const isOwner = (fieldKey: string) => /(^|\.)assignedTo$/.test(fieldKey);
/** What the group of records without a value is called. */
export const unsetText = (group: Pick<SummaryGroupColumn, 'fieldKey'>) => (isOwner(group.fieldKey) ? 'Unassigned' : 'Not set');

const figureOf = (row: Pick<SummaryRow, 'count' | 'values'>, measured: boolean) => (measured ? (row.values[0] ?? null) : row.count);

/** The figure of the whole report. */
export const wholeOf = (result: SummaryReportResult) => figureOf(result.total, result.measures.length > 0);

/** The groups of the report's first grouping, in its own order. */
export function pointsOf(result: SummaryReportResult): ReportPoint[] {
    const { groups, measures } = result;
    // With two groupings the rows are the parts of a group; its own figures are the subtotals'.
    const rows = groups.length > 1 ? result.subtotals : result.rows;
    return rows.map((row) => {
        const [{ value: key, label }] = row.keys;
        return { key, label: key ? label : unsetText(groups[0]), value: figureOf(row, measures.length > 0), count: row.count };
    });
}

export interface Series {
    key: string;
    label: string;
    total: number;
    /** The smaller ones added up; they have no records of their own to open. */
    other: boolean;
}

export interface SplitPoint extends ReportPoint {
    /** Its part of each series, in their order; 0 = none. */
    parts: number[];
}

const OTHER = '__other';

/** The values of the second grouping in one order that agrees with the order they have in every group. */
function readingOrder(result: SummaryReportResult): string[] {
    const order: string[] = [];
    let group: string | null = null;
    let at = 0;
    for (const { keys } of result.rows) {
        if (keys[0].value !== group) {
            group = keys[0].value;
            at = 0;
        }
        const key = keys[1].value;
        const known = order.indexOf(key);
        if (known < 0) order.splice(at, 0, key);
        at = (known < 0 ? at : known) + 1;
    }
    return order;
}

/** The groups of the first grouping, each split by the second: the `most` largest series, and the rest of them as Other. */
export function splitOf(result: SummaryReportResult, most: number): { points: SplitPoint[]; series: Series[] } {
    const second = result.groups[1];
    const measured = result.measures.length > 0;
    const labels = new Map(result.rows.map(({ keys }) => [keys[1].value, keys[1].value ? keys[1].label : unsetText(second)]));
    const totals = new Map<string, number>();
    result.rows.forEach((row) => totals.set(row.keys[1].value, (totals.get(row.keys[1].value) ?? 0) + (figureOf(row, measured) ?? 0)));
    const all = second.bucket ? [...totals.keys()].sort() : readingOrder(result);
    const large = new Set([...all].sort((a, b) => totals.get(b)! - totals.get(a)!).slice(0, most));
    const small = all.filter((key) => !large.has(key));
    const series: Series[] = all.filter((key) => large.has(key)).map((key) => ({ key, label: labels.get(key)!, total: totals.get(key)!, other: false }));
    // One that is left over keeps its own name.
    if (small.length === 1) series.push({ key: small[0], label: labels.get(small[0])!, total: totals.get(small[0])!, other: false });
    else if (small.length) series.push({ key: OTHER, label: `Other (${small.length})`, total: small.reduce((sum, key) => sum + totals.get(key)!, 0), other: true });
    const column = new Map([...series.map(({ key }, i) => [key, i] as const), ...small.map((key) => [key, series.length - 1] as const)]);
    const points = pointsOf(result).map((point): SplitPoint => ({ ...point, parts: series.map(() => 0) }));
    const byKey = new Map(points.map((point) => [point.key, point]));
    result.rows.forEach((row) => {
        const point = byKey.get(row.keys[0].value);
        if (point) point.parts[column.get(row.keys[1].value)!] += figureOf(row, measured) ?? 0;
    });
    return { points, series };
}

/** Groups against today: Overdue, Today, Next 7 days, Later. They keep their order, and the first one is a problem. */
export const isDue = (group: Pick<SummaryGroupColumn, 'bucket'>) => group.bucket === 'due';
export const OVERDUE = '1-overdue';

/** The largest first; groups without a figure last. */
export const byValue = <P extends ReportPoint>(points: readonly P[]): P[] => [...points].sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity) || b.count - a.count);

/** Why there is nothing to draw, in two or three words; null = it can be drawn. */
export function undrawable(values: readonly (number | null)[]): string | null {
    if (values.every((value) => value === null)) return 'No values';
    if (values.some((value) => value !== null && value < 0)) return 'Has negative values';
    return values.some((value) => value) ? null : 'All zero';
}

/** The groups a mark stands for, as the report's run lists their records. */
export const marksOf = (groups: readonly SummaryGroupColumn[], keys: readonly string[]): ReportDrillMark[] =>
    keys.map((value, i) => ({ fieldKey: groups[i].fieldKey, ...(groups[i].bucket ? { bucket: groups[i].bucket } : {}), value }));
