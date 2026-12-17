import { createHash } from 'node:crypto';
import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { CACHE_KEYS, cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { optionalLongText } from '../../validators/common.js';
import { businessToday } from '../../validators/notInPast.js';
import { financialYearStartMonth } from '../company-settings/companySettings.service.js';
import type { ConditionRule } from '../conditions/core/conditions.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { chartSummary } from '../reports/report.chart.js';
import type { ReportChart, ReportDefinition, ReportModule } from '../reports/report.definition.js';
import { REPORT_QUERIES } from '../reports/report.queries.js';
import { reportService, roleIdOf, type ReportResult } from '../reports/report.service.js';
import type { PermissionModule } from '../roles/permissions.js';
import { reportsOf } from '../roles/roleRegistry.js';
import { accessLevel, hasAdminArea } from '../shared/accessControl.js';
import { builtInWidget, builtInWidgetsFor, type BuiltInWidget, type BuiltInWidgetKey, type LibraryContext } from './dashboard.builtins.js';
import {
    isReportSource,
    LIST_WIDGET_ROWS,
    parseWidgets,
    reportSourceSchema,
    STARTER_DASHBOARD_ID,
    STARTER_DASHBOARD_NAME,
    STARTER_WIDGETS,
    WIDGET_VIEWS,
    widgetsSchema,
    type Widget,
    type WidgetSize,
    type WidgetSource,
} from './dashboard.definition.js';
import {
    DEFAULT_PERIOD_PRESETS,
    defaultPeriodOf,
    ownerRule,
    ownersOf,
    peopleSchema,
    periodFieldOf,
    periodFieldsOf,
    periodRule,
    periodSchema,
    resolvePeriod,
    usesFinancialYear,
    type DefaultPeriodPreset,
    type PeriodRange,
} from './dashboard.filters.js';
import { libraryContext, loadMyDay, type MyDayDto } from './dashboard.myDay.js';
import { personalLayout, personalWidgets, withoutLocks } from './dashboard.personal.js';

/**
 * Dashboards (admin plan RPT-01, Jira CRM-322; widget library and My Day, CRM-594): pages of widgets. A widget shows
 * one saved or standard report as a number, a chart or a list, or is a built-in widget of the library that draws
 * itself (dashboard.builtins.ts). Every widget runs with the viewer's own access (the module's View and the role's
 * record rules), so one role dashboard shows each person their own numbers.
 *
 * - A personal dashboard belongs to the user who made it: only they see and change it.
 * - A role dashboard is shown to the roles it names; admins with the Users & roles area make and change it, and lock
 *   the widgets everyone must keep. Each person of its roles can arrange it for themselves (add, remove, move and
 *   resize widgets on a layout of their own, dashboard.personal.ts) and reset to the role's default (CRM-596).
 * - The starter dashboard (standard reports only) is what someone with neither sees. It can't be changed, only copied.
 *
 * The Dashboard page opens on the user's chosen home dashboard, else the first dashboard of their role, else the
 * starter. Widget results are cached for a short while per user; every CRM record write drops them.
 *
 * The page's filters (CRM-595, dashboard.filters.ts) narrow what the report widgets show: to the viewer, their team or
 * one person, and to a period, with a number widget's figure of the period before to compare it with. A dashboard can
 * name the period the page opens it on (`defaultPeriod`, CRM-596).
 */

export const DASHBOARD_SCOPES = ['personal', 'role'] as const;
export type DashboardScope = (typeof DASHBOARD_SCOPES)[number];
/** How long a widget's result is reused (every record write drops it sooner). */
export const WIDGET_CACHE_SECONDS = 120;
/** The admin area that manages role dashboards (Admin › Users & roles). */
const ROLE_DASHBOARD_AREA = 'users';

const nameSchema = z.string().trim().min(1, { message: 'Give the dashboard a name.' }).max(120, { message: 'A dashboard name cannot exceed 120 characters.' });
const roleIdsSchema = z.array(z.number().int().positive()).max(100).transform((ids) => [...new Set(ids)]);
/** The period the page opens the dashboard on; null = all time. */
const defaultPeriodSchema = z.enum(DEFAULT_PERIOD_PRESETS, { error: 'Pick one of the listed periods.' }).nullable();

export const dashboardCreateSchema = z.object({
    name: nameSchema,
    description: optionalLongText(),
    scope: z.enum(DASHBOARD_SCOPES).default('personal'),
    /** Role dashboards: the roles that see it. */
    roleIds: roleIdsSchema.default([]),
    widgets: widgetsSchema.default([]),
    defaultPeriod: defaultPeriodSchema.default(null),
});

export const dashboardUpdateSchema = z.object({
    name: nameSchema.optional(),
    /** Long text, no limit; '' or null clears it. */
    description: z
        .string()
        .trim()
        .nullish()
        .transform((v) => (v === undefined ? undefined : v || null)),
    roleIds: roleIdsSchema.optional(),
    widgets: widgetsSchema.optional(),
    defaultPeriod: defaultPeriodSchema.optional(),
    /** The `updatedAt` the client read: a dashboard changed since then answers 409 STALE_WRITE. */
    updatedAt: z.iso.datetime({ offset: true, error: 'updatedAt must be the dashboard’s last update time.' }),
});

/** One person's own arrangement of a role dashboard. */
export const personalLayoutSchema = z.object({ widgets: widgetsSchema });

export const dashboardHomeSchema = z.object({
    /** A dashboard the user can open, 'starter', or null for the default (their role's dashboard, else the starter). */
    dashboardId: z.string().trim().min(1).max(50).nullable(),
});

export const widgetRunSchema = z.object({
    source: reportSourceSchema,
    view: z.enum(WIDGET_VIEWS),
    /** Whose records, and which period, the page shows; default everyone's, of all time. */
    people: peopleSchema.default({ kind: 'everyone' }),
    period: periodSchema.default({ preset: 'all' }),
    /** The widget's own period settings (`Widget.followsPeriod`, `Widget.periodField`). */
    followsPeriod: z.boolean().default(true),
    periodField: z.string().trim().max(200).nullish(),
});
type WidgetRunInput = z.infer<typeof widgetRunSchema>;
export const dashboardIdParamSchema = z.object({ id: z.string().trim().min(1).max(50) });

/** What a widget shows, as the viewer can open it; null when the report was deleted or isn't open to them. */
export interface WidgetReport {
    name: string;
    module: ReportModule;
    kind: ReportDefinition['kind'];
    /** The type of the report's chart; null when it has nothing to plot (a table report without "Chart by"). */
    chart: ReportChart | null;
}

/** A built-in widget as the library lists it. */
export interface LibraryWidgetDto {
    key: BuiltInWidgetKey;
    name: string;
    description: string;
    category: string;
    /** The module whose identity colour it wears; null = the brand accent. */
    module: PermissionModule | null;
    defaultSize: WidgetSize;
}

export interface WidgetDto extends Widget {
    /** A report widget's report; null for a built-in widget. */
    report: WidgetReport | null;
    /** A built-in widget as the viewer may use it; null for a report widget and for one the viewer may not use. */
    builtin: LibraryWidgetDto | null;
}

export interface DashboardSummaryDto {
    id: string;
    name: string;
    scope: DashboardScope | 'starter';
    /** The user may change and delete it. */
    canEdit: boolean;
    /** The Dashboard page opens on it. */
    isHome: boolean;
}

export interface DashboardDto extends DashboardSummaryDto {
    description: string | null;
    roleIds: number[];
    /** Null for the starter. */
    owner: string | null;
    ownerName: string | null;
    widgets: WidgetDto[];
    /** The period the page opens it on until the viewer picks another; null = all time. */
    defaultPeriod: DefaultPeriodPreset | null;
    /** A role dashboard the viewer can't change: they can arrange it for themselves instead. */
    canPersonalize: boolean;
    /** The widgets are the viewer's own arrangement of it, not the role's default. */
    personalized: boolean;
    /** Null for the starter. */
    updatedAt: string | null;
}

/** How the page's filters reached one widget. */
export interface WidgetFiltersDto {
    /** It shows only the picked people's records; false when it shows everyone's (nobody picked, or its module's records have no owner). */
    people: boolean;
    /** The days it shows and the date field it goes by; null when it shows every date. */
    period: (PeriodRange & { field: string; label: string }) | null;
}

export interface WidgetRunDto {
    view: Widget['view'];
    result: ReportResult;
    filters: WidgetFiltersDto;
    /** A number widget under a period: the same report over the days it is compared with. */
    previous: (PeriodRange & { result: ReportResult }) | null;
}

/** The people the viewer can pick on the Dashboard page. */
export interface DashboardPeopleDto {
    /** The viewer's role shows them other people's records, so "Everyone" and "Me" differ. */
    seesOthers: boolean;
    /** How many people are below the viewer in Reports to, at every level (0 = no "My team"). */
    team: number;
    /** Who they can pick one by one: those people, or every active user for an admin who manages users. */
    users: { username: string; name: string }[];
}

interface DashboardRow {
    id: string;
    name: string;
    description: string | null;
    scope: string;
    owner: string;
    roleIdsJson: string | null;
    widgetsJson: string;
    defaultPeriod: string | null;
    createdAt: Date;
    updatedAt: Date;
}

const sameUser = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function parseRoleIds(json: string | null): number[] {
    if (!json) return [];
    try {
        const value = JSON.parse(json) as unknown;
        return Array.isArray(value) ? value.filter((v): v is number => Number.isInteger(v)) : [];
    } catch {
        return [];
    }
}

const managesRoleDashboards = (user: AuthUser) => hasAdminArea(user, ROLE_DASHBOARD_AREA);

/** Whether the user sees the dashboard (pure). */
export function mayOpenDashboard(row: Pick<DashboardRow, 'scope' | 'owner' | 'roleIdsJson'>, user: AuthUser, roleId: number | null, managesRoles: boolean): boolean {
    if (row.scope === 'personal') return sameUser(row.owner, user.username);
    if (row.scope !== 'role') return false;
    return managesRoles || (roleId !== null && parseRoleIds(row.roleIdsJson).includes(roleId));
}

/** Whether the user may change and delete the dashboard (pure). */
export function mayEditDashboard(row: Pick<DashboardRow, 'scope' | 'owner'>, user: AuthUser, managesRoles: boolean): boolean {
    return row.scope === 'personal' ? sameUser(row.owner, user.username) : row.scope === 'role' && managesRoles;
}

/**
 * The dashboard the Dashboard page opens on (pure): the chosen one while the user can still open it ('starter' counts),
 * else the first of their role's dashboards (rows sorted by name), else the starter.
 */
export function resolveHomeId(chosen: string | null, visible: Pick<DashboardRow, 'id' | 'scope' | 'roleIdsJson'>[], roleId: number | null): string {
    if (chosen === STARTER_DASHBOARD_ID) return STARTER_DASHBOARD_ID;
    if (chosen && visible.some((d) => d.id === chosen)) return chosen;
    const ofRole = roleId === null ? undefined : visible.find((d) => d.scope === 'role' && parseRoleIds(d.roleIdsJson).includes(roleId));
    return ofRole?.id ?? STARTER_DASHBOARD_ID;
}

/** The key of one user's cached widget result: their role, the report as it stands now and what the page narrows it to (pure). */
export function widgetCacheKey(user: AuthUser, module: ReportModule, definition: ReportDefinition, view: Widget['view'], narrow: readonly ConditionRule[] = []): string {
    const hash = createHash('sha1').update(JSON.stringify([module, definition, view, narrow])).digest('hex');
    return CACHE_KEYS.dashboard(`widget:${user.username.trim().toLowerCase()}:${user.role}:${hash}`);
}

const notFound = () => HttpError.notFound('Dashboard not found');
const stale = () =>
    new HttpError('This dashboard was changed since you opened it. Reopen it and try again.', StatusCodes.CONFLICT, { code: 'STALE_WRITE' });

export interface ResolvedSource {
    name: string;
    module: ReportModule;
    definition: ReportDefinition;
}

/** The reports the widgets show, as the user can open them, by `kind:reportId` (built-in widgets show none). */
async function resolveSources(sources: WidgetSource[], user: AuthUser): Promise<Map<string, ResolvedSource>> {
    const savedIds = sources.flatMap((s) => (s.kind === 'saved' ? [s.reportId] : []));
    const saved = await reportService.openable(savedIds, user);
    const standard = reportService.standard(user);
    const map = new Map<string, ResolvedSource>();
    for (const report of saved) if (report.definition) map.set(`saved:${report.id}`, { name: report.name, module: report.module, definition: report.definition });
    for (const report of standard) map.set(`standard:${report.id}`, { name: report.name, module: report.module, definition: report.definition });
    return map;
}

const sourceKey = (source: WidgetSource) => (isReportSource(source) ? `${source.kind}:${source.reportId}` : `builtin:${source.widgetKey}`);

const toLibraryDto = ({ key, name, description, category, module, defaultSize }: BuiltInWidget): LibraryWidgetDto => ({ key, name, description, category, module, defaultSize });

/** The built-in widget a source names, as the user may use it; null for a report source and for one they may not use (pure). */
export function builtInOf(source: WidgetSource, user: Pick<AuthUser, 'role'>, context: LibraryContext): LibraryWidgetDto | null {
    if (isReportSource(source)) return null;
    const widget = builtInWidget(source.widgetKey);
    return widget?.available(user, context) ? toLibraryDto(widget) : null;
}

/**
 * Every widget must show a report the saver can open, or a built-in widget they may use (a role dashboard's other
 * viewers may not, and see it as such).
 */
async function assertSources(widgets: Widget[], user: AuthUser): Promise<void> {
    if (widgets.length === 0) return;
    const [resolved, context] = await Promise.all([
        resolveSources(
            widgets.map((w) => w.source),
            user,
        ),
        libraryContext(),
    ]);
    const missing = widgets.filter((w) => (isReportSource(w.source) ? !resolved.has(sourceKey(w.source)) : !builtInOf(w.source, user, context)));
    if (missing.length) {
        throw HttpError.badRequest(`${missing.length === 1 ? 'A widget shows something' : `${missing.length} widgets show things`} you can’t open. Remove ${missing.length === 1 ? 'it' : 'them'} and try again.`, [
            { path: ['widgets'], message: 'Some widgets are no longer open to you.' },
        ]);
    }
}

/** Modules whose records have an owner the viewer's role can limit them by (products have none). */
const OWNED_MODULES = (Object.keys(REPORT_QUERIES) as ReportModule[]).filter((module) => module !== 'products');

/** Whether the viewer's role shows them records of other people in any module. */
const seesOthers = (user: AuthUser) =>
    OWNED_MODULES.some((module) => {
        const level = accessLevel(user, REPORT_QUERIES[module].permissionModule, 'list');
        return level === 'all' || level === 'group';
    });

/** What the page's filters add to one widget's run: the tests (`narrow`), the same with the period before, and what they are. */
interface WidgetNarrowing {
    narrow: ConditionRule[];
    previous: (PeriodRange & { narrow: ConditionRule[] }) | null;
    filters: WidgetFiltersDto;
}

/**
 * The people and period of the page as tests on one widget's report. A test the report's module can't run (no owner
 * field on its form, a date field since removed) is left out and the widget says so, rather than showing nothing.
 */
async function widgetNarrowing(report: ResolvedSource, input: Pick<WidgetRunInput, 'people' | 'period' | 'followsPeriod' | 'periodField'>, user: AuthUser): Promise<WidgetNarrowing> {
    const owners = ownersOf(input.people, user.username, reportsOf(user.username), managesRoleDashboards(user));
    // Only quarters and the year need the financial year's first month.
    const fyStartMonth = input.followsPeriod && usesFinancialYear(input.period.preset) ? await financialYearStartMonth() : 1;
    const period = input.followsPeriod ? resolvePeriod(input.period, businessToday(), fyStartMonth) : null;
    const none: WidgetNarrowing = { narrow: [], previous: null, filters: { people: false, period: null } };
    if (!owners && !period) return none;

    const field = period ? periodFieldOf(report.definition, periodFieldsOf(await formConfigService.getAllConfigs(true), report.module), input.periodField) : null;
    const wanted = [owners ? ownerRule(owners) : null, period && field ? periodRule(field.key, period.range) : null];
    const rules = wanted.filter((rule): rule is ConditionRule => rule !== null);
    if (rules.length === 0) return none;
    const problems = await REPORT_QUERIES[report.module].conditionProblems({ conditions: { match: 'all', conditions: rules } }, user);
    const refused = new Set(problems.map((problem) => rules[problem.path[0]]));
    const [people, dates] = wanted.map((rule) => (rule && !refused.has(rule) ? rule : null));
    const narrow = [people, dates].filter((rule): rule is ConditionRule => rule !== null);
    return {
        narrow,
        previous: dates && period && field ? { ...period.previous, narrow: [...(people ? [people] : []), periodRule(field.key, period.previous)] } : null,
        filters: { people: people !== null, period: dates && period && field ? { ...period.range, field: field.key, label: field.label } : null },
    };
}

async function assertRoles(ids: number[]): Promise<void> {
    if (ids.length === 0) return;
    const found = await prisma.role.count({ where: { id: { in: ids } } });
    if (found !== ids.length) throw HttpError.badRequest('Some of the roles no longer exist.', [{ path: ['roleIds'], message: 'Pick the roles again.' }]);
}

async function chosenHome(user: AuthUser): Promise<string | null> {
    const pref = await prisma.userPreference.findUnique({ where: { userId: user.id }, select: { homeDashboardId: true } });
    return pref?.homeDashboardId ?? null;
}

/** The dashboards the user sees, by name, with their role id and home. */
async function visibleRows(user: AuthUser): Promise<{ rows: DashboardRow[]; homeId: string }> {
    const [all, roleId, chosen] = await Promise.all([prisma.dashboard.findMany({ orderBy: { name: 'asc' } }), roleIdOf(user), chosenHome(user)]);
    const managesRoles = managesRoleDashboards(user);
    const rows = all.filter((row) => mayOpenDashboard(row, user, roleId, managesRoles));
    return { rows, homeId: resolveHomeId(chosen, rows, roleId) };
}

function summaryOf(row: DashboardRow, user: AuthUser, homeId: string): DashboardSummaryDto {
    return { id: row.id, name: row.name, scope: row.scope as DashboardScope, canEdit: mayEditDashboard(row, user, managesRoleDashboards(user)), isHome: row.id === homeId };
}

function starterSummary(homeId: string): DashboardSummaryDto {
    return { id: STARTER_DASHBOARD_ID, name: STARTER_DASHBOARD_NAME, scope: 'starter', canEdit: false, isHome: homeId === STARTER_DASHBOARD_ID };
}

async function withWidgets(summary: DashboardSummaryDto, rest: Omit<DashboardDto, keyof DashboardSummaryDto | 'widgets'>, widgets: Widget[], user: AuthUser): Promise<DashboardDto> {
    const [resolved, context] = await Promise.all([
        resolveSources(
            widgets.map((w) => w.source),
            user,
        ),
        libraryContext(),
    ]);
    return {
        ...summary,
        ...rest,
        widgets: widgets.map((widget) => {
            const report = resolved.get(sourceKey(widget.source));
            return {
                ...widget,
                builtin: builtInOf(widget.source, user, context),
                report: report
                    ? {
                          name: report.name,
                          module: report.module,
                          kind: report.definition.kind,
                          chart: chartSummary(report.definition)?.chart ?? null,
                      }
                    : null,
            };
        }),
    };
}

const layoutKey = (dashboardId: string, user: AuthUser) => ({ dashboardId_owner: { dashboardId, owner: user.username } });

async function toDto(row: DashboardRow, user: AuthUser, homeId: string): Promise<DashboardDto> {
    const summary = summaryOf(row, user, homeId);
    const canPersonalize = row.scope === 'role' && !summary.canEdit;
    const [owner, layout] = await Promise.all([
        prisma.user.findFirst({ where: { username: row.owner }, select: { fullName: true } }),
        canPersonalize ? prisma.dashboardPersonalLayout.findUnique({ where: layoutKey(row.id, user), select: { widgetsJson: true } }) : null,
    ]);
    const base = parseWidgets(row.widgetsJson);
    return withWidgets(
        summary,
        {
            description: row.description,
            roleIds: parseRoleIds(row.roleIdsJson),
            owner: row.owner,
            ownerName: owner?.fullName.trim() || row.owner,
            defaultPeriod: defaultPeriodOf(row.defaultPeriod),
            canPersonalize,
            personalized: layout !== null,
            updatedAt: row.updatedAt.toISOString(),
        },
        layout ? personalWidgets(base, parseWidgets(layout.widgetsJson)) : base,
        user,
    );
}

function starterDto(user: AuthUser, homeId: string): Promise<DashboardDto> {
    const open = new Set(reportService.standard(user).map((r) => r.id));
    const viewable = STARTER_WIDGETS.filter((w) => isReportSource(w.source) && open.has(w.source.reportId));
    return withWidgets(
        starterSummary(homeId),
        {
            description: 'The standard reports, until you or your admin make a dashboard.',
            roleIds: [],
            owner: null,
            ownerName: null,
            defaultPeriod: null,
            canPersonalize: false,
            personalized: false,
            updatedAt: null,
        },
        viewable,
        user,
    );
}

/** The user's dashboard they may change (404 for one they can't see, 403 for one they see but can't change). */
async function editableRow(id: string, user: AuthUser): Promise<DashboardRow> {
    const row = await prisma.dashboard.findUnique({ where: { id } });
    const managesRoles = managesRoleDashboards(user);
    if (!row || !mayOpenDashboard(row, user, await roleIdOf(user), managesRoles)) throw notFound();
    if (!mayEditDashboard(row, user, managesRoles)) throw HttpError.forbidden('Only an admin who manages users and roles can change a role dashboard.');
    return row;
}

/** A role dashboard the user arranges for themselves: one they see and can't change (404 for one they can't see). */
async function personalizableRow(id: string, user: AuthUser): Promise<DashboardRow> {
    const row = await prisma.dashboard.findUnique({ where: { id } });
    const managesRoles = managesRoleDashboards(user);
    if (!row || !mayOpenDashboard(row, user, await roleIdOf(user), managesRoles)) throw notFound();
    if (mayEditDashboard(row, user, managesRoles)) throw HttpError.badRequest('This dashboard is yours to change: save your changes to the dashboard itself.');
    return row;
}

export const dashboardService = {
    /** The dashboards the user sees (theirs, their role's, and the starter last) and the one the page opens on. */
    async list(user: AuthUser): Promise<{ dashboards: DashboardSummaryDto[]; homeId: string }> {
        const { rows, homeId } = await visibleRows(user);
        return { dashboards: [...rows.map((row) => summaryOf(row, user, homeId)), starterSummary(homeId)], homeId };
    },

    /** The dashboard the page opens on. */
    async home(user: AuthUser): Promise<DashboardDto> {
        const { rows, homeId } = await visibleRows(user);
        const row = rows.find((r) => r.id === homeId);
        return row ? toDto(row, user, homeId) : starterDto(user, homeId);
    },

    async get(id: string, user: AuthUser): Promise<DashboardDto> {
        const { rows, homeId } = await visibleRows(user);
        if (id === STARTER_DASHBOARD_ID) return starterDto(user, homeId);
        const row = rows.find((r) => r.id === id);
        if (!row) throw notFound();
        return toDto(row, user, homeId);
    },

    async create(body: unknown, user: AuthUser): Promise<DashboardDto> {
        const input = dashboardCreateSchema.parse(body);
        if (input.scope === 'role' && !managesRoleDashboards(user)) throw HttpError.forbidden('Only an admin who manages users and roles can make a role dashboard.');
        await Promise.all([assertSources(input.widgets, user), input.scope === 'role' ? assertRoles(input.roleIds) : undefined]);
        const row = await prisma.dashboard.create({
            data: {
                name: input.name,
                description: input.description ?? null,
                scope: input.scope,
                owner: user.username,
                roleIdsJson: input.scope === 'role' && input.roleIds.length ? JSON.stringify(input.roleIds) : null,
                widgetsJson: JSON.stringify(input.scope === 'role' ? input.widgets : withoutLocks(input.widgets)),
                defaultPeriod: input.defaultPeriod,
            },
        });
        return this.get(row.id, user);
    },

    async update(id: string, body: unknown, user: AuthUser): Promise<DashboardDto> {
        const input = dashboardUpdateSchema.parse(body);
        const before = await editableRow(id, user);
        if (before.updatedAt.toISOString() !== new Date(input.updatedAt).toISOString()) throw stale();
        await Promise.all([
            input.widgets ? assertSources(newWidgets(input.widgets, parseWidgets(before.widgetsJson)), user) : undefined,
            input.roleIds && before.scope === 'role' ? assertRoles(input.roleIds) : undefined,
        ]);
        const result = await prisma.dashboard.updateMany({
            where: { id, updatedAt: before.updatedAt },
            data: {
                ...(input.name !== undefined ? { name: input.name } : {}),
                ...(input.description !== undefined ? { description: input.description } : {}),
                ...(input.roleIds && before.scope === 'role' ? { roleIdsJson: input.roleIds.length ? JSON.stringify(input.roleIds) : null } : {}),
                ...(input.widgets ? { widgetsJson: JSON.stringify(before.scope === 'role' ? input.widgets : withoutLocks(input.widgets)) } : {}),
                ...(input.defaultPeriod !== undefined ? { defaultPeriod: input.defaultPeriod } : {}),
                updatedAt: new Date(),
            },
        });
        if (result.count === 0) throw stale();
        return this.get(id, user);
    },

    /**
     * Saves the user's own arrangement of a role dashboard they can't change (CRM-596). The default's locked widgets
     * stay the admin's: only the place and width the user gave them are kept. Widgets the user adds must be open to them.
     */
    async savePersonal(id: string, body: unknown, user: AuthUser): Promise<DashboardDto> {
        const input = personalLayoutSchema.parse(body);
        const row = await personalizableRow(id, user);
        const base = parseWidgets(row.widgetsJson);
        const before = await prisma.dashboardPersonalLayout.findUnique({ where: layoutKey(id, user), select: { widgetsJson: true } });
        const widgets = personalLayout(base, input.widgets);
        await assertSources(newWidgets(widgets, [...base, ...(before ? parseWidgets(before.widgetsJson) : [])]), user);
        const widgetsJson = JSON.stringify(widgets);
        await prisma.dashboardPersonalLayout.upsert({
            where: layoutKey(id, user),
            create: { dashboardId: id, owner: user.username, widgetsJson },
            update: { widgetsJson, updatedAt: new Date() },
        });
        return this.get(id, user);
    },

    /** "Reset to my role's default": drops the user's own arrangement of a role dashboard, if they have one. */
    async resetPersonal(id: string, user: AuthUser): Promise<DashboardDto> {
        await personalizableRow(id, user);
        await prisma.dashboardPersonalLayout.deleteMany({ where: { dashboardId: id, owner: user.username } });
        return this.get(id, user);
    },

    /** Deletes it, with everyone's own arrangement of it; anyone who opened on it goes back to their default. */
    async remove(id: string, user: AuthUser): Promise<{ id: string }> {
        await editableRow(id, user);
        await prisma.$transaction([
            prisma.userPreference.updateMany({ where: { homeDashboardId: id }, data: { homeDashboardId: null } }),
            prisma.dashboard.delete({ where: { id } }),
        ]);
        return { id };
    },

    /** Chooses the dashboard the page opens on (null = the default). */
    async setHome(body: unknown, user: AuthUser): Promise<{ homeId: string }> {
        const { dashboardId } = dashboardHomeSchema.parse(body);
        if (dashboardId && dashboardId !== STARTER_DASHBOARD_ID) {
            const { rows } = await visibleRows(user);
            if (!rows.some((r) => r.id === dashboardId)) throw notFound();
        }
        await prisma.userPreference.upsert({
            where: { userId: user.id },
            create: { userId: user.id, homeDashboardId: dashboardId },
            update: { homeDashboardId: dashboardId },
        });
        return { homeId: (await visibleRows(user)).homeId };
    },

    /**
     * A dashboard's widgets with the reports they show as `owner` opens them (scheduled reports, RPT-04: the dashboard,
     * as its owner arranged it, and its reports are the schedule owner's; each recipient's data is their own). `report` is null for a widget whose
     * report was deleted or isn't open to the owner. Built-in widgets are left out: they show the viewer's own day, which
     * a file sent to others can't. 404 when the dashboard isn't open to the owner.
     */
    async scheduleWidgets(id: string, owner: AuthUser): Promise<{ name: string; widgets: { title: string; view: Widget['view']; report: ResolvedSource | null }[] }> {
        const dto = await this.get(id, owner);
        const widgets = dto.widgets.filter((w) => isReportSource(w.source));
        const resolved = await resolveSources(
            widgets.map((w) => w.source),
            owner,
        );
        return {
            name: dto.name,
            widgets: widgets.map((w) => {
                const report = resolved.get(sourceKey(w.source)) ?? null;
                return { title: w.title || report?.name || 'Report', view: w.view, report };
            }),
        };
    },

    /** The built-in widgets the user may add to a dashboard, in the library's order. */
    async library(user: AuthUser): Promise<{ widgets: LibraryWidgetDto[] }> {
        return { widgets: builtInWidgetsFor(user, await libraryContext()).map(toLibraryDto) };
    },

    /** What waits for the user today: the My Day strip and the "My work" widgets read it. */
    myDay(user: AuthUser): Promise<MyDayDto> {
        return loadMyDay(user);
    },

    /** Who the user can narrow the Dashboard page to: their team (Reports to, every level), or anyone for an admin who manages users. */
    async people(user: AuthUser): Promise<DashboardPeopleDto> {
        const reports = reportsOf(user.username);
        const users =
            managesRoleDashboards(user) || reports.length
                ? await prisma.user.findMany({
                      where: { isActive: true, username: managesRoleDashboards(user) ? { not: user.username } : { in: reports } },
                      select: { username: true, fullName: true },
                      orderBy: [{ fullName: 'asc' }, { username: 'asc' }],
                  })
                : [];
        return { seesOthers: seesOthers(user), team: reports.length, users: users.map((u) => ({ username: u.username, name: u.fullName.trim() || u.username })) };
    },

    /**
     * Runs one widget's report as the user: a table report's first rows (one for a number), or a whole summary; a
     * chart widget of a table report runs what its chart plots (its "Chart by", RPT-07). The page's people and period
     * narrow it (CRM-595); a number widget under a period also answers the period before. 403 for a person the user
     * may not pick; 404 when the report was deleted or isn't open to the user.
     */
    async runWidget(body: unknown, user: AuthUser): Promise<WidgetRunDto> {
        const { source, view, ...page } = widgetRunSchema.parse(body);
        const report = (await resolveSources([source], user)).get(sourceKey(source));
        if (!report) throw HttpError.notFound('This report was deleted or is not shared with you.');
        const { module } = report;
        const definition = (view === 'chart' ? chartSummary(report.definition) : null) ?? report.definition;
        const { narrow, previous, filters } = await widgetNarrowing(report, page, user);
        const run = (rules: readonly ConditionRule[]) =>
            cacheService.getOrSetGuarded(widgetCacheKey(user, module, definition, view, rules), WIDGET_CACHE_SECONDS, () =>
                reportService.run({ module, definition, page: 1, limit: view === 'number' ? 1 : LIST_WIDGET_ROWS }, user, rules),
            );
        const [result, before] = await Promise.all([run(narrow), view === 'number' && previous ? run(previous.narrow) : null]);
        return { view, result, filters, previous: previous && before ? { from: previous.from, to: previous.to, result: before } : null };
    },
};

/** The widgets a change adds or points at another report (pure): only those are checked against the saver's access. */
export function newWidgets(next: Widget[], before: Widget[]): Widget[] {
    const known = new Set(before.map((w) => `${w.id}|${sourceKey(w.source)}`));
    return next.filter((w) => !known.has(`${w.id}|${sourceKey(w.source)}`));
}
