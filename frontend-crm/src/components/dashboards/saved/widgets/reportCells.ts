import { pathOfKey, type ReportModule, type TableReportResult } from '@/types/report.types';
import { fmtNumber, fmtShortDay, fmtTime } from '@/utils/formats';
import { exactMoney } from '../../kit/numbers';

/** A report's rows arrive as an export file writes them (`28-Nov-2026`, `125000.00`). Here they are read back, to be shown as the rest of the dashboard shows such values. */

export interface ReportCell {
    text: string;
    /** An amount in rupees, drawn by the kit's `Figure`. */
    rupees: number | null;
    /** All of it, where the text leaves something out. */
    tip?: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DATED = /^(\d{2})-([A-Z][a-z]{2})-(\d{4})(?:, (\d{2}:\d{2} [AP]M))?$/;
const NUMERIC: ReadonlySet<string> = new Set(['number', 'amount', 'percentage']);
/** Past this a text rarely fits its column. */
const LONG = 22;
/** As much of a long text as a tooltip can hold. */
const TIP = 280;

export const isNumeric = (type: string) => NUMERIC.has(type);

/** Quotations are kept in the customer's currency, and the report doesn't say which: their amounts go without a sign. */
const inRupees = (key: string, module: ReportModule) => !/quotation/i.test(pathOfKey(key) ?? (key.startsWith('child.') ? '' : module));

export function readCell(raw: string, { key, type }: { key: string; type: string }, module: ReportModule, today: string): ReportCell {
    const as = (text: string, tip?: string): ReportCell => ({ text, rupees: null, tip });
    if (!raw) return as('');
    if (isNumeric(type)) {
        const value = Number(raw);
        if (!Number.isFinite(value)) return as(raw);
        if (type === 'amount' && inRupees(key, module)) return { text: '', rupees: value, tip: exactMoney(value) };
        return as(`${fmtNumber(value, { maxDecimals: 2 })}${type === 'percentage' ? '%' : ''}`);
    }
    const [, date, month, year, time] = DATED.exec(raw) ?? [];
    if (date && MONTHS.includes(month)) {
        const day = `${year}-${String(MONTHS.indexOf(month) + 1).padStart(2, '0')}-${date}`;
        const short = `${fmtShortDay(day)}${year === today.slice(0, 4) ? '' : ` ${year}`}`;
        return as(time ? `${short}, ${fmtTime(time)}` : short);
    }
    return as(raw, raw.length > LONG ? (raw.length > TIP ? `${raw.slice(0, TIP)}…` : raw) : undefined);
}

const NUMBER = 'record.number';
/** The column that names the record: its number, else the first one. */
export const linkColumn = (columns: TableReportResult['columns']) => Math.max(0, columns.findIndex(({ key }) => key === NUMBER));

/** A record of a report in two lines: its name, what else is known; at the end its amount and its date. */
export interface RecordLine {
    id: string;
    title: string;
    detail: string;
    amount: ReportCell | null;
    /** The date the page's period goes by. */
    when: ReportCell | null;
}

/** `dated`: the column of the date the page's period goes by. */
export function linesOf({ columns, rows }: TableReportResult, module: ReportModule, today: string, dated: string | undefined): RecordLine[] {
    const numberAt = columns.findIndex(({ key }) => key === NUMBER);
    const amountAt = columns.findIndex(({ type }) => type === 'amount');
    const whenAt = columns.findIndex(({ key }) => key === dated);
    const last = (cell: ReportCell, { label }: { label: string }): ReportCell => ({ ...cell, tip: `${cell.tip ?? cell.text}\n${label}` });
    return rows.map(({ id, cells }) => {
        const read = (i: number) => readCell(cells[i] ?? '', columns[i], module, today);
        const texts = columns.map((_, i) => i).filter((i) => i !== numberAt && i !== amountAt && i !== whenAt && read(i).text);
        // What a record is called stands in its first field of words; its number comes after it.
        const name = texts.find((i) => !isNumeric(columns[i].type) && !DATED.test(cells[i]));
        const number = cells[numberAt] ?? '';
        return {
            id,
            title: name === undefined ? number || '—' : read(name).text,
            detail: [name === undefined ? '' : number, ...texts.filter((i) => i !== name).map((i) => read(i).text)].filter(Boolean).join(' · '),
            amount: amountAt < 0 ? null : last(read(amountAt), columns[amountAt]),
            when: whenAt < 0 || !cells[whenAt] ? null : last(read(whenAt), columns[whenAt]),
        };
    });
}
