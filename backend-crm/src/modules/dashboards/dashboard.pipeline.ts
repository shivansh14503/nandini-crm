import { createHash } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { CACHE_KEYS, cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { CLOSED_WON_AT_FIELD, CLOSED_WON_STAGE } from '../opportunities/opportunity.closedWon.js';
import { CLOSED_SALES_STAGES } from '../opportunities/opportunity.validator.js';
import { summaryDefinitionSchema, type SummaryDefinition } from '../reports/report.definition.js';
import type { SummaryRow } from '../reports/report.run.js';
import { reportsOf } from '../roles/roleRegistry.js';
import { searchService } from '../search/search.service.js';
import { buildAccessScopeWhere, hasAdminArea } from '../shared/accessControl.js';
import { ownersOf, peopleSchema, periodSchema, type PeriodRange } from './dashboard.filters.js';
import { holds, ROLE_DASHBOARD_AREA, runNarrowed, WIDGET_CACHE_SECONDS, widgetNarrowing } from './dashboard.run.js';

/**
 * The Pipeline widget (dashboard redesign, Jira CRM-599): the open deals stage by stage, what was won, and the deals
 * won lately (the page celebrates a new one).
 *
 * - **Stages**: every open Sales Stage in the dropdown's own order (an empty stage too), with its deals and their
 *   Grand Total. What is open now, whatever the page's period.
 * - **Won**: the deals won in the page's period, by Closed Won On (CRM-671), as the team leaderboard counts them.
 * - **Wins**: the deals won in the last days that the viewer may open.
 *
 * The figures are summary reports run as the viewer through the widgets' own run (dashboard.run.ts), so the viewer's
 * access and the page's people apply and a figure matches a report widget of the same records.
 */

const MODULE = 'opportunities';
const STAGE_FIELD = 'salesStage';
/** How far back a win is still news. */
export const WIN_DAYS = 7;
/** Wins the widget is given. */
export const PIPELINE_WINS = 5;

export const pipelineSchema = z.object({
    /** Whose deals, and which period the won figure covers; default everyone's, of all time. */
    people: peopleSchema.default({ kind: 'everyone' }),
    period: periodSchema.default({ preset: 'all' }),
});

const byStage = (conditions: SummaryDefinition['conditions']): SummaryDefinition =>
    summaryDefinitionSchema.parse({ kind: 'summary', groups: [{ fieldKey: STAGE_FIELD }], measures: [{ fn: 'sum', fieldKey: 'builtin.grandTotal' }], conditions });

/** What the widget counts: the open deals by stage, and the won ones. */
export const PIPELINE_REPORTS = {
    open: byStage(holds(STAGE_FIELD, 'not_in', CLOSED_SALES_STAGES)),
    won: byStage(holds(STAGE_FIELD, 'in', [CLOSED_WON_STAGE])),
} as const;

export interface PipelineFigure {
    /** Deals. */
    count: number;
    /** Their Grand Total, in rupees. */
    amount: number;
}

export interface PipelineStageDto extends PipelineFigure {
    value: string;
    label: string;
}

export interface PipelineWinDto {
    id: string;
    /** The deal as the search box shows it. */
    title: string;
    subtitle: string;
    href: string;
    amount: number;
    /** Who it is assigned to. */
    ownerName: string;
    /** Closed Won On, ISO. */
    wonAt: string;
}

export interface PipelineDto {
    stages: PipelineStageDto[];
    open: PipelineFigure;
    won: PipelineFigure & {
        /** The days it covers and the date it goes by; null when it covers every date. */
        period: (PeriodRange & { label: string }) | null;
    };
    /** The latest wins, newest first. */
    wins: PipelineWinDto[];
    /** Only the picked people's deals are counted (false: everyone's the viewer can see). */
    narrowed: boolean;
}

interface StageOption {
    value: string;
    label: string;
    sortOrder: number;
    isActive: boolean;
}

const CLOSED: ReadonlySet<string> = new Set(CLOSED_SALES_STAGES);
const figureOf = (row: SummaryRow | undefined): PipelineFigure => ({ count: row?.count ?? 0, amount: row?.values[0] ?? 0 });

/**
 * The open stages in the dropdown's order (pure): every active option that doesn't close a deal, with what the summary
 * counted for it (nothing for an empty stage), then the stages deals still hold that the dropdown no longer offers.
 */
export function pipelineStages(options: readonly StageOption[], rows: readonly SummaryRow[]): PipelineStageDto[] {
    const byValue = new Map(rows.map((row) => [row.keys[0]?.value ?? '', row]));
    const offered = [...options].filter((option) => option.isActive && !CLOSED.has(option.value)).sort((a, b) => a.sortOrder - b.sortOrder);
    const listed = new Set(offered.map((option) => option.value));
    const stages = offered.map((option) => ({ value: option.value, label: option.label, ...figureOf(byValue.get(option.value)) }));
    const others = rows.filter((row) => row.keys[0]?.value && !listed.has(row.keys[0].value) && !CLOSED.has(row.keys[0].value));
    return [...stages, ...others.map((row) => ({ value: row.keys[0].value, label: row.keys[0].label, ...figureOf(row) }))];
}

/** The latest wins the viewer may open, of the picked people (`owners`; null = anyone's). */
async function latestWins(user: AuthUser, owners: string[] | null): Promise<PipelineWinDto[]> {
    const deals = await prisma.opportunity.findMany({
        where: {
            isDeleted: false,
            closedWonAt: { gte: new Date(Date.now() - WIN_DAYS * 86_400_000) },
            AND: [buildAccessScopeWhere(user, 'assignedTo', MODULE, 'view'), owners ? { assignedTo: { in: owners } } : {}],
        },
        orderBy: [{ closedWonAt: 'desc' }, { id: 'asc' }],
        take: PIPELINE_WINS,
        select: { id: true, grandTotal: true, assignedTo: true, closedWonAt: true },
    });
    if (deals.length === 0) return [];
    const [cards, users] = await Promise.all([
        searchService.cards(
            MODULE,
            deals.map((deal) => deal.id),
            user,
        ),
        prisma.user.findMany({ where: { username: { in: [...new Set(deals.map((deal) => deal.assignedTo))] } }, select: { username: true, fullName: true } }),
    ]);
    const cardOf = new Map(cards.map((card) => [card.id.toLowerCase(), card]));
    const nameOf = new Map(users.map((u) => [u.username.toLowerCase(), u.fullName.trim() || u.username]));
    return deals.flatMap((deal): PipelineWinDto[] => {
        const card = cardOf.get(deal.id.toLowerCase());
        if (!card || !deal.closedWonAt) return [];
        const owner = deal.assignedTo.trim();
        return [{ id: card.id, title: card.title, subtitle: card.subtitle, href: card.href, amount: Number(deal.grandTotal), ownerName: nameOf.get(owner.toLowerCase()) ?? owner, wonAt: deal.closedWonAt.toISOString() }];
    });
}

/** The pipeline for the page's people and period, as the user may see it. 403 for a role that doesn't list opportunities, or a person the user may not pick. */
export async function loadPipeline(body: unknown, user: AuthUser): Promise<PipelineDto> {
    const { people, period } = pipelineSchema.parse(body);
    const owners = ownersOf(people, user.username, reportsOf(user.username), hasAdminArea(user, ROLE_DASHBOARD_AREA));
    const run = async (definition: SummaryDefinition, followsPeriod: boolean) => {
        const { narrow, filters } = await widgetNarrowing({ module: MODULE, definition }, { people, period, followsPeriod, periodField: CLOSED_WON_AT_FIELD }, user);
        const result = await runNarrowed(user, MODULE, definition, 'list', narrow);
        if (result.kind !== 'summary') throw new Error('The pipeline runs summary reports.');
        return { result, filters };
    };
    // The reports first: they refuse a role that doesn't list opportunities.
    const [open, won, configs] = await Promise.all([run(PIPELINE_REPORTS.open, false), run(PIPELINE_REPORTS.won, true), formConfigService.getAllConfigs(true)]);
    const winsKey = createHash('sha1').update(JSON.stringify(owners)).digest('hex');
    const wins = await cacheService.getOrSetGuarded(CACHE_KEYS.dashboard(`wins:${user.username.trim().toLowerCase()}:${user.role}:${winsKey}`), WIDGET_CACHE_SECONDS, () => latestWins(user, owners));
    const categoryKey = configs.fieldsByModule[MODULE].find((field) => field.fieldKey === STAGE_FIELD)?.dropdownCategoryKey;
    const options = configs.categories.find((category) => category.key === categoryKey)?.options ?? [];
    return {
        stages: pipelineStages(options, open.result.rows),
        open: { count: open.result.total.count, amount: open.result.total.values[0] ?? 0 },
        won: {
            count: won.result.total.count,
            amount: won.result.total.values[0] ?? 0,
            period: won.filters.period ? { from: won.filters.period.from, to: won.filters.period.to, label: won.filters.period.label } : null,
        },
        wins,
        narrowed: open.filters.people,
    };
}
