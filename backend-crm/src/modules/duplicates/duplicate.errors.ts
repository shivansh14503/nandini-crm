import { StatusCodes } from 'http-status-codes';
import type { prisma, TransactionClient } from '../../config/prisma.js';
import { HttpError, type ApiFieldError } from '../../utils/httpError.js';
import { shownNumberModules } from '../document-series/documentSeries.service.js';
import { FIELD_CATALOG } from './core/catalog.js';
import { issueAck, type AckContext } from './duplicateAck.js';
import { duplicateMessage, shownCode } from './duplicate.messages.js';
import type { AckEntry, DuplicateHit, DuplicateMatchDto, DuplicatePayload } from './duplicate.types.js';
import type { Decision } from './match/decide.js';

/**
 * Duplicate rules (DAT-01): the 409 a refused save answers. DUPLICATE_RECORD when anything blocks (no token; the warn
 * matches are still listed), else DUPLICATE_WARNING with a token covering every warn match found. `errors[]` has one
 * entry per refused field, so the form marks it. Matches the user can't open carry no id, code, name, organization or
 * owner.
 */

type Db = TransactionClient | typeof prisma;

/** Matches listed per rule in a 409 (the token still covers all of them). */
export const MATCHES_SHOWN_PER_RULE = 5;

/** A refused save: 409 with the matches. */
export class DuplicateError extends HttpError {
    readonly hits: DuplicateHit[];

    constructor(message: string, code: 'DUPLICATE_RECORD' | 'DUPLICATE_WARNING', errors: ApiFieldError[], duplicates: DuplicatePayload, hits: DuplicateHit[]) {
        super(message, StatusCodes.CONFLICT, { code, errors, duplicates });
        this.hits = hits;
    }
}

export const isDuplicateError = (err: unknown): err is DuplicateError => err instanceof DuplicateError;

/** Lower-cased username → full name (the username when blank). */
async function ownerNames(db: Db, usernames: (string | null)[]): Promise<Map<string, string>> {
    const wanted = [...new Set(usernames.filter((u): u is string => Boolean(u)))];
    if (wanted.length === 0) return new Map();
    const rows = await db.user.findMany({ where: { username: { in: wanted } }, select: { username: true, fullName: true } });
    return new Map(rows.map((r) => [r.username.toLowerCase(), r.fullName.trim() || r.username]));
}

export interface MatchContext {
    /** Document Series modules whose numbers are shown. */
    shown: ReadonlySet<string>;
    /** Lower-cased username → full name, for visible matches' owners. */
    owners: ReadonlyMap<string, string>;
}

/** What the module tables, messages and owners a list of hits needs: one read each. */
export async function matchContext(db: Db, hits: readonly DuplicateHit[]): Promise<MatchContext> {
    const shown = await shownNumberModules(db);
    const owners = await ownerNames(db, hits.filter((h) => h.visible).map((h) => h.target.assignedTo));
    return { shown, owners };
}

/** The client's view of one match: redacted when the user can't open the record. */
export function toMatchDto(hit: DuplicateHit, acknowledged: boolean, ctx: MatchContext): DuplicateMatchDto {
    const base: DuplicateMatchDto = {
        ref: hit.ref,
        ruleId: hit.rule.id,
        ruleLabel: hit.rule.label,
        action: hit.rule.action,
        acknowledged,
        field: hit.field,
        fieldLabel: FIELD_CATALOG[hit.subjectModule][hit.field]?.label ?? hit.rule.fieldSpec?.label ?? hit.field,
        method: hit.rule.method,
        value: hit.value,
        module: hit.target.module,
        matchedField: hit.target.matchedField,
        matchKind: hit.matchKind,
        visible: hit.visible,
    };
    if (!hit.visible) return base;
    return {
        ...base,
        score: hit.score ?? null,
        id: hit.target.id,
        code: shownCode(hit.target.module, hit.target.code, ctx.shown),
        name: hit.target.name,
        organizationName: hit.target.organizationName,
        ownerName: hit.target.assignedTo ? (ctx.owners.get(hit.target.assignedTo.toLowerCase()) ?? hit.target.assignedTo) : null,
    };
}

const ACTION_ORDER = { block: 0, warn: 1, allow: 2 } as const;

/** Matches as listed: blocks first, at most `perRule` per rule, and how many were left out. */
export function listMatches(hits: readonly DuplicateHit[], acknowledged: ReadonlySet<DuplicateHit>, ctx: MatchContext, perRule = MATCHES_SHOWN_PER_RULE) {
    const ordered = [...hits].sort((a, b) => ACTION_ORDER[a.rule.action] - ACTION_ORDER[b.rule.action]);
    const perRuleCount = new Map<string, number>();
    const matches: DuplicateMatchDto[] = [];
    let moreCount = 0;
    for (const hit of ordered) {
        const n = perRuleCount.get(hit.rule.id) ?? 0;
        perRuleCount.set(hit.rule.id, n + 1);
        if (n >= perRule) moreCount++;
        else matches.push(toMatchDto(hit, acknowledged.has(hit), ctx));
    }
    return { matches, moreCount };
}

/** The audit record of acknowledged matches (`_duplicatesAcknowledged`). */
export function toAckEntries(hits: readonly DuplicateHit[], shown: ReadonlySet<string>): AckEntry[] {
    return hits.map((hit) => ({
        ruleId: hit.rule.id,
        module: hit.target.module,
        // A record the saver can't open is never named, here as in the 409.
        id: hit.visible ? hit.target.id : null,
        code: hit.visible ? shownCode(hit.target.module, hit.target.code, shown) : null,
        visible: hit.visible,
        field: hit.field,
        value: hit.value,
    }));
}

/**
 * The 409 for a refused save. `hits` are every block / warn match found (the token covers every warn match, so a
 * resubmit isn't refused for one left out of the list).
 */
export async function duplicateError(db: Db, hits: readonly DuplicateHit[], decision: Decision<DuplicateHit>, ack: AckContext): Promise<DuplicateError> {
    const ctx = await matchContext(db, hits);
    const refused = [...decision.blocks, ...decision.unackedWarns];
    const blocked = decision.blocks.length > 0;
    const warnRefs = hits.filter((h) => h.rule.action === 'warn').map((h) => h.ref);
    const token = blocked ? null : issueAck(ack, warnRefs);
    const code = blocked || !token ? 'DUPLICATE_RECORD' : 'DUPLICATE_WARNING';

    // One error per refused field: its first match's message, plus how many more.
    const byField = new Map<string, DuplicateHit[]>();
    for (const hit of refused) byField.set(hit.field, [...(byField.get(hit.field) ?? []), hit]);
    const errors: ApiFieldError[] = [...byField].map(([field, list]) => {
        const first = duplicateMessage(list[0], ctx.shown);
        // A custom field is `customFields.<key>` on the form (CRM-462).
        const path = list[0].rule.fieldSpec?.custom ? ['customFields', field] : [field];
        return { message: list.length > 1 ? `${first} (and ${list.length - 1} more)` : first, path };
    });

    const blockOrWarn = hits.filter((h) => h.rule.action !== 'allow');
    const { matches, moreCount } = listMatches(blockOrWarn, new Set(decision.acknowledged), ctx);
    const payload: DuplicatePayload = { ackToken: token?.token ?? null, expiresAt: token?.expiresAt ?? null, matches, moreCount };
    return new DuplicateError(errors[0]?.message ?? 'This record looks like one that already exists.', code, errors, payload, [...hits]);
}
