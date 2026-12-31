import { prisma, type TransactionClient } from '../../config/prisma.js';
import { ENV } from '../../config/env.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import { chunkCounters, importMemo, type ChunkCounter } from '../../services/importScope.js';
import { requestMemo } from '../../services/requestMemo.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { runInTransaction } from '../shared/transactions.js';
import {
    buildNumber,
    calendarDayOf,
    counterKey,
    dayKey,
    DEFAULT_SETTINGS,
    financialYearOf,
    formatInForce,
    legacyCounterKey,
    legacyFormat,
    MAX_CODE_LENGTH,
    nextNumber,
    parentBasedSubOpportunityCode,
    parsePattern,
    RESET_PERIODS,
    SERIES_MODULE_LABELS,
    SERIES_MODULES,
    seriesCounterKey,
    shownModulesOf,
    suggestedPattern,
    type CalendarDay,
    type FinancialYear,
    type FyFormat,
    type NumberingSettings,
    type NumberValues,
    type PatternPart,
    type ResetPeriod,
    type ScheduledFormat,
    type SeriesFormat,
    type SeriesModule,
} from './numbering/numbering.js';
import { financialYearStartMonth } from '../company-settings/companySettings.service.js';
import { saveDocumentSeriesSchema } from './documentSeries.validator.js';

const SETTINGS_ID = 1;
/** Numbers already taken (imported or created under an older pattern) are skipped; this bounds the search. */
const MAX_COLLISION_SKIPS = 1000;
/** Inside an import chunk, existing codes of this many upcoming numbers are looked up in one query. */
const TAKEN_PREFETCH = 50;

type Db = TransactionClient | typeof prisma;

/** An admin-added series: the format in force today. */
export interface DocumentSeriesDto extends SeriesFormat {
    module: SeriesModule;
    label: string;
    /** Last number issued in the current period (0 = none yet; the principal company's when counting per company). */
    lastNumber: number;
    /** What the next record gets, e.g. `NIPL/L/26-27/1004`. */
    nextCode: string;
    /** A change waiting for its applies-from day (after today); null = none. */
    scheduled: ScheduledFormat | null;
    updatedBy: string | null;
    updatedAt: string | null;
}

/** A module without a series: it keeps its original numbering. */
export interface DefaultNumberingDto {
    module: SeriesModule;
    label: string;
    /** Next number under the original numbering, e.g. `LD-0013`. */
    nextCode: string;
    /** Pattern offered when the admin adds a series for it. */
    suggestedPattern: string;
}

/** A company as numbering sees it (Admin › Company Details). */
export interface NumberingCompanyDto {
    companyName: string;
    /** '' = none. */
    numberCode: string;
    principal: boolean;
    isActive: boolean;
}

export interface DocumentSeriesConfigDto {
    /** `companyCode` is the principal company's Number code (set in Company Details, not here). */
    settings: NumberingSettings & { updatedBy: string | null; updatedAt: string | null };
    /** Principal first: `{company}` writes their Number codes. */
    companies: NumberingCompanyDto[];
    /** Today on the business calendar: the day previews number for. */
    today: CalendarDay;
    currentFinancialYear: FinancialYear;
    timeZone: string;
    series: DocumentSeriesDto[];
    defaultNumbering: DefaultNumberingDto[];
    /**
     * Last number issued on each of today's counters (`LD`, `LD@2026`, `LD@2026-12`…, quotations also per company
     * `QT@2026@NIPL`; missing = none yet), so the page previews the next number of any reset period it tries.
     */
    counters: Record<string, number>;
}

/** A saved format with its pattern read. */
interface LoadedFormat extends SeriesFormat {
    parts: PatternPart[];
}

/** A saved series: its format and the change scheduled for it. */
interface LoadedSeries extends LoadedFormat {
    scheduled: (LoadedFormat & { appliesFrom: string }) | null;
}

interface LoadedConfig {
    settings: NumberingSettings;
    companies: NumberingCompanyDto[];
    /** Admin-added series only. */
    series: Partial<Record<SeriesModule, LoadedSeries>>;
    meta: {
        settings: { updatedBy: string | null; updatedAt: Date | null };
        series: Partial<Record<SeriesModule, { updatedBy: string | null; updatedAt: Date }>>;
    };
}

/** The stored settings with Admin › Company Details' financial year start month (ORG-01) and principal's Number code. */
function toSettings(row: { fyFormat: string } | null, fyStartMonth: number, companyCode: string): NumberingSettings {
    return { ...DEFAULT_SETTINGS, ...(row ? { fyFormat: row.fyFormat as FyFormat } : {}), fyStartMonth, companyCode };
}

const isSeriesModule = (value: string): value is SeriesModule => (SERIES_MODULES as readonly string[]).includes(value);

function loadFormat(format: SeriesFormat, module: string): LoadedFormat {
    const { parts, issues } = parsePattern(format.pattern);
    // Saved patterns were checked on save; one that no longer reads would give broken numbers.
    if (issues.length > 0) throw new Error(`Document series of ${module} has an invalid pattern "${format.pattern}": ${issues.join(' ')}`);
    return { ...format, parts };
}

type FormatRow = { pattern: string; resetPeriod: string; startingNumber: number; allCaps: boolean; perCompany: boolean };
const formatOfRow = (row: FormatRow): SeriesFormat => ({
    pattern: row.pattern,
    resetPeriod: row.resetPeriod as ResetPeriod,
    startingNumber: row.startingNumber,
    allCaps: row.allCaps,
    perCompany: row.perCompany,
});

/** `YYYY-MM-DD` of a DATE column (read as midnight UTC). */
const dateKeyOf = (date: Date): string => date.toISOString().slice(0, 10);

async function loadConfig(db: Db): Promise<LoadedConfig> {
    const [settingsRow, seriesRows, fyStartMonth, companyRows] = await Promise.all([
        db.documentSeriesSettings.findUnique({ where: { id: SETTINGS_ID } }),
        db.documentSeries.findMany({ include: { schedule: true } }),
        financialYearStartMonth(db),
        db.company.findMany({ select: { companyName: true, numberCode: true, kind: true, isActive: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
    ]);
    const companies = companyRows
        .map((row) => ({ companyName: row.companyName, numberCode: row.numberCode ?? '', principal: row.kind === 'principal', isActive: row.isActive }))
        .sort((a, b) => Number(b.principal) - Number(a.principal));
    const series: LoadedConfig['series'] = {};
    const seriesMeta: LoadedConfig['meta']['series'] = {};
    for (const row of seriesRows) {
        if (!isSeriesModule(row.module)) continue;
        const scheduled = row.schedule ? { ...loadFormat(formatOfRow(row.schedule), row.module), appliesFrom: dateKeyOf(row.schedule.appliesFrom) } : null;
        series[row.module] = { ...loadFormat(formatOfRow(row), row.module), scheduled };
        seriesMeta[row.module] = { updatedBy: row.updatedBy, updatedAt: row.updatedAt };
    }
    return {
        settings: toSettings(settingsRow, fyStartMonth, companies.find((c) => c.principal)?.numberCode ?? ''),
        companies,
        series,
        meta: { settings: { updatedBy: settingsRow?.updatedBy ?? null, updatedAt: settingsRow?.updatedAt ?? null }, series: seriesMeta },
    };
}

/** A module's format in force on `day` (its scheduled change once due), or undefined when it has no series. */
function seriesInForce(config: Pick<LoadedConfig, 'series'>, module: SeriesModule, day: CalendarDay): LoadedFormat | undefined {
    const series = config.series[module];
    return series ? formatInForce<LoadedFormat>(series, series.scheduled, day) : undefined;
}

/**
 * How a module's numbers are built on `day`: its series in force (on its company's counter when it counts per issuing
 * company), or the original numbering (`LD-0013`) when it has none.
 */
function numberingOf(
    config: Pick<LoadedConfig, 'settings' | 'series'>,
    module: SeriesModule,
    day: CalendarDay,
    values: NumberValues = {},
): { format: LoadedFormat; key: string } {
    const format = seriesInForce(config, module, day);
    if (format) return { format, key: seriesCounterKey(module, format, day, config.settings, values) };
    return { format: loadFormat(legacyFormat(module), module), key: legacyCounterKey(module) };
}

/** Whether a record already holds `code` (deleted records included: the unique keys cover them too). */
async function codeTaken(tx: TransactionClient, module: SeriesModule, code: string): Promise<boolean> {
    switch (module) {
        case 'lead':
            return (await tx.lead.count({ where: { leadCode: code } })) > 0;
        case 'opportunity':
            return (await tx.opportunity.count({ where: { opportunityCode: code } })) > 0;
        case 'subOpportunity':
            return (await tx.subOpportunity.count({ where: { subOpportunityCode: code } })) > 0;
        case 'quotation':
            return (await tx.quotation.count({ where: { quotationCode: code } })) > 0;
        case 'organization':
            return (await tx.organization.count({ where: { accountCode: code } })) > 0;
        case 'contact':
            return (await tx.contact.count({ where: { contactCode: code } })) > 0;
        case 'ticket':
            return (await tx.ticket.count({ where: { ticketNumber: code } })) > 0;
        case 'contract':
            return (await tx.contract.count({ where: { contractNumber: code } })) > 0;
        case 'developmentProject':
            return (await tx.developmentProject.count({ where: { projectNumber: code } })) > 0;
        case 'product':
            return (await tx.product.count({ where: { productCode: code } })) > 0;
    }
}

/** Which of `codes` are already used by a record of `module` (one query; import chunks, `takeFromChunk`). */
async function codesTaken(tx: TransactionClient, module: SeriesModule, codes: string[]): Promise<string[]> {
    switch (module) {
        case 'lead':
            return (await tx.lead.findMany({ where: { leadCode: { in: codes } }, select: { leadCode: true } })).map((r) => r.leadCode);
        case 'opportunity':
            return (await tx.opportunity.findMany({ where: { opportunityCode: { in: codes } }, select: { opportunityCode: true } })).map((r) => r.opportunityCode);
        case 'subOpportunity':
            return (await tx.subOpportunity.findMany({ where: { subOpportunityCode: { in: codes } }, select: { subOpportunityCode: true } })).map(
                (r) => r.subOpportunityCode,
            );
        case 'quotation':
            return (await tx.quotation.findMany({ where: { quotationCode: { in: codes } }, select: { quotationCode: true } })).map((r) => r.quotationCode);
        case 'organization':
            return (await tx.organization.findMany({ where: { accountCode: { in: codes } }, select: { accountCode: true } })).map((r) => r.accountCode);
        case 'contact':
            return (await tx.contact.findMany({ where: { contactCode: { in: codes } }, select: { contactCode: true } })).map((r) => r.contactCode);
        case 'ticket':
            return (await tx.ticket.findMany({ where: { ticketNumber: { in: codes } }, select: { ticketNumber: true } })).map((r) => r.ticketNumber);
        case 'contract':
            return (await tx.contract.findMany({ where: { contractNumber: { in: codes } }, select: { contractNumber: true } })).map((r) => r.contractNumber);
        case 'developmentProject':
            return (await tx.developmentProject.findMany({ where: { projectNumber: { in: codes } }, select: { projectNumber: true } })).map((r) => r.projectNumber);
        case 'product':
            return (await tx.product.findMany({ where: { productCode: { in: codes } }, select: { productCode: true } })).map((r) => r.productCode);
    }
}

/**
 * Atomically takes the next number of a counter: the stored value + 1, or `startingNumber` when that is higher
 * (a brand-new counter, or an admin moving the series forward). Runs as a single MERGE under HOLDLOCK, so
 * concurrent creates serialize on the counter row and never get the same number, even on the very first call.
 * Called inside the transaction that inserts the record, so a rolled-back insert releases its number.
 */
async function takeNextNumber(tx: TransactionClient, key: string, startingNumber: number): Promise<number> {
    const rows = await tx.$queryRaw<{ currentValue: number }[]>`
        MERGE [dbo].[SequenceCounter] WITH (HOLDLOCK) AS target
        USING (SELECT ${key} AS prefix) AS source
            ON target.[prefix] = source.[prefix]
        WHEN MATCHED THEN
            UPDATE SET [currentValue] = CASE WHEN target.[currentValue] + 1 < ${startingNumber} THEN ${startingNumber} ELSE target.[currentValue] + 1 END
        WHEN NOT MATCHED THEN
            INSERT ([prefix], [currentValue]) VALUES (source.[prefix], ${startingNumber})
        OUTPUT inserted.[currentValue] AS currentValue;
    `;
    const value = rows[0]?.currentValue;
    if (typeof value !== 'number') throw new Error(`Failed to take a number from counter "${key}"`);
    return value;
}

/**
 * Moves a counter forward so the next number it hands out is `lastIssued + 1`; never backwards (numbers stay in
 * order and are never reused). Returns the value it had, or null when it was already there or further on.
 */
async function moveCounterForward(tx: TransactionClient, key: string, lastIssued: number): Promise<{ from: number } | null> {
    const rows = await tx.$queryRaw<{ previous: number | null }[]>`
        MERGE [dbo].[SequenceCounter] WITH (HOLDLOCK) AS target
        USING (SELECT ${key} AS prefix) AS source
            ON target.[prefix] = source.[prefix]
        WHEN MATCHED AND target.[currentValue] < ${lastIssued} THEN
            UPDATE SET [currentValue] = ${lastIssued}
        WHEN NOT MATCHED AND ${lastIssued} > 0 THEN
            INSERT ([prefix], [currentValue]) VALUES (source.[prefix], ${lastIssued})
        OUTPUT deleted.[currentValue] AS previous;
    `;
    return rows.length > 0 ? { from: rows[0].previous ?? 0 } : null;
}

/** The configuration, read once per import rather than once per row (CRM-170). */
const configOf = (tx: TransactionClient) => importMemo('documentSeries:config', () => loadConfig(tx));

/**
 * The next document number of `module`: from its series in force today (e.g. `NIPL/L/26-27/1004`, on the counter of
 * the current reset period) or, for a module without one, its original numbering (`LD-0013`). `values` fills record
 * blocks (`{parent}`, a quotation's `{company}`). Call it first inside the transaction that inserts the record.
 */
export async function generateDocumentCode(tx: TransactionClient, module: SeriesModule, now = new Date(), values: NumberValues = {}): Promise<string> {
    const config = await configOf(tx);
    const day = calendarDayOf(now, ENV.BUSINESS_TIMEZONE);
    const { format, key } = numberingOf(config, module, day, values);
    const build = (value: number) => buildNumber(format.parts, format, config.settings, day, value, values);

    const counters = chunkCounters(tx, storeChunkCounters);
    if (counters) return takeFromChunk(tx, counters, module, key, build, format.startingNumber);

    if (module === 'subOpportunity' && !config.series.subOpportunity) {
        throw new Error('Sub-opportunities without a series are numbered after their parent: use generateSubOpportunityCode');
    }

    for (let attempt = 0; attempt <= MAX_COLLISION_SKIPS; attempt++) {
        const value = await takeNextNumber(tx, key, format.startingNumber);
        const code = build(value);
        if (code.length > MAX_CODE_LENGTH) {
            throw new Error(`Generated ${module} number "${code}" exceeds ${MAX_CODE_LENGTH} characters`);
        }
        // A number can already exist (imported, or issued under an older pattern); skip it instead of failing.
        if (!(await codeTaken(tx, module, code))) return code;
    }
    throw HttpError.conflict(
        `Could not find a free ${SERIES_MODULE_LABELS[module].toLowerCase()} number. Ask an administrator to move the next number forward in Document Series.`,
    );
}

/**
 * The number of a new sub-opportunity (`sequence`: its place among its parent's): the next number of the
 * Sub-opportunities series when an admin added one (`NIPL/SO/26-27/0001`, CRM-592; `{parent}` writes `parentCode`),
 * else the parent's number + `-S<n>` (`OPP-0042-S1`). Call it inside the transaction that inserts the sub-opportunity.
 */
export async function generateSubOpportunityCode(tx: TransactionClient, parentCode: string, sequence: number, now = new Date()): Promise<string> {
    const config = await configOf(tx);
    return config.series.subOpportunity
        ? generateDocumentCode(tx, 'subOpportunity', now, { parent: parentCode })
        : parentBasedSubOpportunityCode(parentCode, sequence);
}

/**
 * The number of a new quotation issued from `issuingCompany` (its Issuing Company, a company's name): `{company}` writes
 * that company's Number code and, when the series counts per issuing company, it counts on that company's counter.
 * A name that matches no company writes the principal company's code. Call it first inside the transaction.
 */
export async function generateQuotationCode(tx: TransactionClient, issuingCompany: string | null | undefined, now = new Date()): Promise<string> {
    const config = await configOf(tx);
    const name = (issuingCompany ?? '').trim().toLowerCase();
    const issuer = config.companies.find((c) => c.companyName.trim().toLowerCase() === name);
    return generateDocumentCode(tx, 'quotation', now, issuer ? { company: issuer.numberCode } : {});
}

/**
 * A number inside an import chunk (several rows in one transaction): the chunk's first number of a counter comes
 * from the database (`takeNextNumber`, which also locks the counter row until the chunk commits, so nobody else can
 * take numbers meanwhile); the following ones are counted on in memory and `storeChunkCounters` stores the last one
 * before commit. A row rolled back to its savepoint restores the counter (importScope.endChunkRow), so numbers stay
 * gap-free. Existing codes are looked up for the next `TAKEN_PREFETCH` numbers at a time instead of one by one.
 */
async function takeFromChunk(
    tx: TransactionClient,
    counters: Map<string, ChunkCounter>,
    module: SeriesModule,
    key: string,
    format: (value: number) => string,
    startingNumber: number,
): Promise<string> {
    for (let attempt = 0; attempt <= MAX_COLLISION_SKIPS; attempt++) {
        let counter = counters.get(key);
        if (!counter) {
            const value = await takeNextNumber(tx, key, startingNumber);
            counter = { persisted: value, current: value, takenCodes: new Set(), prefetchedUpTo: value - 1 };
            counters.set(key, counter);
        } else {
            counter.current = nextNumber(counter.current, startingNumber);
        }
        const value = counter.current;
        const code = format(value);
        if (code.length > MAX_CODE_LENGTH) {
            throw new Error(`Generated ${module} number "${code}" exceeds ${MAX_CODE_LENGTH} characters`);
        }
        if (value > counter.prefetchedUpTo) {
            const upcoming = Array.from({ length: TAKEN_PREFETCH }, (_, i) => format(value + i));
            for (const taken of await codesTaken(tx, module, upcoming)) counter.takenCodes.add(taken);
            counter.prefetchedUpTo = value + TAKEN_PREFETCH - 1;
        }
        if (!counter.takenCodes.has(code)) return code;
    }
    throw HttpError.conflict(
        `Could not find a free ${SERIES_MODULE_LABELS[module].toLowerCase()} number. Ask an administrator to move the next number forward in Document Series.`,
    );
}

/** Stores the last number each counter handed out in an import chunk (before the chunk commits). */
async function storeChunkCounters(tx: TransactionClient, counters: Map<string, ChunkCounter>): Promise<void> {
    for (const [key, counter] of counters) {
        if (counter.current === counter.persisted) continue;
        if (counter.current > counter.persisted) {
            await tx.$executeRaw`UPDATE [dbo].[SequenceCounter] SET [currentValue] = ${counter.current} WHERE [prefix] = ${key} AND [currentValue] < ${counter.current}`;
        } else {
            // A bulk-save row took this counter's first number (its MERGE) and then failed while other rows were kept
            // (e.g. the first row of a new financial year): give the number back. The chunk still holds the counter row.
            await tx.$executeRaw`UPDATE [dbo].[SequenceCounter] SET [currentValue] = ${counter.current} WHERE [prefix] = ${key} AND [currentValue] = ${counter.persisted}`;
        }
        counter.persisted = counter.current;
    }
}

/** A loaded format as the API and the audit log show it (without its read pattern). */
function withoutParts<F extends LoadedFormat>(format: F): Omit<F, 'parts'> {
    const { parts: _parts, ...rest } = format;
    return rest;
}

/** Each series as the audit log compares it: the format in force today and its waiting change. */
function auditFormats(series: LoadedConfig['series'], day: CalendarDay) {
    return Object.fromEntries(
        Object.entries(series).map(([module, saved]) => {
            const inForce = formatInForce<LoadedFormat>(saved, saved.scheduled, day);
            const pending = saved.scheduled && saved.scheduled !== inForce ? withoutParts(saved.scheduled) : null;
            const { scheduled: _scheduled, ...format } = withoutParts(inForce as LoadedSeries);
            return [module, { ...format, scheduled: pending }];
        }),
    );
}

/**
 * Quotations switching to (or from) counting per issuing company: the counters they switch to carry on from the ones
 * they leave in the current period, so no number of this period repeats (`NIPL/Q/26-27/0457` was issued from the shared
 * count and the company's own count would reach it). Each count starts from its starting number at the next reset.
 */
async function carryOnAcrossCompanyCounters(
    tx: TransactionClient,
    format: Pick<SeriesFormat, 'resetPeriod' | 'perCompany'>,
    day: CalendarDay,
    fyStartMonth: number,
    codes: readonly string[],
): Promise<void> {
    const shared = counterKey('quotation', format.resetPeriod, day, fyStartMonth);
    const perCompany = codes.map((code) => counterKey('quotation', format.resetPeriod, day, fyStartMonth, code));
    const rows = await tx.sequenceCounter.findMany({ where: { prefix: { in: [shared, ...perCompany] } } });
    const last = (key: string) => rows.find((row) => row.prefix.toUpperCase() === key.toUpperCase())?.currentValue ?? 0;
    if (format.perCompany) {
        for (const key of perCompany) await moveCounterForward(tx, key, last(shared));
    } else {
        await moveCounterForward(tx, shared, Math.max(0, ...perCompany.map(last)));
    }
}

/** Number codes of the companies (each quotation counter per company is named after one). */
const companyCodes = (companies: readonly NumberingCompanyDto[]) => companies.map((c) => c.numberCode).filter(Boolean);

/** Today's counters of every module (original numbering, each reset period and, for quotations, each company's). */
function todaysCounterKeys(fyStartMonth: number, day: CalendarDay, codes: readonly string[]): string[] {
    return SERIES_MODULES.flatMap((module) => [
        legacyCounterKey(module),
        ...RESET_PERIODS.flatMap((reset) => [
            counterKey(module, reset, day, fyStartMonth),
            ...(module === 'quotation' ? codes.map((code) => counterKey(module, reset, day, fyStartMonth, code)) : []),
        ]),
    ]);
}

async function buildConfigDto(db: Db, now = new Date()): Promise<DocumentSeriesConfigDto> {
    const config = await loadConfig(db);
    const { settings, series: saved, meta } = config;
    const day = calendarDayOf(now, ENV.BUSINESS_TIMEZONE);
    const rows = await db.sequenceCounter.findMany({ where: { prefix: { in: todaysCounterKeys(settings.fyStartMonth, day, companyCodes(config.companies)) } } });
    const counters = Object.fromEntries(rows.map((row) => [row.prefix, row.currentValue]));

    /** What the module's next record gets now (the original numbering's next for a module without a series). */
    const nextOf = (module: SeriesModule, values: NumberValues = {}) => {
        const { format, key } = numberingOf(config, module, day, values);
        const last = counters[key] ?? 0;
        return { last, code: buildNumber(format.parts, format, settings, day, nextNumber(last, format.startingNumber), values) };
    };

    const series: DocumentSeriesDto[] = [];
    const defaultNumbering: DefaultNumberingDto[] = [];
    for (const module of SERIES_MODULES) {
        const format = seriesInForce(config, module, day);
        const pending = saved[module]?.scheduled;
        if (format) {
            // `{parent}` of the sub-opportunity series: the next opportunity number stands in for its opportunity.
            const next = nextOf(module, module === 'subOpportunity' ? { parent: nextOf('opportunity').code } : {});
            series.push({
                module,
                label: SERIES_MODULE_LABELS[module],
                pattern: format.pattern,
                resetPeriod: format.resetPeriod,
                startingNumber: format.startingNumber,
                allCaps: format.allCaps,
                perCompany: format.perCompany,
                lastNumber: next.last,
                nextCode: next.code,
                scheduled: pending && pending !== format ? withoutParts(pending) : null,
                updatedBy: meta.series[module]?.updatedBy ?? null,
                updatedAt: meta.series[module]?.updatedAt.toISOString() ?? null,
            });
        } else {
            defaultNumbering.push({
                module,
                label: SERIES_MODULE_LABELS[module],
                // Without a series a sub-opportunity takes its opportunity's number + -S1, -S2…
                nextCode: module === 'subOpportunity' ? parentBasedSubOpportunityCode(nextOf('opportunity').code, 1) : nextOf(module).code,
                suggestedPattern: suggestedPattern(module, Boolean(settings.companyCode)),
            });
        }
    }

    return {
        settings: { ...settings, updatedBy: meta.settings.updatedBy, updatedAt: meta.settings.updatedAt?.toISOString() ?? null },
        companies: config.companies,
        today: day,
        currentFinancialYear: financialYearOf(day, settings),
        timeZone: ENV.BUSINESS_TIMEZONE,
        series,
        defaultNumbering,
        counters,
    };
}

/** The financial year `date` falls in, written as Document Series writes it (`26-27`): the file names' `{fy}`. */
export async function financialYearLabel(date: Date, db: Db = prisma): Promise<string> {
    const [row, fyStartMonth] = await Promise.all([db.documentSeriesSettings.findUnique({ where: { id: SETTINGS_ID } }), financialYearStartMonth(db)]);
    return financialYearOf(calendarDayOf(date, ENV.BUSINESS_TIMEZONE), toSettings(row, fyStartMonth, '')).label;
}

/**
 * Modules whose record numbers the app may show: those an admin has added a series for (and sub-opportunities
 * while they are numbered after their opportunity, `shownModulesOf`). Modules without one still get numbers
 * (original numbering), but those stay in the backend and are never displayed.
 */
export async function shownNumberModules(db: Db = prisma): Promise<Set<SeriesModule>> {
    const load = async () => {
        const rows = await db.documentSeries.findMany({ select: { module: true } });
        return shownModulesOf(rows.map((row) => row.module));
    };
    // Read once per import (duplicate messages of many rows) and once per GET (the lists of a Related panel, a
    // search's modules); every time elsewhere, and always inside a transaction.
    return importMemo('documentSeries:shown', () => (db === prisma ? requestMemo('documentSeries:shown', load) : load()));
}

export const documentSeriesService = {
    /** Modules whose numbers may be displayed (any signed-in user). */
    async getShownModules(): Promise<{ modules: SeriesModule[] }> {
        const shown = await shownNumberModules();
        return { modules: SERIES_MODULES.filter((m) => shown.has(m)) };
    },

    getConfig(): Promise<DocumentSeriesConfigDto> {
        return buildConfigDto(prisma);
    },

    /**
     * Saves the common settings and the full list of series; modules left out go back to their original numbering.
     * A series' `nextNumber` moves its current period's count forward (never back). `scheduled` keeps (or replaces) a
     * change waiting for its applies-from day; a series saved without one drops its waiting change.
     */
    async saveConfig(body: unknown, user: AuthUser): Promise<DocumentSeriesConfigDto> {
        // The start month and the principal's Number code are Admin › Company Details': shown here, not saved here.
        const today = calendarDayOf(new Date(), ENV.BUSINESS_TIMEZONE);
        const { settings: current } = await loadConfig(prisma);
        const input = saveDocumentSeriesSchema({ fyStartMonth: current.fyStartMonth, companyCode: current.companyCode, today }).parse(body);

        const saved = await runInTransaction(async (tx) => {
            const before = await loadConfig(tx);
            const settings = before.settings;
            for (const series of input.series) {
                if (series.scheduled && !before.series[series.module]) {
                    const message = `${SERIES_MODULE_LABELS[series.module]}: save the series first; a change can be scheduled once it is in use.`;
                    throw HttpError.badRequest(message, [{ path: ['series', series.module, 'scheduled'], message }]);
                }
            }

            await tx.documentSeriesSettings.upsert({
                where: { id: SETTINGS_ID },
                create: { id: SETTINGS_ID, fyFormat: input.fyFormat, updatedBy: user.username },
                update: { fyFormat: input.fyFormat, updatedBy: user.username },
            });
            await tx.documentSeries.deleteMany({ where: { module: { notIn: input.series.map((s) => s.module) } } });
            const moves: Record<string, { from: number; to: number }> = {};
            for (const { module, nextNumber: wanted, scheduled, ...format } of input.series) {
                await tx.documentSeries.upsert({
                    where: { module },
                    create: { module, ...format, updatedBy: user.username },
                    update: { ...format, updatedBy: user.username },
                });
                if (scheduled) {
                    const { appliesFrom, ...change } = scheduled;
                    const data = { ...change, appliesFrom: new Date(`${appliesFrom}T00:00:00Z`), updatedBy: user.username };
                    await tx.documentSeriesSchedule.upsert({ where: { module }, create: { module, ...data }, update: data });
                } else {
                    await tx.documentSeriesSchedule.deleteMany({ where: { module } });
                }
                const was = seriesInForce(before, module, today);
                if (module === 'quotation' && was && was.perCompany !== format.perCompany) {
                    await carryOnAcrossCompanyCounters(tx, format, today, settings.fyStartMonth, companyCodes(before.companies));
                }
                if (wanted !== undefined) {
                    const moved = await moveCounterForward(tx, seriesCounterKey(module, format, today, settings), wanted - 1);
                    if (moved) moves[`${module}.nextNumber`] = { from: moved.from + 1, to: wanted };
                }
            }

            const changes = {
                ...diffRecords(
                    { fyFormat: before.settings.fyFormat, ...auditFormats(before.series, today) },
                    {
                        fyFormat: input.fyFormat,
                        ...Object.fromEntries(input.series.map(({ module, nextNumber: _next, scheduled, ...format }) => [module, { ...format, scheduled: scheduled ?? null }])),
                    },
                ),
                ...moves,
            };
            if (Object.keys(changes).length > 0) {
                await auditService.record(tx, { entityType: 'DocumentSeries', entityId: 'document-series', action: 'UPDATE', changedBy: user.username, changes });
            }
            return buildConfigDto(tx);
        });
        // Which modules show their numbers may have changed; cached search results and dashboards carry numbers.
        await cacheService.invalidateAreas('search', 'dashboard');
        return saved;
    },
};
