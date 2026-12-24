import type { ApiResponse, PaginatedResponse, PaginationParams } from '../types/api.types';
import { ApiClientError, apiClient } from './apiClient';
import { notifyCrmUpdate } from './crmSync';

/** What a bulk delete did: how many went, and the ones that stayed with the reason. */
export interface BulkDeleteOutcome {
    deleted: number;
    skipped?: { id: string; reason: string }[];
}

/** POST <endpoint>/bulk-delete, for lists that say which records stayed (`deleteBulk` without the answer). */
export async function bulkDelete(endpoint: string, ids: string[]): Promise<BulkDeleteOutcome> {
    const { data } = await apiClient.post<ApiResponse<BulkDeleteOutcome>>(`${endpoint}/bulk-delete`, { ids });
    notifyCrmUpdate(endpoint);
    return data;
}

export interface CrudService<T, CreateDto = Partial<T>, UpdateDto = Partial<CreateDto>> {
    readonly endpoint: string;
    /** One page: `GET endpoint?page&limit&search&sortBy&sortOrder&<filters>`. */
    list: (params?: PaginationParams) => Promise<PaginatedResponse<T>>;
    /** Every record matching the filters (all pages). Prefer `list` for anything that can grow large. */
    getAll: (params?: PaginationParams) => Promise<T[]>;
    /** The same records as `getAll`, yielded a page (or a batch of parallel pages) at a time, in order. */
    streamAll: (params?: PaginationParams) => AsyncGenerator<T[]>;
    /** `undefined` when the record doesn't exist (or was deleted); throws a 404 `RECORD_MERGED` for a merged-away record. */
    getById: (id: string) => Promise<T | undefined>;
    /** `options.duplicateAck`: tokens of duplicate warnings the user confirmed (DAT-01, `X-Duplicate-Ack`). */
    create: (data: CreateDto, options?: WriteOptions) => Promise<T>;
    update: (id: string, data: UpdateDto, options?: WriteOptions) => Promise<T>;
    delete: (id: string) => Promise<void>;
    deleteBulk: (ids: string[]) => Promise<void>;
}

/** Options of a create / update: `duplicateAck` resends confirmed duplicate warnings (DAT-01). */
export interface WriteOptions {
    duplicateAck?: string[];
}

/** The API caps a page at 100 records. */
const PAGE_SIZE = 100;
/** Safety cap for `getAll` (10,000 records). */
const MAX_PAGES = 100;
/** Pages `getAll` requests at once after the first (stays under the API's connection pool and rate limit). */
const PARALLEL_PAGES = 4;

/**
 * CRUD client for a backend entity endpoint. Writes broadcast `notifyCrmUpdate(endpoint, id, record)`: QueryProvider
 * writes the saved record into this tab's detail cache and list pages and refreshes the entity's lists (other open
 * tabs refresh the record by id).
 */
export function createCrudService<T, CreateDto = Partial<T>, UpdateDto = Partial<CreateDto>>(
    endpoint: string
): CrudService<T, CreateDto, UpdateDto> {
    const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;

    const list = (params?: PaginationParams) => apiClient.get<PaginatedResponse<T>>(cleanEndpoint, { params });

    /**
     * Page 1 tells us the total; the remaining pages then load a few at a time in parallel instead of one after
     * another (a 2,000-row table takes ~6 round trips instead of 20). Yields each page's rows in order as they
     * arrive, so a list can show its first rows while the rest load.
     */
    async function* streamAll(params?: PaginationParams): AsyncGenerator<T[]> {
        const first = await list({ ...params, page: 1, limit: PAGE_SIZE });
        yield first.data;
        if (first.data.length < PAGE_SIZE || first.data.length >= first.total) return;

        const lastPage = Math.min(Math.ceil(first.total / PAGE_SIZE), MAX_PAGES);
        for (let start = 2; start <= lastPage; start += PARALLEL_PAGES) {
            const pages: number[] = [];
            for (let page = start; page < start + PARALLEL_PAGES && page <= lastPage; page++) pages.push(page);
            const results = await Promise.all(pages.map((page) => list({ ...params, page, limit: PAGE_SIZE })));
            yield results.flatMap((res) => res.data);
            // Rows deleted while loading can leave a short page: the table is exhausted.
            if (results.some((res) => res.data.length < PAGE_SIZE)) return;
        }
        if (first.total > MAX_PAGES * PAGE_SIZE) {
            console.warn(`${cleanEndpoint}: stopped after ${MAX_PAGES * PAGE_SIZE} records; use list() with server-side pagination instead.`);
        }
    }

    return {
        endpoint: cleanEndpoint,
        list,

        streamAll,

        getAll: async (params?: PaginationParams): Promise<T[]> => {
            const all: T[] = [];
            for await (const rows of streamAll(params)) all.push(...rows);
            return all;
        },

        getById: async (id: string): Promise<T | undefined> => {
            try {
                const res = await apiClient.get<ApiResponse<T>>(`${cleanEndpoint}/${encodeURIComponent(id)}`);
                return res.data;
            } catch (err) {
                // A missing record is "not found", not an error (callers render their empty state). A record merged away
                // (404 RECORD_MERGED, leads / contacts / organizations only, DAT-02) is thrown on, so the page or drawer can
                // open the surviving record instead (useMergedRecordRedirect).
                if (err instanceof ApiClientError && err.status === 404 && err.details?.code !== 'RECORD_MERGED') return undefined;
                throw err;
            }
        },

        create: async (data: CreateDto, options?: WriteOptions): Promise<T> => {
            const res = await apiClient.post<ApiResponse<T>>(cleanEndpoint, data, { duplicateAck: options?.duplicateAck });
            // The new record goes into this tab's cache as returned (QueryProvider), so opening it asks nothing.
            notifyCrmUpdate(cleanEndpoint, undefined, res.data);
            return res.data;
        },

        update: async (id: string, data: UpdateDto, options?: WriteOptions): Promise<T> => {
            const res = await apiClient.put<ApiResponse<T>>(`${cleanEndpoint}/${encodeURIComponent(id)}`, data, {
                duplicateAck: options?.duplicateAck,
            });
            // The saved record replaces the cached one (detail and list rows) instead of being fetched again.
            notifyCrmUpdate(cleanEndpoint, id, res.data);
            return res.data;
        },

        delete: async (id: string): Promise<void> => {
            await apiClient.delete<ApiResponse<unknown>>(`${cleanEndpoint}/${encodeURIComponent(id)}`);
            notifyCrmUpdate(cleanEndpoint, id);
        },

        deleteBulk: async (ids: string[]): Promise<void> => {
            await bulkDelete(cleanEndpoint, ids);
        },
    };
}
