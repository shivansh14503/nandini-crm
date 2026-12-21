import type { MergeModule } from './recordMerge.modules.js';

/**
 * The links a record merge moves from the loser to the survivor (admin plan DAT-02, system-design §3.12, the
 * relation table of the build spec §4.5), and the SQL that moves them and moves them back. Pure: statement text and
 * parameters only, unit tested in recordMerge.relations.test.ts.
 *
 * Every move is one `UPDATE … OUTPUT … INTO [RecordMergeMove]`, so a row linked to the loser between a log and an
 * update can't move without being logged. No relation filters `isDeleted`: a soft-deleted child moves too, or a later
 * restore of it would point at the hidden loser. Each moved row's denormalised label is set in the same statement (old
 * value in `oldName` / `oldCode`), because the name sync skips deleted rows.
 */

export type MoveKind = 'repoint' | 'deleted' | 'field' | 'json' | 'text';

export interface RelationSpec {
    /** `<Table>.<column>`: the key of the merge's counts. */
    key: string;
    /** What the preview calls it. */
    label: string;
    table: string;
    /** The id column (`relatedId` / `recordId` for a polymorphic link). */
    column: string;
    kind: 'fk' | 'poly';
    /** Poly: the column naming the module, and the value it holds for this module. */
    moduleColumn?: string;
    moduleValue?: string;
    /** The denormalised label column set to the survivor's final label (old value in `oldName`). */
    labelColumn?: string;
    /** The denormalised code column set to the survivor's code (old value in `oldCode`). */
    codeColumn?: string;
    /** False for tables without `updatedAt`, and for BookingLink (its `updatedAt` is the link's version in slot tokens). */
    updatedAt: boolean;
    /** Rows colliding with a survivor row on a unique key are deleted first (`deleted` manifest rows). */
    dedupe?: 'attendee' | 'loggedEmail';
    /** Organization.parentOrganizationId: never point the survivor at itself. */
    notSurvivor?: boolean;
    /** Activity.relatedId of a lead: may leave the loser's open follow-up where it is (follow-up activities switched off). */
    followUp?: boolean;
}

const fk = (table: string, column: string, label: string, extra: Partial<RelationSpec> = {}): RelationSpec => ({
    key: `${table}.${column}`,
    label,
    table,
    column,
    kind: 'fk',
    updatedAt: true,
    ...extra,
});

const activityRelated = (module: MergeModule): RelationSpec => ({
    key: 'Activity.relatedId',
    label: 'Activities (related to)',
    table: 'Activity',
    column: 'relatedId',
    kind: 'poly',
    moduleColumn: 'relatedModule',
    moduleValue: module,
    labelColumn: 'relatedTo',
    codeColumn: 'relatedCode',
    updatedAt: true,
    ...(module === 'leads' ? { followUp: true } : {}),
});

const bookingLink = (module: MergeModule): RelationSpec => ({
    key: 'BookingLink.relatedId',
    label: 'Booking links',
    table: 'BookingLink',
    column: 'relatedId',
    kind: 'poly',
    moduleColumn: 'relatedModule',
    moduleValue: module,
    updatedAt: false,
});

const loggedEmails = (module: 'leads' | 'contacts'): RelationSpec => ({
    key: 'LoggedEmailLink.recordId',
    label: 'Logged emails',
    table: 'LoggedEmailLink',
    column: 'recordId',
    kind: 'poly',
    moduleColumn: 'module',
    moduleValue: module,
    updatedAt: false,
    dedupe: 'loggedEmail',
});

/**
 * The id links of each module, in the order they move (§4.5). EntityEmail rows are not here: `planEmailMerge` picks
 * which ones move (by id). ActivitySeries templates (`json`) and name-only links (`text`) have their own statements.
 */
export const RELATIONS: Record<MergeModule, readonly RelationSpec[]> = {
    organizations: [
        fk('Contact', 'organizationId', 'Contacts', { labelColumn: 'organizationName' }),
        fk('Organization', 'parentOrganizationId', 'Child organizations', { labelColumn: 'memberOf', notSurvivor: true }),
        fk('Opportunity', 'organizationId', 'Opportunities', { labelColumn: 'organizationName' }),
        fk('Quotation', 'organizationId', 'Quotations', { labelColumn: 'organizationName' }),
        fk('Ticket', 'organizationId', 'Tickets', { labelColumn: 'organizationName' }),
        fk('Contract', 'organizationId', 'Contracts', { labelColumn: 'organizationName' }),
        fk('DevelopmentProject', 'organizationId', 'Development Projects', { labelColumn: 'organizationName' }),
        fk('Activity', 'organizationId', 'Activities (organization)', { labelColumn: 'organizationName' }),
        activityRelated('organizations'),
        fk('Lead', 'convertedOrganizationId', 'Converted leads'),
        // The serials stored from Closed Won opportunities (CRM-392): no unique key, so they move as they are.
        fk('OrganizationTallySerial', 'organizationId', 'Tally serials'),
        bookingLink('organizations'),
    ],
    contacts: [
        fk('Opportunity', 'contactId', 'Opportunities', { labelColumn: 'contact' }),
        fk('Quotation', 'contactId', 'Quotations', { labelColumn: 'contact' }),
        fk('Ticket', 'contactId', 'Tickets', { labelColumn: 'contact' }),
        fk('Contract', 'contactId', 'Contracts', { labelColumn: 'contact' }),
        fk('DevelopmentProject', 'contactId', 'Development Projects', { labelColumn: 'contact' }),
        fk('Activity', 'contactId', 'Activities (contact)', { labelColumn: 'contact' }),
        activityRelated('contacts'),
        fk('ActivityAttendee', 'contactId', 'Meeting attendances', { labelColumn: 'name', updatedAt: false, dedupe: 'attendee' }),
        fk('Lead', 'convertedContactId', 'Converted leads'),
        loggedEmails('contacts'),
        fk('BookingLinkBooking', 'contactId', 'Bookings', { updatedAt: false }),
        bookingLink('contacts'),
    ],
    leads: [activityRelated('leads'), loggedEmails('leads'), bookingLink('leads')],
};

/** The EntityEmail owner column of each module. */
export const EMAIL_OWNER_COLUMN: Record<MergeModule, 'leadId' | 'contactId' | 'organizationId'> = { leads: 'leadId', contacts: 'contactId', organizations: 'organizationId' };

/** A statement and its positional parameters (`@P1`…), for `$executeRawUnsafe` / `$queryRawUnsafe`. */
export interface Sql {
    sql: string;
    params: unknown[];
}

class Params {
    readonly values: unknown[] = [];
    private readonly seen = new Map<string, string>();
    /** `@Pn` of a named value (one parameter per name). */
    p(name: string, value: unknown): string {
        const known = this.seen.get(name);
        if (known) return known;
        this.values.push(value);
        const ref = `@P${this.values.length}`;
        this.seen.set(name, ref);
        return ref;
    }
}

const q = (name: string) => `[${name.replace(/]/g, '')}]`;
const table = (name: string) => `[dbo].${q(name)}`;
const nstr = (value: string) => `N'${value.replace(/'/g, "''")}'`;

const MOVE_COLUMNS = '[mergeId], [kind], [tableName], [rowId], [columnName], [oldValue], [newValue], [oldName], [oldCode], [rowJson]';

/** Rows the job moves per statement. */
export const MOVE_CHUNK = 500;

/** The values a repoint writes. */
export interface RepointValues {
    mergeId: string;
    survivorId: string;
    loserId: string;
    /** The survivor's final label (name) and code. */
    label: string;
    code: string;
    now: Date;
}

/** Conditions shared by the repoint and the count of a relation. */
function relationWhere(spec: RelationSpec, p: Params, loserRef: string, opts: { keepOpenFollowUp?: boolean; survivorId?: string }): string {
    const where = [`t.${q(spec.column)} = ${loserRef}`];
    if (spec.moduleColumn) where.push(`t.${q(spec.moduleColumn)} = ${p.p('module', spec.moduleValue)}`);
    if (spec.notSurvivor && opts.survivorId) where.push(`t.[id] <> ${p.p('survivor', opts.survivorId)}`);
    if (spec.followUp && opts.keepOpenFollowUp) where.push(`NOT (t.[origin] = N'followup' AND t.[status] = N'Planned' AND t.[isDeleted] = 0)`);
    if (spec.dedupe === 'attendee' && opts.survivorId) {
        where.push(`NOT EXISTS (SELECT 1 FROM [dbo].[ActivityAttendee] s WHERE s.[activityId] = t.[activityId] AND s.[contactId] = ${p.p('survivor', opts.survivorId)})`);
    }
    if (spec.dedupe === 'loggedEmail' && opts.survivorId) {
        where.push(
            `NOT EXISTS (SELECT 1 FROM [dbo].[LoggedEmailLink] s WHERE s.[emailId] = t.[emailId] AND s.[module] = t.[module] AND s.[recordId] = ${p.p('survivor', opts.survivorId)})`,
        );
    }
    return where.join(' AND ');
}

/**
 * Moves the loser's rows of one relation to the survivor and logs each one (`repoint`), with the label and code set in
 * the same statement. `top`: at most that many rows (job chunks; run again until it affects none). `keepOpenFollowUp`:
 * the loser's open follow-up activity stays on it (follow-up activities switched off and both leads hold one).
 */
export function repointSql(spec: RelationSpec, values: RepointValues, opts: { top?: number; keepOpenFollowUp?: boolean } = {}): Sql {
    const p = new Params();
    const mergeRef = p.p('merge', values.mergeId);
    const survivorRef = p.p('survivor', values.survivorId);
    const loserRef = p.p('loser', values.loserId);
    const set = [`t.${q(spec.column)} = ${survivorRef}`];
    if (spec.labelColumn) set.push(`t.${q(spec.labelColumn)} = ${p.p('label', values.label)}`);
    if (spec.codeColumn) set.push(`t.${q(spec.codeColumn)} = ${p.p('code', values.code)}`);
    if (spec.updatedAt) set.push(`t.[updatedAt] = ${p.p('now', values.now)}`);
    const oldName = spec.labelColumn ? `deleted.${q(spec.labelColumn)}` : 'NULL';
    const oldCode = spec.codeColumn ? `deleted.${q(spec.codeColumn)}` : 'NULL';
    const where = relationWhere(spec, p, loserRef, { keepOpenFollowUp: opts.keepOpenFollowUp, survivorId: values.survivorId });
    const top = opts.top ? ` TOP (${Math.max(1, Math.floor(opts.top))})` : '';
    const sql =
        `UPDATE${top} t SET ${set.join(', ')}\n` +
        `OUTPUT ${mergeRef}, N'repoint', ${nstr(spec.table)}, deleted.[id], ${nstr(spec.column)}, deleted.${q(spec.column)}, inserted.${q(spec.column)}, ${oldName}, ${oldCode}, NULL\n` +
        `INTO [dbo].[RecordMergeMove] (${MOVE_COLUMNS})\n` +
        `FROM ${table(spec.table)} t WHERE ${where}`;
    return { sql, params: p.values };
}

/**
 * Moves the chosen EntityEmail rows (by id) from the loser to the survivor, logged as `repoint` with the address in
 * `oldName`. Ids are passed as one JSON parameter.
 */
export function emailRepointSql(module: MergeModule, ids: readonly string[], values: Pick<RepointValues, 'mergeId' | 'survivorId' | 'loserId'>): Sql {
    const column = EMAIL_OWNER_COLUMN[module];
    const p = new Params();
    const mergeRef = p.p('merge', values.mergeId);
    const survivorRef = p.p('survivor', values.survivorId);
    const loserRef = p.p('loser', values.loserId);
    const idsRef = p.p('ids', JSON.stringify(ids));
    const sql =
        `UPDATE t SET t.${q(column)} = ${survivorRef}\n` +
        `OUTPUT ${mergeRef}, N'repoint', N'EntityEmail', deleted.[id], ${nstr(column)}, deleted.${q(column)}, inserted.${q(column)}, deleted.[email], NULL, NULL\n` +
        `INTO [dbo].[RecordMergeMove] (${MOVE_COLUMNS})\n` +
        `FROM [dbo].[EntityEmail] t WHERE t.${q(column)} = ${loserRef} AND t.[id] IN (SELECT [value] FROM OPENJSON(${idsRef}))`;
    return { sql, params: p.values };
}

/** One query counting the loser's rows of every relation of the module (`k` = relation key, `n` = rows). */
export function countSql(module: MergeModule, loserId: string, survivorId?: string): Sql {
    const p = new Params();
    const loserRef = p.p('loser', loserId);
    const parts = RELATIONS[module].map(
        (spec) => `SELECT ${nstr(spec.key)} AS [k], COUNT_BIG(*) AS [n] FROM ${table(spec.table)} t WHERE ${relationWhere(spec, p, loserRef, { survivorId: spec.notSurvivor ? survivorId : undefined })}`,
    );
    return { sql: parts.join('\nUNION ALL\n'), params: p.values };
}

// ── Name-only links (`text`) ─────────────────────────────────────────────────

export interface TextLinkSpec {
    key: string;
    label: string;
    table: string;
    column: string;
    updatedAt: boolean;
    /** Only live rows (`isDeleted = 0`). */
    liveOnly?: boolean;
    /** Extra condition (`t.` = the row); may use `@survivor` / `@merge` via `refs`. */
    where?: (refs: { survivor: string; merge: string }) => string;
}

/** Lead / Opportunity / Organization Partner Company naming the loser (a Customer-Type Partner organization). */
export const PARTNER_NAME_LINKS: readonly TextLinkSpec[] = [
    { key: 'Lead.partnerCompany', label: 'Leads naming it as Partner Company', table: 'Lead', column: 'partnerCompany', updatedAt: true },
    { key: 'Opportunity.partnerCompany', label: 'Opportunities naming it as Partner Company', table: 'Opportunity', column: 'partnerCompany', updatedAt: true },
    { key: 'Organization.partnerCompany', label: 'Organizations naming it as Partner Company', table: 'Organization', column: 'partnerCompany', updatedAt: true },
];

/** Live leads whose Organization Name is the loser's name (the Related tab links an organization to its leads by name). */
export const LEAD_ORGANIZATION_NAME_LINK: TextLinkSpec = {
    key: 'Lead.organizationName',
    label: 'Leads naming it as Organization',
    table: 'Lead',
    column: 'organizationName',
    updatedAt: true,
    liveOnly: true,
};

/**
 * Lead merge: the activities moved from the loser lead (and so already logged under this merge) that still carry the
 * organization name copied from it, with no organization link, get the survivor lead's organization name (owner
 * decision Q-lead-activity-labels).
 */
export const LEAD_ACTIVITY_ORGANIZATION_LABEL: TextLinkSpec = {
    key: 'Activity.organizationName',
    label: 'Activity organization labels',
    table: 'Activity',
    column: 'organizationName',
    updatedAt: true,
    where: ({ survivor, merge }) =>
        `t.[relatedModule] = N'leads' AND t.[relatedId] = ${survivor} AND t.[organizationId] IS NULL AND t.[id] IN (SELECT m.[rowId] FROM [dbo].[RecordMergeMove] m WHERE m.[mergeId] = ${merge} AND m.[tableName] = N'Activity' AND m.[columnName] = N'relatedId')`,
};

/** Rewrites `column = from` to `to` and logs each row (`text`). */
export function textLinkSql(spec: TextLinkSpec, values: { mergeId: string; survivorId: string; from: string; to: string; now: Date }): Sql {
    const p = new Params();
    const mergeRef = p.p('merge', values.mergeId);
    const toRef = p.p('to', values.to);
    const fromRef = p.p('from', values.from);
    const set = [`t.${q(spec.column)} = ${toRef}`];
    if (spec.updatedAt) set.push(`t.[updatedAt] = ${p.p('now', values.now)}`);
    const where = [`t.${q(spec.column)} = ${fromRef}`];
    if (spec.liveOnly) where.push('t.[isDeleted] = 0');
    if (spec.where) where.push(spec.where({ survivor: p.p('survivor', values.survivorId), merge: mergeRef }));
    const sql =
        `UPDATE t SET ${set.join(', ')}\n` +
        `OUTPUT ${mergeRef}, N'text', ${nstr(spec.table)}, deleted.[id], ${nstr(spec.column)}, deleted.${q(spec.column)}, inserted.${q(spec.column)}, NULL, NULL, NULL\n` +
        `INTO [dbo].[RecordMergeMove] (${MOVE_COLUMNS})\n` +
        `FROM ${table(spec.table)} t WHERE ${where.join(' AND ')}`;
    return { sql, params: p.values };
}

/** Counts the rows a name-only link would rename (the preview's warning). */
export function textLinkCountSql(spec: TextLinkSpec, from: string): Sql {
    const p = new Params();
    const where = [`t.${q(spec.column)} = ${p.p('from', from)}`];
    if (spec.liveOnly) where.push('t.[isDeleted] = 0');
    return { sql: `SELECT COUNT_BIG(*) AS [n] FROM ${table(spec.table)} t WHERE ${where.join(' AND ')}`, params: p.values };
}

// ── Series templates (`json`) ────────────────────────────────────────────────

export interface SeriesPatch {
    module: MergeModule;
    loserId: string;
    survivorId: string;
    /** The survivor's final label: organization name or contact name. */
    label: string;
}

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function attendeeKey(a: Record<string, unknown>): string {
    const text = (v: unknown) => (typeof v === 'string' ? v : '').trim();
    if (a.kind === 'user') return `user:${text(a.username).toLowerCase()}`;
    if (a.kind === 'contact') return `contact:${text(a.contactId)}`;
    return `email:${text(a.email).toLowerCase()}`;
}

/**
 * The series template (`ActivitySeries.templateJson`) with the loser's links pointed at the survivor, or null when it
 * holds none (or isn't JSON). Patches `relatedId` (when `relatedModule` is the module), the organization or contact
 * link and name, and contact attendees; then drops attendees that became the same person (first kept), or the next
 * occurrence insert would fail on the attendee unique index. There is no `relatedTo` / `relatedCode` key: occurrences
 * resolve those when created.
 */
export function patchSeriesTemplate(json: string, patch: SeriesPatch): string | null {
    let template: unknown;
    try {
        template = JSON.parse(json);
    } catch {
        return null;
    }
    if (!isObject(template)) return null;
    let changed = false;
    if (template.relatedModule === patch.module && template.relatedId === patch.loserId) {
        template.relatedId = patch.survivorId;
        changed = true;
    }
    if (patch.module === 'organizations' && template.organizationId === patch.loserId) {
        template.organizationId = patch.survivorId;
        template.organizationName = patch.label;
        changed = true;
    }
    if (patch.module === 'contacts') {
        if (template.contactId === patch.loserId) {
            template.contactId = patch.survivorId;
            template.contact = patch.label;
            changed = true;
        }
        if (Array.isArray(template.attendees)) {
            let touched = false;
            const attendees = template.attendees.map((a: unknown) => {
                if (isObject(a) && a.kind === 'contact' && a.contactId === patch.loserId) {
                    touched = true;
                    return { ...a, contactId: patch.survivorId, ...(a.name !== undefined ? { name: patch.label } : {}) };
                }
                return a;
            });
            if (touched) {
                const seen = new Set<string>();
                template.attendees = attendees.filter((a: unknown) => {
                    if (!isObject(a)) return true;
                    const key = attendeeKey(a);
                    if (seen.has(key)) return false;
                    seen.add(key);
                    return true;
                });
                changed = true;
            }
        }
    }
    return changed ? JSON.stringify(template) : null;
}

/** The series templates that may name the loser (no `isDeleted` filter, as for every relation). */
export function seriesCandidatesSql(loserId: string): Sql {
    return { sql: `SELECT [id], [templateJson] FROM [dbo].[ActivitySeries] WHERE [templateJson] LIKE @P1`, params: [`%"${loserId.replace(/[%_[\]]/g, '')}"%`] };
}

/** Writes one patched template, logged as `json` (prior JSON in `rowJson`); skips it when it changed since it was read. */
export function seriesWriteSql(values: { mergeId: string; id: string; before: string; after: string; now: Date }): Sql {
    const sql =
        `UPDATE t SET t.[templateJson] = @P2, t.[updatedAt] = @P3\n` +
        `OUTPUT @P1, N'json', N'ActivitySeries', deleted.[id], N'templateJson', NULL, inserted.[templateJson], NULL, NULL, deleted.[templateJson]\n` +
        `INTO [dbo].[RecordMergeMove] (${MOVE_COLUMNS})\n` +
        `FROM [dbo].[ActivitySeries] t WHERE t.[id] = @P4 AND t.[templateJson] = @P5`;
    return { sql, params: [values.mergeId, values.after, values.now, values.id, values.before] };
}

// ── Undo ─────────────────────────────────────────────────────────────────────

/** `UPDATE` or, for a job chunk, `UPDATE TOP (n)` (allowed on `UPDATE … FROM` with an alias). */
const updateTop = (top: number | undefined) => (top ? `UPDATE TOP (${Math.max(1, Math.floor(top))})` : 'UPDATE');

/**
 * Moves a relation's rows back to the restored loser: the rows the merge logged that still point at the survivor
 * (rows moved elsewhere since stay, and are counted as drifted). A label goes back only where it still equals the
 * survivor's label at merge time. Logs nothing: the manifest is the merge's record. `top`: at most that many rows (job
 * chunks; a row moved back no longer points at the survivor, so the chunk is run again until it affects fewer).
 */
export function moveBackSql(
    spec: Pick<RelationSpec, 'table' | 'column' | 'moduleColumn' | 'moduleValue' | 'labelColumn' | 'codeColumn' | 'updatedAt'>,
    values: {
        mergeId: string;
        survivorId: string;
        mergedLabel: string;
        mergedCode: string;
        now: Date;
    },
    opts: { top?: number } = {},
): Sql {
    const p = new Params();
    const mergeRef = p.p('merge', values.mergeId);
    const survivorRef = p.p('survivor', values.survivorId);
    const set = [`t.${q(spec.column)} = m.[oldValue]`];
    if (spec.labelColumn) set.push(`t.${q(spec.labelColumn)} = CASE WHEN t.${q(spec.labelColumn)} = ${p.p('label', values.mergedLabel)} THEN m.[oldName] ELSE t.${q(spec.labelColumn)} END`);
    if (spec.codeColumn) set.push(`t.${q(spec.codeColumn)} = CASE WHEN t.${q(spec.codeColumn)} = ${p.p('code', values.mergedCode)} THEN m.[oldCode] ELSE t.${q(spec.codeColumn)} END`);
    if (spec.updatedAt) set.push(`t.[updatedAt] = ${p.p('now', values.now)}`);
    const where = [`t.${q(spec.column)} = ${survivorRef}`];
    if (spec.moduleColumn) where.push(`t.${q(spec.moduleColumn)} = ${p.p('module', spec.moduleValue)}`);
    const sql =
        `${updateTop(opts.top)} t SET ${set.join(', ')}\n` +
        `FROM ${table(spec.table)} t JOIN [dbo].[RecordMergeMove] m ON m.[rowId] = t.[id] AND m.[mergeId] = ${mergeRef} AND m.[kind] = N'repoint' AND m.[tableName] = ${nstr(spec.table)} AND m.[columnName] = ${nstr(spec.column)}\n` +
        `WHERE ${where.join(' AND ')}`;
    return { sql, params: p.values };
}

/** Puts back the `text` rows of one table and column still holding what the merge wrote (`top`: a job chunk). */
export function textBackSql(spec: Pick<TextLinkSpec, 'table' | 'column' | 'updatedAt'>, values: { mergeId: string; now: Date }, opts: { top?: number } = {}): Sql {
    const set = [`t.${q(spec.column)} = m.[oldValue]`];
    if (spec.updatedAt) set.push('t.[updatedAt] = @P2');
    const sql =
        `${updateTop(opts.top)} t SET ${set.join(', ')}\n` +
        `FROM ${table(spec.table)} t JOIN [dbo].[RecordMergeMove] m ON m.[rowId] = t.[id] AND m.[mergeId] = @P1 AND m.[kind] = N'text' AND m.[tableName] = ${nstr(spec.table)} AND m.[columnName] = ${nstr(spec.column)}\n` +
        `WHERE t.${q(spec.column)} = m.[newValue]`;
    return { sql, params: spec.updatedAt ? [values.mergeId, values.now] : [values.mergeId] };
}

/** Puts back the series templates still holding the JSON the merge wrote (`top`: a job chunk). */
export function seriesBackSql(values: { mergeId: string; now: Date }, opts: { top?: number } = {}): Sql {
    const sql =
        `${updateTop(opts.top)} t SET t.[templateJson] = m.[rowJson], t.[updatedAt] = @P2\n` +
        `FROM [dbo].[ActivitySeries] t JOIN [dbo].[RecordMergeMove] m ON m.[rowId] = t.[id] AND m.[mergeId] = @P1 AND m.[kind] = N'json' AND m.[tableName] = N'ActivitySeries'\n` +
        `WHERE t.[templateJson] = m.[newValue]`;
    return { sql, params: [values.mergeId, values.now] };
}

/** Every relation of a module whose rows a merge may have logged (`repoint`), EntityEmail aside. */
export function relationOf(module: MergeModule, tableName: string, columnName: string): RelationSpec | undefined {
    return RELATIONS[module].find((spec) => spec.table === tableName && spec.column === columnName);
}

/** The text-link specs by `Table.column`. */
export const TEXT_LINKS: readonly TextLinkSpec[] = [...PARTNER_NAME_LINKS, LEAD_ORGANIZATION_NAME_LINK, LEAD_ACTIVITY_ORGANIZATION_LABEL];

/** An attendee's reply order: the more definite reply is kept when two rows of one person collide. */
const RESPONSE_RANK: Record<string, number> = { accepted: 4, tentative: 3, declined: 2, needsAction: 1 };

/** Whether `candidate` is a more definite reply than `current`. */
export const moreDefiniteResponse = (candidate: string, current: string): boolean => (RESPONSE_RANK[candidate] ?? 0) > (RESPONSE_RANK[current] ?? 0);
