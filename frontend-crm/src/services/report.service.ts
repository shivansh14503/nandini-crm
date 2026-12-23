import type { ApiResponse } from '../types/api.types';
import type {
    ReportLinkGraph,
    ReportCatalog,
    ReportCreateInput,
    ReportDefinition,
    ReportDrillMark,
    ReportDto,
    ReportModule,
    ReportResult,
    ReportUpdateInput,
    StandardReportDto,
} from '../types/report.types';
import { apiClient } from './apiClient';
import { fetchBinary, parseContentDispositionFileName } from './binaryFetch';
import type { ExportFileFormat, ExportFileResult } from './listQuery.service';

/** A report also exports as a PDF (CRM-336). */
export type ReportExportFormat = ExportFileFormat | 'pdf';

/** The Reports page (RPT-02, Jira CRM-314): backend /api/reports (modules/reports/report.routes.ts). */

const BASE = '/api/reports';
const EXPORT_TIMEOUT_MS = 5 * 60 * 1000;

/** Asks for a report as a CSV / Excel / PDF file, and says how many records are in it. */
export async function reportFile(endpoint: string, body: { format: ReportExportFormat }): Promise<ExportFileResult> {
    const res = await fetchBinary(
        endpoint,
        { method: 'POST', accept: 'text/csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/pdf', body: JSON.stringify(body) },
        { timeoutMs: EXPORT_TIMEOUT_MS, timeoutMessage: 'The export took too long. Narrow the filter and try again.' }
    );
    const limitedBy = res.headers.get('X-Export-Limited-By');
    const rows = Number(res.headers.get('X-Export-Rows') ?? 0);
    return {
        blob: await res.blob(),
        fileName: parseContentDispositionFileName(res.headers.get('Content-Disposition'), `report.${body.format}`),
        rows,
        total: Math.max(Number(res.headers.get('X-Export-Total') ?? rows), rows),
        limitedBy: limitedBy === 'role' || limitedBy === 'system' ? limitedBy : null,
    };
}

export const reportService = {
    /** A module's fields, then those of the related modules at the end of `paths` (path tokens). */
    catalog: async (module: ReportModule, paths: readonly string[] = []): Promise<ReportCatalog> => {
        const query = paths.map((path) => `path=${encodeURIComponent(path)}`).join('&');
        return (await apiClient.get<ApiResponse<ReportCatalog>>(`${BASE}/catalog/${encodeURIComponent(module)}${query ? `?${query}` : ''}`)).data;
    },
    /** Every module's links to other modules the user can view (the builder's module tree). */
    links: async (): Promise<ReportLinkGraph> => (await apiClient.get<ApiResponse<ReportLinkGraph>>(`${BASE}/links`)).data,
    /** Runs a definition; with `drill`, a table report lists only the records behind those marks of a chart. */
    run: async (body: { module: ReportModule; definition: ReportDefinition; page?: number; limit?: number; drill?: ReportDrillMark[] }, signal?: AbortSignal): Promise<ReportResult> =>
        (await apiClient.post<ApiResponse<ReportResult>>(`${BASE}/run`, body, { signal })).data,
    /** The report as a CSV / Excel / PDF file (needs Export on the module; capped like a list export, a PDF at 2,000 records). */
    export: (body: { module: ReportModule; definition: ReportDefinition; format: ReportExportFormat; name?: string }): Promise<ExportFileResult> => reportFile(`${BASE}/export`, body),
    shareRoles: async (): Promise<{ id: number; name: string }[]> => (await apiClient.get<ApiResponse<{ id: number; name: string }[]>>(`${BASE}/share-roles`)).data,
    /** Standard reports (RPT-03) on modules the user can view. */
    standard: async (): Promise<StandardReportDto[]> => (await apiClient.get<ApiResponse<StandardReportDto[]>>(`${BASE}/standard`)).data,
    standardOne: async (id: string): Promise<StandardReportDto> => (await apiClient.get<ApiResponse<StandardReportDto>>(`${BASE}/standard/${encodeURIComponent(id)}`)).data,
    list: async (): Promise<ReportDto[]> => (await apiClient.get<ApiResponse<ReportDto[]>>(BASE)).data,
    get: async (id: string): Promise<ReportDto> => (await apiClient.get<ApiResponse<ReportDto>>(`${BASE}/${encodeURIComponent(id)}`)).data,
    create: async (input: ReportCreateInput): Promise<ReportDto> => (await apiClient.post<ApiResponse<ReportDto>>(BASE, input)).data,
    update: async (id: string, input: ReportUpdateInput): Promise<ReportDto> => (await apiClient.put<ApiResponse<ReportDto>>(`${BASE}/${encodeURIComponent(id)}`, input)).data,
    remove: async (id: string): Promise<void> => {
        await apiClient.delete<ApiResponse<unknown>>(`${BASE}/${encodeURIComponent(id)}`);
    },
};
