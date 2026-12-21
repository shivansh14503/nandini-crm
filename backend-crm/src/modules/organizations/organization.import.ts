import { randomUUID } from 'node:crypto';
import type { TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { generateEntityCode } from '../../utils/codeGenerator.js';
import { resolveAddressPlaces } from '../cities/cityAddresses.js';
import {
    auditBulkRows,
    checkBulkRow,
    earlierRows,
    inBatches,
    primeChunkCounter,
    rowClock,
    rowsPerInsert,
    type BulkRowResult,
    type BulkWriter,
} from '../imports/bulkSave.js';
import { assertAssigneeValid } from '../shared/accessControl.js';
import { ackChanges } from '../shared/duplicateAudit.js';
import { insertEmailsOfNewRecords, normalizeEmails, type NormalizedEmail } from '../shared/entityEmails.js';
import type { PrefetchedLookups } from '../shared/prefetch.js';
import { resolveReferredBy } from '../shared/referredBy.js';
import { findDuplicatesBatch, type ChunkRecord } from '../duplicates/duplicate.batch.js';
import type { AckEntry } from '../duplicates/duplicate.types.js';
import { organizationListInclude, resolveVerification, ruleValues, toOrganizationData } from './organization.service.js';
import { toOrganizationDto } from './organization.mapper.js';
import type { OrganizationWriteInput } from './organization.validator.js';

/** What the chunk's one read says about each row's Member Of link, compared by SQL Server. */
interface OrganizationRead {
    i: number;
    /** The live organization whose legal name is this row's Member Of. */
    parentId: string | null;
    /** Earlier rows of the chunk (`[{"j":…}]`) whose legal name is this row's Member Of. */
    parentEq: string | null;
}

interface KeptOrganization {
    i: number;
    data: Prisma.OrganizationCreateManyInput & { id: string; createdAt: Date };
    emails: NormalizedEmail[];
    /** Possible duplicates the import's policy accepted (audited on the CREATE entry). */
    acknowledged: AckEntry[];
}

/** What a later row of the chunk compares its duplicates with: the columns as they will be stored (exported for the duplicate parity test). */
export const chunkRecord = (data: KeptOrganization['data'], emails: NormalizedEmail[]): ChunkRecord => ({
    id: data.id,
    code: data.accountCode,
    name: data.organizationName,
    organizationName: null,
    assignedTo: data.assignedTo ?? null,
    createdBy: data.createdBy ?? null,
    values: {
        organizationName: data.organizationName,
        tradeName: data.tradeName ?? null,
        gstNumber: data.gstNumber ?? null,
        panNumber: data.panNumber ?? null,
        corporateEmails: emails.map((e) => e.email),
    },
});

/**
 * Bulk save of an import chunk of organizations (imports/bulkSave.ts), with `createOrganizationRecord`'s rules in its
 * order: number; the duplicate rules in force (legal name floor, company name, GST Number, PAN, email; against live
 * organizations and the earlier kept rows: `findDuplicatesBatch`); Referred By's referral; assignee; Member Of link;
 * address places.
 * Statements per chunk: counter MERGE, taken-numbers read, one lock call, one read per duplicate rule target (the
 * company-name rule reads each row's name on its own), the Member Of read, organization and email inserts, one read
 * back (plus city lookups the import hasn't made yet, a referral read per row naming a Referred By, the counter update
 * and the audit insert).
 */
export function bulkCreateOrganizations(user: AuthUser, lookups: PrefetchedLookups): BulkWriter<OrganizationWriteInput> {
    return async (tx, inputs) => {
        await primeChunkCounter(() => generateEntityCode(tx, 'ORG'));
        const duplicates = await findDuplicatesBatch(tx, 'organizations', inputs.map(ruleValues), user);
        const reads = await readParents(tx, inputs);

        const clock = rowClock();
        const kept = new Map<number, KeptOrganization>();
        const earlier: ChunkRecord[] = [];
        const keptEarlier = (json: string | null) => earlierRows(json).map((j) => kept.get(j)).find((row) => row !== undefined);
        const results: BulkRowResult[] = [];
        for (const [i, input] of inputs.entries()) {
            const read = reads[i];
            const checked = await checkBulkRow(async () => {
                const accountCode = await generateEntityCode(tx, 'ORG');
                const { acknowledged } = await duplicates.enforce(i, earlier);
                // Referred By must name an active referral, as on a single create (one read, only for rows that name one).
                Object.assign(input, await resolveReferredBy(tx, input));
                const assignedTo = (await assertAssigneeValid(tx, input.assignedTo, { path: 'assignedTo', activeUsernames: lookups.activeUsernames, actor: user, assignScope: lookups.assignScope, inherited: lookups.inheritedAssignee })) ?? user.username;
                const parentOrganizationId = input.memberOf ? (read.parentId ?? keptEarlier(read.parentEq)?.data.id ?? null) : null;
                const columns = await resolveAddressPlaces(tx, 'organization', toOrganizationData(input, {
                    parentOrganizationId,
                    verification: resolveVerification(input, user),
                    assignedTo,
                }));
                const createdAt = clock();
                return { data: { ...columns, id: randomUUID(), accountCode, createdBy: user.username, createdAt, updatedAt: createdAt }, acknowledged };
            });
            if (!checked.ok) {
                results.push({ status: 'failed', err: checked.err });
                continue;
            }
            const { data, acknowledged } = checked.value;
            const emails = normalizeEmails(input.corporateEmails);
            kept.set(i, { i, data, emails, acknowledged });
            earlier.push(chunkRecord(data, emails));
            results.push({ status: 'created', written: null, warned: acknowledged.length > 0 });
        }
        if (kept.size === 0) return results;

        const rows = [...kept.values()];
        await insertParentsFirst(tx, rows);
        await insertEmailsOfNewRecords(tx, rows.map((row) => ({ owner: { organizationId: row.data.id }, emails: row.emails })));

        // The stored rows, so the audit snapshot and the import's result are exactly what a create returns.
        const saved = new Map((await tx.organization.findMany({ where: { id: { in: rows.map((row) => row.data.id) } }, include: organizationListInclude })).map((row) => [row.id, row]));
        const dtos = new Map(rows.map((row) => {
            const stored = saved.get(row.data.id)!;
            return [row.i, toOrganizationDto(stored, { isMyAccount: stored.assignedTo === user.username, isRecentlyViewed: false })];
        }));
        await auditBulkRows(rows, (row) => row.data.createdAt, (row) =>
            auditService.record(tx, { entityType: 'Organization', entityId: row.data.id, action: 'CREATE', changedBy: user.username, changes: { ...dtos.get(row.i), ...ackChanges(row.acknowledged) } }),
        );
        await clock.settle();
        return results.map((result, i) => (result.status === 'created' ? { ...result, written: dtos.get(i) } : result));
    };
}

/** Inserts the kept rows; one whose Member Of is an earlier row of the chunk goes in after it (its parent must exist). */
async function insertParentsFirst(tx: TransactionClient, rows: KeptOrganization[]): Promise<void> {
    const chunkIds = new Set(rows.map((row) => row.data.id));
    const inserted = new Set<string>();
    let remaining = rows;
    while (remaining.length > 0) {
        const ready = remaining.filter(({ data }) => !data.parentOrganizationId || !chunkIds.has(data.parentOrganizationId) || inserted.has(data.parentOrganizationId));
        for (const batch of inBatches(ready, rowsPerInsert(70))) await tx.organization.createMany({ data: batch.map((row) => row.data) });
        for (const row of ready) inserted.add(row.data.id);
        remaining = remaining.filter((row) => !inserted.has(row.data.id));
    }
}

/** One read for the whole chunk: each row's Member Of among live organizations (`resolveParentId`) and earlier rows. */
function readParents(tx: TransactionClient, inputs: OrganizationWriteInput[]): Promise<OrganizationRead[]> {
    const rows = JSON.stringify(inputs.map((input, i) => ({ i, name: input.organizationName.trim(), memberOf: input.memberOf || null })));
    return tx.$queryRaw<OrganizationRead[]>`
        WITH r AS (SELECT * FROM OPENJSON(${rows}) WITH (i INT '$.i', name NVARCHAR(400) '$.name', memberOf NVARCHAR(400) '$.memberOf'))
        SELECT r.i,
            (SELECT TOP 1 o.[id] FROM [dbo].[Organization] o WHERE o.[isDeleted] = 0 AND o.[organizationName] = r.memberOf COLLATE DATABASE_DEFAULT) AS parentId,
            (SELECT e.i AS j FROM r e WHERE e.i < r.i AND e.name COLLATE DATABASE_DEFAULT = r.memberOf COLLATE DATABASE_DEFAULT FOR JSON PATH) AS parentEq
        FROM r ORDER BY r.i`;
}
