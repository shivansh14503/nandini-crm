import { resolveAddressPlaces } from '../../cities/cityAddresses.js';
import { checkModulePayload } from '../../form-configs/customFieldValidator.js';
import { leadInclude } from '../../leads/lead.service.js';
import { toLeadData, toLeadDto } from '../../leads/lead.mapper.js';
import { CONVERTED_STATUS, leadInputSchema } from '../../leads/lead.validator.js';
import { assertAssigneeValid } from '../../shared/accessControl.js';
import { resolveReferredBy } from '../../shared/referredBy.js';
import type { MergeIssue } from '../recordMerge.fields.js';
import { emailRowsOf, type MergeAdapter, type MergeRow } from './types.js';

type LeadRow = Parameters<typeof toLeadDto>[0];

/** Leads: a converted lead may only survive; two converted leads are refused (owner decisions D1 / D2). */
export function leadChecks(survivor: Record<string, unknown>, loser: Record<string, unknown>): { blockers: MergeIssue[]; warnings: MergeIssue[] } {
    const blockers: MergeIssue[] = [];
    const sConverted = survivor.status === CONVERTED_STATUS;
    const lConverted = loser.status === CONVERTED_STATUS;
    if (sConverted && lConverted) blockers.push({ code: 'MERGE_BOTH_CONVERTED', message: 'Both leads are converted. Merge their contacts or organizations instead.' });
    else if (lConverted) blockers.push({ code: 'MERGE_CONVERTED_LOSER', message: 'A converted lead can only be kept. Keep the converted lead and merge the other one into it.' });
    return { blockers, warnings: [] };
}

export const leadMergeAdapter: MergeAdapter = {
    module: 'leads',
    entity: 'lead',
    model: 'lead',
    auditEntity: 'Lead',
    load: (db, id) => db.lead.findUnique({ where: { id }, include: leadInclude }) as Promise<MergeRow | null>,
    toDto: (row) => toLeadDto(row as unknown as LeadRow) as unknown as Record<string, unknown>,
    emails: (row) => emailRowsOf(row.emailAddress),
    label: (row) => String(row.name ?? ''),
    code: (row) => String(row.leadCode ?? ''),
    async survivorData(tx, { merged, groupSides, survivor, loser, user, fieldConfig, submitted }) {
        const input = leadInputSchema.parse(merged);
        input.customFields = checkModulePayload(fieldConfig, merged, input.customFields, {
            submittedKeys: submitted,
            previousCustomFields: (toLeadDto(survivor as unknown as LeadRow).customFields ?? {}) as Record<string, unknown>,
            clearInto: input,
        });
        // A Referred By the picked record already holds stays (a legacy typed name, or a referral since made Inactive).
        const source = groupSides.leadSource === 'loser' ? loser : survivor;
        Object.assign(input, await resolveReferredBy(tx, input, { referredBy: source.referredBy as string | null, referredById: source.referredById as string | null }));
        // Either record's owner may be kept (owner decision Q-owner, like a conversion's inherited owner).
        const assignedTo =
            (await assertAssigneeValid(tx, input.assignedTo, { previous: survivor.assignedTo, inherited: loser.assignedTo, actor: user })) ?? (survivor.assignedTo as string);
        const data = await resolveAddressPlaces(tx, 'lead', toLeadData({ ...input, assignedTo }));
        return { data: data as Record<string, unknown>, ruleValues: { ...input } };
    },
    checks: (survivor, loser) => leadChecks(survivor, loser),
    extraLocks: () => [],
};
