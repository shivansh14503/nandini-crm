import { contactPrimaryLockKey, contactInclude, resolveOrganization } from '../../contacts/contact.service.js';
import { toContactData, toContactDto } from '../../contacts/contact.mapper.js';
import { contactInputSchema } from '../../contacts/contact.validator.js';
import { checkModulePayload } from '../../form-configs/customFieldValidator.js';
import { assertAssigneeValid } from '../../shared/accessControl.js';
import type { MergeIssue } from '../recordMerge.fields.js';
import { emailRowsOf, type MergeAdapter, type MergeRow } from './types.js';

type ContactRow = Parameters<typeof toContactDto>[0];

const orgLabel = (row: Record<string, unknown>) => String(row.organizationName ?? '').trim();

/** Contacts: different organizations (the Organization pick decides), and a primary contact that leaves its organization. */
export function contactChecks(survivor: Record<string, unknown>, loser: Record<string, unknown>): { blockers: MergeIssue[]; warnings: MergeIssue[] } {
    const warnings: MergeIssue[] = [];
    const sOrg = (survivor.organizationId as string | null) ?? null;
    const lOrg = (loser.organizationId as string | null) ?? null;
    const differ = sOrg !== lOrg || (!sOrg && orgLabel(survivor).toLowerCase() !== orgLabel(loser).toLowerCase());
    if (differ && (orgLabel(survivor) || orgLabel(loser))) {
        warnings.push({ code: 'DIFFERENT_ORGANIZATIONS', message: `The contacts belong to different organizations (${orgLabel(survivor) || 'none'} / ${orgLabel(loser) || 'none'}). The Organization pick decides.`, field: 'organization' });
        if (loser.isPrimaryContact === true && lOrg) {
            warnings.push({ code: 'PRIMARY_CONTACT_LOST', message: `If the merged contact keeps ${orgLabel(survivor) || 'no organization'}, ${orgLabel(loser)} will have no primary contact.`, field: 'organization' });
        }
    }
    return { blockers: [], warnings };
}

export const contactMergeAdapter: MergeAdapter = {
    module: 'contacts',
    entity: 'contact',
    model: 'contact',
    auditEntity: 'Contact',
    load: (db, id) => db.contact.findUnique({ where: { id }, include: contactInclude }) as Promise<MergeRow | null>,
    toDto: (row) => toContactDto(row as unknown as ContactRow) as unknown as Record<string, unknown>,
    emails: (row) => emailRowsOf(row.emailAddress),
    label: (row) => String(row.name ?? ''),
    code: (row) => String(row.contactCode ?? ''),
    async survivorData(tx, { merged, survivor, loser, user, fieldConfig, submitted }) {
        const input = contactInputSchema.parse(merged);
        input.customFields = checkModulePayload(fieldConfig, merged, input.customFields, {
            submittedKeys: submitted,
            previousCustomFields: (toContactDto(survivor as unknown as ContactRow).customFields ?? {}) as Record<string, unknown>,
        });
        // The organization must still be live (the loser's may have been deleted since the preview).
        const organization = await resolveOrganization(tx, input);
        const assignedTo =
            (await assertAssigneeValid(tx, input.assignedTo, { previous: survivor.assignedTo, inherited: loser.assignedTo, actor: user })) ?? (survivor.assignedTo as string);
        return { data: toContactData({ ...input, assignedTo }, organization) as Record<string, unknown>, ruleValues: { ...input } };
    },
    checks: (survivor, loser) => contactChecks(survivor, loser),
    // The primary-contact rule of either organization the merged contact may end up in.
    extraLocks: (survivor, loser) =>
        [survivor.organizationId, loser.organizationId].filter((id): id is string => typeof id === 'string' && id.length > 0).map(contactPrimaryLockKey),
};
