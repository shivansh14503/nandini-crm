/**
 * Duplicate rules (DAT-01): the possible duplicates a save went ahead with after the user confirmed them (or an
 * in-code policy accepted them) are kept on the save's own audit entry, as `_duplicatesAcknowledged`. Each service
 * merges the `acknowledged` list `enforceDuplicateRules` returns into its own CREATE / UPDATE / RESTORE entry, so a
 * lead conversion (organization and contact created in one transaction) attributes each list to the right record.
 */
export const DUPLICATES_ACKNOWLEDGED_KEY = '_duplicatesAcknowledged';

/** `{ _duplicatesAcknowledged: [...] }` to spread into an audit entry's `changes`, or nothing when none was acknowledged. */
export function ackChanges(acknowledged: readonly unknown[]): Record<string, unknown> {
    return acknowledged.length > 0 ? { [DUPLICATES_ACKNOWLEDGED_KEY]: acknowledged } : {};
}

/** A RESTORE entry's `changes`: only the acknowledged duplicates (a restore changes no field), else none. */
export function restoreAckChanges(acknowledged: readonly unknown[]): Record<string, unknown> | undefined {
    return acknowledged.length > 0 ? { [DUPLICATES_ACKNOWLEDGED_KEY]: acknowledged } : undefined;
}

/**
 * A record's trail as served to a reader who isn't an audit admin: each `_duplicatesAcknowledged` item keeps its rule,
 * module, field and value but loses the matched record's `id` and `code`. Whether the saver could open that record
 * says nothing about the reader (and entries written before the `visible` flag kept them for every match). Pure.
 */
export function redactAcknowledgedIds(changes: unknown): unknown {
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return changes;
    const list = (changes as Record<string, unknown>)[DUPLICATES_ACKNOWLEDGED_KEY];
    if (!Array.isArray(list)) return changes;
    const redacted = list.map((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
        const { id: _id, code: _code, ...rest } = item as Record<string, unknown>;
        return rest;
    });
    return { ...(changes as Record<string, unknown>), [DUPLICATES_ACKNOWLEDGED_KEY]: redacted };
}
