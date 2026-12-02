import { randomUUID } from 'node:crypto';
import type { TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { generateEntityCode } from '../../utils/codeGenerator.js';
import { auditBulkRows, checkBulkRow, earlierRows, inBatches, primeChunkCounter, rowClock, rowsPerInsert, type BulkRowResult, type BulkWriter } from '../imports/bulkSave.js';
import { assertAssigneeValid } from '../shared/accessControl.js';
import { insertEmailsOfNewRecords, normalizeEmails, type NormalizedEmail } from '../shared/entityEmails.js';
import { organizationNameKey, type OrganizationRef, type PrefetchedLookups } from '../shared/prefetch.js';
import { acquireLocks } from '../shared/transactions.js';
import { toContactData, toContactDto } from './contact.mapper.js';
import { contactInclude, contactMobileLockKey, contactPrimaryLockKey, demotedPrimaryEntry, duplicateMobileError } from './contact.service.js';
import type { ContactInput } from './contact.validator.js';

/** What the chunk's read says about each row's mobile number, compared by SQL Server. */
interface MobileRead {
    i: number;
    /** The live contact with this mobile number (`{contactCode, name}`). */
    holder: string | null;
    /** Earlier rows of the chunk with the same mobile number. */
    sameMobile: string | null;
}

interface KeptContact {
    i: number;
    data: Prisma.ContactCreateManyInput & { id: string; contactCode: string; createdAt: Date };
    emails: NormalizedEmail[];
    /** Primary contacts this row demotes (its organization's primary until now). */
    demotes: string[];
}

/**
 * Bulk save of an import chunk of contacts (imports/bulkSave.ts), with `createContactRecord`'s rules in its order:
 * number; mobile number not used by a live contact (nor by an earlier kept row); assignee; organization linked by
 * name; one primary contact per organization (a new primary demotes the previous one, audited). Statements per chunk:
 * counter MERGE, taken-numbers read, organization lookup of names the import didn't find up front, one lock call, two
 * reads, contact and email inserts, one read back, one demotion update (plus the counter update and audit insert).
 */
export function bulkCreateContacts(user: AuthUser, lookups: PrefetchedLookups): BulkWriter<ContactInput> {
    return async (tx, inputs) => {
        await primeChunkCounter(() => generateEntityCode(tx, 'CON'));
        const organizations = await resolveOrganizations(tx, inputs, lookups);
        const primaryOrgs = [...new Set(inputs.flatMap((input, i) => (input.isPrimaryContact && organizations[i] ? [organizations[i].id] : [])))];
        await acquireLocks(tx, [...inputs.map((input) => contactMobileLockKey(input.mobile)), ...primaryOrgs.map(contactPrimaryLockKey)]);
        const mobiles = await readMobiles(tx, inputs);
        const primaries = new Map<string, string[]>(primaryOrgs.map((id) => [id, []]));
        if (primaryOrgs.length > 0) {
            const rows = await tx.contact.findMany({ where: { organizationId: { in: primaryOrgs }, isPrimaryContact: true, isDeleted: false }, select: { id: true, organizationId: true } });
            for (const row of rows) if (row.organizationId) primaries.get(row.organizationId)?.push(row.id);
        }

        const clock = rowClock();
        const kept = new Map<number, KeptContact>();
        const results: BulkRowResult[] = [];
        for (const [i, input] of inputs.entries()) {
            const read = mobiles[i];
            const checked = await checkBulkRow(async () => {
                const contactCode = await generateEntityCode(tx, 'CON');
                const earlierSame = earlierRows(read.sameMobile).map((j) => kept.get(j)).find((row) => row !== undefined);
                const holder = read.holder ? (JSON.parse(read.holder) as { contactCode: string; name: string }) : earlierSame?.data;
                if (holder) throw await duplicateMobileError(tx, input.mobile, holder);
                const assignedTo = (await assertAssigneeValid(tx, input.assignedTo, { activeUsernames: lookups.activeUsernames, actor: user, assignScope: lookups.assignScope, inherited: lookups.inheritedAssignee })) ?? user.username;
                const org = organizations[i];
                const organization = org ? { id: org.id, name: org.organizationName } : { id: null, name: input.organizationName };
                const createdAt = clock();
                return {
                    ...toContactData({ ...input, assignedTo }, organization),
                    id: randomUUID(),
                    contactCode,
                    createdBy: user.username,
                    createdAt,
                    updatedAt: createdAt,
                };
            });
            if (!checked.ok) {
                results.push({ status: 'failed', err: checked.err });
                continue;
            }
            const data = checked.value;
            // One primary contact per organization: this one replaces whoever is primary now (an earlier row of the chunk included).
            let demotes: string[] = [];
            if (input.isPrimaryContact && data.organizationId) {
                demotes = primaries.get(data.organizationId) ?? [];
                primaries.set(data.organizationId, [data.id]);
            }
            kept.set(i, { i, data, emails: normalizeEmails(input.emailAddress), demotes });
            results.push({ status: 'created', written: null });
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
            await auditService.record(tx, { entityType: 'Contact', entityId: row.data.id, action: 'CREATE', changedBy: user.username, changes: dtos.get(row.i) });
        });
        await clock.settle();
        return results.map((result, i) => (result.status === 'created' ? { status: 'created', written: dtos.get(i) } : result));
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

/** One read for the whole chunk: each row's live contact with the same mobile number, and earlier rows with it. */
function readMobiles(tx: TransactionClient, inputs: ContactInput[]): Promise<MobileRead[]> {
    const rows = JSON.stringify(inputs.map((input, i) => ({ i, mobile: input.mobile })));
    return tx.$queryRaw<MobileRead[]>`
        WITH r AS (SELECT * FROM OPENJSON(${rows}) WITH (i INT '$.i', mobile NVARCHAR(50) '$.mobile'))
        SELECT r.i,
            (SELECT TOP 1 c.[contactCode], c.[name] FROM [dbo].[Contact] c
                WHERE c.[mobile] = r.mobile COLLATE DATABASE_DEFAULT AND c.[isDeleted] = 0 FOR JSON PATH, WITHOUT_ARRAY_WRAPPER) AS holder,
            (SELECT e.i AS j FROM r e WHERE e.i < r.i AND e.mobile COLLATE DATABASE_DEFAULT = r.mobile COLLATE DATABASE_DEFAULT FOR JSON PATH) AS sameMobile
        FROM r ORDER BY r.i`;
}
