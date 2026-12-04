import { HttpError } from '../../utils/httpError.js';
import { MAX_EMAILS_PER_RECORD } from '../shared/entityEmails.js';

/**
 * The email rows of a record merge (admin plan DAT-02, system-design §3.12). Pure, unit tested in
 * recordMerge.emails.test.ts. Rows move by id (never `replaceEmails`, which deletes and re-inserts with new ids), so
 * their verification results go with them and undo can move them back.
 */

export interface MergeEmailRow {
    id: string;
    email: string;
    isPrimary: boolean;
    isOptedOut: boolean;
    isInvalidBounce: boolean;
    sortOrder: number;
    verificationStatus?: string | null;
}

/** A column change on one EntityEmail row (a `field` manifest row: the old value is kept for undo). */
export interface EmailFieldChange {
    id: string;
    column: 'isPrimary' | 'sortOrder' | 'isOptedOut' | 'isInvalidBounce';
    oldValue: boolean | number;
    newValue: boolean | number;
}

export interface EmailMergePlan {
    /** Loser rows to move to the survivor, by id. */
    move: string[];
    /** Loser rows whose address the survivor already holds: deleted (`deleted` manifest rows), with the survivor row they merge into. */
    remove: { row: MergeEmailRow; into: string }[];
    /** Loser rows left on the loser (`leaveOnLoser`). */
    leave: string[];
    /** Flag, primary and order changes on survivor and moved rows. */
    changes: EmailFieldChange[];
    /** The survivor's email rows after the merge, in order (the duplicate rules check these addresses). */
    final: MergeEmailRow[];
}

const addressKey = (email: string) => email.trim().toLowerCase();

/**
 * Plans the email part of a merge:
 * - loser rows in `leaveOnLoser` stay on the loser (hidden with it, back on undo);
 * - a loser row whose address the survivor holds is deleted, and the survivor's row takes the OR of its opt-out and
 *   bounce flags (an opt-out is never lost);
 * - the other loser rows move, not primary, ordered after the survivor's rows;
 * - the primary is `primaryId` (a final row), else the survivor's primary, else the first moved row.
 * 400 for an unknown id, 409 TOO_MANY_EMAILS when the final list is over `MAX_EMAILS_PER_RECORD`.
 */
export function planEmailMerge(
    survivorRows: readonly MergeEmailRow[],
    loserRows: readonly MergeEmailRow[],
    options: { leaveOnLoser?: readonly string[]; primaryId?: string | null } = {},
): EmailMergePlan {
    const survivor = [...survivorRows].sort((a, b) => a.sortOrder - b.sortOrder);
    const loser = [...loserRows].sort((a, b) => a.sortOrder - b.sortOrder);
    const loserIds = new Set(loser.map((row) => row.id));
    const leave = new Set(options.leaveOnLoser ?? []);
    for (const id of leave) {
        if (!loserIds.has(id)) throw new HttpError('An email to leave on the merged record is not one of its emails.', 400, { code: 'VALIDATION_ERROR', errors: [{ message: 'Unknown email.', path: ['emails', 'leaveOnLoser'] }] });
    }
    const byAddress = new Map(survivor.map((row) => [addressKey(row.email), row]));
    const changes: EmailFieldChange[] = [];
    const change = (row: MergeEmailRow, column: EmailFieldChange['column'], newValue: boolean | number) => {
        const oldValue = row[column];
        if (oldValue === newValue) return;
        const existing = changes.find((c) => c.id === row.id && c.column === column);
        if (existing) existing.newValue = newValue;
        else changes.push({ id: row.id, column, oldValue, newValue });
    };

    const remove: EmailMergePlan['remove'] = [];
    const moved: MergeEmailRow[] = [];
    const flags = new Map(survivor.map((row) => [row.id, { isOptedOut: row.isOptedOut, isInvalidBounce: row.isInvalidBounce }]));
    for (const row of loser) {
        if (leave.has(row.id)) continue;
        const into = byAddress.get(addressKey(row.email));
        if (into) {
            remove.push({ row, into: into.id });
            const f = flags.get(into.id)!;
            f.isOptedOut ||= row.isOptedOut;
            f.isInvalidBounce ||= row.isInvalidBounce;
            continue;
        }
        moved.push(row);
    }
    for (const row of survivor) {
        const f = flags.get(row.id)!;
        change(row, 'isOptedOut', f.isOptedOut);
        change(row, 'isInvalidBounce', f.isInvalidBounce);
    }

    const final = [...survivor, ...moved];
    if (final.length > MAX_EMAILS_PER_RECORD) {
        throw new HttpError(`The merged record would have ${final.length} emails; at most ${MAX_EMAILS_PER_RECORD} are allowed. Leave some on the merged record.`, 409, { code: 'TOO_MANY_EMAILS' });
    }
    const primaryId = options.primaryId ?? null;
    if (primaryId && !final.some((row) => row.id === primaryId)) {
        throw new HttpError('The primary email must be one of the merged record’s emails.', 400, { code: 'VALIDATION_ERROR', errors: [{ message: 'Unknown email.', path: ['emails', 'primaryId'] }] });
    }
    const primary = primaryId ?? survivor.find((row) => row.isPrimary)?.id ?? moved[0]?.id ?? null;
    const top = survivor.reduce((max, row) => Math.max(max, row.sortOrder), -1);
    moved.forEach((row, index) => change(row, 'sortOrder', top + 1 + index));
    for (const row of final) change(row, 'isPrimary', primary !== null && row.id === primary);

    const value = (row: MergeEmailRow): MergeEmailRow => {
        const out = { ...row };
        for (const c of changes) if (c.id === row.id) (out as unknown as Record<string, unknown>)[c.column] = c.newValue;
        return out;
    };
    return { move: moved.map((row) => row.id), remove, leave: [...leave], changes, final: final.map(value) };
}
