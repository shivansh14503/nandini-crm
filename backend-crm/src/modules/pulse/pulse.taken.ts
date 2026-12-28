import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { BACKGROUND_KEYS } from '../audit/auditUsers.js';
import { inJsonList } from '../shared/listQuery/criteriaSql.js';
import { momentOf } from './pulse.events.js';
import { recordNames } from './pulse.records.js';
import type { PulseMoment, PulseTaken, PulseTakenCounts, PulseTakenKind, PulseTakenThing } from './pulse.types.js';

/**
 * What people took out of the CRM (Pulse, CRM-731), from the audit log: exported files, PDFs of records and pages they
 * printed (pulse.prints.ts). An admin who was signed in as somebody else took it themselves. Not what the CRM did by
 * itself, nor files of its own set-up (a PDF template, the diagnostics).
 */

const KINDS: Readonly<Record<string, PulseTakenKind>> = { EXPORT: 'export', PDF_GENERATED: 'pdf', PRINT: 'print' };
const ACTIONS: Readonly<Record<PulseTakenKind, string>> = { export: 'EXPORT', pdf: 'PDF_GENERATED', print: 'PRINT' };
/** What is exported besides the lists and reports: the audit log. */
const EXPORTED = ['ListExport', 'AuditExport'];

const PERSON = Prisma.sql`COALESCE([a].[impersonatedBy], [a].[changedBy])`;
const said = (path: string) => Prisma.sql`JSON_VALUE(CASE WHEN ISJSON([a].[changesJson]) = 1 THEN [a].[changesJson] END, ${Prisma.raw(`'$.${path}'`)})`;
const NAME = Prisma.sql`CASE [a].[action] WHEN 'EXPORT' THEN ${said('report')} WHEN 'PDF_GENERATED' THEN ${said('templateName')} END`;
/** Of a list, and of the audit log. */
const ROWS = Prisma.sql`CASE [a].[action] WHEN 'EXPORT' THEN TRY_CAST(COALESCE(${said('rows')}, ${said('rowCount')}) AS INT) END`;

const taken = (from: Date, to: Date): Prisma.Sql => Prisma.sql`
    [a].[action] IN ('EXPORT', 'PDF_GENERATED', 'PRINT') AND [a].[createdAt] >= ${from} AND [a].[createdAt] < ${to}
    AND ([a].[action] <> 'EXPORT' OR [a].[entityType] IN (${Prisma.join(EXPORTED)})) AND ([a].[source] IS NULL OR [a].[source] <> 'JOB')
    AND [a].[changedBy] NOT IN (${Prisma.join([...BACKGROUND_KEYS])})`;

/** The same thing taken by one person, how often. */
export interface TakenCount extends PulseTakenThing {
    username: string;
    count: number;
    rows: number;
}

/** What everybody took out between two moments, counted by person and thing. */
export async function takenCounts(from: Date, to: Date): Promise<TakenCount[]> {
    const rows = await prisma.$queryRaw<(Omit<TakenCount, 'kind'> & { action: string })[]>(Prisma.sql`
        SELECT [t].[username], [t].[action], [t].[module], [t].[name], COUNT(*) AS [count], ISNULL(SUM([t].[rows]), 0) AS [rows]
        FROM (SELECT ${PERSON} AS [username], [a].[action], [a].[module], ${NAME} AS [name], ${ROWS} AS [rows] FROM [dbo].[AuditLog] AS [a] WHERE ${taken(from, to)}) AS [t]
        GROUP BY [t].[username], [t].[action], [t].[module], [t].[name]`);
    return rows.map(({ action, ...row }) => ({ ...row, kind: KINDS[action] }));
}

export const isThing =
    (thing: PulseTakenThing) =>
    ({ kind, module, name }: PulseTakenThing): boolean =>
        kind === thing.kind && module === thing.module && name === thing.name;

/** How many of each kind. Pure. */
export const countKinds = (counts: readonly Pick<TakenCount, 'kind' | 'count'>[]): PulseTakenCounts => {
    const of = (kind: PulseTakenKind) => counts.reduce((sum, row) => sum + (row.kind === kind ? row.count : 0), 0);
    return { export: of('export'), pdf: of('pdf'), print: of('print') };
};

export interface TakenRow {
    id: bigint;
    at: Date;
    username: string;
    signedInAs: string | null;
    sessionId: string | null;
    kind: PulseTakenKind;
    module: string;
    name: string | null;
    rows: number | null;
    recordId: string | null;
}

export interface TakenWanted {
    usernames: readonly string[];
    /** Only what was taken in these sign-in sessions. */
    sessionIds?: readonly string[];
    kind?: PulseTakenKind;
    thing?: PulseTakenThing;
}

/** What `usernames` took out between two moments one by one, the newest first. */
export async function takenBetween({ usernames, sessionIds, kind, thing }: TakenWanted, from: Date, to: Date, { offset = 0, take }: { offset?: number; take: number }): Promise<TakenRow[]> {
    if (usernames.length === 0) return [];
    const only = [
        ...(sessionIds ? [inJsonList(Prisma.sql`[a].[sessionId]`, sessionIds)] : []),
        ...(kind ? [Prisma.sql`[a].[action] = ${ACTIONS[kind]}`] : []),
        ...(thing ? [Prisma.sql`[a].[action] = ${ACTIONS[thing.kind]}`, Prisma.sql`[a].[module] = ${thing.module}`, thing.name === null ? Prisma.sql`${NAME} IS NULL` : Prisma.sql`${NAME} = ${thing.name}`] : []),
    ];
    const rows = await prisma.$queryRaw<(Omit<TakenRow, 'kind'> & { action: string })[]>(Prisma.sql`
        SELECT [a].[id], [a].[createdAt] AS [at], ${PERSON} AS [username], CASE WHEN [a].[impersonatedBy] IS NOT NULL THEN [a].[changedBy] END AS [signedInAs],
            [a].[sessionId], [a].[action], [a].[module], ${NAME} AS [name], ${ROWS} AS [rows], CASE [a].[action] WHEN 'PDF_GENERATED' THEN [a].[entityId] WHEN 'PRINT' THEN ${said('recordId')} END AS [recordId]
        FROM [dbo].[AuditLog] AS [a]
        WHERE ${taken(from, to)} AND ${inJsonList(PERSON, usernames)} ${only.length ? Prisma.sql`AND ${Prisma.join(only, ' AND ')}` : Prisma.empty}
        ORDER BY [a].[id] DESC OFFSET ${offset} ROWS FETCH NEXT ${take} ROWS ONLY`);
    return rows.map(({ action, ...row }) => ({ ...row, kind: KINDS[action] }));
}

/** The same as `viewer` may read it: a record they can't open has no name. */
export async function presentTaken(rows: readonly TakenRow[], viewer: AuthUser): Promise<(Omit<PulseTaken, 'person'> & { username: string })[]> {
    const names = await recordNames(
        rows.flatMap(({ module, recordId }) => (recordId ? [{ module, id: recordId }] : [])),
        viewer,
    );
    return rows.map(({ id, at, recordId, sessionId, ...row }) => ({ ...row, id: String(id), at: at.toISOString(), record: recordId ? names(row.module, recordId) : null }));
}

/** What `presentTaken` tells, among the other things they did. Where it was taken from is told even without a record: a list, a report. */
export const takenMoment = ({ kind, id, at, name, module, record }: Omit<PulseTaken, 'person'>): PulseMoment => momentOf(kind, id, new Date(at), { text: name, record: record ?? { module, id: null, name: null } });
