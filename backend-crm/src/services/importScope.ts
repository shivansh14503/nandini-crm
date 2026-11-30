import { AsyncLocalStorage } from 'node:async_hooks';
import type { TransactionClient } from '../config/prisma.js';

/**
 * Per-import state that lets a bulk import (modules/imports/import.processor.ts) write many rows with far fewer
 * database round trips than one-row-at-a-time, without the record helpers taking new parameters (CRM-170):
 *
 *  • `importMemo`: settings and masters rows only read (Document Series configuration, dropdown categories, Nature Of
 *    Call…) are read once per import instead of once per row.
 *  • Chunks: the processor writes several rows in one transaction, each row behind a savepoint. Inside a chunk,
 *    `bufferAuditEntries` holds a row's audit entries until the chunk commits (one insert for the whole chunk), and
 *    `chunkCounters` lets Document Series hand out numbers from memory after one counter update (gap-free: a row
 *    rolled back to its savepoint gives its number back).
 *
 * Outside an import (every UI / API request) none of this is active and the helpers behave exactly as before.
 * Node's AsyncLocalStorage carries the scope through every await of the import, like auditContext.ts does.
 */

/** A buffered audit entry and when its change happened (the entry is inserted later, at the chunk's commit). */
export interface BufferedAuditEntry<E> {
    entry: E;
    at: Date;
}

/** A Document Series counter inside a chunk: the value stored in the database (in this transaction) and the last number handed out. */
export interface ChunkCounter {
    persisted: number;
    current: number;
    /** Codes of the next numbers that already exist (prefetched in one query), and the last number the prefetch covered. */
    takenCodes: Set<string>;
    prefetchedUpTo: number;
}

interface RowState {
    audit: BufferedAuditEntry<unknown>[];
    /** When the row's change happened, if the writer says so (bulk saves, see `setChunkRowTime`); else the time of each audit call. */
    at?: Date;
    /** Counters as they were when the row started, restored if the row rolls back to its savepoint. */
    countersBefore: Map<string, ChunkCounter>;
}

interface ChunkState {
    tx: TransactionClient;
    audit: BufferedAuditEntry<unknown>[];
    counters: Map<string, ChunkCounter>;
    /** Work that must run inside the chunk's transaction after its last row (counter updates, buffered audit). */
    beforeCommit: Map<string, (tx: TransactionClient) => Promise<void>>;
    row?: RowState;
}

interface ImportScope {
    memo: Map<string, Promise<unknown>>;
    chunk?: ChunkState;
}

const storage = new AsyncLocalStorage<ImportScope>();

/** Runs `fn` (one whole import) with a fresh import scope. */
export function runInImportScope<T>(fn: () => Promise<T>): Promise<T> {
    return storage.run({ memo: new Map() }, fn);
}

export const inImportScope = (): boolean => storage.getStore() !== undefined;

/**
 * `loader()` once per import for `key`; outside an import, `loader()` every time. Only for data that import rows
 * read but never write (settings, masters, dropdown categories). A failed load isn't kept, so the next row retries it.
 */
export function importMemo<T>(key: string, loader: () => Promise<T>): Promise<T> {
    const scope = storage.getStore();
    if (!scope) return loader();
    const hit = scope.memo.get(key) as Promise<T> | undefined;
    if (hit) return hit;
    const pending = loader();
    scope.memo.set(key, pending);
    pending.catch(() => scope.memo.delete(key));
    return pending;
}

/**
 * Forgets everything memoized so far. Called when a chunk's transaction fails as a whole: a memo filled from inside
 * it (e.g. a dropdown option an earlier row of that chunk added) may describe data that rolled back.
 */
export function resetImportMemo(): void {
    storage.getStore()?.memo.clear();
}

const cloneCounters = (counters: Map<string, ChunkCounter>) =>
    new Map([...counters].map(([key, c]) => [key, { ...c, takenCodes: new Set(c.takenCodes) }]));

/** The chunk whose row is running on `tx` right now, if any. Writes on any other client are left alone. */
function activeChunk(tx: unknown): ChunkState | undefined {
    const chunk = storage.getStore()?.chunk;
    return chunk?.row && chunk.tx === tx ? chunk : undefined;
}

/** Opens a chunk on the chunk's transaction client (the processor, at the start of the transaction). */
export function openChunk(tx: TransactionClient): void {
    const scope = storage.getStore();
    if (!scope) throw new Error('openChunk outside an import scope');
    scope.chunk = { tx, audit: [], counters: new Map(), beforeCommit: new Map() };
}

/** Drops the chunk (after commit or rollback). */
export function closeChunk(): void {
    const scope = storage.getStore();
    if (scope) scope.chunk = undefined;
}

/** A row of the chunk starts (right after its savepoint). */
export function beginChunkRow(): void {
    const chunk = storage.getStore()?.chunk;
    if (!chunk) throw new Error('beginChunkRow outside a chunk');
    chunk.row = { audit: [], countersBefore: cloneCounters(chunk.counters) };
}

/** The row finished: kept (its audit entries join the chunk) or rolled back to its savepoint (its state is undone). */
export function endChunkRow(kept: boolean): void {
    const chunk = storage.getStore()?.chunk;
    if (!chunk?.row) return;
    if (kept) chunk.audit.push(...chunk.row.audit);
    else chunk.counters = chunk.row.countersBefore;
    chunk.row = undefined;
}

/**
 * A bulk save (several rows written by one set of statements, inside one chunk row) stamps each row's audit entries with
 * that row's own time, so the audit log keeps the rows' order and spacing. Undefined goes back to the time of each call.
 */
export function setChunkRowTime(at: Date | undefined): void {
    const row = storage.getStore()?.chunk?.row;
    if (row) row.at = at;
}

/** The chunk's counters as they are now (`restoreChunkCounters` puts them back): a bulk save checks rows one by one in memory. */
export function markChunkCounters(): Map<string, ChunkCounter> | undefined {
    const chunk = storage.getStore()?.chunk;
    return chunk ? cloneCounters(chunk.counters) : undefined;
}

/**
 * Gives back the numbers handed out since `mark`, inside the same savepoint (a bulk-save row that failed its checks).
 * A counter first taken since the mark keeps its database row (the MERGE stays until the savepoint rolls back), so it
 * restarts at the number the database gave it.
 */
export function restoreChunkCounters(mark: Map<string, ChunkCounter> | undefined): void {
    const chunk = storage.getStore()?.chunk;
    if (!chunk || !mark) return;
    for (const [key, counter] of chunk.counters) {
        const before = mark.get(key);
        counter.current = before ? before.current : counter.persisted - 1;
    }
}

/** Runs the chunk's end-of-chunk work (counter updates first, then the buffered audit insert) inside its transaction. */
export async function finishChunk(tx: TransactionClient): Promise<void> {
    const chunk = storage.getStore()?.chunk;
    if (!chunk) return;
    for (const work of chunk.beforeCommit.values()) await work(tx);
}

/**
 * Inside a chunk row on `tx`: keeps the entries for the chunk's single audit insert and returns true. Elsewhere
 * returns false and the caller inserts them right away. `flush` is registered once per chunk and receives every
 * kept entry.
 */
export function bufferAuditEntries<E>(tx: unknown, entries: E[], flush: (tx: TransactionClient, buffered: BufferedAuditEntry<E>[]) => Promise<void>): boolean {
    const chunk = activeChunk(tx);
    if (!chunk?.row) return false;
    const at = chunk.row.at ?? new Date();
    chunk.row.audit.push(...entries.map((entry) => ({ entry, at })));
    if (!chunk.beforeCommit.has('audit')) {
        chunk.beforeCommit.set('audit', (client) => (chunk.audit.length ? flush(client, chunk.audit as BufferedAuditEntry<E>[]) : Promise.resolve()));
    }
    return true;
}

/**
 * Inside a chunk row on `tx`: the chunk's Document Series counters (created on first use; the caller registers
 * `flush` to store the last numbers before commit). Elsewhere undefined: numbers come from the database one by one.
 * Counter updates are registered ahead of the audit insert so they run first.
 */
export function chunkCounters(tx: unknown, flush: (tx: TransactionClient, counters: Map<string, ChunkCounter>) => Promise<void>): Map<string, ChunkCounter> | undefined {
    const chunk = activeChunk(tx);
    if (!chunk) return undefined;
    if (!chunk.beforeCommit.has('counters')) {
        const rest = [...chunk.beforeCommit];
        chunk.beforeCommit = new Map([['counters', (client) => flush(client, chunk.counters)], ...rest]);
    }
    return chunk.counters;
}
