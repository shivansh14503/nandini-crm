import { randomUUID } from 'node:crypto';
import type { TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { generateEntityCode } from '../../utils/codeGenerator.js';
import { auditBulkRows, checkBulkRow, earlierRows, inBatches, primeChunkCounter, rowClock, rowsPerInsert, type BulkRowResult, type BulkWriter } from '../imports/bulkSave.js';
import { knownManufacturers, manufacturerCategory, manufacturerLockKey, MANUFACTURER_SORT_STEP } from './product.manufacturer.js';
import { toProductData, toProductDto } from './product.mapper.js';
import { ackChanges } from '../shared/duplicateAudit.js';
import { findDuplicatesBatch, type ChunkRecord } from '../duplicates/duplicate.batch.js';
import type { AckEntry } from '../duplicates/duplicate.types.js';
import { productStatusData } from './product.status.js';
import type { ProductInput } from './product.validator.js';

/** What the chunk's one read says about each row's manufacturer, compared by SQL Server. */
interface ProductRead {
    i: number;
    /** The manufacturer is already an option of the dropdown (null: the row adds no option). */
    mfrExists: boolean | null;
    /** Earlier rows of the chunk with the same new manufacturer. */
    sameMfr: string | null;
    /** The dropdown's highest sortOrder. */
    maxSort: number | null;
}

interface KeptProduct {
    i: number;
    data: Prisma.ProductCreateManyInput & { id: string; productCode: string; createdAt: Date };
    /** The Manufacturer option this row adds. */
    newOption: string | null;
    /** Possible duplicates the import's policy accepted (audited on the CREATE entry). */
    acknowledged: AckEntry[];
}

/** What a later row of the chunk compares its duplicates with (exported for the duplicate parity test). */
export const chunkRecord = (data: KeptProduct['data']): ChunkRecord => ({
    id: data.id,
    code: data.productCode,
    name: data.productName,
    organizationName: null,
    assignedTo: null,
    createdBy: data.createdBy ?? null,
    values: { productName: data.productName, hsnCode: data.hsnCode ?? null, manufacturer: data.manufacturer ?? null },
});

/**
 * Bulk save of an import chunk of products (bulkSave.ts), with `createProductRecord`'s rules in its order: number,
 * the duplicate rules in force (against live products and the earlier kept rows: `findDuplicatesBatch`), Manufacturer
 * added to its dropdown when new, Status. Statements per chunk: counter MERGE, taken-numbers read, one lock call, one
 * read per duplicate rule target, one manufacturer read, option and product inserts, one read back (plus the counter
 * update and audit insert every chunk makes).
 */
export function bulkCreateProducts(user: AuthUser): BulkWriter<ProductInput> {
    return async (tx, inputs) => {
        await primeChunkCounter(() => generateEntityCode(tx, 'PRD'));
        const category = await manufacturerCategory(tx);
        const known = await knownManufacturers();
        // A manufacturer the import hasn't met yet may need an option: those take its lock and are looked up.
        const candidates = inputs.map((input) => {
            const value = (input.manufacturer ?? '').trim();
            return category && value && !known.has(value.toLowerCase()) ? value : null;
        });
        const duplicates = await findDuplicatesBatch(tx, 'products', inputs, user, { alsoLock: candidates.map((value) => value && manufacturerLockKey(value)) });
        const reads = await readProducts(tx, candidates, category?.id ?? null);

        const clock = rowClock();
        const kept = new Map<number, KeptProduct>();
        const earlier: ChunkRecord[] = [];
        const results: BulkRowResult[] = [];
        let newOptions = 0;
        for (const [i, input] of inputs.entries()) {
            const read = reads[i];
            const checked = await checkBulkRow(async () => {
                const productCode = await generateEntityCode(tx, 'PRD');
                const { acknowledged } = await duplicates.enforce(i, earlier);

                let newOption: string | null = null;
                const value = candidates[i];
                if (value) {
                    const addedEarlier = earlierRows(read.sameMfr).some((j) => kept.get(j)?.newOption);
                    if (read.mfrExists || addedEarlier) known.add(value.toLowerCase());
                    else newOption = value;
                }
                const createdAt = clock();
                const status = productStatusData(input, null, user, createdAt);
                return { data: { id: randomUUID(), ...toProductData(input), ...status, productCode, createdBy: user.username, createdAt, updatedAt: createdAt }, newOption, acknowledged };
            });
            if (!checked.ok) {
                results.push({ status: 'failed', err: checked.err });
                continue;
            }
            kept.set(i, { i, ...checked.value });
            earlier.push(chunkRecord(checked.value.data));
            if (checked.value.newOption) newOptions++;
            results.push({ status: 'created', written: null, warned: checked.value.acknowledged.length > 0 });
        }
        if (kept.size === 0) return results;

        if (category && newOptions > 0) {
            let sortOrder = reads[0]?.maxSort ?? 0;
            const options = [...kept.values()].flatMap(({ newOption }) =>
                newOption ? [{ categoryId: category.id, value: newOption, label: newOption, sortOrder: (sortOrder += MANUFACTURER_SORT_STEP) }] : [],
            );
            await tx.dropdownOption.createMany({ data: options });
        }
        const rows = [...kept.values()];
        for (const batch of inBatches(rows, rowsPerInsert(30))) await tx.product.createMany({ data: batch.map((row) => row.data) });

        // The stored rows, so the audit snapshot and the import's result are exactly what a create returns.
        const saved = new Map((await tx.product.findMany({ where: { id: { in: rows.map((row) => row.data.id) } } })).map((row) => [row.id, row]));
        const dtos = new Map(rows.map((row) => [row.i, toProductDto(saved.get(row.data.id)!)]));
        await auditBulkRows(rows, (row) => row.data.createdAt, (row) =>
            auditService.record(tx, { entityType: 'Product', entityId: row.data.id, action: 'CREATE', changedBy: user.username, changes: { ...dtos.get(row.i), ...ackChanges(row.acknowledged) } }),
        );
        await clock.settle();
        return results.map((result, i) => (result.status === 'created' ? { ...result, written: dtos.get(i) } : result));
    };
}

/** One read for the whole chunk: whether each row's new manufacturer is an option, and earlier rows adding the same one. */
function readProducts(tx: TransactionClient, candidates: (string | null)[], categoryId: string | null): Promise<ProductRead[]> {
    const rows = JSON.stringify(candidates.map((mfr, i) => ({ i, mfr })));
    return tx.$queryRaw<ProductRead[]>`
        WITH r AS (SELECT * FROM OPENJSON(${rows}) WITH (i INT '$.i', mfr NVARCHAR(400) '$.mfr'))
        SELECT r.i,
            CASE WHEN r.mfr IS NULL THEN NULL
                 WHEN EXISTS (SELECT 1 FROM [dbo].[DropdownOption] o WHERE o.[categoryId] = ${categoryId} AND o.[value] = r.mfr COLLATE DATABASE_DEFAULT) THEN CAST(1 AS BIT)
                 ELSE CAST(0 AS BIT) END AS mfrExists,
            (SELECT e.i AS j FROM r e WHERE e.i < r.i AND e.mfr COLLATE DATABASE_DEFAULT = r.mfr COLLATE DATABASE_DEFAULT FOR JSON PATH) AS sameMfr,
            (SELECT MAX(o.[sortOrder]) FROM [dbo].[DropdownOption] o WHERE o.[categoryId] = ${categoryId}) AS maxSort
        FROM r ORDER BY r.i`;
}
