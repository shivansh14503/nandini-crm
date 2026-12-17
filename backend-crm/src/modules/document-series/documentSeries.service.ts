import { prisma, type TransactionClient } from '../../config/prisma.js';
import { ENV } from '../../config/env.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import { chunkCounters, importMemo, type ChunkCounter } from '../../services/importScope.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { runInTransaction } from '../shared/transactions.js';
import {
    counterKey,
    DEFAULT_SETTINGS,
    financialYearOf,
    formatDocumentNumber,
    LEGACY_SETTINGS,
    legacyRule,
    nextNumber,
    MAX_CODE_LENGTH,
    parentBasedSubOpportunityCode,
    SERIES_MODULE_LABELS,
    SERIES_MODULES,
    shownModulesOf,
    SUGGESTED_PREFIX,
    type FinancialYear,
    type FyFormat,
    type SeriesModule,
    type SeriesRule,
    type SeriesSettings,
    type Separator,
} from './documentSeries.format.js';
import { financialYearStartMonth } from '../company-settings/companySettings.service.js';
import { saveDocumentSeriesSchema } from './documentSeries.validator.js';

const SETTINGS_ID = 1;
/** Numbers already taken (imported or created under an older format) are skipped; this bounds the search. */
const MAX_COLLISION_SKIPS = 1000;
/** Inside an import chunk, existing codes of this many upcoming numbers are looked up in one query. */
const TAKEN_PREFETCH = 50;

type Db = TransactionClient | typeof prisma;

/** An admin-added series. */
export interface DocumentSeriesDto extends SeriesRule {
    module: SeriesModule;
    label: string;
    /** Last number issued in the current financial year (0 = none yet). */
    lastNumber: number;
    /** What the next record will get, e.g. `NIPL/L/26-27/1004`. */
    nextCode: string;
    updatedBy: string | null;
    updatedAt: string | null;
}

/** A module without a series: it keeps its original numbering. */
export interface DefaultNumberingDto {
    module: SeriesModule;
    label: string;
    /** Next number under the original numbering, e.g. `LD-0013`. */
    nextCode: string;
    /** Prefix offered when the admin adds a series for it. */
    suggestedPrefix: string;
    /** Last number issued in the current financial year if a series is added now (0 = none yet). */
    seriesLastNumber: number;
}

export interface DocumentSeriesConfigDto {
    settings: SeriesSettings & { updatedBy: string | null; updatedAt: string | null };
    currentFinancialYear: FinancialYear;
    timeZone: string;
    series: DocumentSeriesDto[];
    defaultNumbering: DefaultNumberingDto[];
}

type Rules = Partial<Record<SeriesModule, SeriesRule>>;

interface LoadedConfig {
    settings: SeriesSettings;
    /** Admin-added series only. */
    rules: Rules;
    meta: {
        settings: { updatedBy: string | null; updatedAt: Date | null };
        series: Partial<Record<SeriesModule, { updatedBy: string | null; updatedAt: Date }>>;
    };
}

/** The stored settings with the financial year start month of Admin › Company Details (ORG-01). */
function toSettings(row: { companyPrefix: string; separator: string; fyFormat: string } | null, fyStartMonth: number): SeriesSettings {
    if (!row) return { ...DEFAULT_SETTINGS, fyStartMonth };
    return { companyPrefix: row.companyPrefix, separator: row.separator as Separator, fyStartMonth, fyFormat: row.fyFormat as FyFormat };
}

/** Admin-added series always carry the financial year and restart every year. */
function seriesRule(row: Pick<SeriesRule, 'modulePrefix' | 'includeCompanyPrefix' | 'suffix' | 'padLength' | 'startingNumber'>): SeriesRule {
    return {
        modulePrefix: row.modulePrefix,
        includeCompanyPrefix: row.includeCompanyPrefix,
        includeFinancialYear: true,
        suffix: row.suffix,
        padLength: row.padLength,
        startingNumber: row.startingNumber,
        resetEachFinancialYear: true,
    };
}

const isSeriesModule = (value: string): value is SeriesModule => (SERIES_MODULES as readonly string[]).includes(value);

async function loadConfig(db: Db): Promise<LoadedConfig> {
    const [settingsRow, seriesRows, fyStartMonth] = await Promise.all([
        db.documentSeriesSettings.findUnique({ where: { id: SETTINGS_ID } }),
        db.documentSeries.findMany(),
        financialYearStartMonth(db),
    ]);
    const rules: Rules = {};
    const seriesMeta: LoadedConfig['meta']['series'] = {};
    for (const row of seriesRows) {
        if (!isSeriesModule(row.module)) continue;
        rules[row.module] = seriesRule(row);
        seriesMeta[row.module] = { updatedBy: row.updatedBy, updatedAt: row.updatedAt };
    }
    return {
        settings: toSettings(settingsRow, fyStartMonth),
        rules,
        meta: { settings: { updatedBy: settingsRow?.updatedBy ?? null, updatedAt: settingsRow?.updatedAt ?? null }, series: seriesMeta },
    };
}

/** Settings + rule a module's numbers are built with: its series, or the original numbering when it has none. */
function effectiveFormat(config: Pick<LoadedConfig, 'settings' | 'rules'>, module: SeriesModule): { settings: SeriesSettings; rule: SeriesRule } {
    const rule = config.rules[module];
    return rule ? { settings: config.settings, rule } : { settings: LEGACY_SETTINGS, rule: legacyRule(module) };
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
 * The next document number of `module`: from its series (e.g. `NIPL/L/26-27/1004`, restarting every financial
 * year on its own counter) or, for a module without one, its original numbering (`LD-0013`).
 * Call it first inside the transaction that inserts the record.
 */
export async function generateDocumentCode(tx: TransactionClient, module: SeriesModule, now = new Date()): Promise<string> {
    // An import reads the configuration once, not once per row (CRM-170).
    const config = await importMemo('documentSeries:config', () => loadConfig(tx));
    const { settings, rule } = effectiveFormat(config, module);
    const fy = financialYearOf(now, config.settings, ENV.BUSINESS_TIMEZONE);
    const key = counterKey(module, rule, fy);

    const counters = chunkCounters(tx, storeChunkCounters);
    if (counters) return takeFromChunk(tx, counters, module, key, (value) => formatDocumentNumber(settings, rule, fy, value), rule.startingNumber);

    if (module === 'subOpportunity' && !config.rules.subOpportunity) {
        throw new Error('Sub-opportunities without a series are numbered after their parent: use generateSubOpportunityCode');
    }

    for (let attempt = 0; attempt <= MAX_COLLISION_SKIPS; attempt++) {
        const value = await takeNextNumber(tx, key, rule.startingNumber);
        const code = formatDocumentNumber(settings, rule, fy, value);
        if (code.length > MAX_CODE_LENGTH) {
            throw new Error(`Generated ${module} number "${code}" exceeds ${MAX_CODE_LENGTH} characters`);
        }
        // A number can already exist (imported, or issued under an older format); skip it instead of failing.
        if (!(await codeTaken(tx, module, code))) return code;
    }
    throw HttpError.conflict(
        `Could not find a free ${SERIES_MODULE_LABELS[module].toLowerCase()} number. Ask an administrator to raise the starting number in Document Series.`,
    );
}

/**
 * The number of a new sub-opportunity (`sequence`: its place among its parent's): the next number of the
 * Sub-opportunities series when an admin added one (`NIPL/SO/26-27/0001`, CRM-592), else the parent's number + `-S<n>`
 * (`OPP-0042-S1`). Call it inside the transaction that inserts the sub-opportunity.
 */
export async function generateSubOpportunityCode(tx: TransactionClient, parentCode: string, sequence: number, now = new Date()): Promise<string> {
    const config = await importMemo('documentSeries:config', () => loadConfig(tx));
    return config.rules.subOpportunity ? generateDocumentCode(tx, 'subOpportunity', now) : parentBasedSubOpportunityCode(parentCode, sequence);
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
        `Could not find a free ${SERIES_MODULE_LABELS[module].toLowerCase()} number. Ask an administrator to raise the starting number in Document Series.`,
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

async function buildConfigDto(db: Db, now = new Date()): Promise<DocumentSeriesConfigDto> {
    const config = await loadConfig(db);
    const { settings, rules, meta } = config;
    const fy = financialYearOf(now, settings, ENV.BUSINESS_TIMEZONE);
    const seriesKey = (module: SeriesModule) => counterKey(module, { resetEachFinancialYear: true }, fy);
    const legacyKey = (module: SeriesModule) => counterKey(module, { resetEachFinancialYear: false }, fy);
    const counters = await db.sequenceCounter.findMany({ where: { prefix: { in: SERIES_MODULES.flatMap((m) => [seriesKey(m), legacyKey(m)]) } } });
    const last = new Map(counters.map((counter) => [counter.prefix, counter.currentValue]));

    /** What the module's next record gets now: from its series, or its original numbering. */
    const nextCodeOf = (module: SeriesModule): string => {
        const rule = rules[module];
        if (rule) return formatDocumentNumber(settings, rule, fy, nextNumber(last.get(seriesKey(module)) ?? 0, rule.startingNumber));
        const legacy = legacyRule(module);
        return formatDocumentNumber(LEGACY_SETTINGS, legacy, fy, nextNumber(last.get(legacyKey(module)) ?? 0, legacy.startingNumber));
    };

    const series: DocumentSeriesDto[] = [];
    const defaultNumbering: DefaultNumberingDto[] = [];
    for (const module of SERIES_MODULES) {
        const rule = rules[module];
        const seriesLast = last.get(seriesKey(module)) ?? 0;
        if (rule) {
            series.push({
                module,
                label: SERIES_MODULE_LABELS[module],
                ...rule,
                lastNumber: seriesLast,
                nextCode: nextCodeOf(module),
                updatedBy: meta.series[module]?.updatedBy ?? null,
                updatedAt: meta.series[module]?.updatedAt.toISOString() ?? null,
            });
        } else {
            defaultNumbering.push({
                module,
                label: SERIES_MODULE_LABELS[module],
                // Without a series a sub-opportunity takes its opportunity's number + -S1, -S2…
                nextCode: module === 'subOpportunity' ? parentBasedSubOpportunityCode(nextCodeOf('opportunity'), 1) : nextCodeOf(module),
                suggestedPrefix: SUGGESTED_PREFIX[module],
                seriesLastNumber: seriesLast,
            });
        }
    }

    return {
        settings: { ...settings, updatedBy: meta.settings.updatedBy, updatedAt: meta.settings.updatedAt?.toISOString() ?? null },
        currentFinancialYear: fy,
        timeZone: ENV.BUSINESS_TIMEZONE,
        series,
        defaultNumbering,
    };
}

/** The financial year `date` falls in, written as Document Series writes it (`26-27`): the file names' `{fy}`. */
export async function financialYearLabel(date: Date, db: Db = prisma): Promise<string> {
    const [row, fyStartMonth] = await Promise.all([db.documentSeriesSettings.findUnique({ where: { id: SETTINGS_ID } }), financialYearStartMonth(db)]);
    return financialYearOf(date, toSettings(row, fyStartMonth), ENV.BUSINESS_TIMEZONE).label;
}

/**
 * Modules whose record numbers the app may show: those an admin has added a series for (and sub-opportunities
 * while they are numbered after their opportunity, `shownModulesOf`). Modules without one still get numbers
 * (original numbering), but those stay in the backend and are never displayed.
 */
export async function shownNumberModules(db: Db = prisma): Promise<Set<SeriesModule>> {
    // Read once per import (duplicate messages of many rows), every time elsewhere.
    return importMemo('documentSeries:shown', async () => {
        const rows = await db.documentSeries.findMany({ select: { module: true } });
        return shownModulesOf(rows.map((row) => row.module));
    });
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

    /** Saves the common settings and the full list of series; modules left out go back to their original numbering. */
    async saveConfig(body: unknown, user: AuthUser): Promise<DocumentSeriesConfigDto> {
        const input = saveDocumentSeriesSchema.parse(body);

        const saved = await runInTransaction(async (tx) => {
            const before = await loadConfig(tx);
            const stored = { companyPrefix: input.companyPrefix, separator: input.separator, fyFormat: input.fyFormat };
            // The start month is Admin › Company Details' (ORG-01): shown here, not saved here.
            const settings: SeriesSettings = { ...stored, fyStartMonth: before.settings.fyStartMonth };
            const rules: Rules = Object.fromEntries(input.series.map(({ module, ...rule }) => [module, seriesRule(rule)]));

            await tx.documentSeriesSettings.upsert({
                where: { id: SETTINGS_ID },
                create: { id: SETTINGS_ID, ...stored, updatedBy: user.username },
                update: { ...stored, updatedBy: user.username },
            });
            await tx.documentSeries.deleteMany({ where: { module: { notIn: input.series.map((s) => s.module) } } });
            for (const { module, ...rest } of input.series) {
                const rule = seriesRule(rest);
                await tx.documentSeries.upsert({
                    where: { module },
                    create: { module, ...rule, updatedBy: user.username },
                    update: { ...rule, updatedBy: user.username },
                });
            }

            const changes = diffRecords({ ...before.settings, ...before.rules }, { ...settings, ...rules });
            if (Object.keys(changes).length > 0) {
                await auditService.record(tx, { entityType: 'DocumentSeries', entityId: 'document-series', action: 'UPDATE', changedBy: user.username, changes });
            }
            return buildConfigDto(tx);
        });
        // Which modules show their numbers may have changed; cached search results carry numbers.
        await cacheService.invalidateAreas('search');
        return saved;
    },
};
