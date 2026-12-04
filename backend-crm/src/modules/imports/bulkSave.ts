import { ZodError } from 'zod';
import type { TransactionClient } from '../../config/prisma.js';
import { markChunkCounters, restoreChunkCounters, setChunkRowTime } from '../../services/importScope.js';
import { HttpError } from '../../utils/httpError.js';

/**
 * Bulk save (CRM-179): a whole import chunk of one entity checked in memory against a few set-based reads, then written
 * with one statement per table, instead of each row running its module's create path (about 8 to 12 round trips per
 * row). Organizations, contacts and products have one (`<module>.import.ts`). The rules are the create path's own:
 *
 *  • Rows are checked one by one in file order, each in the create path's order of checks, against what the database
 *    held when the chunk read it AND the rows of the chunk kept before it (a file naming the same product twice fails
 *    the second, as before). The duplicate rules in force are applied by the engine itself (`findDuplicatesBatch`,
 *    DAT-01): one read per rule kind and target for the chunk, the same 409s, skips and acknowledged matches as the
 *    row path (duplicateParity.test.ts). The writers' other reads compare values in SQL Server (`COLLATE DATABASE_DEFAULT`).
 *  • A row that fails a check gives its Document Series number back (`checkBulkRow`), so numbers stay gap-free in file
 *    order, and fails with the create path's own error.
 *  • Locks are the create path's: the counter row first (`primeChunkCounter`), then every row's applocks in one call,
 *    taken before the reads they protect.
 *  • Kept rows are inserted with ids made here, each with its own `createdAt` (`rowClock`), then read back once so the
 *    audit snapshot is the stored record.
 *
 * The bulk save runs behind its own savepoint (import.processor.ts `writeBulk`). Anything it can't decide exactly, or
 * any database error, throws: the chunk is rolled back to that savepoint and written row by row as before.
 */

/**
 * One row's result in a bulk save, in file order. `warned`: created with possible duplicates the import's policy
 * accepted ("Create it anyway"), audited on its CREATE entry.
 */
export type BulkRowResult = { status: 'created'; written: unknown; warned?: boolean } | { status: 'failed'; err: unknown };

/** Writes one chunk's rows (their validated inputs) with set-based statements; throws to send the chunk row by row. */
export type BulkWriter<I> = (tx: TransactionClient, inputs: I[]) => Promise<BulkRowResult[]>;

/** A case the bulk save can't decide exactly: the chunk is written row by row instead. */
export class BulkFallback extends Error {
    constructor(reason: string) {
        super(`Bulk save not possible: ${reason}`);
        this.name = 'BulkFallback';
    }
}

/** Lock waits that timed out or lost a deadlock: not about the row's data, so the row is written again on its own (with retries). */
export const LOCK_ERROR_CODES: ReadonlySet<string | undefined> = new Set(['WRITE_CONFLICT', 'SERVER_BUSY']);

/** The row's own data was refused (validation, a business rule): writing it again on its own would fail the same way. */
export const isRowDataError = (err: unknown) => err instanceof ZodError || (err instanceof HttpError && !LOCK_ERROR_CODES.has(err.code));

/**
 * Runs one row's checks (its number, then its rules). A row refused by a rule gives back the numbers it took and
 * fails; any other error stops the bulk save.
 */
export async function checkBulkRow<T>(check: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; err: unknown }> {
    const mark = markChunkCounters();
    try {
        return { ok: true, value: await check() };
    } catch (err) {
        restoreChunkCounters(mark);
        if (isRowDataError(err)) return { ok: false, err };
        throw err;
    }
}

/**
 * Takes the chunk's counter row first, as every create does before any other lock (the counter row lock queues
 * concurrent creates), then gives the number back for the first row to take.
 */
export async function primeChunkCounter(take: () => Promise<unknown>): Promise<void> {
    const mark = markChunkCounters();
    await take();
    restoreChunkCounters(mark);
}

/** Hands out a chunk's row times (`rowClock`). */
export interface RowClock {
    (): Date;
    /** Waits until the wall clock has passed the last time handed out, so rows written later are stamped after it. */
    settle(): Promise<void>;
}

/**
 * Strictly increasing times, one per kept row: lists sort by `createdAt`, so the rows of one chunk keep their file order
 * (rows written one by one were tens of milliseconds apart). They can run a few milliseconds ahead of the wall clock,
 * so a writer calls `settle()` before it returns: the next chunk's rows (or a row written alone) then come after them.
 */
export function rowClock(): RowClock {
    let last = 0;
    const clock = () => {
        last = Math.max(Date.now(), last + 1);
        return new Date(last);
    };
    const settle = async () => {
        const ahead = last - Date.now();
        if (ahead >= 0) await new Promise((resolve) => setTimeout(resolve, ahead + 1));
    };
    return Object.assign(clock, { settle });
}

/** Records the kept rows' audit entries, each stamped with its row's time. */
export async function auditBulkRows<R>(rows: readonly R[], timeOf: (row: R) => Date, record: (row: R) => Promise<void>): Promise<void> {
    try {
        for (const row of rows) {
            setChunkRowTime(timeOf(row));
            await record(row);
        }
    } finally {
        setChunkRowTime(undefined);
    }
}

/** Parses a `FOR JSON PATH` list of earlier row indexes (`[{"j":0},{"j":3}]`), as returned by the bulk reads. */
export const earlierRows = (json: string | null): number[] => (json ? (JSON.parse(json) as { j: number }[]).map((r) => r.j) : []);

/** Rows per multi-row INSERT so `columns × rows` stays under SQL Server's 2,100 parameters per statement. */
export const rowsPerInsert = (columns: number) => Math.max(1, Math.floor(2_000 / columns));

/** Splits `rows` into INSERT-sized batches. */
export function inBatches<T>(rows: readonly T[], size: number): T[][] {
    const batches: T[][] = [];
    for (let i = 0; i < rows.length; i += size) batches.push(rows.slice(i, i + size));
    return batches;
}
