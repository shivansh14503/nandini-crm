import { randomUUID } from 'node:crypto';
import type { TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { generateEntityCode } from '../../utils/codeGenerator.js';
import { auditBulkRows, checkBulkRow, inBatches, primeChunkCounter, rowClock, rowsPerInsert, type BulkRowResult, type BulkWriter } from '../imports/bulkSave.js';
import { assertAssigneeValid } from '../shared/accessControl.js';
import { insertEmailsOfNewRecords, normalizeEmails, type NormalizedEmail } from '../shared/entityEmails.js';
import { organizationNameKey, type OrganizationRef, type PrefetchedLookups } from '../shared/prefetch.js';
import { ackChanges } from '../shared/duplicateAudit.js';
import { findDuplicatesBatch, type ChunkRecord } from '../duplicates/duplicate.batch.js';
import type { AckEntry } from '../duplicates/duplicate.types.js';
import { toContactData, toContactDto } from './contact.mapper.js';
import { contactInclude, contactPrimaryLockKey, demotedPrimaryEntry } from './contact.service.js';
import type { ContactInput } from './contact.validator.js';

interface KeptContact {
    i: number;
    data: Prisma.ContactCreateManyInput & { id: string; contactCode: string; createdAt: Date };
    emails: NormalizedEmail[];
    /** Primary contacts this row demotes (its organization's primary until now). */
    demotes: string[];
    /** Possible duplicates the import's policy accepted (audited on the CREATE entry). */
    acknowledged: AckEntry[];
}

/** What a later row of the chunk compares its duplicates with (exported for the duplicate parity test). */
export const chunkRecord = (data: KeptContact['data'], emails: NormalizedEmail[]): ChunkRecord => ({
    id: data.id,
    code: data.contactCode,
    name: data.name,
    organizationName: data.organizationName ?? null,
    assignedTo: data.assignedTo ?? null,
    createdBy: data.createdBy ?? null,
    values: { mobile: data.mobile, officePhone: data.officePhone ?? null, name: data.name, emailAddress: emails.map((e) => e.email) },
});

/**
 * Bulk save of an import chunk of contacts (imports/bulkSave.ts), with `createContactRecord`'s rules in its order:
 * number; the duplicate rules in force (against live records and the earlier kept rows: `findDuplicatesBatch`);
 * assignee; organization linked by name; one primary contact per organization (a new primary demotes the previous
 * one, audited). Statements per chunk: counter MERGE, taken-numbers read, organization lookup of names the import
 * didn't find up front, one lock call, one read per duplicate rule target, the primaries read, contact and email
 * inserts, one read back, one demotion update (plus the counter update and audit insert).
 */
export function bulkCreateContacts(user: AuthUser, lookups: PrefetchedLookups): BulkWriter<ContactInput> {
    return async (tx, inputs) => {
        await primeChunkCounter(() => generateEntityCode(tx, 'CON'));
        const organizations = await resolveOrganizations(tx, inputs, lookups);
        const primaryOrgs = [...new Set(inputs.flatMap((input, i) => (input.isPrimaryContact && organizations[i] ? [organizations[i].id] : [])))];
        const duplicates = await findDuplicatesBatch(tx, 'contacts', inputs, user, { alsoLock: primaryOrgs.map(contactPrimaryLockKey) });
        const primaries = new Map<string, string[]>(primaryOrgs.map((id) => [id, []]));
        if (primaryOrgs.length > 0) {
            const rows = await tx.contact.findMany({ where: { organizationId: { in: primaryOrgs }, isPrimaryContact: true, isDeleted: false }, select: { id: true, organizationId: true } });
            for (const row of rows) if (row.organizationId) primaries.get(row.organizationId)?.push(row.id);
        }

        const clock = rowClock();
        const kept = new Map<number, KeptContact>();
        const earlier: ChunkRecord[] = [];
        const results: BulkRowResult[] = [];
        for (const [i, input] of inputs.entries()) {
            const checked = await checkBulkRow(async () => {
                const contactCode = await generateEntityCode(tx, 'CON');
                const { acknowledged } = await duplicates.enforce(i, earlier);
                const assignedTo = (await assertAssigneeValid(tx, input.assignedTo, { activeUsernames: lookups.activeUsernames, actor: user, assignScope: lookups.assignScope, inherited: lookups.inheritedAssignee })) ?? user.username;
                const org = organizations[i];
                const organization = org ? { id: org.id, name: org.organizationName } : { id: null, name: input.organizationName };
                const createdAt = clock();
                const data = {
                    ...toContactData({ ...input, assignedTo }, organization),
                    id: randomUUID(),
                    contactCode,
                    createdBy: user.username,
                    createdAt,
                    updatedAt: createdAt,
                };
                return { data, acknowledged };
            });
            if (!checked.ok) {
                results.push({ status: 'failed', err: checked.err });
                continue;
            }
            const { data, acknowledged } = checked.value;
            // One primary contact per organization: this one replaces whoever is primary now (an earlier row of the chunk included).
            let demotes: string[] = [];
            if (input.isPrimaryContact && data.organizationId) {
                demotes = primaries.get(data.organizationId) ?? [];
                primaries.set(data.organizationId, [data.id]);
            }
            const emails = normalizeEmails(input.emailAddress);
            kept.set(i, { i, data, emails, demotes, acknowledged });
            earlier.push(chunkRecord(data, emails));
            results.push({ status: 'created', written: null, warned: acknowledged.length > 0 });
        }
        if (kept.size === 0) return results;

        const rows = [...kept.values()];
        for (const batch of inBatches(rows, rowsPerInsert(25))) await tx.contact.createMany({ data: batch.map((row) => row.data) });
        await insertEmailsOfNewRecords(tx, rows.map((row) => ({ owner: { contactId: row.data.id }, emails: row.emails })));

        // The stored rows (before demotions, as each create read itself back), so the audit snapshot and the import's
        // result are exactly what a create returns.
        const saved = new Map((await tx.contact.findMany({ where: { id: { in: rows.map((row) => row.data.id) } }, include: contactInclude })).map((row) => [row.id, row]));
        const dtos = new Map(rows.map((row) => [row.i, toContactDto(saved.get(row.data.id)!)]));
        const demoted = rows.flatMap((row) => row.demotes);
        if (demoted.length > 0) await tx.contact.updateMany({ where: { id: { in: demoted } }, data: { isPrimaryContact: false, updatedBy: user.username } });
        await auditBulkRows(rows, (row) => row.data.createdAt, async (row) => {
            if (row.demotes.length > 0) await auditService.recordMany(tx, row.demotes.map((id) => demotedPrimaryEntry(id, row.data.id, user)));
            await auditService.record(tx, { entityType: 'Contact', entityId: row.data.id, action: 'CREATE', changedBy: user.username, changes: { ...dtos.get(row.i), ...ackChanges(row.acknowledged) } });
        });
        await clock.settle();
        return results.map((result, i) => (result.status === 'created' ? { ...result, written: dtos.get(i) } : result));
    };
}

/**
 * Each row's organization as `findOrganizationByName` finds it: the import's prefetched names first, then one lookup
 * for the names it didn't find (an organization added since, e.g. by another import).
 */
async function resolveOrganizations(tx: TransactionClient, inputs: ContactInput[], lookups: PrefetchedLookups): Promise<(OrganizationRef | null)[]> {
    const found: (OrganizationRef | null | undefined)[] = inputs.map((input) => {
        const name = input.organizationName?.trim();
        if (!name) return null;
        return lookups.organizationsByName?.get(organizationNameKey(name));
    });
    const misses = inputs.flatMap((input, i) => (found[i] === undefined ? [{ i, name: input.organizationName.trim() }] : []));
    if (misses.length > 0) {
        const rows = await tx.$queryRaw<{ i: number; id: string | null; organizationName: string | null }[]>`
            SELECT r.i, o.[id], o.[organizationName]
            FROM OPENJSON(${JSON.stringify(misses)}) WITH (i INT '$.i', name NVARCHAR(400) '$.name') r
            OUTER APPLY (
                SELECT TOP 1 x.[id], x.[organizationName] FROM [dbo].[Organization] x
                WHERE x.[organizationName] = r.name COLLATE DATABASE_DEFAULT AND x.[isDeleted] = 0
            ) o`;
        for (const row of rows) found[row.i] = row.id && row.organizationName ? { id: row.id, organizationName: row.organizationName } : null;
    }
    return found.map((org) => org ?? null);
}
