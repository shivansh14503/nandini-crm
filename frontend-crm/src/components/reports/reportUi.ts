import { fmtMoney, fmtNumber } from '@/utils/formats';
import type {
    ChildTotal,
    ReportCatalog,
    ReportConditions,
    ReportDefinition,
    ReportKind,
    SummaryDefinition,
    SummaryMeasureColumn,
    TableDefinition,
} from '@/types/report.types';

/** Shared bits of the Reports page (RPT-02, Jira CRM-314). */

export const hintSx = { fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.45 } as const;

export const fieldLabelSx = { fontSize: '0.74rem', fontWeight: 700, color: 'var(--crm-slate-700)', mb: 0.5 } as const;

/** Categorical chart colours in fixed order (theme tokens with their own dark steps, color-scale.css). */
export const CHART_SERIES = [
    'var(--crm-chart-series-1)',
    'var(--crm-chart-series-2)',
    'var(--crm-chart-series-3)',
    'var(--crm-chart-series-4)',
    'var(--crm-chart-series-5)',
    'var(--crm-chart-series-6)',
] as const;
export const CHART_OTHER = 'var(--crm-chart-other)';

export const DATE_TYPES: ReadonlySet<string> = new Set(['date', 'datetime']);

/** Columns a new table report starts with: the record number and the first few form fields of the module itself. */
const DEFAULT_TABLE_COLUMNS = 6;

export function defaultDefinition(kind: ReportKind, catalog: ReportCatalog): ReportDefinition {
    if (kind === 'table') {
        const number = catalog.columns.find((c) => c.key === 'record.number');
        const fields = catalog.columns.filter((c) => c.group !== 'Record' && !c.link).slice(0, number ? DEFAULT_TABLE_COLUMNS - 1 : DEFAULT_TABLE_COLUMNS);
        return {
            kind: 'table',
            columns: [...(number ? [number.key] : []), ...fields.map((c) => c.key)],
            conditions: null,
            childTotals: [],
            sortBy: null,
            sortOrder: 'desc',
            view: 'table',
            chart: 'bar',
            chartBy: null,
            chartMeasure: null,
        };
    }
    const firstDropdown = catalog.groupBy.find((g) => g.type === 'select' && !g.link);
    return { kind: 'summary', groups: firstDropdown ? [{ fieldKey: firstDropdown.key }] : [], measures: [], conditions: null, childTotals: [], view: 'both', chart: 'bar' };
}

/** The definition with the report's condition groups (an empty tree = every record) and its totals of child records, as it is run and saved. */
export function withRecords<D extends ReportDefinition>(definition: D, conditions: ReportConditions, childTotals: ChildTotal[]): D {
    return { ...definition, conditions: conditions && conditions.conditions.length > 0 ? conditions : null, childTotals };
}

/** A stable text of a definition, to tell whether it changed since it was saved. */
export function definitionKey(definition: ReportDefinition | null | undefined): string {
    if (!definition) return '';
    // The order of conditions is part of the tree; the keys inside one are sorted so the same condition reads the same.
    const criteria = [definition.conditions?.conditions.length ? sortKeys(definition.conditions) : null, sortKeys(definition.childTotals)];
    if (definition.kind === 'table') {
        const d: TableDefinition = definition;
        const chartBy = d.chartBy ? [d.chartBy.fieldKey, d.chartBy.bucket ?? null] : null;
        const chartMeasure = d.chartMeasure ? [d.chartMeasure.fn, d.chartMeasure.fieldKey] : null;
        return JSON.stringify(['table', d.columns, criteria, d.sortBy ?? null, d.sortOrder, d.view, d.chart, chartBy, chartMeasure]);
    }
    const d: SummaryDefinition = definition;
    return JSON.stringify(['summary', d.groups.map((g) => [g.fieldKey, g.bucket ?? null]), d.measures.map((m) => [m.fn, m.fieldKey]), criteria, d.view, d.chart]);
}

function sortKeys(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(sortKeys);
    if (value && typeof value === 'object') {
        return Object.fromEntries(
            Object.keys(value as Record<string, unknown>)
                .sort()
                .map((k) => [k, sortKeys((value as Record<string, unknown>)[k])])
        );
    }
    return value;
}

/** A total as the page shows it: rupee amounts as money, counts and other numbers with the company's grouping. */
export function formatMeasure(value: number | null, measure: Pick<SummaryMeasureColumn, 'money'>): string {
    if (value === null || !Number.isFinite(value)) return '—';
    return measure.money ? fmtMoney(value) : fmtNumber(value, { maxDecimals: 2 });
}

/** Compact axis figure: 950 / 12.5K / 3.4L / 1.2Cr (Indian units, as the CRM's money reads). */
export function compactNumber(value: number): string {
    const abs = Math.abs(value);
    const sign = value < 0 ? '-' : '';
    const trim = (n: number) => (n >= 100 ? Math.round(n).toString() : n.toFixed(1).replace(/\.0$/, ''));
    if (abs >= 1e7) return `${sign}${trim(abs / 1e7)}Cr`;
    if (abs >= 1e5) return `${sign}${trim(abs / 1e5)}L`;
    if (abs >= 1e3) return `${sign}${trim(abs / 1e3)}K`;
    return `${sign}${Number.isInteger(abs) ? abs : abs.toFixed(abs < 10 ? 2 : 1).replace(/\.?0+$/, '')}`;
}

/** Up to five round axis ticks from 0 (or the lowest negative) to the highest value. */
export function niceTicks(min: number, max: number): number[] {
    const lo = Math.min(0, min);
    const hi = Math.max(0, max);
    if (hi === lo) return [0];
    const raw = (hi - lo) / 4;
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? raw;
    const ticks: number[] = [];
    for (let t = Math.floor(lo / step) * step; t <= hi + step * 1e-9; t += step) ticks.push(Math.round(t * 1e6) / 1e6);
    if (ticks[ticks.length - 1] < hi) ticks.push(ticks[ticks.length - 1] + step);
    return ticks;
}
