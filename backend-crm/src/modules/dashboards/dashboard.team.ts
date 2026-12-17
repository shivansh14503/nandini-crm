import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { COMPLETED_STATUS, PLANNED_STATUS } from '../activities/activity.schedule.js';
import { CLOSED_WON_STAGE } from '../opportunities/opportunity.tallySerials.js';
import { CLOSED_SALES_STAGES } from '../opportunities/opportunity.validator.js';
import { photoUrlOf } from '../profile/profile.dto.js';
import { summaryDefinitionSchema, type ReportModule, type SummaryDefinition } from '../reports/report.definition.js';
import { REPORT_QUERIES } from '../reports/report.queries.js';
import type { SummaryRow } from '../reports/report.run.js';
import type { PermissionModule } from '../roles/permissions.js';
import { reportsOf } from '../roles/roleRegistry.js';
import { canDo, hasAdminArea } from '../shared/accessControl.js';
import { TICKET_CLOSED_STATUSES } from '../tickets/ticket.validator.js';
import { OWNER_FIELD, ownersOf, peopleSchema, periodSchema, type PeopleChoice, type Period, type PeriodRange } from './dashboard.filters.js';
import { holds, ROLE_DASHBOARD_AREA, runNarrowed, widgetNarrowing } from './dashboard.run.js';

/**
 * The team widgets of the library (dashboard redesign, Jira CRM-598): the people a manager looks after, side by side.
 *
 * - **Leaderboard**: what each person brought in over the page's period: deals won (value and count), new leads,
 *   activities done.
 * - **Workload**: what each person has on their plate now, whatever the period: overdue and open activities, open
 *   tickets, open deals.
 *
 * Each column is a summary report by Assigned To, run as the viewer through the widgets' own run (dashboard.run.ts): the
 * viewer's access applies, the page's people pick narrows it, and a figure matches the report widget of the same
 * records. A column of a module the viewer's role doesn't list is left out.
 */

export const TEAM_BOARDS = ['leaderboard', 'workload'] as const;
export type TeamBoard = (typeof TEAM_BOARDS)[number];

/** People a board lists; the rest are counted (`more`). */
export const TEAM_BOARD_ROWS = 10;

export const teamBoardSchema = z.object({
    board: z.enum(TEAM_BOARDS),
    /** Whose records, and which period, the page shows; default everyone's, of all time. */
    people: peopleSchema.default({ kind: 'everyone' }),
    period: periodSchema.default({ preset: 'all' }),
});

export interface TeamCell {
    /** Records counted. */
    count: number;
    /** What the column shows: the records' value for a money column, else their count. */
    value: number;
}

export interface TeamColumnDto {
    key: string;
    label: string;
    /** The module it counts (its identity colour marks the column). */
    module: PermissionModule;
    /** `value` is a rupee amount (and `count` the records behind it). */
    money: boolean;
    /** Needs attention when above zero (overdue work). */
    alert: boolean;
    /** The days it counts and the date it goes by; null when it counts every date. */
    period: (PeriodRange & { label: string }) | null;
}

export interface TeamPerson {
    username: string;
    name: string;
    /** One per column, in the columns' order. */
    cells: TeamCell[];
}

export interface TeamPersonDto extends TeamPerson {
    /** Their profile photo (`/api/user-photos/<id>`); null without one. */
    photoUrl: string | null;
}

export interface TeamBoardDto {
    board: TeamBoard;
    columns: TeamColumnDto[];
    /** The first people, the largest first column first. */
    people: TeamPersonDto[];
    /** People past the ones listed. */
    more: number;
    /** Only the picked people's records are counted (false: everyone the viewer can see). */
    narrowed: boolean;
}

interface Column {
    key: string;
    label: string;
    money?: boolean;
    alert?: boolean;
    /** What a row of the summary adds to the column; null = nothing. */
    cell: (row: SummaryRow) => TeamCell | null;
}

export interface TeamBoardQuery {
    module: ReportModule;
    definition: SummaryDefinition;
    /** The date field its period goes by; null = every date (it doesn't follow the page's period). */
    periodField: string | null;
    columns: Column[];
}

const counted = (row: SummaryRow): TeamCell => ({ count: row.count, value: row.count });
const byOwner = (definition: Partial<Pick<SummaryDefinition, 'measures' | 'conditions'>> & { groups?: SummaryDefinition['groups'] }): SummaryDefinition =>
    summaryDefinitionSchema.parse({ kind: 'summary', groups: [{ fieldKey: OWNER_FIELD }], measures: [], conditions: null, ...definition });

/** The "Overdue" key of a date grouped against today (reportSql `due` bucket). */
const OVERDUE_BUCKET = '1-overdue';

/** What each board counts: one summary by Assigned To per module, and the columns read from it. */
export const TEAM_BOARD_QUERIES: Readonly<Record<TeamBoard, readonly TeamBoardQuery[]>> = {
    leaderboard: [
        {
            module: 'opportunities',
            // A deal has no "won on" date: the day it was last changed is the nearest to it.
            periodField: 'updatedAt',
            definition: byOwner({ measures: [{ fn: 'sum', fieldKey: 'builtin.grandTotal' }], conditions: holds('salesStage', 'in', [CLOSED_WON_STAGE]) }),
            columns: [{ key: 'won', label: 'Won', money: true, cell: (row) => ({ count: row.count, value: row.values[0] ?? 0 }) }],
        },
        { module: 'leads', periodField: 'createdAt', definition: byOwner({}), columns: [{ key: 'leads', label: 'New leads', cell: counted }] },
        {
            module: 'activities',
            periodField: 'startAt',
            definition: byOwner({ conditions: holds('status', 'in', [COMPLETED_STATUS]) }),
            columns: [{ key: 'activities', label: 'Activities done', cell: counted }],
        },
    ],
    workload: [
        {
            module: 'activities',
            periodField: null,
            definition: byOwner({ groups: [{ fieldKey: OWNER_FIELD }, { fieldKey: 'startAt', bucket: 'due' }], conditions: holds('status', 'in', [PLANNED_STATUS]) }),
            columns: [
                { key: 'overdue', label: 'Overdue', alert: true, cell: (row) => (row.keys[1]?.value === OVERDUE_BUCKET ? counted(row) : null) },
                { key: 'activities', label: 'Open activities', cell: counted },
            ],
        },
        { module: 'tickets', periodField: null, definition: byOwner({ conditions: holds('ticketStatus', 'not_in', TICKET_CLOSED_STATUSES) }), columns: [{ key: 'tickets', label: 'Open tickets', cell: counted }] },
        {
            module: 'opportunities',
            periodField: null,
            definition: byOwner({ conditions: holds('salesStage', 'not_in', CLOSED_SALES_STAGES) }),
            columns: [{ key: 'deals', label: 'Open deals', cell: counted }],
        },
    ],
};

/** One column's figures: the rows of its summary, as its `cell` reads them. */
export interface ColumnRows {
    cell: Column['cell'];
    rows: readonly SummaryRow[];
}

/** The people a summary row is of: an Assigned To can hold several, each named in its label. */
function ownersOfRow(row: SummaryRow): { username: string; name: string }[] {
    const key = row.keys[0];
    if (!key?.value) return [];
    const usernames = key.value.split(',').map((v) => v.trim()).filter(Boolean);
    const names = key.label.split(',').map((v) => v.trim());
    return usernames.map((username, i) => ({ username, name: (names.length === usernames.length && names[i]) || username }));
}

/**
 * The board's people (pure): every person a column counts something for, and the picked people (`seeds`) even with
 * nothing, each with one cell per column. Largest first column first, then the next columns, then by name.
 */
export function tallyTeam(columns: readonly ColumnRows[], seeds: readonly { username: string; name: string }[]): TeamPerson[] {
    const people = new Map<string, TeamPerson>();
    const personOf = ({ username, name }: { username: string; name: string }) => {
        const key = username.toLowerCase();
        const person = people.get(key) ?? { username, name, cells: columns.map(() => ({ count: 0, value: 0 })) };
        people.set(key, person);
        return person;
    };
    seeds.forEach(personOf);
    columns.forEach(({ cell, rows }, index) => {
        for (const row of rows) {
            const add = cell(row);
            if (!add) continue;
            for (const owner of ownersOfRow(row)) {
                const target = personOf(owner).cells[index];
                target.count += add.count;
                target.value += add.value;
            }
        }
    });
    return [...people.values()].sort((a, b) => {
        for (let i = 0; i < columns.length; i += 1) {
            const diff = b.cells[i].value - a.cells[i].value;
            if (diff !== 0) return diff;
        }
        return a.name.localeCompare(b.name);
    });
}

/** The people the page is narrowed to, by name: they are listed even with nothing to count. */
async function pickedPeople(owners: string[] | null): Promise<{ username: string; name: string }[]> {
    if (!owners) return [];
    const users = await prisma.user.findMany({ where: { username: { in: owners }, isActive: true }, select: { username: true, fullName: true } });
    return users.map((u) => ({ username: u.username, name: u.fullName.trim() || u.username }));
}

/** A board's columns and everyone it counts something for, before the widget cuts the list. */
export interface TeamTally {
    columns: TeamColumnDto[];
    /** Every person, the largest first column first. */
    everyone: TeamPerson[];
    narrowed: boolean;
}

/**
 * One board counted for the page's people and period, as the user may see it. 403 for a person the user may not pick; a
 * board none of whose modules their role lists has no columns.
 */
export async function tallyBoard(board: TeamBoard, people: PeopleChoice, period: Period, user: AuthUser): Promise<TeamTally> {
    const owners = ownersOf(people, user.username, reportsOf(user.username), hasAdminArea(user, ROLE_DASHBOARD_AREA));
    const queries = TEAM_BOARD_QUERIES[board].filter((query) => canDo(user, REPORT_QUERIES[query.module].permissionModule, 'list'));
    const [seeds, runs] = await Promise.all([
        pickedPeople(owners),
        Promise.all(
            queries.map(async (query) => {
                const { module, definition } = query;
                const { narrow, filters } = await widgetNarrowing({ module, definition }, { people, period, followsPeriod: query.periodField !== null, periodField: query.periodField }, user);
                const result = await runNarrowed(user, module, definition, 'list', narrow);
                return { query, filters, rows: result.kind === 'summary' ? result.rows : [] };
            }),
        ),
    ]);
    const columns = runs.flatMap(({ query, filters, rows }) =>
        query.columns.map((column) => ({
            dto: {
                key: column.key,
                label: column.label,
                module: REPORT_QUERIES[query.module].permissionModule,
                money: column.money ?? false,
                alert: column.alert ?? false,
                period: filters.period ? { from: filters.period.from, to: filters.period.to, label: filters.period.label } : null,
            } satisfies TeamColumnDto,
            cell: column.cell,
            rows,
        })),
    );
    return { columns: columns.map((column) => column.dto), everyone: tallyTeam(columns, seeds), narrowed: runs.some((run) => run.filters.people) };
}

/** The profile photos of `usernames`, by username in lower case. */
export async function photosOf(usernames: string[]): Promise<Map<string, string | null>> {
    if (usernames.length === 0) return new Map();
    const users = await prisma.user.findMany({ where: { username: { in: usernames } }, select: { username: true, photo: { select: { id: true } } } });
    return new Map(users.map((u) => [u.username.toLowerCase(), photoUrlOf(u.photo?.id)]));
}

/** One team widget for the page's people and period: its first people, and how many more there are. */
export async function loadTeamBoard(body: unknown, user: AuthUser): Promise<TeamBoardDto> {
    const { board, people, period } = teamBoardSchema.parse(body);
    const { columns, everyone, narrowed } = await tallyBoard(board, people, period, user);
    const listed = everyone.slice(0, TEAM_BOARD_ROWS);
    const photos = await photosOf(listed.map((person) => person.username));
    return {
        board,
        columns,
        people: listed.map((person) => ({ ...person, photoUrl: photos.get(person.username.toLowerCase()) ?? null })),
        more: Math.max(0, everyone.length - TEAM_BOARD_ROWS),
        narrowed,
    };
}
