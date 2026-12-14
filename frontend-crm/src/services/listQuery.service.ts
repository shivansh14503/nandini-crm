import type { ApiResponse, PaginatedResponse } from '../types/api.types';
import type { FilterCriteria } from '../components/common/TableFilter/types';
import { apiClient } from './apiClient';
import { fetchBinary, parseContentDispositionFileName } from './binaryFetch';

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
    /**
     * One page for a form's record picker (POST /lookup): as `query`, but over the records the user may open, so a
     * lookup popup still offers them when the role hides the module's list (View None, CRM-494).
     */
    lookup: (body: ListQuery<Pill, Bucket>) => Promise<PaginatedResponse<T>>;
    /** `summary` for a record picker's filter counts (POST /lookup/summary), over the records the user may open. */
    lookupSummary: (body: ListSummaryQuery<Pill>) => Promise<ListSummary<Pill>>;
    /**
     * A record picker opened with nothing typed (POST /lookup/recent, CRM-496): the user's recently viewed records the
     * picker's locked filters and pill keep, most recent first, at most the admin's Records shown. Organizations,
     * contacts, opportunities, products and referrals only.
     */
    lookupRecent: (body: Pick<ListQuery<Pill, Bucket>, 'criteria' | 'pill'>) => Promise<{ data: T[]; total: number }>;
    /** A record picked in a picker counts as viewed (POST /lookup/picked, CRM-496). */
    lookupPicked: (id: string) => Promise<void>;
    /** Every record matching the view (≤ 10,000), or just `ids`, in the list's order, for the CSV (POST /export). */
    exportRows: (body: ListView<Pill, Bucket> & { ids?: string[] }) => Promise<ListExportResult<T>>;
    /** Ids of every record matching the view (≤ 10,000), for "Select all matching" (POST /ids). */
    ids: (body: ListView<Pill, Bucket>) => Promise<{ ids: string[]; total: number; truncated: boolean }>;
    /** How many records the Filter dialog's criteria keep (POST /count), for its live "N matching records" line. */
    count: (criteria: Pick<FilterCriteria, 'conditions'>, signal?: AbortSignal) => Promise<number>;
    /**
     * The list rows of these records (POST /rows, at most 1,000 ids), in the order asked, with the list's derived
     * fields. Only live records the user may open (even with the list hidden): unknown and hidden ids are dropped.
     */
    rows: (ids: readonly string[], signal?: AbortSignal) => Promise<T[]>;
    /**
     * A server-built CSV / Excel file of the view or the selected `ids` (POST /export/file, DAT-05 PR B): the module's
     * Form Builder fields, picked by an export field set. Modules without a form answer JSON `null` (→ null here).
     */
    exportFile: (body: ListView<Pill, Bucket> & { ids?: string[] }, file: ExportFileRequest, signal?: AbortSignal) => Promise<ExportFileResult | null>;
    /** The admin's export field sets of the module (GET /export/field-sets), default first. */
    exportFieldSets: () => Promise<ExportFieldSetOption[]>;
}

export type ExportFileFormat = 'csv' | 'xlsx';

/** The file options of a server-built export. */
export interface ExportFileRequest {
    format: ExportFileFormat;
    /** An export field set; absent = the module's default set, else every field. */
    fieldSetId?: string | null;
    /** Every field, even when the module has a default set. */
    allFields?: boolean;
}

export interface ExportFileResult {
    blob: Blob;
    fileName: string;
    /** Rows written. */
    rows: number;
    /** Records that matched (more than `rows` when the file was cut short). */
    total: number;
    limitedBy: 'role' | 'system' | null;
}

/** An export field set as the Export dialog offers it. */
export interface ExportFieldSetOption {
    id: string;
    name: string;
    isDefault: boolean;
}

/** Most rows one server-built export file holds (backend MAX_FILE_EXPORT_ROWS). */
export const MAX_FILE_EXPORT_ROWS = 100_000;
/** Large files take a while to build. */
const EXPORT_FILE_TIMEOUT_MS = 5 * 60_000;

/** Most ids one `POST /<module>/rows` request takes (backend MAX_ROWS_BY_IDS). */
export const MAX_ROWS_BY_IDS = 1000;

/** `POST /<module>/resolve`: which record a typed / picked field text names. */
export interface ResolveQuery {
    /** The field text (trimmed, at most 200 characters); matched case-insensitively against the record's picker label. */
    value: string;
    /** Only records these criteria keep (e.g. a picker's locked filters). */
    criteria?: Pick<FilterCriteria, 'conditions'> | null;
    /** Records these criteria keep come first (e.g. the form's organization). */
    prefer?: Pick<FilterCriteria, 'conditions'> | null;
    /** Most records returned, 1–5 (default 1). */
    limit?: number;
}

/**
 * Records whose picker label is the typed text (POST /resolve): organizations (by name, else the same legal name
 * written differently), contacts (by name, those still in their job first), opportunities (by `opportunityLabel`),
 * Active referrals (by name) and products (by name, any status). Within the records the user may open (also
 * when the role hides the module's list, CRM-494).
 */
export interface ResolveApi<T> {
    resolve: (body: ResolveQuery, signal?: AbortSignal) => Promise<T[]>;
}

/** What a list export answers (POST /export): mirrors backend listEngine `ListExportResult`. */
export interface ListExportResult<T> {
    data: T[];
    total: number;
    truncated: boolean;
    /** The most rows the export could hold: the role's export limit (Admin › Roles, DAT-05) or the system's 10,000. */
    limit?: number;
    /** Which limit cut it short; null when everything fit (older servers send neither). */
    limitedBy?: 'role' | 'system' | null;
}

/**
 * The note shown with "Exported N …" when the export was cut short, e.g. "Only the first 500 of 1,200 matching leads
 * were exported: your role's export limit is 500 rows." Null when everything fit.
 */
export function exportCutNote(res: Pick<ListExportResult<unknown>, 'truncated' | 'total' | 'limitedBy'> & { data: readonly unknown[] }, plural: string): string | null {
    if (!res.truncated) return null;
    const head = `Only the first ${res.data.length.toLocaleString()} of ${res.total.toLocaleString()} matching ${plural}`;
    return res.limitedBy === 'role'
        ? `${head} were exported: your role can export at most ${res.data.length.toLocaleString()} rows at a time.`
        : `${head} fit in one export; narrow the filter to export the rest.`;
}

export function createListQueryApi<T, Pill extends string = string, Bucket extends string = string>(endpoint: string): ListQueryApi<T, Pill, Bucket> {
    return {
        query: (body) => apiClient.post<PaginatedResponse<T>>(`${endpoint}/query`, body),
        summary: async (body) => (await apiClient.post<ApiResponse<ListSummary<Pill>>>(`${endpoint}/summary`, body)).data,
        lookup: (body) => apiClient.post<PaginatedResponse<T>>(`${endpoint}/lookup`, body),
        lookupSummary: async (body) => (await apiClient.post<ApiResponse<ListSummary<Pill>>>(`${endpoint}/lookup/summary`, body)).data,
        lookupRecent: async (body) => (await apiClient.post<ApiResponse<{ data: T[]; total: number }>>(`${endpoint}/lookup/recent`, body)).data,
        lookupPicked: async (id) => {
            await apiClient.post(`${endpoint}/lookup/picked`, { id });
        },
        exportRows: async (body) =>
            (await apiClient.post<ApiResponse<ListExportResult<T>>>(`${endpoint}/export`, { ...body, page: 1, limit: 1 })).data,
        exportFile: async (body, file, signal) => {
            const res = await fetchBinary(
                `${endpoint}/export/file`,
                { method: 'POST', accept: 'text/csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: JSON.stringify({ ...body, ...file, page: 1, limit: 1 }) },
                { signal, timeoutMs: EXPORT_FILE_TIMEOUT_MS, timeoutMessage: 'The export took too long. Narrow the filter and try again.' }
            );
            if ((res.headers.get('Content-Type') ?? '').includes('application/json')) return null;
            const limitedBy = res.headers.get('X-Export-Limited-By');
            const rows = Number(res.headers.get('X-Export-Rows') ?? 0);
            return {
                blob: await res.blob(),
                fileName: parseContentDispositionFileName(res.headers.get('Content-Disposition'), `export.${file.format}`),
                rows,
                total: Math.max(Number(res.headers.get('X-Export-Total') ?? rows), rows),
                limitedBy: limitedBy === 'role' || limitedBy === 'system' ? limitedBy : null,
            };
        },
        exportFieldSets: async () => (await apiClient.get<ApiResponse<ExportFieldSetOption[]>>(`${endpoint}/export/field-sets`)).data,
        ids: async (body) => (await apiClient.post<ApiResponse<{ ids: string[]; total: number; truncated: boolean }>>(`${endpoint}/ids`, { ...body, page: 1, limit: 1 })).data,
        count: async (criteria, signal) =>
            (await apiClient.post<ApiResponse<{ total: number }>>(`${endpoint}/count`, { criteria: { conditions: criteria.conditions } }, { signal })).data.total,
        rows: async (ids, signal) => {
            const unique = [...new Set(ids.filter(Boolean))];
            if (!unique.length) return [];
            // One request per 1,000 ids (the endpoint's cap), in order.
            const chunks: string[][] = [];
            for (let i = 0; i < unique.length; i += MAX_ROWS_BY_IDS) chunks.push(unique.slice(i, i + MAX_ROWS_BY_IDS));
            const pages = await Promise.all(
                chunks.map(async (chunk) => (await apiClient.post<ApiResponse<T[]>>(`${endpoint}/rows`, { ids: chunk }, { signal })).data)
            );
            return pages.flat();
        },
    };
}

/** Client of `POST <endpoint>/resolve` (organizations, contacts, opportunities, referrals and products only). */
export function createResolveApi<T>(endpoint: string): ResolveApi<T> {
    return {
        resolve: async (body, signal) => {
            const value = body.value.trim().slice(0, 200);
            if (!value) return [];
            const res = await apiClient.post<ApiResponse<T[]>>(
                `${endpoint}/resolve`,
                { value, criteria: body.criteria ?? undefined, prefer: body.prefer ?? undefined, limit: body.limit },
                { signal }
            );
            return res.data;
        },
    };
}

/**
 * True when a summary (possibly the previous one, kept on screen while the next loads) is for this grouping and
 * total, so cards never show another field's counts or another total's amounts under the new labels.
 */
export function summaryMatches(summary: Pick<ListSummary, 'groupBy' | 'sumBy'> | undefined, groupBy: string, sumBy: string | null | undefined): boolean {
    return summary !== undefined && summary.groupBy === groupBy && (summary.sumBy ?? null) === (sumBy ?? null);
}
