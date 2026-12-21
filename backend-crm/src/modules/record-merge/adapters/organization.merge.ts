import { resolveAddressPlaces } from '../../cities/cityAddresses.js';
import { contactPrimaryLockKey } from '../../contacts/contact.service.js';
import { checkModulePayload } from '../../form-configs/customFieldValidator.js';
import { toOrganizationDto, type OrganizationRow } from '../../organizations/organization.mapper.js';
import { assertOrganizationEditable } from '../../organizations/organization.lock.js';
import { organizationListInclude, resolveParentId, resolveVerification, ruleValues, toOrganizationData } from '../../organizations/organization.service.js';
import { organizationInputSchema } from '../../organizations/organization.validator.js';
import { assertAssigneeValid } from '../../shared/accessControl.js';
import { resolveReferredBy } from '../../shared/referredBy.js';
import type { MergeIssue } from '../recordMerge.fields.js';
import { emailRowsOf, type MergeAdapter, type MergeRow } from './types.js';

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** Organizations: keys of outside systems that only one record can keep. */
export function organizationChecks(survivor: MergeRow, loser: MergeRow): { blockers: MergeIssue[]; warnings: MergeIssue[] } {
    const warnings: MergeIssue[] = [];
    const external: [string, string][] = [
        ['sapCodeTallyId', 'Tally ID'],
        ['showroomBranchCode', 'Showroom / branch code'],
    ];
    for (const [key, label] of external) {
        const s = text(survivor[key]);
        const l = text(loser[key]);
        if (s && l && s.toLowerCase() !== l.toLowerCase()) {
            warnings.push({ code: 'EXTERNAL_ID_DROPPED', message: `${label} ${l} of ${text(loser.organizationName)} will only be kept in the merge record.`, field: key });
        }
    }
    return { blockers: [], warnings };
}

export const organizationMergeAdapter: MergeAdapter = {
    module: 'organizations',
    entity: 'organization',
    model: 'organization',
    auditEntity: 'Organization',
    load: (db, id) => db.organization.findUnique({ where: { id }, include: organizationListInclude }) as Promise<MergeRow | null>,
    toDto: (row) => toOrganizationDto(row as unknown as OrganizationRow) as unknown as Record<string, unknown>,
    emails: (row) => emailRowsOf(row.corporateEmails),
    label: (row) => String(row.organizationName ?? ''),
    code: (row) => String(row.accountCode ?? ''),
    async survivorData(tx, { merged, groupSides, survivor, loser, user, fieldConfig, submitted }) {
        const input = organizationInputSchema.parse(merged);
        input.customFields = checkModulePayload(fieldConfig, merged, input.customFields, {
            submittedKeys: submitted,
            previousCustomFields: (toOrganizationDto(survivor as unknown as OrganizationRow).customFields ?? {}) as Record<string, unknown>,
            clearInto: input,
        });
        // A Referred By the picked record already holds stays (a legacy typed name, or a referral since made Inactive).
        const source = groupSides.leadSource === 'loser' ? loser : survivor;
        Object.assign(input, await resolveReferredBy(tx, input, { referredBy: source.referredBy as string | null, referredById: source.referredById as string | null }));
        // Verification keeps the picked record's stamp (who verified it, when).
        const verifiedSource = (groupSides.verification === 'loser' ? loser : survivor) as unknown as { accountVerified: boolean; verifiedAt: Date | null; verifiedBy: string | null };
        const data = await resolveAddressPlaces(
            tx,
            'organization',
            toOrganizationData(input, {
                parentOrganizationId: await resolveParentId(tx, input.memberOf, survivor.id),
                verification: resolveVerification(input, user, verifiedSource),
                assignedTo: await assertAssigneeValid(tx, input.assignedTo, { previous: survivor.assignedTo, inherited: loser.assignedTo, path: 'assignedTo', actor: user }),
            }),
        );
        return { data: data as Record<string, unknown>, ruleValues: ruleValues(input) };
    },
    checks: (survivor, loser) => organizationChecks(survivor, loser),
    // Moved contacts follow the one-primary rule of the survivor (and the loser's, which they leave).
    extraLocks: (survivor, loser) => [contactPrimaryLockKey(survivor.id), contactPrimaryLockKey(loser.id)],
    assertEditable: (user, row) => assertOrganizationEditable(user, row as unknown as { accountStatus: string }),
};
