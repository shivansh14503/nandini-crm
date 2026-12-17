import { createHash } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { CACHE_KEYS, cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { CLOSED_WON_STAGE } from '../opportunities/opportunity.tallySerials.js';
import { CLOSED_SALES_STAGES } from '../opportunities/opportunity.validator.js';
import { summaryDefinitionSchema, type SummaryDefinition } from '../reports/report.definition.js';
import type { SummaryRow } from '../reports/report.run.js';
import { reportsOf } from '../roles/roleRegistry.js';
import { searchService } from '../search/search.service.js';
import { hasAdminArea } from '../shared/accessControl.js';
import { ownersOf, peopleSchema, periodSchema, type PeriodRange } from './dashboard.filters.js';
import { holds, ROLE_DASHBOARD_AREA, runNarrowed, WIDGET_CACHE_SECONDS, widgetNarrowing } from './dashboard.run.js';

/**
 * The Pipeline widget (dashboard redesign, Jira CRM-599): the open deals stage by stage, what was won, and the deals
 * won lately (the page celebrates a new one).
 *
 * - **Stages**: every open Sales Stage in the dropdown's own order (an empty stage too), with its deals and their
 *   Grand Total. What is open now, whatever the page's period.
 * - **Won**: the Closed Won deals of the page's period, by Modified On (a deal has no "won on" date), as the team
 *   leaderboard counts them.
 * - **Wins**: the deals moved to Closed Won in the last days, from the audit log (the moment the stage changed), that
 *   are still won and that the viewer may open.
 *
 * The figures are summary reports run as the viewer through the widgets' own run (dashboard.run.ts), so the viewer's
 * access and the page's people apply and a figure matches a report widget of the same records.
 */

const MODULE = 'opportunities';
const STAGE_FIELD = 'salesStage';
/** The date the won deals' period goes by. */
const WON_PERIOD_FIELD = 'updatedAt';
/** How far back a win is still news. */
export const WIN_DAYS = 7;
/** Wins the widget is given. */
export const PIPELINE_WINS = 5;
/** Stage changes read to find them (most are not wins). */
const WIN_SCAN = 200;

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
    /** When its stage became Closed Won, ISO. */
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

interface StageChange {
    entityId: string;
    createdAt: Date;
    changesJson: string | null;
}

/** The deals a set of stage changes (newest first) moved to Closed Won, each once at its latest such moment (pure). */
export function winsOf(changes: readonly StageChange[]): { id: string; wonAt: Date }[] {
    const wins = new Map<string, { id: string; wonAt: Date }>();
    for (const change of changes) {
        const key = change.entityId.toLowerCase();
        if (wins.has(key) || !change.changesJson) continue;
        try {
            const diff = JSON.parse(change.changesJson) as Record<string, { to?: unknown } | undefined> | null;
            if (diff?.[STAGE_FIELD]?.to === CLOSED_WON_STAGE) wins.set(key, { id: change.entityId, wonAt: change.createdAt });
        } catch {
            // An entry that doesn't read as a diff is no stage change.
        }
    }
    return [...wins.values()];
}

/** The latest wins the viewer may open, of the picked people (`owners`; null = anyone's). */
async function latestWins(user: AuthUser, owners: string[] | null): Promise<PipelineWinDto[]> {
    const changes = await prisma.auditLog.findMany({
        where: { module: MODULE, entityType: 'Opportunity', createdAt: { gte: new Date(Date.now() - WIN_DAYS * 86_400_000) }, changedFields: { contains: `|${STAGE_FIELD}|` } },
        orderBy: { id: 'desc' },
        take: WIN_SCAN,
        select: { entityId: true, createdAt: true, changesJson: true },
    });
    const moved = winsOf(changes);
    if (moved.length === 0) return [];
    const picked = owners && new Set(owners.map((owner) => owner.toLowerCase()));
    // Still won (not reopened, not deleted), and of the picked people.
    const deals = (
        await prisma.opportunity.findMany({
            where: { id: { in: moved.map((win) => win.id) }, isDeleted: false, salesStage: CLOSED_WON_STAGE },
            select: { id: true, grandTotal: true, assignedTo: true },
        })
    ).filter((deal) => !picked || picked.has(deal.assignedTo.trim().toLowerCase()));
    const dealOf = new Map(deals.map((deal) => [deal.id.toLowerCase(), deal]));
    const latest = moved.filter((win) => dealOf.has(win.id.toLowerCase())).slice(0, PIPELINE_WINS);
    if (latest.length === 0) return [];
    const [cards, users] = await Promise.all([
        searchService.cards(
            MODULE,
            latest.map((win) => win.id),
            user,
        ),
        prisma.user.findMany({ where: { username: { in: [...new Set(latest.map((win) => dealOf.get(win.id.toLowerCase())!.assignedTo))] } }, select: { username: true, fullName: true } }),
    ]);
    const cardOf = new Map(cards.map((card) => [card.id.toLowerCase(), card]));
    const nameOf = new Map(users.map((u) => [u.username.toLowerCase(), u.fullName.trim() || u.username]));
    return latest.flatMap((win): PipelineWinDto[] => {
        const card = cardOf.get(win.id.toLowerCase());
        const deal = dealOf.get(win.id.toLowerCase())!;
        if (!card) return [];
        const owner = deal.assignedTo.trim();
        return [{ id: card.id, title: card.title, subtitle: card.subtitle, href: card.href, amount: Number(deal.grandTotal), ownerName: nameOf.get(owner.toLowerCase()) ?? owner, wonAt: win.wonAt.toISOString() }];
    });
}

/** The pipeline for the page's people and period, as the user may see it. 403 for a role that doesn't list opportunities, or a person the user may not pick. */
export async function loadPipeline(body: unknown, user: AuthUser): Promise<PipelineDto> {
    const { people, period } = pipelineSchema.parse(body);
    const owners = ownersOf(people, user.username, reportsOf(user.username), hasAdminArea(user, ROLE_DASHBOARD_AREA));
    const run = async (definition: SummaryDefinition, followsPeriod: boolean) => {
        const { narrow, filters } = await widgetNarrowing({ module: MODULE, definition }, { people, period, followsPeriod, periodField: WON_PERIOD_FIELD }, user);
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
