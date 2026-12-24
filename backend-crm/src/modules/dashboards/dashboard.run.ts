import { createHash } from 'node:crypto';
import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { CACHE_KEYS, cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { businessToday } from '../../validators/notInPast.js';
import { financialYearStartMonth } from '../company-settings/companySettings.service.js';
import type { ConditionRule } from '../conditions/core/conditions.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import type { ReportDefinition, ReportModule } from '../reports/report.definition.js';
import { REPORT_QUERIES } from '../reports/report.queries.js';
import { reportService, type ReportResult } from '../reports/report.service.js';
import { reportsOf } from '../roles/roleRegistry.js';
import { hasAdminArea } from '../shared/accessControl.js';
import { LIST_WIDGET_ROWS, type Widget } from './dashboard.definition.js';
import { assignedToAny, ownerRule, ownersOf, periodFieldOf, periodFieldsOf, periodRule, resolvePeriod, usesFinancialYear, withoutDaysOf, type peopleSchema, type periodSchema, type PeriodRange } from './dashboard.filters.js';

/**
 * How the Dashboard page runs a report for a widget (RPT-01; people and period, CRM-595): as the viewer, narrowed to
 * the people and period of the page or of the widget itself, cached for a short while per user.
 */

/** How long a widget's result is reused (every record write drops it sooner). */
const WIDGET_CACHE_SECONDS = 120;
/** The admin area that manages role dashboards, and may narrow a dashboard to anyone (Admin › Users & roles). */
export const ROLE_DASHBOARD_AREA = 'users';

/** A report as a widget runs it. */
export interface ResolvedSource {
    name: string;
    module: ReportModule;
    definition: ReportDefinition;
}

/** The key one user's cached widget goes by: what it is, their role and what it was asked for (pure). */
export const viewerCacheKey = (name: string, user: AuthUser, asked: unknown): string =>
    CACHE_KEYS.dashboard(`${name}:${user.username.trim().toLowerCase()}:${user.role}:${createHash('sha1').update(JSON.stringify(asked)).digest('hex')}`);

/** The key of one user's cached report widget: their role, the report as it stands now, what the page narrows it to, how many rows it lists, and the day, which conditions such as "today" go by. */
export function widgetCacheKey(
    user: AuthUser,
    module: ReportModule,
    definition: ReportDefinition,
    view: Widget['view'],
    narrow: readonly ConditionRule[] = [],
    rows: number = LIST_WIDGET_ROWS,
    day: string = businessToday(),
): string {
    return viewerCacheKey('widget', user, [module, definition, view, narrow, rows, day]);
}

/** The tables whose records are somebody's. */
const OWNED = ['Lead', 'Opportunity', 'Quotation', 'Organization', 'Contact', 'Referral', 'Activity', 'Ticket', 'Contract', 'DevelopmentProject'];
const SHARED_OWNERS_SECONDS = 600;

/** The Assigned To values that name several people, as stored. */
const sharedOwners = (): Promise<string[]> =>
    cacheService.getOrSet(CACHE_KEYS.sharedOwners, SHARED_OWNERS_SECONDS, async () => {
        const tables = OWNED.map((table) => Prisma.sql`SELECT [assignedTo] FROM ${Prisma.raw(`[dbo].[${table}]`)} WHERE [assignedTo] LIKE '%,%'`);
        return (await prisma.$queryRaw<{ assignedTo: string }[]>(Prisma.join(tables, ' UNION '))).map((row) => row.assignedTo);
    });

/** What Assigned To holds on the records of `owners`, the ones they share with somebody included. */
export const assignedToOf = async (owners: readonly string[]): Promise<string[]> => assignedToAny(owners, await sharedOwners());

/**
 * What Assigned To holds on the records of the page's people; null = everyone's the viewer can see. 403 for a person they
 * may not pick.
 */
export async function pickedOwners(people: PageFilters['people'], user: AuthUser): Promise<string[] | null> {
    const owners = ownersOf(people, user.username, reportsOf(user.username), hasAdminArea(user, ROLE_DASHBOARD_AREA));
    return owners && assignedToOf(owners);
}

/** The page's period as days of the business calendar; null = every date. */
export async function pickedPeriod(period: PageFilters['period']) {
    // Only quarters and the year need the financial year's first month.
    return resolvePeriod(period, businessToday(), usesFinancialYear(period.preset) ? await financialYearStartMonth() : 1);
}

/** How the page's filters reached one widget. */
export interface WidgetFiltersDto {
    /** It shows only the picked people's records; false when it shows everyone's (nobody picked, or its module's records have no owner). */
    people: boolean;
    /** The days it shows and the date field it goes by; null when it shows every date. `replaces`: they take the place of days the report keeps for that date. */
    period: (PeriodRange & { field: string; label: string; replaces: boolean }) | null;
}

/** What a widget is narrowed to (the page's people and period, or its own), and its own period settings (`Widget.followsPeriod`, `Widget.periodField`). */
export interface PageFilters {
    people: z.infer<typeof peopleSchema>;
    period: z.infer<typeof periodSchema>;
    /** The period was picked for this widget (`Widget.period`): it holds for a report that keeps dates of its own too. */
    ownPeriod?: boolean;
    followsPeriod: boolean;
    periodField?: string | null;
}

/** What the page's filters add to one widget's run: the tests (`narrow`), the same with the period before, and what they are. */
export interface WidgetNarrowing {
    /** What is run: the report's definition, without days of its own that a period of the widget's takes the place of. */
    definition: ReportDefinition;
    narrow: ConditionRule[];
    previous: (PeriodRange & { narrow: ConditionRule[] }) | null;
    filters: WidgetFiltersDto;
}

/**
 * The people and period of the page as tests on one widget's report. A test the report's module can't run (no owner
 * field on its form, a date field since removed) is left out and the widget says so, rather than showing nothing.
 */
export async function widgetNarrowing(report: Pick<ResolvedSource, 'module' | 'definition'>, input: PageFilters, user: AuthUser): Promise<WidgetNarrowing> {
    const owners = await pickedOwners(input.people, user);
    const period = input.followsPeriod ? await pickedPeriod(input.period) : null;
    const none: WidgetNarrowing = { definition: report.definition, narrow: [], previous: null, filters: { people: false, period: null } };
    if (!owners && !period) return none;

    const field = period ? periodFieldOf(report.definition, periodFieldsOf(await formConfigService.getAllConfigs(true), report.module), input.periodField, input.ownPeriod) : null;
    const wanted = [owners ? ownerRule(owners) : null, period && field ? periodRule(field.key, period.range) : null];
    const rules = wanted.filter((rule): rule is ConditionRule => rule !== null);
    if (rules.length === 0) return none;
    const problems = await REPORT_QUERIES[report.module].conditionProblems({ conditions: { match: 'all', conditions: rules } }, user);
    const refused = new Set(problems.map((problem) => rules[problem.path[0]]));
    const [people, dates] = wanted.map((rule) => (rule && !refused.has(rule) ? rule : null));
    const narrow = [people, dates].filter((rule): rule is ConditionRule => rule !== null);
    const definition = dates && field && input.ownPeriod ? withoutDaysOf(report.definition, field.key) : report.definition;
    return {
        definition,
        narrow,
        previous: dates && period?.previous && field ? { ...period.previous, narrow: [...(people ? [people] : []), periodRule(field.key, period.previous)] } : null,
        filters: { people: people !== null, period: dates && period && field ? { ...period.range, field: field.key, label: field.label, replaces: definition !== report.definition } : null },
    };
}

/**
 * Runs a report as the user with the page's tests on top, reusing a result for a short while: a table report's first
 * rows (one for a number), or a whole summary. `fresh`: somebody pressed Refresh, so it is read again.
 */
export function runNarrowed(
    user: AuthUser,
    module: ReportModule,
    definition: ReportDefinition,
    view: Widget['view'],
    narrow: readonly ConditionRule[],
    { rows = LIST_WIDGET_ROWS, fresh = false }: { rows?: number; fresh?: boolean } = {},
): Promise<ReportResult> {
    return cacheService.getOrSetGuarded(
        widgetCacheKey(user, module, definition, view, narrow, rows),
        WIDGET_CACHE_SECONDS,
        () => reportService.run({ module, definition, page: 1, limit: view === 'number' ? 1 : rows }, user, narrow),
        { refresh: fresh },
    );
}
