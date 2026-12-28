import { DATE_OPERATORS, DAYS_OPERATORS, type FilterCondition, type FilterCriteria, type FilterFieldDef } from './types';
import { optionLabel } from './asyncOptions';
import { dateRange as conditionDateRange, toDay } from '@/lib/conditions/conditions';
import { fmtDay, getBusinessTimeZone } from '@/utils/formats';
import { isDay } from '@/utils/zonedTime';

// ── Dates ────────────────────────────────────────────────────────────────────

/** The business-calendar day (YYYY-MM-DD) of a stored date, date-time or ISO timestamp, as the server's lists read it. */
const dayOf = (value: unknown): string | undefined => toDay(value, getBusinessTimeZone());

/**
 * Inclusive [from, to] of a date operator ('' = open end); undefined when its inputs are missing. `today` is the business
 * day: `useBusinessToday` in a component, so that Today moves on at midnight on a page left open.
 */
export function dateRange(c: FilterCondition, today: string): [string, string] | undefined {
    if (c.op !== 'between') return conditionDateRange({ op: c.op, value: c.value, value2: c.value2 }, today);
    // The dialog takes one end alone ("from 1 Dec").
    if (!c.value && !c.value2) return undefined;
    const [a, b] = [c.value ?? '', c.value2 ?? ''];
    return a && b && a > b ? [b, a] : [a, b];
}

const RELATIVE_OPS = new Set<string>(DATE_OPERATORS.filter((o) => o.inputs === 0).map((o) => o.op));
/** The fields counted in days up to today (filterFields). */
const DAY_COUNT_KEYS = new Set(['ageDays', 'unmodifiedDays']);

/** Whether what a filter keeps depends on the day it is asked (Today, This Week, Age (Days)…). */
export const followsToday = (criteria: Pick<FilterCriteria, 'conditions'> | null | undefined): boolean =>
    Object.entries(criteria?.conditions ?? {}).some(([key, c]) => RELATIVE_OPS.has(c.op) || DAY_COUNT_KEYS.has(key));

// ── Conditions ───────────────────────────────────────────────────────────────

/** A condition with everything it needs filled in (incomplete ones are ignored, never applied). */
export function isConditionComplete(field: FilterFieldDef | undefined, c: FilterCondition | undefined): c is FilterCondition {
    if (!field || !c) return false;
    switch (field.kind) {
        case 'options':
            return c.op === 'in' && Boolean(c.values?.length);
        case 'text':
            return c.op === 'contains' && Boolean(c.value?.trim());
        case 'days':
        case 'number':
            return Boolean(c.value?.trim()) && Number.isFinite(Number(c.value)) && ['gte', 'lte', 'equals'].includes(c.op);
        case 'boolean':
            return c.op === 'is' && (c.value === 'yes' || c.value === 'no');
        case 'date':
            // Its inputs are there, whatever the day.
            return dateRange(c, '2000-01-01') !== undefined;
    }
}

/** Only the complete conditions of fields that still exist. */
export function cleanCriteria(criteria: FilterCriteria, byKey: Map<string, FilterFieldDef>): FilterCriteria {
    const conditions: FilterCriteria['conditions'] = {};
    for (const [key, c] of Object.entries(criteria.conditions)) {
        const field = byKey.get(key);
        if (!isConditionComplete(field, c)) continue;
        conditions[key] =
            field?.kind === 'text' ? { op: c.op, value: c.value?.trim() } : { op: c.op, ...(c.values ? { values: c.values } : {}), ...(c.value ? { value: c.value } : {}), ...(c.value2 ? { value2: c.value2 } : {}) };
    }
    return { conditions, ...(criteria.sort ? { sort: criteria.sort } : {}) };
}

export const activeConditionCount = (criteria: FilterCriteria | null | undefined) => (criteria ? Object.keys(criteria.conditions).length : 0);

function asStrings(value: unknown): string[] {
    if (value === undefined || value === null || value === '') return [];
    if (Array.isArray(value)) return value.flatMap(asStrings);
    if (typeof value === 'object') {
        const obj = value as Record<string, unknown>;
        return asStrings(obj.email ?? obj.name ?? obj.label ?? obj.value);
    }
    return [String(value)];
}

const digits = (s: string) => s.replace(/\D/g, '');

/** A number, or a numeric string ("12,500.00", "18%"); undefined when empty or not a number. */
function toNumber(raw: unknown): number | undefined {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
    if (typeof raw !== 'string' || !raw.trim()) return undefined;
    const n = Number(raw.replace(/[,%\s]/g, ''));
    return Number.isFinite(n) ? n : undefined;
}

function matchesCondition(field: FilterFieldDef, c: FilterCondition, row: unknown, today: string): boolean {
    const raw = field.getValue(row, today);
    switch (field.kind) {
        case 'options': {
            const norm = field.normalizeValue ?? ((v: string) => v);
            const wanted = new Set((c.values ?? []).map((v) => norm(v).toLowerCase()));
            return asStrings(raw).some((v) => wanted.has(norm(v).toLowerCase()));
        }
        case 'text': {
            const q = (c.value ?? '').trim().toLowerCase();
            const values = asStrings(raw);
            if (field.digitsOnly && digits(q)) return values.some((v) => digits(v).includes(digits(q)));
            return values.some((v) => v.toLowerCase().includes(q));
        }
        case 'days':
        case 'number': {
            const value = toNumber(raw);
            if (value === undefined) return false;
            const n = Number(c.value);
            return c.op === 'gte' ? value >= n : c.op === 'lte' ? value <= n : value === n;
        }
        case 'boolean': {
            const truthy = raw === true || raw === 'true' || raw === 'Yes' || raw === 1;
            return c.value === 'yes' ? truthy : !truthy;
        }
        case 'date': {
            const range = dateRange(c, today);
            const day = dayOf(raw);
            if (!range || !day) return false;
            const [from, to] = range;
            return (!from || day >= from) && (!to || day <= to);
        }
    }
}

/** Rows matching every condition (AND) on the business day `today`. Unknown / incomplete conditions are ignored. */
export function applyCriteria<T>(rows: T[], criteria: FilterCriteria | null, byKey: Map<string, FilterFieldDef>, today: string): T[] {
    if (!criteria) return rows;
    const active = Object.entries(criteria.conditions)
        .map(([key, c]) => [byKey.get(key), c] as const)
        .filter((pair): pair is readonly [FilterFieldDef, FilterCondition] => isConditionComplete(pair[0], pair[1]));
    if (active.length === 0) return rows;
    return rows.filter((row) => active.every(([field, c]) => matchesCondition(field, c, row, today)));
}

// ── Summaries (chips, recent list) ───────────────────────────────────────────

/** A condition's day as dd/mm/yyyy until the company formats are saved, then in the company date format (display only). */
const fmtDate = (v?: string) => {
    if (!v) return '…';
    const [y, m, d] = v.split('-');
    return isDay(v) ? fmtDay(v, { legacy: 'DD/MM/YYYY' }) : `${d}/${m}/${y}`;
};

/** "Status: New, In Process" / "Date Created: Last 7 Days" / "Age (Days): at least 30". */
export function describeCondition(field: FilterFieldDef, c: FilterCondition): string {
    switch (field.kind) {
        case 'options': {
            const labels = (c.values ?? []).map((v) => optionLabel(field, v));
            const shown = labels.length > 3 ? `${labels.slice(0, 3).join(', ')} +${labels.length - 3}` : labels.join(', ');
            return `${field.label}: ${shown}`;
        }
        case 'text':
            return `${field.label} ${field.exactMatch ? 'is' : 'contains'} "${c.value}"`;
        case 'days':
        case 'number': {
            const label = DAYS_OPERATORS.find((o) => o.op === c.op)?.label.toLowerCase() ?? '';
            return `${field.label}: ${label} ${c.value}`;
        }
        case 'boolean':
            return `${field.label}: ${c.value === 'yes' ? 'Yes' : 'No'}`;
        case 'date': {
            const meta = DATE_OPERATORS.find((o) => o.op === c.op);
            if (!meta) return field.label;
            if (meta.inputs === 0) return `${field.label}: ${meta.label}`;
            if (c.op === 'between') return `${field.label}: ${fmtDate(c.value)} – ${fmtDate(c.value2)}`;
            return `${field.label}: ${c.op === 'equals' ? '' : `${meta.label.toLowerCase()} `}${fmtDate(c.value)}`;
        }
    }
}

/** Every condition summarized, in field order; conditions on fields that no longer exist are dropped. */
export function describeCriteria(criteria: FilterCriteria, byKey: Map<string, FilterFieldDef>, sortLabel?: (field: string) => string): string[] {
    const parts = Object.entries(criteria.conditions)
        .map(([key, c]) => {
            const field = byKey.get(key);
            return field && isConditionComplete(field, c) ? describeCondition(field, c) : null;
        })
        .filter((s): s is string => Boolean(s));
    if (criteria.sort) parts.push(`Order: ${sortLabel?.(criteria.sort.field) ?? criteria.sort.field} (${criteria.sort.order === 'asc' ? 'Ascending' : 'Descending'})`);
    return parts;
}
