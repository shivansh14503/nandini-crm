import { randomUUID } from 'node:crypto';
import type { TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { generateEntityCode } from '../../utils/codeGenerator.js';
import { HttpError } from '../../utils/httpError.js';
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
import { insertEmailsOfNewRecords, normalizeEmails, type NormalizedEmail } from '../shared/entityEmails.js';
import type { PrefetchedLookups } from '../shared/prefetch.js';
import { acquireLocks } from '../shared/transactions.js';
import { dupLockKey } from '../duplicates/match/normalise.js';
import { nameSearchTerms } from './organization.service.js';
import {
    duplicateAmongCandidates,
    gstFor,
    NAME_CANDIDATE_LIMIT,
    organizationGstLockKey,
    organizationListInclude,
    organizationNameLockKey,
    resolveVerification,
    sameNameMessage,
    toOrganizationData,
    tradeNameOf,
    type NameCandidate,
    type SameNamedMatch,
} from './organization.service.js';
import { toOrganizationDto } from './organization.mapper.js';
import type { OrganizationWriteInput } from './organization.validator.js';

/** What the chunk's one read says about each row, compared by SQL Server (JSON columns: `FOR JSON` objects / lists). */
interface OrganizationRead {
    i: number;
    /** The live organization with this legal name / trade name (one object). */
    exactName: string | null;
    exactTrade: string | null;
    /**
     * Without an exact match in the database: what `findNameCandidates` would read, in its order (by name), from the live
     * organizations (`j` -1) and the earlier rows of the chunk (`j` their index). Rows of the chunk that aren't kept are
     * dropped before its cap applies, so it reads the cap's worth plus one per row of the chunk.
     */
    candidates: string | null;
    gstHolder: string | null;
    panHolder: string | null;
    parentId: string | null;
    /** Earlier rows of the chunk (`[{"j":…}]`) whose legal name / trade name / GSTIN / PAN equals this row's value. */
    nameEqName: string | null;
    tradeEqName: string | null;
    gstEq: string | null;
    panEq: string | null;
    /** Earlier rows whose legal name is this row's Member Of. */
    parentEq: string | null;
}

interface KeptOrganization {
    i: number;
    data: Prisma.OrganizationCreateManyInput & { id: string; createdAt: Date };
    candidate: NameCandidate;
    emails: NormalizedEmail[];
}

/** The PAN as the `organizations.pan` duplicate rule compares it, and its lock (the rules' key, so forms queue behind it). */
const panOf = (input: OrganizationWriteInput) => input.panNumber?.trim().toUpperCase() || null;
export const organizationPanLockKey = (pan: string) => dupLockKey('pan', pan);

const parseCandidate = (json: string): NameCandidate => toCandidate(JSON.parse(json) as Partial<NameCandidate>);
const toCandidate = (row: Partial<NameCandidate>): NameCandidate => {
    return {
        id: row.id!,
        accountCode: row.accountCode!,
        organizationName: row.organizationName!,
        tradeName: row.tradeName ?? null,
        billingCity: row.billingCity ?? null,
        billingState: row.billingState ?? null,
        accountStatus: row.accountStatus!,
        gstNumber: row.gstNumber ?? null,
    };
};

/**
 * Bulk save of an import chunk of organizations (imports/bulkSave.ts), with `createOrganizationRecord`'s rules in its
 * order: number; legal name not used (exactly, as a trade name, or written differently) by a live organization or an
 * earlier kept row; GSTIN; PAN; assignee; Member Of link; address places. Statements per chunk: counter MERGE,
 * taken-numbers read, one lock call, one read, organization and email inserts, one read back (plus city lookups the
 * import hasn't made yet, the counter update and the audit insert).
 */
export function bulkCreateOrganizations(user: AuthUser, lookups: PrefetchedLookups): BulkWriter<OrganizationWriteInput> {
    return async (tx, inputs) => {
        await primeChunkCounter(() => generateEntityCode(tx, 'ORG'));
        await acquireLocks(tx, inputs.flatMap((input) => {
            const gst = gstFor(input);
            const pan = panOf(input);
            return [organizationNameLockKey(input.organizationName), gst && organizationGstLockKey(gst), pan && organizationPanLockKey(pan)];
        }));
        const reads = await readOrganizations(tx, inputs);

        const clock = rowClock();
        const kept = new Map<number, KeptOrganization>();
        const keptEarlier = (json: string | null) => earlierRows(json).map((j) => kept.get(j)).find((row) => row !== undefined);
        const results: BulkRowResult[] = [];
        for (const [i, input] of inputs.entries()) {
            const read = reads[i];
            const checked = await checkBulkRow(async () => {
                const accountCode = await generateEntityCode(tx, 'ORG');
                const name = input.organizationName.trim();
                const sameName = findSameName(read, name, kept);
                if (sameName) {
                    const message = sameNameMessage(sameName);
                    throw HttpError.conflict(message, [{ message, path: ['organizationName'] }]);
                }
                const gst = gstFor(input);
                const gstHolder = gst ? (read.gstHolder ?? keptEarlier(read.gstEq)?.candidate.organizationName) : undefined;
                if (gst && gstHolder) {
                    const message = `GSTIN ${gst} is already registered to ${gstHolder}.`;
                    throw HttpError.conflict(message, [{ message, path: ['gstNumber'] }]);
                }
                const pan = panOf(input);
                const panHolder = pan ? (read.panHolder ?? keptEarlier(read.panEq)?.candidate.organizationName) : undefined;
                if (pan && panHolder) {
                    const message = `PAN ${pan} is already registered to organization "${panHolder}".`;
                    throw HttpError.conflict(message, [{ message, path: ['panNumber'] }]);
                }
                const assignedTo = (await assertAssigneeValid(tx, input.assignedTo, { path: 'assignedTo', activeUsernames: lookups.activeUsernames, actor: user, assignScope: lookups.assignScope, inherited: lookups.inheritedAssignee })) ?? user.username;
                const parentOrganizationId = input.memberOf ? (read.parentId ?? keptEarlier(read.parentEq)?.data.id ?? null) : null;
                const columns = await resolveAddressPlaces(tx, 'organization', toOrganizationData(input, {
                    parentOrganizationId,
                    verification: resolveVerification(input, user),
                    assignedTo,
                }));
                const createdAt = clock();
                return { ...columns, id: randomUUID(), accountCode, createdBy: user.username, createdAt, updatedAt: createdAt };
            });
            if (!checked.ok) {
                results.push({ status: 'failed', err: checked.err });
                continue;
            }
            const data = checked.value;
            kept.set(i, {
                i,
                data,
                emails: normalizeEmails(input.corporateEmails),
                candidate: {
                    id: data.id,
                    accountCode: data.accountCode,
                    organizationName: data.organizationName,
                    tradeName: data.tradeName ?? null,
                    billingCity: data.billingCity ?? null,
                    billingState: data.billingState ?? null,
                    accountStatus: data.accountStatus ?? 'Active',
                    gstNumber: data.gstNumber ?? null,
                },
            });
            results.push({ status: 'created', written: null });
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
            auditService.record(tx, { entityType: 'Organization', entityId: row.data.id, action: 'CREATE', changedBy: user.username, changes: dtos.get(row.i) }),
        );
        await clock.settle();
        return results.map((result, i) => (result.status === 'created' ? { status: 'created', written: dtos.get(i) } : result));
    };
}

/**
 * `findSameNamedOrganization` for one row, from the chunk's read: the live organization (else the earlier kept row) with
 * this legal name, then with it as trade name, then the same name written differently among the candidates.
 */
function findSameName(read: OrganizationRead, name: string, kept: ReadonlyMap<number, KeptOrganization>): SameNamedMatch | null {
    const keptEarlier = (json: string | null) => earlierRows(json).map((j) => kept.get(j)).find((row) => row !== undefined);
    const byName = read.exactName ? parseCandidate(read.exactName) : keptEarlier(read.nameEqName)?.candidate;
    if (byName) return { record: byName, matchKind: 'exact', matchedField: 'organizationName' };
    const byTrade = read.exactTrade ? parseCandidate(read.exactTrade) : keptEarlier(read.tradeEqName)?.candidate;
    if (byTrade) return { record: byTrade, matchKind: 'exact', matchedField: 'tradeName' };
    if (nameSearchTerms(name).length === 0) return null;
    // Live rows carry only what the ranking and the message read (a long list stays small): id, name, trade name.
    const listed = read.candidates ? (JSON.parse(read.candidates) as { j: number; id?: string; n: string; t?: string }[]) : [];
    const candidates = listed
        .flatMap((row) => (row.j < 0 ? [toCandidate({ id: row.id, organizationName: row.n, tradeName: row.t ?? null, accountCode: '', accountStatus: '' })] : (kept.get(row.j)?.candidate ?? [])))
        .slice(0, NAME_CANDIDATE_LIMIT);
    return duplicateAmongCandidates(candidates, name);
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

/**
 * One read for the whole chunk: per row, the live organizations its checks look for (`findExactNameMatch`,
 * `findNameCandidates`, the GSTIN / PAN holders, `resolveParentId`) and the earlier rows of the chunk with equal values.
 */
function readOrganizations(tx: TransactionClient, inputs: OrganizationWriteInput[]): Promise<OrganizationRead[]> {
    const rows = JSON.stringify(
        inputs.map((input, i) => ({
            i,
            name: input.organizationName.trim(),
            trade: tradeNameOf(input),
            gst: gstFor(input),
            pan: panOf(input),
            memberOf: input.memberOf || null,
            terms: nameSearchTerms(input.organizationName.trim()),
        })),
    );
    return tx.$queryRaw<OrganizationRead[]>`
        WITH r AS (
            SELECT * FROM OPENJSON(${rows}) WITH (
                i INT '$.i', name NVARCHAR(400) '$.name', trade NVARCHAR(400) '$.trade', gst NVARCHAR(50) '$.gst',
                pan NVARCHAR(50) '$.pan', memberOf NVARCHAR(400) '$.memberOf', terms NVARCHAR(MAX) '$.terms' AS JSON
            )
        ),
        live AS (
            SELECT o.[id], o.[accountCode], o.[organizationName], o.[tradeName], o.[billingCity], o.[billingState], o.[accountStatus], o.[gstNumber], o.[panNumber]
            FROM [dbo].[Organization] o WHERE o.[isDeleted] = 0
        )
        SELECT r.i,
            (SELECT TOP 1 o.[id], o.[accountCode], o.[organizationName], o.[tradeName], o.[billingCity], o.[billingState], o.[accountStatus], o.[gstNumber]
                FROM live o WHERE o.[organizationName] = r.name COLLATE DATABASE_DEFAULT FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES) AS exactName,
            (SELECT TOP 1 o.[id], o.[accountCode], o.[organizationName], o.[tradeName], o.[billingCity], o.[billingState], o.[accountStatus], o.[gstNumber]
                FROM live o WHERE o.[tradeName] = r.name COLLATE DATABASE_DEFAULT FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES) AS exactTrade,
            CASE WHEN EXISTS (SELECT 1 FROM live o WHERE o.[organizationName] = r.name COLLATE DATABASE_DEFAULT OR o.[tradeName] = r.name COLLATE DATABASE_DEFAULT) THEN NULL ELSE
                (SELECT TOP (${NAME_CANDIDATE_LIMIT + inputs.length}) u.* FROM (
                    SELECT -1 AS j, o.[id], o.[organizationName] COLLATE DATABASE_DEFAULT AS n, o.[tradeName] AS t
                    FROM live o
                    WHERE EXISTS (
                        SELECT 1 FROM OPENJSON(r.terms) t
                        WHERE o.[organizationName] LIKE N'%' + t.[value] COLLATE DATABASE_DEFAULT + N'%' OR o.[tradeName] LIKE N'%' + t.[value] COLLATE DATABASE_DEFAULT + N'%'
                    )
                    UNION ALL
                    SELECT e.i, NULL, e.name COLLATE DATABASE_DEFAULT, NULL
                    FROM r e
                    WHERE e.i < r.i AND EXISTS (
                        SELECT 1 FROM OPENJSON(r.terms) t
                        WHERE e.name LIKE N'%' + t.[value] COLLATE DATABASE_DEFAULT + N'%' OR e.trade LIKE N'%' + t.[value] COLLATE DATABASE_DEFAULT + N'%'
                    )
                ) u ORDER BY u.n FOR JSON PATH)
            END AS candidates,
            (SELECT TOP 1 o.[organizationName] FROM live o WHERE o.[gstNumber] = r.gst COLLATE DATABASE_DEFAULT) AS gstHolder,
            (SELECT TOP 1 o.[organizationName] FROM live o WHERE o.[panNumber] = r.pan COLLATE DATABASE_DEFAULT) AS panHolder,
            (SELECT TOP 1 o.[id] FROM live o WHERE o.[organizationName] = r.memberOf COLLATE DATABASE_DEFAULT) AS parentId,
            (SELECT e.i AS j FROM r e WHERE e.i < r.i AND e.name COLLATE DATABASE_DEFAULT = r.name COLLATE DATABASE_DEFAULT FOR JSON PATH) AS nameEqName,
            (SELECT e.i AS j FROM r e WHERE e.i < r.i AND e.trade COLLATE DATABASE_DEFAULT = r.name COLLATE DATABASE_DEFAULT FOR JSON PATH) AS tradeEqName,
            (SELECT e.i AS j FROM r e WHERE e.i < r.i AND e.gst COLLATE DATABASE_DEFAULT = r.gst COLLATE DATABASE_DEFAULT FOR JSON PATH) AS gstEq,
            (SELECT e.i AS j FROM r e WHERE e.i < r.i AND e.pan COLLATE DATABASE_DEFAULT = r.pan COLLATE DATABASE_DEFAULT FOR JSON PATH) AS panEq,
            (SELECT e.i AS j FROM r e WHERE e.i < r.i AND e.name COLLATE DATABASE_DEFAULT = r.memberOf COLLATE DATABASE_DEFAULT FOR JSON PATH) AS parentEq
        FROM r ORDER BY r.i`;
}
