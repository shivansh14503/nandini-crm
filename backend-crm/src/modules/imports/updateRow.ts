import { diffRecords } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { runWithDuplicatePolicy } from '../duplicates/duplicatePolicy.js';
import type { ModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import { CONVERTED_STATUS } from '../leads/lead.validator.js';
import type { MassModuleKey } from '../mass-actions/massAction.modules.js';
import { MASS_RUNTIME } from '../mass-actions/massAction.registry.js';
import { mergedCustomFields, withLeadStatus } from '../mass-actions/massUpdatePatch.js';
import { runWithQuietNotifications } from '../notifications/notification.quiet.js';
import type { ImportEntity } from './import.processor.js';
import { buildImportPayload, splitDateTime } from './importValues.js';
import type { ImportMatchBy } from './importMatch.js';

/**
 * Import update mode (DAT-04 PR B): turns a row into the patch an edit of the matched record sends through its
 * module's service, so an update can change exactly what the edit form can, with the same rules, duplicate checks
 * and audit entries (source IMPORT, request id = the import id: the undo reads them back).
 *
 * A blank cell keeps the current value (only filled cells are sent; nothing is defaulted), the match key is never
 * written back, and custom fields are laid over the record's current ones.
 */

/** Cells an import never sends to an edit: a Customer Response records a follow-up, which an import can't confirm. */
const REFUSED_FIELDS: Partial<Record<ImportEntity, Readonly<Record<string, string>>>> = {
    leads: { customerResponse: 'Customer Response', followUpDecision: 'Follow-up decision' },
    opportunities: { customerResponse: 'Customer Response', followUpDecision: 'Follow-up decision' },
};

/** The field the match key came from, left out of the patch (an email key would replace the record's other addresses). */
const KEY_FIELDS: Record<ImportMatchBy, readonly string[]> = {
    number: [],
    email: ['emailAddress', 'corporateEmails', 'email'],
    mobile: ['mobile'],
};

/** '18' → '18%' (spreadsheets often drop the percent sign), as the product create path does. */
const normalizeTaxRate = (value: string | undefined) => (value && /^\d+$/.test(value.trim()) ? `${value.trim()}%` : value);

export interface UpdatePatch {
    /** Built-in fields to change (form shape). */
    patch: Record<string, unknown>;
    /** Custom fields to change (laid over the record's current ones at write time). */
    customFields: Record<string, unknown>;
}

/** The row's edit, or a 400 naming what an import can't change. Pure. */
export function buildUpdatePatch(entity: ImportEntity, fieldConfig: ModuleFieldConfig, values: Record<string, string>, by: ImportMatchBy): UpdatePatch {
    const cells = { ...values };
    for (const key of KEY_FIELDS[by]) delete cells[key];
    if (entity === 'products' && cells.taxRate) cells.taxRate = normalizeTaxRate(cells.taxRate) ?? '';
    const { payload, customFields } = buildImportPayload(fieldConfig, cells);

    const refused = REFUSED_FIELDS[entity] ?? {};
    const blocked = Object.keys(refused).filter((key) => key in payload);
    if (blocked.length) throw HttpError.badRequest(`${blocked.map((key) => refused[key]).join(', ')} can't be changed by import.`, blocked.map((key) => ({ path: [key], message: `${refused[key]} can't be changed by import.` })));
    if (entity === 'leads' && payload.status === CONVERTED_STATUS) {
        throw HttpError.badRequest('A lead is converted from its record, not by import.', [{ path: ['status'], message: 'A lead is converted from its record, not by import.' }]);
    }

    // Date-time cells come as one value; the forms keep the date and the time apart.
    if ((entity === 'leads' || entity === 'opportunities') && 'nextFollowupDate' in payload) {
        const next = splitDateTime(payload.nextFollowupDate);
        payload.nextFollowupDate = next.date;
        if (next.time) payload.nextFollowupTime = next.time;
    }
    if (entity === 'tickets' && 'dueDate' in payload) {
        const due = splitDateTime(payload.dueDate);
        if (due.date) payload.dueDate = `${due.date}T${due.time ?? '18:00'}`;
    }
    return { patch: payload, customFields };
}

/** What an update row did. */
export type UpdateOutcome = 'updated' | 'unchanged';

/** The record's service: read it as the importer sees it, then edit it. */
interface RecordService {
    getById(id: string, user: AuthUser): Promise<unknown>;
    update(id: string, patch: Record<string, unknown>, user: AuthUser): Promise<unknown>;
}

/** The module's service. Only for entities that offer a match key (IMPORT_MATCH_KEYS), which all have a mass runtime. */
export const updateServiceFor = (entity: ImportEntity): RecordService => MASS_RUNTIME[entity as MassModuleKey].service as unknown as RecordService;

/**
 * Edits the matched record through its service, without a bell notification, with the duplicate rules checked only for
 * the match fields the row changes (a Warn hit fails the row: an import can't confirm it). Whether the record changed
 * is read from the record before and after the save (the write always happens; nothing is skipped on a guess).
 * A record deleted since it was matched answers 404, left to the caller.
 */
export async function writeUpdate(entity: ImportEntity, id: string, built: UpdatePatch, user: AuthUser, service: RecordService = updateServiceFor(entity)): Promise<UpdateOutcome> {
    const before = (await service.getById(id, user)) as Record<string, unknown>;
    const patch: Record<string, unknown> = { ...built.patch };
    if (Object.keys(built.customFields).length > 0) patch.customFields = mergedCustomFields(before, built.customFields);
    if (Object.keys(patch).length === 0) return 'unchanged';
    await runWithQuietNotifications(() =>
        runWithDuplicatePolicy({ updateMode: 'changedOnly', onWarn: 'refuse' }, () => service.update(id, withLeadStatus(entity, before, patch), user)),
    );
    const after = (await service.getById(id, user)) as Record<string, unknown>;
    return Object.keys(diffRecords(before, after)).length > 0 ? 'updated' : 'unchanged';
}
