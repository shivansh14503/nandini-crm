import type { ApiResponse, PaginatedResponse } from '../types/api.types';
import type { FilterCriteria } from '../components/common/TableFilter/types';
import { apiClient } from './apiClient';

/**
 * Client of the server-side list engine (backend shared/listQuery/listEngine.ts): every list screen sends its
 * Filter dialog criteria, quick view pill, selected card, search, sort and page, and gets one page back, so it never
 * downloads the whole table.
 */

/** What a list shows, sent to POST /api/<module>/query (filters, pill, card, search, sort and page run in SQL). */
export interface ListQuery<Pill extends string = string, Bucket extends string = string> {
    page: number;
    limit: number;
    search?: string;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    /** The Filter dialog's applied criteria. */
    criteria?: Pick<FilterCriteria, 'conditions'> | null;
    /** Quick view pill (`'all'` = none). */
    pill?: Pill | 'all';
    /** Built-in card (until an admin saves a scorecard); ignored when `card` is set. */
    bucket?: Bucket | 'all';
    /** A scorecard card: records whose field holds this value. */
    card?: { fieldKey: string; value: string } | null;
}

/** The list's view without paging: what the export and "Select all matching" ask for. */
export type ListView<Pill extends string = string, Bucket extends string = string> = Omit<ListQuery<Pill, Bucket>, 'page' | 'limit'>;

export interface ListSummaryQuery<Pill extends string = string> {
    criteria?: Pick<FilterCriteria, 'conditions'> | null;
    pill?: Pill | 'all';
    /** Field the cards count by: the built-in cards' field, else the scorecard's dropdown field. */
    groupBy: string;
    /** Amount / number field the cards total. */
    sumBy?: string | null;
}

/** Counts for a list's pills (over the filtered records) and cards (over the active pill). */
export interface ListSummary<Pill extends string = string> {
    /** The field `groups` are by (the request's, or the module's default when that field is unknown). */
    groupBy: string;
    /** The total asked for (`sumBy` of the request, echoed). */
    sumBy: string | null;
    total: number;
    pills: Record<Pill, number>;
    groups: { value: string; count: number; amount: number }[];
    groupTotal: number;
    groupTotalAmount: number;
}

export interface ListQueryApi<T, Pill extends string = string, Bucket extends string = string> {
    /** One page (POST /query). */
    query: (body: ListQuery<Pill, Bucket>) => Promise<PaginatedResponse<T>>;
    /** Pill and card counts (POST /summary). */
    summary: (body: ListSummaryQuery<Pill>) => Promise<ListSummary<Pill>>;
    /** Every record matching the view (≤ 10,000), or just `ids`, in the list's order, for the CSV (POST /export). */
    exportRows: (body: ListView<Pill, Bucket> & { ids?: string[] }) => Promise<{ data: T[]; total: number; truncated: boolean }>;
    /** Ids of every record matching the view (≤ 10,000), for "Select all matching" (POST /ids). */
    ids: (body: ListView<Pill, Bucket>) => Promise<{ ids: string[]; total: number; truncated: boolean }>;
    /** How many records the Filter dialog's criteria keep (POST /count), for its live "N matching records" line. */
    count: (criteria: Pick<FilterCriteria, 'conditions'>, signal?: AbortSignal) => Promise<number>;
}

export function createListQueryApi<T, Pill extends string = string, Bucket extends string = string>(endpoint: string): ListQueryApi<T, Pill, Bucket> {
    return {
        query: (body) => apiClient.post<PaginatedResponse<T>>(`${endpoint}/query`, body),
        summary: async (body) => (await apiClient.post<ApiResponse<ListSummary<Pill>>>(`${endpoint}/summary`, body)).data,
        exportRows: async (body) =>
            (await apiClient.post<ApiResponse<{ data: T[]; total: number; truncated: boolean }>>(`${endpoint}/export`, { ...body, page: 1, limit: 1 })).data,
        ids: async (body) => (await apiClient.post<ApiResponse<{ ids: string[]; total: number; truncated: boolean }>>(`${endpoint}/ids`, { ...body, page: 1, limit: 1 })).data,
        count: async (criteria, signal) =>
            (await apiClient.post<ApiResponse<{ total: number }>>(`${endpoint}/count`, { criteria: { conditions: criteria.conditions } }, { signal })).data.total,
    };
}

/**
 * True when a summary (possibly the previous one, kept on screen while the next loads) is for this grouping and
 * total, so cards never show another field's counts or another total's amounts under the new labels.
 */
export function summaryMatches(summary: Pick<ListSummary, 'groupBy' | 'sumBy'> | undefined, groupBy: string, sumBy: string | null | undefined): boolean {
    return summary !== undefined && summary.groupBy === groupBy && (summary.sumBy ?? null) === (sumBy ?? null);
}
