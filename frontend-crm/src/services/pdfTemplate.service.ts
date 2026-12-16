import { ENV } from '../config/env';
import type { ApiResponse } from '../types/api.types';
import type {
    PdfAsset,
    PdfBlobResult,
    PdfDisposition,
    PdfFieldRegistry,
    PdfModule,
    PdfRecordKind,
    PdfSampleKey,
    PdfTemplate,
    PdfTemplateCreateInput,
    PdfTemplateExportWhich,
    PdfTemplateFile,
    PdfTemplateImportResult,
    PdfRenderContext,
    PdfSavedItem,
    PdfSavedItemSyncResult,
    PdfTemplateListItem,
    PdfTemplatePublishInput,
    PdfTemplateStarter,
    PdfTemplateUpdateInput,
    PdfTemplateVersionDetail,
    PdfTemplateVersionItem,
    PrintButtonSettings,
} from '../types/pdfTemplate.types';
import type { PdfDocument, SavedItemContent } from '../lib/pdf-document';
import { ApiClientError, apiClient } from './apiClient';
import { fetchBinary as fetchBinaryWith, parseContentDispositionFileName } from './binaryFetch';
import { notifyCrmUpdate } from './crmSync';

const ENDPOINT = '/api/pdf-templates';
const ASSET_ENDPOINT = '/api/pdf-assets';
const SAVED_ENDPOINT = '/api/pdf-saved-items';

/** Record endpoints per kind of record printed (`GET <endpoint>/:id/pdf`). */
const RECORD_ENDPOINTS: Record<PdfRecordKind, string> = {
    QUOTATION: '/api/quotations',
    CONTRACT: '/api/contracts',
    OPPORTUNITY: '/api/opportunities',
    LEAD: '/api/leads',
    ORGANIZATION: '/api/organizations',
    CONTACT: '/api/contacts',
    TICKET: '/api/tickets',
    DEVELOPMENT_PROJECT: '/api/development-projects',
    SUB_OPPORTUNITY: '/api/sub-opportunities',
};

/** `GET <endpoint>/:id/pdf?disposition=…&templateId=…` (no template: the server picks the record's). */
function recordPdfPath(module: PdfRecordKind, id: string, templateId: string | undefined, disposition: PdfDisposition): string {
    const qs = new URLSearchParams({ disposition });
    if (templateId) qs.set('templateId', templateId);
    return `${RECORD_ENDPOINTS[module]}/${encodeURIComponent(id)}/pdf?${qs.toString()}`;
}

/** PDFs can take a while for long quotations on a cold Chromium; matches the API's render timeout plus slack. */
const BINARY_TIMEOUT_MS = 45_000;

export { parseContentDispositionFileName };

const fetchBinary = (endpoint: string, init: RequestInit & { accept: string }, signal?: AbortSignal) =>
    fetchBinaryWith(endpoint, init, { signal, timeoutMs: BINARY_TIMEOUT_MS, timeoutMessage: 'Generating the PDF took too long. Please try again.' });

const writeNotify = (id?: string) => notifyCrmUpdate(ENDPOINT, id);

export const pdfTemplateService = {
    endpoint: ENDPOINT,

    list: async (params: { module?: PdfModule; includeInactive?: boolean } = {}): Promise<PdfTemplateListItem[]> => {
        const res = await apiClient.get<ApiResponse<PdfTemplateListItem[]>>(ENDPOINT, {
            params: { module: params.module, includeInactive: params.includeInactive ? 'true' : undefined },
        });
        return res.data;
    },

    get: async (id: string): Promise<PdfTemplate> => (await apiClient.get<ApiResponse<PdfTemplate>>(`${ENDPOINT}/${encodeURIComponent(id)}`)).data,

    /** The starter gallery's designs (CRM-432). */
    starters: async (module: PdfModule): Promise<PdfTemplateStarter[]> =>
        (await apiClient.get<ApiResponse<PdfTemplateStarter[]>>(`${ENDPOINT}/starters`, { params: { module } })).data,

    fields: async (module: PdfModule): Promise<PdfFieldRegistry> =>
        (await apiClient.get<ApiResponse<PdfFieldRegistry>>(`${ENDPOINT}/fields`, { params: { module } })).data,

    create: async (input: PdfTemplateCreateInput): Promise<PdfTemplate> => {
        const res = await apiClient.post<ApiResponse<PdfTemplate>>(ENDPOINT, input);
        writeNotify(res.data.id);
        return res.data;
    },

    update: async (id: string, input: PdfTemplateUpdateInput): Promise<PdfTemplate> => {
        const res = await apiClient.put<ApiResponse<PdfTemplate>>(`${ENDPOINT}/${encodeURIComponent(id)}`, input);
        writeNotify(id);
        return res.data;
    },

    /** The sent document, or the saved draft, prints from now on as the next version (CRM-366). */
    publish: async (id: string, input: PdfTemplatePublishInput): Promise<PdfTemplate> => {
        const res = await apiClient.post<ApiResponse<PdfTemplate>>(`${ENDPOINT}/${encodeURIComponent(id)}/publish`, input);
        writeNotify(id);
        return res.data;
    },

    /** Drops the unpublished changes. */
    discardDraft: async (id: string, version: number): Promise<PdfTemplate> => {
        const res = await apiClient.post<ApiResponse<PdfTemplate>>(`${ENDPOINT}/${encodeURIComponent(id)}/discard-draft`, { version });
        writeNotify(id);
        return res.data;
    },

    /** Published versions, newest first (CRM-367). */
    versions: async (id: string): Promise<PdfTemplateVersionItem[]> =>
        (await apiClient.get<ApiResponse<PdfTemplateVersionItem[]>>(`${ENDPOINT}/${encodeURIComponent(id)}/versions`)).data,

    version: async (id: string, versionNo: number): Promise<PdfTemplateVersionDetail> =>
        (await apiClient.get<ApiResponse<PdfTemplateVersionDetail>>(`${ENDPOINT}/${encodeURIComponent(id)}/versions/${versionNo}`)).data,

    /** Into the draft, or with `publish` straight away as the next version. */
    restoreVersion: async (id: string, versionNo: number, input: { version: number; publish: boolean }): Promise<PdfTemplate> => {
        const res = await apiClient.post<ApiResponse<PdfTemplate>>(`${ENDPOINT}/${encodeURIComponent(id)}/versions/${versionNo}/restore`, input);
        writeNotify(id);
        return res.data;
    },

    duplicate: async (id: string, name?: string): Promise<PdfTemplate> => {
        const res = await apiClient.post<ApiResponse<PdfTemplate>>(`${ENDPOINT}/${encodeURIComponent(id)}/duplicate`, name ? { name } : {});
        writeNotify(res.data.id);
        return res.data;
    },

    /** The template as a file with its images inline (CRM-429), and the name to save it as. */
    exportFile: async (id: string, which: PdfTemplateExportWhich): Promise<{ fileName: string; file: PdfTemplateFile }> =>
        (await apiClient.get<ApiResponse<{ fileName: string; file: PdfTemplateFile }>>(`${ENDPOINT}/${encodeURIComponent(id)}/export`, { params: { which } })).data,

    /** A new, inactive template from an exported file (the parsed JSON, sent as is). */
    importFile: async (file: unknown): Promise<PdfTemplateImportResult> => {
        const res = await apiClient.post<ApiResponse<PdfTemplateImportResult>>(`${ENDPOINT}/import`, file);
        writeNotify(res.data.template.id);
        return res.data;
    },

    /** Each module's Print / PDF button text and tooltip (any user, CRM-451). */
    printButtons: async (): Promise<PrintButtonSettings> => (await apiClient.get<ApiResponse<PrintButtonSettings>>(`${ENDPOINT}/print-buttons`)).data,

    setActive: async (id: string, isActive: boolean): Promise<PdfTemplateListItem> => {
        const res = await apiClient.patch<ApiResponse<PdfTemplateListItem>>(`${ENDPOINT}/${encodeURIComponent(id)}/active`, { isActive });
        writeNotify(id);
        return res.data;
    },

    remove: async (id: string): Promise<void> => {
        await apiClient.delete<ApiResponse<unknown>>(`${ENDPOINT}/${encodeURIComponent(id)}`);
        writeNotify(id);
    },

    /** PDF of an unsaved builder document (sample data unless a record is picked). */
    previewPdf: async (module: PdfModule, document: PdfDocument, recordId: string | undefined, sample: PdfSampleKey, signal?: AbortSignal): Promise<Blob> => {
        const res = await fetchBinary(`${ENDPOINT}/preview`, { method: 'POST', accept: 'application/pdf', body: JSON.stringify({ module, document, recordId, sample: recordId ? undefined : sample }) }, signal);
        return res.blob();
    },

    /** The record (or sample) context the builder canvas renders blocks with. */
    context: async (module: PdfModule, recordId: string | undefined, sample: PdfSampleKey): Promise<PdfRenderContext> =>
        (await apiClient.get<ApiResponse<PdfRenderContext>>(`${ENDPOINT}/context`, { params: { module, recordId, sample: recordId ? undefined : sample } })).data,

    savedItems: async (module: PdfModule): Promise<PdfSavedItem[]> => (await apiClient.get<ApiResponse<PdfSavedItem[]>>(SAVED_ENDPOINT, { params: { module } })).data,

    saveItem: async (module: PdfModule, name: string, content: SavedItemContent, synced: boolean): Promise<PdfSavedItem> =>
        (await apiClient.post<ApiResponse<PdfSavedItem>>(SAVED_ENDPOINT, { module, name, content, synced })).data,

    /** "Update everywhere" (CRM-431): the copy's content becomes the synced item's next revision in every other template. */
    syncItem: async (id: string, input: { revision: number; content: SavedItemContent; templateId?: string }): Promise<PdfSavedItemSyncResult> => {
        const res = await apiClient.put<ApiResponse<PdfSavedItemSyncResult>>(`${SAVED_ENDPOINT}/${encodeURIComponent(id)}/sync`, input);
        // Other templates changed: their lists and open copies must reload.
        notifyCrmUpdate(ENDPOINT);
        return res.data;
    },

    removeSavedItem: async (id: string): Promise<void> => {
        await apiClient.delete<ApiResponse<unknown>>(`${SAVED_ENDPOINT}/${encodeURIComponent(id)}`);
    },

    /** A record's PDF as a Blob plus the server's file name. */
    fetchRecordPdf: async (module: PdfRecordKind, id: string, templateId?: string, disposition: PdfDisposition = 'inline', signal?: AbortSignal): Promise<PdfBlobResult> => {
        const res = await fetchBinary(recordPdfPath(module, id, templateId, disposition), { method: 'GET', accept: 'application/pdf' }, signal);
        const blob = await res.blob();
        return { blob, fileName: parseContentDispositionFileName(res.headers.get('Content-Disposition'), `${id}.pdf`) };
    },

    /**
     * Address of a record's PDF to open in the browser's own PDF viewer (Preview, CRM-578): the session cookie signs the
     * request in, the viewer's title is the PDF's title and its Download saves under the server's file name.
     */
    recordPdfUrl: (module: PdfRecordKind, id: string, templateId?: string): string => `${ENV.API_URL}${recordPdfPath(module, id, templateId, 'inline')}`,

    /** Uploads an image to the PDF image store. `endpoint`: another door to the same store (a company's logo / seal). */
    uploadAsset: async (file: File, endpoint: string = ASSET_ENDPOINT): Promise<PdfAsset> => {
        const data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new ApiClientError('Could not read the file.', undefined, { message: 'Could not read the file.' }));
            reader.readAsDataURL(file);
        });
        const res = await apiClient.post<ApiResponse<PdfAsset>>(endpoint, { fileName: file.name, mimeType: file.type, data });
        return res.data;
    },

    /** Absolute URL of an uploaded asset (images load with the session cookie). */
    assetUrl: (key: string): string => `${ENV.API_URL}${ASSET_ENDPOINT}/${encodeURIComponent(key)}`,
};
