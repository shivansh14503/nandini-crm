/**
 * Document numbering (Admin › Document Series › Numbering, Jira CRM-601): each module's record number is built from
 * an admin's pattern of fixed text and blocks, with a running number that restarts every reset period.
 *
 *   pattern  {company}/L/{fy}/{seq:4}             →  NIPL/L/26-27/0008
 *   pattern  Q-{date:YYMMDD}-{seq:3}              →  Q-261217-008
 *   pattern  INV/{fy:YYYY-YY}/{date:MMM}/{seq:5}  →  INV/2026-27/DEC/00008
 *
 * Quotations can write their issuing company's Number code (`{company}`) and count per issuing company, and a series
 * can hold a scheduled change that takes over from its "applies from" day (CRM-602).
 *
 * Pure and dependency-free: the frontend gets an exact copy (frontend-crm/src/lib/numbering, written by
 * `npm run sync:numbering`), so the admin page checks and previews numbers with exactly the code the server numbers
 * records with. Dates are calendar days on the business timezone's clock (`calendarDayOf`).
 */

// ─── Modules ────────────────────────────────────────────────────────────────────

/** Modules whose records get a generated number, in the order the admin page lists them. */
export const SERIES_MODULES = ['lead', 'opportunity', 'subOpportunity', 'quotation', 'organization', 'contact', 'ticket', 'contract', 'developmentProject', 'product'] as const;
export type SeriesModule = (typeof SERIES_MODULES)[number];

export const SERIES_MODULE_LABELS: Readonly<Record<SeriesModule, string>> = {
    lead: 'Leads',
    opportunity: 'Opportunities',
    subOpportunity: 'Sub-opportunities',
    quotation: 'Quotations',
    organization: 'Organizations',
    contact: 'Contacts',
    ticket: 'Tickets',
    contract: 'Contracts',
    developmentProject: 'Development Projects',
    product: 'Product Catalog',
};

/**
 * Each module's original prefix (`LD-0001`). It also names the module's counters in `SequenceCounter` (`LD` for the
 * original numbering, `LD@<period>` for a series), so a module keeps counting when an admin changes its pattern.
 * Sub-opportunities have no original running number (without a series they take their parent's number + `-S<n>`,
 * `parentBasedSubOpportunityCode`); `SOPP` only names their series' counters.
 */
export const LEGACY_PREFIX: Readonly<Record<SeriesModule, string>> = {
    lead: 'LD',
    opportunity: 'OPP',
    subOpportunity: 'SOPP',
    quotation: 'QT',
    organization: 'ORG',
    contact: 'CON',
    ticket: 'TKT',
    contract: 'CTR',
    developmentProject: 'DP',
    product: 'PRD',
};

/** Fixed text offered when an admin adds a module's series (L for leads, as in NIPL/L/26-27/1004). */
export const SUGGESTED_PREFIX: Readonly<Record<SeriesModule, string>> = {
    lead: 'L',
    opportunity: 'OP',
    subOpportunity: 'SO',
    quotation: 'Q',
    organization: 'ORG',
    contact: 'CON',
    ticket: 'T',
    contract: 'C',
    developmentProject: 'DP',
    product: 'P',
};

// ─── Limits ─────────────────────────────────────────────────────────────────────

/** Generated codes are stored in NVarChar(50) columns. */
export const MAX_CODE_LENGTH = 50;
export const MAX_PATTERN_LENGTH = 100;
export const MAX_SEQ_DIGITS = 8;
export const DEFAULT_SEQ_DIGITS = 4;
export const MAX_STARTING_NUMBER = 99_999_999;
export const MAX_COMPANY_CODE = 10;

// ─── Settings and series ────────────────────────────────────────────────────────

export const FY_FORMATS = ['YY-YY', 'YYYY-YY', 'YYYY-YYYY', 'YYYY', 'YY'] as const;
export type FyFormat = (typeof FY_FORMATS)[number];

/** How often a series' running number starts again from its starting number. */
export const RESET_PERIODS = ['never', 'financialYear', 'year', 'quarter', 'month', 'day'] as const;
export type ResetPeriod = (typeof RESET_PERIODS)[number];

export const RESET_PERIOD_LABELS: Readonly<Record<ResetPeriod, string>> = {
    never: 'Never',
    financialYear: 'Every financial year',
    year: 'Every calendar year',
    quarter: 'Every quarter',
    month: 'Every month',
    day: 'Every day',
};

export interface NumberingSettings {
    /** `{company}`: the principal company's Number code (Admin › Company Details, e.g. NIPL); blank = not set. */
    companyCode: string;
    /** 1-12; 4 = April. Admin › Company Details' financial year start (ORG-01). */
    fyStartMonth: number;
    /** How `{fy}` writes the financial year. */
    fyFormat: FyFormat;
}

/** One module's series, as an admin saves it. */
export interface SeriesFormat {
    pattern: string;
    resetPeriod: ResetPeriod;
    /** First number of every period. */
    startingNumber: number;
    /** Write the whole number in capital letters. */
    allCaps: boolean;
    /** Quotations only: each issuing company counts on a counter of its own (the pattern holds `{company}`). */
    perCompany: boolean;
}

/** A change of a series that takes over on `appliesFrom` (`YYYY-MM-DD`, a business-calendar day). */
export interface ScheduledFormat extends SeriesFormat {
    appliesFrom: string;
}

/**
 * Record values some blocks write: `{parent}` (a sub-opportunity's opportunity number) and `{company}` (a quotation's
 * issuing company's Number code; '' = that company has none). Without `company`, `{company}` writes the principal's.
 */
export interface NumberValues {
    parent?: string;
    company?: string;
}

/** Common settings until an admin saves the Document Series page. */
export const DEFAULT_SETTINGS: Omit<NumberingSettings, 'fyStartMonth'> = { companyCode: '', fyFormat: 'YY-YY' };

/** A module without a series keeps its original numbering (`LD-0001`) on the never-resetting counter `LD`. */
export function legacyFormat(module: SeriesModule): SeriesFormat {
    return { pattern: `${LEGACY_PREFIX[module]}-{seq:${DEFAULT_SEQ_DIGITS}}`, resetPeriod: 'never', startingNumber: 1, allCaps: true, perCompany: false };
}

/** The pattern offered when an admin adds a module's series: today's shape, `{company}/L/{fy}/{seq:4}`. */
export function suggestedPattern(module: SeriesModule, hasCompanyCode: boolean): string {
    return `${hasCompanyCode ? '{company}/' : ''}${SUGGESTED_PREFIX[module]}/{fy}/{seq:${DEFAULT_SEQ_DIGITS}}`;
}

// ─── Calendar ───────────────────────────────────────────────────────────────────

/** A day on the business calendar. `month` 1-12. */
export interface CalendarDay {
    year: number;
    month: number;
    day: number;
}

/** The calendar day `date` falls on, on the wall clock of `timeZone`. */
export function calendarDayOf(date: Date, timeZone: string): CalendarDay {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(date);
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    return { year: get('year'), month: get('month'), day: get('day') };
}

const utc = (day: CalendarDay) => Date.UTC(day.year, day.month - 1, day.day);
const fromUtc = (ms: number): CalendarDay => {
    const d = new Date(ms);
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
};
const DAY_MS = 86_400_000;

export function addDays(day: CalendarDay, days: number): CalendarDay {
    return fromUtc(utc(day) + days * DAY_MS);
}

/** Calendar year the financial year of `day` starts in (2026 for FY 2026-27). */
export function financialYearStart(day: CalendarDay, fyStartMonth: number): number {
    return day.month >= fyStartMonth ? day.year : day.year - 1;
}

export function formatFinancialYear(startYear: number, fyStartMonth: number, format: FyFormat): string {
    // A January-start financial year is a calendar year: there is no second year to show.
    const endYear = fyStartMonth === 1 ? startYear : startYear + 1;
    const sameYear = startYear === endYear;
    switch (format) {
        case 'YY-YY':
            return sameYear ? yy(startYear) : `${yy(startYear)}-${yy(endYear)}`;
        case 'YYYY-YY':
            return sameYear ? String(startYear) : `${startYear}-${yy(endYear)}`;
        case 'YYYY-YYYY':
            return sameYear ? String(startYear) : `${startYear}-${endYear}`;
        case 'YYYY':
            return String(startYear);
        case 'YY':
            return yy(startYear);
    }
}

export interface FinancialYear {
    /** Calendar year the financial year starts in (2026 for FY 2026-27). */
    startYear: number;
    /** Formatted per the settings, e.g. `26-27`. */
    label: string;
}

export function financialYearOf(day: CalendarDay, settings: Pick<NumberingSettings, 'fyStartMonth' | 'fyFormat'>): FinancialYear {
    const startYear = financialYearStart(day, settings.fyStartMonth);
    return { startYear, label: formatFinancialYear(startYear, settings.fyStartMonth, settings.fyFormat) };
}

const yy = (year: number) => String(year % 100).padStart(2, '0');
const pad = (value: number, width: number) => String(value).padStart(width, '0');

/** ISO 8601 week of the year (weeks start on Monday; week 1 holds the year's first Thursday). */
export function isoWeek(day: CalendarDay): number {
    const weekday = (new Date(utc(day)).getUTCDay() + 6) % 7; // Monday = 0
    // The week belongs to the year its Thursday falls in.
    const thursday = new Date(utc(day) + (3 - weekday) * DAY_MS);
    const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
    return Math.ceil(((thursday.getTime() - yearStart) / DAY_MS + 1) / 7);
}

export function dayOfYear(day: CalendarDay): number {
    return (utc(day) - Date.UTC(day.year, 0, 1)) / DAY_MS + 1;
}

const calendarQuarter = (day: CalendarDay) => Math.ceil(day.month / 3);
const financialQuarter = (day: CalendarDay, fyStartMonth: number) => Math.floor(((day.month - fyStartMonth + 12) % 12) / 3) + 1;

// ─── Reset periods and counters ─────────────────────────────────────────────────

/** Names the period `day` falls in: `2026` (financial year starting 2026), `Y2026`, `2026Q4`, `2026-12`, `2026-12-17`. */
export function periodKey(reset: ResetPeriod, day: CalendarDay, fyStartMonth: number): string {
    switch (reset) {
        case 'never':
            return 'ALL';
        case 'financialYear':
            return String(financialYearStart(day, fyStartMonth));
        case 'year':
            return `Y${day.year}`;
        case 'quarter':
            return `${day.year}Q${calendarQuarter(day)}`;
        case 'month':
            return `${day.year}-${pad(day.month, 2)}`;
        case 'day':
            return `${day.year}-${pad(day.month, 2)}-${pad(day.day, 2)}`;
    }
}

/**
 * `SequenceCounter` key of a series on `day`: `LD@2026` (financial year, the key series have always used), `LD@ALL`,
 * `LD@2026-12`… Every period has a counter of its own, so going back to a period never reuses its numbers. A series
 * counting per issuing company adds the company's Number code (`QT@2026@NIPL`); a company without one counts on the
 * shared counter, as its numbers carry no code.
 */
export function counterKey(module: SeriesModule, reset: ResetPeriod, day: CalendarDay, fyStartMonth: number, companyCode = ''): string {
    const shared = `${LEGACY_PREFIX[module]}@${periodKey(reset, day, fyStartMonth)}`;
    return companyCode ? `${shared}@${companyCode.toUpperCase()}` : shared;
}

/** The Number code a record's `{company}` writes: the issuing company's (quotations) or the principal company's. */
export function companyCodeOf(settings: Pick<NumberingSettings, 'companyCode'>, values: NumberValues = {}): string {
    return values.company ?? settings.companyCode;
}

/** The counter a series takes a record's number from on `day` (its company's own when it counts per company). */
export function seriesCounterKey(
    module: SeriesModule,
    format: Pick<SeriesFormat, 'resetPeriod' | 'perCompany'>,
    day: CalendarDay,
    settings: Pick<NumberingSettings, 'companyCode' | 'fyStartMonth'>,
    values: NumberValues = {},
): string {
    return counterKey(module, format.resetPeriod, day, settings.fyStartMonth, format.perCompany ? companyCodeOf(settings, values) : '');
}

/** `YYYY-MM-DD` of a day (the scheduled change's applies-from day). */
export function dayKey(day: CalendarDay): string {
    return `${day.year}-${pad(day.month, 2)}-${pad(day.day, 2)}`;
}

/** The day a `YYYY-MM-DD` text names, or null when it names none. */
export function parseDayKey(text: string): CalendarDay | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!match) return null;
    const day = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
    const check = new Date(Date.UTC(day.year, day.month - 1, day.day));
    return check.getUTCFullYear() === day.year && check.getUTCMonth() === day.month - 1 && check.getUTCDate() === day.day ? day : null;
}

/** The series format in force on `day`: the scheduled change once its applies-from day has come, else the current one. */
export function formatInForce<F extends SeriesFormat>(current: F, scheduled: (F & { appliesFrom: string }) | null | undefined, day: CalendarDay): F {
    return scheduled && scheduled.appliesFrom <= dayKey(day) ? scheduled : current;
}

/** Counter of the original numbering (`LD`), for modules without a series. */
export function legacyCounterKey(module: SeriesModule): string {
    return LEGACY_PREFIX[module];
}

/** First day of the next period (when the count starts again), or null for a series that never resets. */
export function nextResetDay(reset: ResetPeriod, day: CalendarDay, fyStartMonth: number): CalendarDay | null {
    switch (reset) {
        case 'never':
            return null;
        case 'day':
            return addDays(day, 1);
        case 'month':
            return day.month === 12 ? { year: day.year + 1, month: 1, day: 1 } : { year: day.year, month: day.month + 1, day: 1 };
        case 'quarter': {
            const firstMonthOfNext = calendarQuarter(day) * 3 + 1;
            return firstMonthOfNext > 12 ? { year: day.year + 1, month: 1, day: 1 } : { year: day.year, month: firstMonthOfNext, day: 1 };
        }
        case 'year':
            return { year: day.year + 1, month: 1, day: 1 };
        case 'financialYear':
            return { year: financialYearStart(day, fyStartMonth) + 1, month: fyStartMonth, day: 1 };
    }
}

/** The number the counter hands out next, given the last one issued (0 = none yet). */
export function nextNumber(lastIssued: number, startingNumber: number): number {
    return Math.max(lastIssued + 1, startingNumber);
}

// ─── Patterns ───────────────────────────────────────────────────────────────────

/** Parts of a `{date:…}` format, longest first (the order they are matched in). */
export const DATE_PIECES = ['YYYY', 'YY', 'MMM', 'Mmm', 'MM', 'M', 'DD', 'D'] as const;
export type DatePiece = (typeof DATE_PIECES)[number];
const DATE_SEPARATORS = ['-', '/', '.', '_'] as const;

/** Date formats the admin page offers ready-made; any mix of DATE_PIECES and separators works. */
export const DATE_FORMAT_PRESETS = ['DDMMYY', 'DDMMYYYY', 'YYMMDD', 'YYYYMMDD', 'DD-MM-YYYY', 'YYYY-MM-DD', 'MMYY', 'YYMM', 'MMMYY', 'MMM', 'MM', 'YYYY', 'YY', 'DD'] as const;

export type PatternPart =
    | { kind: 'text'; text: string }
    | { kind: 'seq'; digits: number }
    | { kind: 'date'; format: string; pieces: (DatePiece | { sep: string })[] }
    | { kind: 'fy'; format: FyFormat | null }
    | { kind: 'fyEnd'; format: 'YY' | 'YYYY' }
    | { kind: 'quarter' }
    | { kind: 'fq' }
    | { kind: 'week' }
    | { kind: 'doy' }
    | { kind: 'company' }
    | { kind: 'parent' };

export type BlockName = Exclude<PatternPart['kind'], 'text'>;

export interface BlockInfo {
    name: BlockName;
    /** What the admin page inserts. */
    token: string;
    label: string;
    hint: string;
}

/** The blocks a pattern can use, as the admin page offers them. */
export const NUMBER_BLOCKS: readonly BlockInfo[] = [
    { name: 'seq', token: `{seq:${DEFAULT_SEQ_DIGITS}}`, label: 'Running number', hint: 'The counter, with at least this many digits (1 to 8): {seq:4} → 0008' },
    { name: 'date', token: '{date:DDMMYY}', label: 'Date', hint: 'The day the record is created, in any format: {date:YYMMDD}, {date:DD-MM-YYYY}, {date:MMMYY}' },
    { name: 'fy', token: '{fy}', label: 'Financial year', hint: 'In the format chosen above, or its own: {fy:YYYY-YY} → 2026-27' },
    { name: 'fyEnd', token: '{fyEnd:YY}', label: 'Financial year end', hint: 'Year the financial year ends: {fyEnd:YY} → 27, {fyEnd:YYYY} → 2027' },
    { name: 'quarter', token: '{quarter}', label: 'Quarter', hint: 'Calendar quarter: Q1 (Jan to Mar) to Q4' },
    { name: 'fq', token: '{fq}', label: 'Financial quarter', hint: 'Quarter of the financial year: Q1 is its first three months' },
    { name: 'week', token: '{week}', label: 'Week', hint: 'Week of the year, 01 to 53 (weeks start on Monday)' },
    { name: 'doy', token: '{doy}', label: 'Day of year', hint: 'Day of the year, 001 to 366' },
    { name: 'company', token: '{company}', label: 'Company code', hint: "Number code from Company Details: a quotation's issuing company's, else the principal company's (e.g. NIPL)" },
    { name: 'parent', token: '{parent}', label: 'Opportunity No', hint: "Sub-opportunities only: their opportunity's number" },
];

/** Characters fixed text may hold: letters, digits and the separators / - _ . */
const TEXT = /^[A-Za-z0-9/\-_.]*$/;

export interface ParsedPattern {
    parts: PatternPart[];
    /** Problems that stop the pattern from being used, in the admin's words. */
    issues: string[];
}

function parseDateFormat(format: string): { pieces: (DatePiece | { sep: string })[] } | { issue: string } {
    const pieces: (DatePiece | { sep: string })[] = [];
    let rest = format;
    while (rest.length > 0) {
        const piece = DATE_PIECES.find((p) => rest.startsWith(p));
        if (piece) {
            pieces.push(piece);
            rest = rest.slice(piece.length);
            continue;
        }
        const sep = DATE_SEPARATORS.find((s) => rest.startsWith(s));
        if (sep) {
            pieces.push({ sep });
            rest = rest.slice(1);
            continue;
        }
        return { issue: `{date:${format}} has an unknown part "${rest}". Use DD, D, MM, M, MMM, Mmm, YY, YYYY and - / . _` };
    }
    if (!pieces.some((p) => typeof p === 'string')) return { issue: `{date:${format}} needs at least one of DD, MM, MMM, YY or YYYY.` };
    return { pieces };
}

function parseBlock(inner: string): PatternPart | { issue: string } {
    const colon = inner.indexOf(':');
    const name = (colon < 0 ? inner : inner.slice(0, colon)).trim().toLowerCase();
    const arg = colon < 0 ? null : inner.slice(colon + 1).trim();
    const noArg = (part: PatternPart) => (arg === null ? part : { issue: `{${name}} takes no format.` });
    switch (name) {
        case 'seq': {
            if (arg === null || arg === '') return { kind: 'seq', digits: DEFAULT_SEQ_DIGITS };
            const digits = Number(arg);
            if (!/^\d+$/.test(arg) || digits < 1 || digits > MAX_SEQ_DIGITS) return { issue: `{seq:${arg}}: the running number takes 1 to ${MAX_SEQ_DIGITS} digits.` };
            return { kind: 'seq', digits };
        }
        case 'date': {
            if (!arg) return { issue: 'Give {date} a format, e.g. {date:DDMMYY}.' };
            const parsed = parseDateFormat(arg);
            return 'issue' in parsed ? parsed : { kind: 'date', format: arg, pieces: parsed.pieces };
        }
        case 'fy': {
            if (arg === null || arg === '') return { kind: 'fy', format: null };
            const format = FY_FORMATS.find((f) => f === arg.toUpperCase());
            return format ? { kind: 'fy', format } : { issue: `{fy:${arg}} is not a financial year format. Use ${FY_FORMATS.join(', ')}.` };
        }
        case 'fyend': {
            const format = (arg ?? 'YY').toUpperCase();
            return format === 'YY' || format === 'YYYY' ? { kind: 'fyEnd', format } : { issue: `{fyEnd:${arg}}: use YY or YYYY.` };
        }
        case 'quarter':
            return noArg({ kind: 'quarter' });
        case 'fq':
            return noArg({ kind: 'fq' });
        case 'week':
            return noArg({ kind: 'week' });
        case 'doy':
            return noArg({ kind: 'doy' });
        case 'company':
            return noArg({ kind: 'company' });
        case 'parent':
            return noArg({ kind: 'parent' });
        default:
            return { issue: `{${inner}} is not a block. Use the blocks listed under the pattern.` };
    }
}

/** Splits a pattern into fixed text and blocks; `issues` lists what is wrong with its spelling. */
export function parsePattern(pattern: string): ParsedPattern {
    const parts: PatternPart[] = [];
    const issues: string[] = [];
    const addText = (text: string) => {
        if (text.length === 0) return;
        if (text.includes('{') || text.includes('}')) issues.push('Every { needs a closing } (and } an opening {).');
        else if (!TEXT.test(text)) issues.push(`"${text}" has characters numbers can't hold. Use letters, digits and / - _ . only (no spaces).`);
        else parts.push({ kind: 'text', text });
    };
    const blockRe = /\{([^{}]*)\}/g;
    let last = 0;
    for (let match = blockRe.exec(pattern); match; match = blockRe.exec(pattern)) {
        addText(pattern.slice(last, match.index));
        const block = parseBlock(match[1]);
        if ('issue' in block) issues.push(block.issue);
        else parts.push(block);
        last = match.index + match[0].length;
    }
    addText(pattern.slice(last));
    return { parts, issues: [...new Set(issues)] };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function writeDatePiece(piece: DatePiece, day: CalendarDay): string {
    switch (piece) {
        case 'YYYY':
            return String(day.year);
        case 'YY':
            return yy(day.year);
        case 'MMM':
            return MONTHS[day.month - 1].slice(0, 3).toUpperCase();
        case 'Mmm':
            return MONTHS[day.month - 1].slice(0, 3);
        case 'MM':
            return pad(day.month, 2);
        case 'M':
            return String(day.month);
        case 'DD':
            return pad(day.day, 2);
        case 'D':
            return String(day.day);
    }
}

/** The number a series gives `value` on `day`. */
export function buildNumber(
    parts: readonly PatternPart[],
    format: Pick<SeriesFormat, 'allCaps'>,
    settings: NumberingSettings,
    day: CalendarDay,
    value: number,
    values: NumberValues = {},
): string {
    const fyStart = financialYearStart(day, settings.fyStartMonth);
    const fyEnd = settings.fyStartMonth === 1 ? fyStart : fyStart + 1;
    const text = parts
        .map((part): string => {
            switch (part.kind) {
                case 'text':
                    return part.text;
                case 'seq':
                    return pad(value, part.digits);
                case 'date':
                    return part.pieces.map((p) => (typeof p === 'string' ? writeDatePiece(p, day) : p.sep)).join('');
                case 'fy':
                    return formatFinancialYear(fyStart, settings.fyStartMonth, part.format ?? settings.fyFormat);
                case 'fyEnd':
                    return part.format === 'YYYY' ? String(fyEnd) : yy(fyEnd);
                case 'quarter':
                    return `Q${calendarQuarter(day)}`;
                case 'fq':
                    return `Q${financialQuarter(day, settings.fyStartMonth)}`;
                case 'week':
                    return pad(isoWeek(day), 2);
                case 'doy':
                    return pad(dayOfYear(day), 3);
                case 'company':
                    return companyCodeOf(settings, values);
                case 'parent':
                    return values.parent ?? '';
            }
        })
        .join('');
    return format.allCaps ? text.toUpperCase() : text;
}

/**
 * Length of the longest number a pattern can give: an 8-digit count, the longest month name, the longest Number code a
 * company can have (codes can change after the pattern is saved) and `parentLength` for `{parent}`.
 */
export function longestNumberLength(parts: readonly PatternPart[], settings: NumberingSettings, parentLength: number): number {
    const piece: Record<DatePiece, number> = { YYYY: 4, YY: 2, MMM: 3, Mmm: 3, MM: 2, M: 2, DD: 2, D: 2 };
    return parts.reduce((total, part) => {
        switch (part.kind) {
            case 'text':
                return total + part.text.length;
            case 'seq':
                return total + Math.max(part.digits, String(MAX_STARTING_NUMBER).length);
            case 'date':
                return total + part.pieces.reduce((n, p) => n + (typeof p === 'string' ? piece[p] : p.sep.length), 0);
            case 'fy':
                return total + formatFinancialYear(2026, settings.fyStartMonth, part.format ?? settings.fyFormat).length;
            case 'fyEnd':
                return total + part.format.length;
            case 'quarter':
            case 'fq':
            case 'week':
                return total + 2;
            case 'doy':
                return total + 3;
            case 'company':
                return total + MAX_COMPANY_CODE;
            case 'parent':
                return total + parentLength;
        }
    }, 0);
}

/** Which periods a pattern's numbers tell apart (so a counter restarting in them never repeats a number). */
function periodsShown(parts: readonly PatternPart[], fyStartMonth: number): Record<ResetPeriod, boolean> {
    const pieces = new Set(parts.flatMap((p) => (p.kind === 'date' ? p.pieces.filter((x): x is DatePiece => typeof x === 'string') : [])));
    const kinds = new Set(parts.map((p) => p.kind));
    const year = pieces.has('YYYY') || pieces.has('YY');
    const month = pieces.has('MM') || pieces.has('M') || pieces.has('MMM') || pieces.has('Mmm');
    const dayOfMonth = pieces.has('DD') || pieces.has('D');
    const doy = kinds.has('doy');
    const fy = kinds.has('fy') || kinds.has('fyEnd');
    // A financial year with a month (or day of year) pins the calendar year, and a calendar year with a month pins the
    // financial year.
    const calendarYear = year || (fy && (month || doy));
    const financialYear = fy || (year && (month || doy || fyStartMonth === 1));
    const quarterAligned = (fyStartMonth - 1) % 3 === 0;
    return {
        never: true,
        financialYear,
        year: calendarYear,
        quarter: (calendarYear && (kinds.has('quarter') || month || doy)) || (financialYear && kinds.has('fq') && quarterAligned),
        month: calendarYear && (month || doy),
        day: calendarYear && ((month && dayOfMonth) || doy),
    };
}

const RESET_NEEDS: Readonly<Record<Exclude<ResetPeriod, 'never'>, string>> = {
    financialYear: 'This series restarts every financial year, so the number needs the financial year ({fy}), or a year with the month.',
    year: 'This series restarts every calendar year, so the number needs the year, e.g. {date:YYYY} or {date:YY}.',
    quarter: 'This series restarts every quarter, so the number needs the quarter ({quarter}) and the year.',
    month: 'This series restarts every month, so the number needs the month and the year, e.g. {date:MMYY}.',
    day: 'This series restarts every day, so the number needs the full date, e.g. {date:DDMMYY}.',
};

export interface PatternCheckContext {
    settings: NumberingSettings;
    /** Longest opportunity number, for `{parent}` in the sub-opportunity series. */
    parentLength: number;
}

/** Everything that stops a module's series from being saved, in the admin's words (empty = fine). */
export function seriesIssues(module: SeriesModule, format: SeriesFormat, context: PatternCheckContext): string[] {
    const pattern = format.pattern.trim();
    if (pattern.length === 0) return ['Enter a pattern, e.g. ' + suggestedPattern(module, Boolean(context.settings.companyCode)) + '.'];
    if (pattern.length > MAX_PATTERN_LENGTH) return [`The pattern can be at most ${MAX_PATTERN_LENGTH} characters.`];
    const { parts, issues } = parsePattern(pattern);
    const seqCount = parts.filter((p) => p.kind === 'seq').length;
    if (seqCount === 0) issues.push('Add the running number {seq:4} once.');
    if (seqCount > 1) issues.push('Use the running number {seq} only once.');
    if (parts.some((p) => p.kind === 'parent') && module !== 'subOpportunity') issues.push('{parent} can only be used by sub-opportunities.');
    const hasCompany = parts.some((p) => p.kind === 'company');
    if (hasCompany && !context.settings.companyCode) issues.push('Give the principal company a Number code in Company Details before using {company}.');
    if (format.perCompany && module !== 'quotation') issues.push('Only quotations can count separately for each issuing company.');
    else if (format.perCompany && !hasCompany) issues.push('Add {company} so the numbers of each issuing company stay apart.');
    if (issues.length > 0) return issues;

    if (format.resetPeriod !== 'never' && !periodsShown(parts, context.settings.fyStartMonth)[format.resetPeriod]) issues.push(RESET_NEEDS[format.resetPeriod]);
    if (!Number.isInteger(format.startingNumber) || format.startingNumber < 1 || format.startingNumber > MAX_STARTING_NUMBER) {
        issues.push(`The starting number must be between 1 and ${MAX_STARTING_NUMBER.toLocaleString('en-US')}.`);
    }
    const longest = longestNumberLength(parts, context.settings, context.parentLength);
    if (longest > MAX_CODE_LENGTH) issues.push(`The longest number would be ${longest} characters; numbers can be at most ${MAX_CODE_LENGTH}.`);
    return issues;
}

/** Longest number a module can get: from its series' pattern, or its original numbering. */
export function longestModuleNumber(module: SeriesModule, format: SeriesFormat | undefined, settings: NumberingSettings): number {
    const { parts } = parsePattern((format ?? legacyFormat(module)).pattern);
    return longestNumberLength(parts, settings, MAX_CODE_LENGTH);
}

/** Modules whose patterns are the same (ignoring case): their numbers would look alike. */
export function lookAlikeModules(series: readonly { module: SeriesModule; pattern: string }[]): Map<SeriesModule, SeriesModule[]> {
    const byPattern = new Map<string, SeriesModule[]>();
    for (const one of series) {
        const key = one.pattern.trim().toUpperCase();
        byPattern.set(key, [...(byPattern.get(key) ?? []), one.module]);
    }
    const alike = new Map<SeriesModule, SeriesModule[]>();
    for (const modules of byPattern.values()) {
        if (modules.length < 2) continue;
        for (const one of modules) alike.set(one, modules.filter((m) => m !== one));
    }
    return alike;
}

// ─── Sub-opportunities and shown numbers ────────────────────────────────────────

/**
 * A sub-opportunity without a series of its own is numbered after its parent: `OPP-0042` → `OPP-0042-S1`, `-S2`…
 * (CRM-389). With a series (CRM-592) it takes the series' next number instead.
 */
export function parentBasedSubOpportunityCode(parentCode: string, sequence: number): string {
    return `${parentCode}-S${sequence}`;
}

/**
 * Modules whose numbers may be shown, given those an admin added a series for. A sub-opportunity without its own
 * series carries its opportunity's number (`OPP-0042-S1`), so its number shows while opportunity numbers do.
 */
export function shownModulesOf(seriesModules: Iterable<string>): Set<SeriesModule> {
    const shown = new Set<SeriesModule>();
    for (const name of seriesModules) if ((SERIES_MODULES as readonly string[]).includes(name)) shown.add(name as SeriesModule);
    if (shown.has('opportunity')) shown.add('subOpportunity');
    return shown;
}
