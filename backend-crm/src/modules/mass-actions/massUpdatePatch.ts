/**
 * Patches that edit a record through its module's service without side effects the caller didn't ask for. Shared by
 * Mass Update (DAT-03, massAction.runner.ts) and import updates (DAT-04, imports/updateRow.ts).
 */

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * The patch a lead edit needs to change only what was asked: the lead service moves a New lead to In Process on any
 * edit without `status`, so the lead's own status is sent back unchanged (unless the patch sets one).
 */
export function withLeadStatus(module: string, record: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
    if (module !== 'leads' || 'status' in patch) return patch;
    const status = text(record.status);
    return status ? { ...patch, status } : patch;
}

/** The record's custom fields with `changes` laid over them: a service replaces the whole bag, so the others are sent back. */
export function mergedCustomFields(record: Record<string, unknown>, changes: Record<string, unknown>): Record<string, unknown> {
    const current = record.customFields && typeof record.customFields === 'object' ? (record.customFields as Record<string, unknown>) : {};
    return { ...current, ...changes };
}
