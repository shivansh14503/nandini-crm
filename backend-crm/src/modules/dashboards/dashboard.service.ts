import type { Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { isUniqueViolation } from '../../utils/prismaErrors.js';
import { optionalLongText } from '../../validators/common.js';
import { loadApprovals } from '../approvals/approval.setting.js';
import type { ConditionRule } from '../conditions/core/conditions.js';
import { chartSummary } from '../reports/report.chart.js';
import { moduleTitle, type ReportChart, type ReportDefinition, type ReportModule } from '../reports/report.definition.js';
import { REPORT_QUERIES } from '../reports/report.queries.js';
import { REPORT_FILE_FORMATS, reportService, roleIdOf, type ReportResult } from '../reports/report.service.js';
import type { PermissionModule } from '../roles/permissions.js';
import { reportsOf } from '../roles/roleRegistry.js';
import { accessLevel, canDo, hasAdminArea } from '../shared/accessControl.js';
import { loadAttention } from './dashboard.attention.js';
import { builtInWidget, builtInWidgetsFor, type BuiltInWidget, type BuiltInWidgetKey, type LibraryContext } from './dashboard.builtins.js';
import {
    isReportSource,
    LIST_WIDGET_ROWS,
    MAX_LIST_ROWS,
    ownSourceSchema,
    parseWidgets,
    reportSourceSchema,
    runsDefinition,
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
    peopleSchema,
    periodSchema,
    type DefaultPeriodPreset,
    type PeriodRange,
} from './dashboard.filters.js';
import { isBuiltInBoard, TAB_SCOPE, TAB_WIDGETS } from './dashboard.tabs.js';
import { personalLayout, personalWidgets, withoutLocks } from './dashboard.personal.js';
import { loadGoalTargets, saveGoalTargets, setsGoals, type GoalTargetsDto } from './dashboard.goals.js';
import { loadRecentlyOpened, type RecentlyOpenedDto } from './dashboard.recent.js';
import { sealed, unsealed } from './dashboard.sealed.js';
import { pickedOwners, ROLE_DASHBOARD_AREA, runNarrowed, widgetNarrowing, type PageFilters, type ResolvedSource, type WidgetFiltersDto } from './dashboard.run.js';
import { loadRecords } from './screens/screen.records.js';
import { FIRST_SCREEN, isScreenKey, loadScreen, screensFor } from './screens/screen.registry.js';
import type { AttentionDto, RecordsDto, ScreenBase, ScreenDto, ScreenKey } from './screens/screen.types.js';
import { unchangedSince } from '../shared/unchangedSince.js';

/**
 * The Dashboard page: five built-in tabs (Today, Sales, Support, Team, Renewals: `screens/`), each answering one question,
 * and the dashboards people save (admin plan RPT-01, Jira CRM-322). All of them are boards of widgets, which people know as
 * dashlets. A widget shows one saved or standard report, or records by a definition of its own, as a number, a chart or a
 * list; or it is a built-in widget of the library that draws itself (dashboard.builtins.ts). Every widget runs with the
 * viewer's own access (the module's View and the role's record rules), so one role dashboard shows each person their own
 * numbers.
 *
 * - A built-in tab is everyone's, and each person can arrange it for themselves: change its dashlets, take some away, add
 *   their own (dashboard.tabs.ts). Resetting brings back the one everybody starts with.
 * - A personal dashboard belongs to the user who made it: only they see and change it.
 * - A role dashboard is shown to the roles it names; admins with the Users & roles area make and change it, and lock
 *   the widgets everyone must keep. Each person of its roles can arrange it for themselves (add, remove, move and
 *   resize widgets on a layout of their own, dashboard.personal.ts) and reset to the role's default (CRM-596).
 * - The built-in one ("Standard reports", id 'starter') is everyone's too, and arranged for oneself like a tab.
 *
 * The page opens on the tab or dashboard the user chose, else the first dashboard of their role, else Today. Results are
 * cached for a short while per user; every CRM record write drops them, and so does a change of who may see what.
 *
 * The page's filters (CRM-595, dashboard.filters.ts) narrow what the widgets show: to the viewer, their team or one person,
 * and to a period, with a number widget's figure of the period before to compare it with. A widget can have people and a
 * period of its own, which win. A dashboard can name the period the page opens it on (`defaultPeriod`, CRM-596).
 */

export const DASHBOARD_SCOPES = ['personal', 'role'] as const;
export type DashboardScope = (typeof DASHBOARD_SCOPES)[number];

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

/** One person's own arrangement of something built in, or of a role dashboard. */
export const personalLayoutSchema = z.object({
    widgets: widgetsSchema,
    /** The `layoutAt` the client read, null when they had none: one saved since then, in another window, answers 409 STALE_WRITE. Left out (a page from before this was asked for), a later save holds. */
    layoutAt: z.iso.datetime({ offset: true, error: 'layoutAt must be when your own version was last saved.' }).nullish(),
});

export const dashboardHomeSchema = z.object({
    /** A screen's key, a dashboard the user can open, or null for the default (their role's dashboard, else Today). */
    dashboardId: z.string().trim().min(1).max(50).nullable(),
});

/** What a widget that runs a report definition is asked for. */
const widgetAskSchema = z.object({
    source: z.discriminatedUnion('kind', [reportSourceSchema, ownSourceSchema]),
    view: z.enum(WIDGET_VIEWS),
    /** Whose records, and which period: the page's, or the widget's own; default everyone's, of all time. */
    people: peopleSchema.default({ kind: 'everyone' }),
    period: periodSchema.default({ preset: 'all' }),
    /** The period is the widget's own (`Widget.period`): it holds for a report that keeps dates of its own too. */
    ownPeriod: z.boolean().default(false),
    /** The widget's own period settings (`Widget.followsPeriod`, `Widget.periodField`). */
    followsPeriod: z.boolean().default(true),
    periodField: z.string().trim().max(200).nullish(),
});
export const widgetRunSchema = widgetAskSchema.extend({
    /** Rows of a list. */
    rows: z.number().int().min(1).max(MAX_LIST_ROWS).default(LIST_WIDGET_ROWS),
    /** Somebody pressed Refresh: not from the cache. */
    fresh: z.boolean().default(false),
});
export const widgetExportSchema = widgetAskSchema.extend({
    format: z.enum(REPORT_FILE_FORMATS).default('xlsx'),
    /** The file's name: what the widget is called. */
    name: z.string().trim().max(120).optional(),
});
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
    /** `screen`: a built-in tab, whose id is its key. */
    scope: DashboardScope | 'starter' | typeof TAB_SCOPE;
    /** The user may change and delete it. */
    canEdit: boolean;
    /** The Dashboard page opens on it. */
    isHome: boolean;
    /** It stands among the tabs all the time: the user made it, or it was made for their role. */
    tab: boolean;
    /** Null for what is built in. */
    createdAt: string | null;
}

export interface DashboardDto extends DashboardSummaryDto {
    description: string | null;
    roleIds: number[];
    /** Null for what is built in. */
    owner: string | null;
    ownerName: string | null;
    widgets: WidgetDto[];
    /** The period the page opens it on until the viewer picks another; null = all time. */
    defaultPeriod: DefaultPeriodPreset | null;
    /** The viewer can't change it, but arrange it for themselves: a role's dashboard, and everything built in. */
    canPersonalize: boolean;
    /** The widgets are the viewer's own arrangement of it, not the default. */
    personalized: boolean;
    /** When that arrangement was saved; null while they have none. */
    layoutAt: string | null;
    /** Null for what is built in. */
    updatedAt: string | null;
}

/** What the Dashboard page can open. */
export interface DashboardListDto {
    /** The built-in tabs the user's role opens, in order. */
    screens: ScreenDto[];
    /** Those tabs as boards, each as the user arranged it or as everybody starts with it. */
    boards: DashboardDto[];
    /** The saved dashboards they can open, by name, the built-in one last. */
    dashboards: DashboardSummaryDto[];
    /** What the page opens on: a screen's key or a dashboard's id. */
    homeId: string;
    /** They set somebody's monthly goals (GET / PUT /goals). */
    canSetGoals: boolean;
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
    /** Their usernames, also of those who left: "My team" counts their records too. */
    members: string[];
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
 * What the Dashboard page opens on (pure): the screen or dashboard the user chose while they can still open it, else the
 * first of their role's dashboards (rows sorted by name), else Today. A stored 'starter' was a choice for "the built-in
 * one", which is Today now.
 */
export function resolveHomeId(chosen: string | null, visible: Pick<DashboardRow, 'id' | 'scope' | 'roleIdsJson'>[], roleId: number | null, screens: readonly Pick<ScreenDto, 'key'>[]): string {
    if (chosen === STARTER_DASHBOARD_ID) return FIRST_SCREEN;
    if (chosen && [...screens.map((s) => s.key as string), ...visible.map((d) => d.id)].includes(chosen)) return chosen;
    const ofRole = roleId === null ? undefined : visible.find((d) => d.scope === 'role' && parseRoleIds(d.roleIdsJson).includes(roleId));
    return ofRole?.id ?? FIRST_SCREEN;
}

/** Whether a saved dashboard stands among the user's tabs all the time (pure): they made it, or it was made for their role. */
export const hasTab = (row: Pick<DashboardRow, 'scope' | 'owner' | 'roleIdsJson'>, user: Pick<AuthUser, 'username'>, roleId: number | null): boolean =>
    sameUser(row.owner, user.username) || (row.scope === 'role' && roleId !== null && parseRoleIds(row.roleIdsJson).includes(roleId));

const notFound = () => HttpError.notFound('Dashboard not found');
const stale = () =>
    new HttpError('This dashboard was changed since you opened it. Reopen it and try again.', StatusCodes.CONFLICT, { code: 'STALE_WRITE' });

/**
 * The report definition a widget runs, as the user can open it: null for a report that was deleted or isn't open to them, for
 * records of a module their role doesn't list, and for a built-in widget.
 */
async function sourceResolver(sources: readonly WidgetSource[], user: AuthUser): Promise<(source: WidgetSource) => ResolvedSource | null> {
    const savedIds = sources.flatMap((s) => (s.kind === 'saved' ? [s.reportId] : []));
    const saved = new Map((await reportService.openable(savedIds, user)).map((report) => [report.id, report]));
    const standard = new Map(reportService.standard(user).map((report) => [report.id, report]));
    return (source) => {
        if (source.kind === 'builtin') return null;
        if (source.kind === 'own') {
            const { module, definition } = source;
            return canDo(user, REPORT_QUERIES[module].permissionModule, 'list') ? { name: moduleTitle(module), module, definition } : null;
        }
        const report = (source.kind === 'saved' ? saved : standard).get(source.reportId);
        return report?.definition ? { name: report.name, module: report.module, definition: report.definition } : null;
    };
}

/** What the widget library needs to know about the company. */
const libraryContext = async (): Promise<LibraryContext> => ({ approvals: (await loadApprovals()).enabled });

const toLibraryDto = ({ key, name, description, category, module, defaultSize }: BuiltInWidget): LibraryWidgetDto => ({ key, name, description, category, module, defaultSize });

/** The built-in widget a source names, as the user may use it; null for a report source and for one they may not use (pure). */
export function builtInOf(source: WidgetSource, user: Pick<AuthUser, 'role'>, context: LibraryContext): LibraryWidgetDto | null {
    if (runsDefinition(source)) return null;
    const widget = builtInWidget(source.widgetKey);
    return widget?.available(user, context) ? toLibraryDto(widget) : null;
}

/** What can't run in a widget's own settings: a field the form lost, a condition without a value, a person the saver may not pick. */
async function checkSettings({ source, options, people }: Widget, user: AuthUser): Promise<void> {
    if (source.kind === 'own') await reportService.check(source.module, source.definition, user);
    if (people) await pickedOwners(people, user);
    for (const [module, conditions] of Object.entries(options?.conditions ?? {})) {
        const [problem] = await REPORT_QUERIES[module as ReportModule].conditionProblems({ conditions }, user);
        if (problem) throw HttpError.badRequest(problem.message);
    }
}

/**
 * Every widget must show something the saver can open (a role dashboard's other viewers may not, and see it as such), and be
 * able to run as it was set.
 */
async function assertWidgets(widgets: readonly Widget[], user: AuthUser): Promise<void> {
    if (widgets.length === 0) return;
    const [resolve, context] = await Promise.all([
        sourceResolver(
            widgets.map((w) => w.source),
            user,
        ),
        libraryContext(),
    ]);
    const missing = widgets.filter((w) => !(resolve(w.source) ?? builtInOf(w.source, user, context)));
    if (missing.length) {
        throw HttpError.badRequest(`${missing.length === 1 ? 'A dashlet shows something' : `${missing.length} dashlets show things`} you can’t open. Remove ${missing.length === 1 ? 'it' : 'them'} and try again.`, [
            { path: ['widgets'], message: 'Some dashlets are no longer open to you.' },
        ]);
    }
    for (const widget of widgets) {
        try {
            await checkSettings(widget, user);
        } catch (err) {
            // Which of them: a board has many.
            const name = widget.title ?? resolve(widget.source)?.name ?? builtInOf(widget.source, user, context)?.name;
            if (err instanceof HttpError && err.statusCode < 500 && name) throw new HttpError(`“${name}”: ${err.message}`, err.statusCode, { code: err.code, errors: err.errors });
            throw err;
        }
    }
}

/** Tells which of `widgets` show something the user can't open. */
async function closedTo(user: AuthUser, widgets: readonly Widget[]): Promise<(widget: Widget) => boolean> {
    const [resolve, context] = await Promise.all([
        sourceResolver(
            widgets.map((w) => w.source),
            user,
        ),
        libraryContext(),
    ]);
    return ({ source }) => !(resolve(source) ?? builtInOf(source, user, context));
}

/** The widgets as the page sent them, with what it wasn't told of the `stored` ones that aren't open to the user. */
const asStored = async (next: readonly Widget[], stored: readonly Widget[], user: AuthUser): Promise<Widget[]> => unsealed(next, stored, await closedTo(user, stored));

/** Modules whose records have an owner the viewer's role can limit them by (products have none). */
const OWNED_MODULES = (Object.keys(REPORT_QUERIES) as ReportModule[]).filter((module) => module !== 'products');

/** Whether the viewer's role shows them records of other people in any module. */
const seesOthers = (user: AuthUser) =>
    OWNED_MODULES.some((module) => {
        const level = accessLevel(user, REPORT_QUERIES[module].permissionModule, 'list');
        return level === 'all' || level === 'group';
    });

async function assertRoles(ids: number[]): Promise<void> {
    if (ids.length === 0) return;
    const found = await prisma.role.count({ where: { id: { in: ids } } });
    if (found !== ids.length) throw HttpError.badRequest('Some of the roles no longer exist.', [{ path: ['roleIds'], message: 'Pick the roles again.' }]);
}

async function chosenHome(user: AuthUser): Promise<string | null> {
    const pref = await prisma.userPreference.findUnique({ where: { userId: user.id }, select: { homeDashboardId: true } });
    return pref?.homeDashboardId ?? null;
}

/** Who looks at the saved dashboards, and what the page opens on for them. */
interface Viewer {
    user: AuthUser;
    roleId: number | null;
    homeId: string;
}

/** The built-in tabs and saved dashboards (by name) the user sees, and what the page opens on. */
async function visibleRows(user: AuthUser): Promise<Viewer & { screens: ScreenDto[]; rows: DashboardRow[] }> {
    const [all, roleId, chosen] = await Promise.all([
        prisma.dashboard.findMany({ where: { OR: [{ scope: 'role' }, { scope: 'personal', owner: user.username }] }, orderBy: { name: 'asc' } }),
        roleIdOf(user),
        chosenHome(user),
    ]);
    const managesRoles = managesRoleDashboards(user);
    const rows = all.filter((row) => mayOpenDashboard(row, user, roleId, managesRoles));
    const screens = screensFor(user);
    return { user, roleId, screens, rows, homeId: resolveHomeId(chosen, rows, roleId, screens) };
}

function summaryOf(row: DashboardRow, { user, roleId, homeId }: Viewer): DashboardSummaryDto {
    return {
        id: row.id,
        name: row.name,
        scope: row.scope as DashboardScope,
        canEdit: mayEditDashboard(row, user, managesRoleDashboards(user)),
        isHome: row.id === homeId,
        tab: hasTab(row, user, roleId),
        createdAt: row.createdAt.toISOString(),
    };
}

function starterSummary(homeId: string): DashboardSummaryDto {
    return { id: STARTER_DASHBOARD_ID, name: STARTER_DASHBOARD_NAME, scope: 'starter', canEdit: false, isHome: homeId === STARTER_DASHBOARD_ID, tab: false, createdAt: null };
}

async function withWidgets(summary: DashboardSummaryDto, rest: Omit<DashboardDto, keyof DashboardSummaryDto | 'widgets'>, widgets: readonly Widget[], user: AuthUser): Promise<DashboardDto> {
    const [resolve, context] = await Promise.all([
        sourceResolver(
            widgets.map((w) => w.source),
            user,
        ),
        libraryContext(),
    ]);
    return {
        ...summary,
        ...rest,
        widgets: widgets.map((widget) => {
            const report = resolve(widget.source);
            const builtin = builtInOf(widget.source, user, context);
            return {
                ...(report || builtin ? widget : sealed(widget)),
                builtin,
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

async function toDto(row: DashboardRow, viewer: Viewer): Promise<DashboardDto> {
    const { user } = viewer;
    const summary = summaryOf(row, viewer);
    const canPersonalize = row.scope === 'role' && !summary.canEdit;
    const [owner, layout] = await Promise.all([
        prisma.user.findFirst({ where: { username: row.owner }, select: { fullName: true } }),
        canPersonalize ? prisma.dashboardPersonalLayout.findUnique({ where: layoutKey(row.id, user), select: OWN_VERSION }) : null,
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
            layoutAt: layout?.updatedAt.toISOString() ?? null,
            updatedAt: row.updatedAt.toISOString(),
        },
        layout ? personalWidgets(base, parseWidgets(layout.widgetsJson)) : base,
        user,
    );
}

/** What is read of somebody's own version of a board. */
const OWN_VERSION = { widgetsJson: true, updatedAt: true } as const satisfies Prisma.DashboardPersonalLayoutSelect;
type OwnVersion = Prisma.DashboardPersonalLayoutGetPayload<{ select: typeof OWN_VERSION }>;

/** Something built in as the user has it: `mine` is their own version, undefined while they have none. */
const builtInDto = (summary: DashboardSummaryDto, description: string | null, base: readonly Widget[], mine: OwnVersion | undefined, user: AuthUser): Promise<DashboardDto> =>
    withWidgets(
        summary,
        { description, roleIds: [], owner: null, ownerName: null, defaultPeriod: null, canPersonalize: true, personalized: mine !== undefined, layoutAt: mine?.updatedAt.toISOString() ?? null, updatedAt: null },
        mine ? parseWidgets(mine.widgetsJson) : base,
        user,
    );

/** The user's own versions of what is built in, by its id. */
async function ownVersions(ids: readonly string[], user: AuthUser): Promise<Map<string, OwnVersion>> {
    const layouts = await prisma.dashboardPersonalLayout.findMany({ where: { owner: user.username, dashboardId: { in: [...ids] } }, select: { dashboardId: true, ...OWN_VERSION } });
    return new Map(layouts.map(({ dashboardId, ...version }) => [dashboardId, version]));
}

/** The built-in tabs as boards. */
async function tabBoards(screens: readonly ScreenDto[], { user, homeId }: Viewer): Promise<DashboardDto[]> {
    const mine = await ownVersions(
        screens.map(({ key }) => key),
        user,
    );
    return Promise.all(
        screens.map(({ key, name }) => builtInDto({ id: key, name, scope: TAB_SCOPE, canEdit: false, isHome: key === homeId, tab: true, createdAt: null }, null, TAB_WIDGETS[key], mine.get(key), user)),
    );
}

/** The standard reports the user can view, as widgets. */
function starterWidgets(user: AuthUser): Widget[] {
    const open = new Set(reportService.standard(user).map((r) => r.id));
    return STARTER_WIDGETS.filter((w) => isReportSource(w.source) && open.has(w.source.reportId));
}

async function starterDto({ user, homeId }: Viewer): Promise<DashboardDto> {
    const mine = await ownVersions([STARTER_DASHBOARD_ID], user);
    return builtInDto(starterSummary(homeId), 'The standard reports, one dashlet each.', starterWidgets(user), mine.get(STARTER_DASHBOARD_ID), user);
}

/** The user's dashboard they may change (404 for one they can't see, 403 for one they see but can't change). */
async function editableRow(id: string, user: AuthUser): Promise<DashboardRow> {
    const row = await prisma.dashboard.findUnique({ where: { id } });
    const managesRoles = managesRoleDashboards(user);
    if (!row || !mayOpenDashboard(row, user, await roleIdOf(user), managesRoles)) throw notFound();
    if (!mayEditDashboard(row, user, managesRoles)) throw HttpError.forbidden('Only an admin who manages users and roles can change a role dashboard.');
    return row;
}

/**
 * The widgets everybody starts with on a board the user arranges for themselves: something built in, or a role dashboard they
 * can't change. 404 for one they can't open, 400 for a dashboard they change for everybody.
 */
async function defaultWidgets(id: string, user: AuthUser): Promise<readonly Widget[]> {
    if (id === STARTER_DASHBOARD_ID) return starterWidgets(user);
    if (isScreenKey(id)) {
        if (!screensFor(user).some(({ key }) => key === id)) throw notFound();
        return TAB_WIDGETS[id];
    }
    const row = await prisma.dashboard.findUnique({ where: { id } });
    const managesRoles = managesRoleDashboards(user);
    if (!row || !mayOpenDashboard(row, user, await roleIdOf(user), managesRoles)) throw notFound();
    if (mayEditDashboard(row, user, managesRoles)) throw HttpError.badRequest('This dashboard is yours to change: save your changes to the dashboard itself.');
    return parseWidgets(row.widgetsJson);
}

/** Runs an upsert; when another one made the same row at the same moment, runs it again: there is one to update then. */
async function upserted<T>(upsert: () => Promise<T>): Promise<T> {
    try {
        return await upsert();
    } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        return upsert();
    }
}

/** People's own versions of something built in hang on a row of its own (`DashboardPersonalLayout.dashboardId`), made when the first one changes it. */
function keepBuiltInRow(id: string, user: AuthUser): Promise<unknown> {
    const name = screensFor(user).find(({ key }) => key === id)?.name ?? STARTER_DASHBOARD_NAME;
    return upserted(() => prisma.dashboard.upsert({ where: { id }, create: { id, name, scope: TAB_SCOPE, owner: '', widgetsJson: '[]' }, update: {} }));
}

export const dashboardService = {
    /** What the user can open: the built-in tabs of their role as they have them, the saved dashboards (theirs, their role's, the built-in one last), and what the page opens on. */
    async list(user: AuthUser): Promise<DashboardListDto> {
        const { screens, rows, ...viewer } = await visibleRows(user);
        return {
            screens,
            boards: await tabBoards(screens, viewer),
            dashboards: [...rows.map((row) => summaryOf(row, viewer)), starterSummary(viewer.homeId)],
            homeId: viewer.homeId,
            canSetGoals: setsGoals(user),
        };
    },

    /** What a fixed screen shows now. 404 for one that doesn't exist, 403 for one the role doesn't open or a person the user may not pick. */
    screen(key: string, body: unknown, user: AuthUser): Promise<ScreenBase> {
        return loadScreen(key, body, user);
    },

    /** A page of the records a number of a screen counts. 403 for records the role doesn't list or a person the user may not pick. */
    records(body: unknown, user: AuthUser): Promise<RecordsDto> {
        return loadRecords(body, user);
    },

    /** A board as the user has it: a saved dashboard, the built-in one or, by its key, a built-in tab. 404 for one they can't open. */
    async get(id: string, user: AuthUser): Promise<DashboardDto> {
        const { screens, rows, ...viewer } = await visibleRows(user);
        if (id === STARTER_DASHBOARD_ID) return starterDto(viewer);
        if (isScreenKey(id)) {
            const [board] = await tabBoards(
                screens.filter(({ key }) => key === id),
                viewer,
            );
            if (!board) throw notFound();
            return board;
        }
        const row = rows.find((r) => r.id === id);
        if (!row) throw notFound();
        return toDto(row, viewer);
    },

    async create(body: unknown, user: AuthUser): Promise<DashboardDto> {
        const input = dashboardCreateSchema.parse(body);
        if (input.scope === 'role' && !managesRoleDashboards(user)) throw HttpError.forbidden('Only an admin who manages users and roles can make a role dashboard.');
        await Promise.all([assertWidgets(input.widgets, user), input.scope === 'role' ? assertRoles(input.roleIds) : undefined]);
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
        const stored = parseWidgets(before.widgetsJson);
        const widgets = input.widgets && (await asStored(input.widgets, stored, user));
        await Promise.all([
            widgets ? assertWidgets(newWidgets(widgets, stored), user) : undefined,
            input.roleIds && before.scope === 'role' ? assertRoles(input.roleIds) : undefined,
        ]);
        const result = await prisma.dashboard.updateMany({
            where: { id, updatedAt: unchangedSince(before.updatedAt) },
            data: {
                ...(input.name !== undefined ? { name: input.name } : {}),
                ...(input.description !== undefined ? { description: input.description } : {}),
                ...(input.roleIds && before.scope === 'role' ? { roleIdsJson: input.roleIds.length ? JSON.stringify(input.roleIds) : null } : {}),
                ...(widgets ? { widgetsJson: JSON.stringify(before.scope === 'role' ? widgets : withoutLocks(widgets)) } : {}),
                ...(input.defaultPeriod !== undefined ? { defaultPeriod: input.defaultPeriod } : {}),
                updatedAt: new Date(),
            },
        });
        if (result.count === 0) throw stale();
        return this.get(id, user);
    },

    /**
     * Saves the user's own arrangement of something built in, or of a role dashboard they can't change (CRM-596). The default's
     * locked widgets stay the admin's: only the place and width the user gave them are kept. Widgets the user adds must be open
     * to them. 409 when they saved another one since the page read it, in another window.
     */
    async savePersonal(id: string, body: unknown, user: AuthUser): Promise<DashboardDto> {
        const input = personalLayoutSchema.parse(body);
        const base = await defaultWidgets(id, user);
        const before = await prisma.dashboardPersonalLayout.findUnique({ where: layoutKey(id, user), select: OWN_VERSION });
        const { layoutAt } = input;
        if (layoutAt !== undefined && (before?.updatedAt.toISOString() ?? null) !== (layoutAt && new Date(layoutAt).toISOString())) throw stale();
        const stored = [...base, ...(before ? parseWidgets(before.widgetsJson) : [])];
        const widgets = personalLayout(base, await asStored(input.widgets, stored, user));
        await assertWidgets(newWidgets(widgets, stored), user);
        if (isBuiltInBoard(id)) await keepBuiltInRow(id, user);
        const version = { widgetsJson: JSON.stringify(widgets), updatedAt: new Date() };
        const where = { dashboardId: id, owner: user.username };
        if (before) {
            const { count } = await prisma.dashboardPersonalLayout.updateMany({ where: { ...where, ...(layoutAt === undefined ? {} : { updatedAt: unchangedSince(before.updatedAt) }) }, data: version });
            if (count === 0) throw stale();
        } else {
            try {
                await prisma.dashboardPersonalLayout.create({ data: { ...where, ...version } });
            } catch (err) {
                // Another window made it a moment ago.
                throw isUniqueViolation(err) ? stale() : err;
            }
        }
        return this.get(id, user);
    },

    /** "Reset to default": drops the user's own arrangement, if they have one. */
    async resetPersonal(id: string, user: AuthUser): Promise<DashboardDto> {
        // Refuses a board that isn't theirs to arrange.
        await defaultWidgets(id, user);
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

    /** Chooses the screen or dashboard the page opens on (null = the default). */
    async setHome(body: unknown, user: AuthUser): Promise<{ homeId: string }> {
        const { dashboardId } = dashboardHomeSchema.parse(body);
        // A stored one means Today (`resolveHomeId`): it would look chosen, and never be opened.
        if (dashboardId === STARTER_DASHBOARD_ID) throw HttpError.badRequest('The Dashboard page can’t open on the standard reports.');
        if (dashboardId) {
            const { screens, rows } = await visibleRows(user);
            if (!screens.some((s) => s.key === dashboardId) && !rows.some((r) => r.id === dashboardId)) throw notFound();
        }
        await upserted(() =>
            prisma.userPreference.upsert({
                where: { userId: user.id },
                create: { userId: user.id, homeDashboardId: dashboardId },
                update: { homeDashboardId: dashboardId },
            }),
        );
        return { homeId: (await visibleRows(user)).homeId };
    },

    /**
     * A dashboard's widgets with the reports they show as `owner` opens them (scheduled reports, RPT-04: the dashboard,
     * as its owner arranged it, and its reports are the schedule owner's; each recipient's data is their own). `report` is
     * null for a widget whose report was deleted or isn't open to the owner. Built-in widgets are left out: they show the
     * viewer's own day, which a file sent to others can't; so a built-in tab isn't sent at all. 404 for one, and when the
     * dashboard isn't open to the owner.
     */
    async scheduleWidgets(id: string, owner: AuthUser): Promise<{ name: string; widgets: ScheduledWidget[] }> {
        if (isScreenKey(id)) throw notFound();
        const dto = await this.get(id, owner);
        const widgets = dto.widgets.filter((w) => runsDefinition(w.source));
        const resolve = await sourceResolver(
            widgets.map((w) => w.source),
            owner,
        );
        return {
            name: dto.name,
            widgets: widgets.map(({ source, title, view, people, period, periodField, rows }) => {
                const report = resolve(source);
                return {
                    title: title || report?.name || 'Report',
                    view,
                    report,
                    rows,
                    filters: { people: people ?? { kind: 'everyone' }, period: period ?? { preset: 'all' }, ownPeriod: period !== null, followsPeriod: true, periodField },
                };
            }),
        };
    },

    /** The built-in widgets the user may add to a dashboard, in the library's order. */
    async library(user: AuthUser): Promise<{ widgets: LibraryWidgetDto[] }> {
        return { widgets: builtInWidgetsFor(user, await libraryContext()).map(toLibraryDto) };
    },

    /** The records the user opened last, across modules: the "Recently opened" widget. */
    recentlyOpened(query: unknown, user: AuthUser): Promise<RecentlyOpenedDto> {
        return loadRecentlyOpened(query, user);
    },

    /** The Needs attention widget: tickets late or due soon, overdue work, approvals and quiet deals. 403 for a person the user may not pick. */
    attention(body: unknown, user: AuthUser): Promise<AttentionDto> {
        return loadAttention(body, user);
    },

    /** The people whose goals the user may set, with this month's goals. 403 for someone who sets nobody's. */
    goalTargets(user: AuthUser): Promise<GoalTargetsDto> {
        return loadGoalTargets(user);
    },

    /** Sets goals from this month on. 403 for a person whose goals the user may not set. */
    saveGoalTargets(body: unknown, user: AuthUser): Promise<GoalTargetsDto> {
        return saveGoalTargets(body, user);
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
        return { seesOthers: seesOthers(user), team: reports.length, members: reports, users: users.map((u) => ({ username: u.username, name: u.fullName.trim() || u.username })) };
    },

    /**
     * Runs one widget's report as the user: a table report's first rows (one for a number), or a whole summary; a
     * chart widget of a table report runs what its chart plots (its "Chart by", RPT-07). The people and period asked for
     * narrow it (CRM-595); a number widget under a period also answers the period before. 403 for a person the user
     * may not pick; 404 when the report was deleted or isn't open to the user.
     */
    async runWidget(body: unknown, user: AuthUser): Promise<WidgetRunDto> {
        const { source, view, rows, fresh, ...page } = widgetRunSchema.parse(body);
        const report = await openedSource(source, user);
        const { definition: narrowed, narrow, previous, filters } = await widgetNarrowing(report, page, user);
        const definition = plottedBy(narrowed, view);
        const run = (rules: readonly ConditionRule[]) => runNarrowed(user, report.module, definition, view, rules, { rows, fresh });
        const [result, before] = await Promise.all([run(narrow), view === 'number' && previous ? run(previous.narrow) : null]);
        return { view, result, filters, previous: previous && before ? { from: previous.from, to: previous.to, result: before } : null };
    },

    /**
     * Sends what a widget shows as a file: every record of its list, or the lines of its summary, narrowed to the same
     * people and period. Needs Export on the module; 403 and 404 as `runWidget`.
     */
    async exportWidget(res: Response, body: unknown, user: AuthUser): Promise<void> {
        const { source, view, format, name, ...page } = widgetExportSchema.parse(body);
        const report = await openedSource(source, user);
        const { definition, narrow } = await widgetNarrowing(report, page, user);
        await reportService.export(res, { module: report.module, definition: plottedBy(definition, view), format, name: name || report.name }, user, narrow);
    },
};

/** A widget that a scheduled email carries: its report, and what the widget itself narrows it to (`me` is each recipient). */
export interface ScheduledWidget {
    title: string;
    view: Widget['view'];
    report: ResolvedSource | null;
    /** Rows of its list; null = as many as an email lists. */
    rows: number | null;
    filters: PageFilters;
}

async function openedSource(source: WidgetSource, user: AuthUser): Promise<ResolvedSource> {
    const report = (await sourceResolver([source], user))(source);
    if (!report) throw HttpError.notFound(source.kind === 'own' ? 'Your role doesn’t show these records.' : 'This report was deleted or is not shared with you.');
    return report;
}

/** What a widget runs of its report: a chart of a table report plots what its "Chart by" counts. */
const plottedBy = (definition: ReportDefinition, view: Widget['view']): ReportDefinition => (view === 'chart' ? chartSummary(definition) : null) ?? definition;

/**
 * The widgets a change adds, points at something else or sets another way (pure): only those are checked against the saver's
 * access, so that one that can't run any more doesn't stand in the way of moving the others.
 */
export function newWidgets(next: readonly Widget[], before: readonly Widget[]): Widget[] {
    const checked = ({ id, source, options, people }: Widget) => JSON.stringify([id, source, options?.conditions ?? {}, people]);
    const known = new Set(before.map(checked));
    return next.filter((w) => !known.has(checked(w)));
}
