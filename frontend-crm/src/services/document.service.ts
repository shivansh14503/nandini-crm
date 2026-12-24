import type { ApiResponse } from '../types/api.types';
import type { Document, DocumentCreateInput, DocumentInput } from '../types/document.types';
import type { RecordFile } from '../types/recordFile.types';
import { apiClient } from './apiClient';
import { bulkDelete, createCrudService } from './base.service';
import { createListQueryApi, type ListQuery, type ListSummary, type ListSummaryQuery, type ListView } from './listQuery.service';

/** Quick view pill of the Documents list (`'all'` = none). */
export type DocumentListPill = 'my_documents' | 'recent';
/** The Documents list has no cards. */
export type DocumentListBucket = never;
export type DocumentListQuery = ListQuery<DocumentListPill, DocumentListBucket>;
export type DocumentListView = ListView<DocumentListPill, DocumentListBucket>;
export type DocumentListSummaryQuery = ListSummaryQuery<DocumentListPill>;
export type DocumentListSummary = ListSummary<DocumentListPill>;

const baseDocumentService = createCrudService<Document, DocumentCreateInput, DocumentInput>('/api/documents');

/**
 * Activities › Documents (`/api/documents`): the document of each opportunity, written here (CRM-693) or in the opportunity
 * form's Documentation section.
 */
export const documentService = {
    ...baseDocumentService,
    /** Deletes the selected ones; those that can't be deleted stay, with the reason (POST /bulk-delete). */
    deleteSelected: (ids: string[]) => bulkDelete('/api/documents', ids),
    /** Server-side list: page, counts, export rows, ids, count and rows by id (POST /query, /summary, /export, /ids, /count, /rows). */
    ...createListQueryApi<Document, DocumentListPill, DocumentListBucket>('/api/documents'),
    /** The uploaded file of each of these documents the user may see, for "Download Selected Files" (POST /files). */
    files: async (ids: string[]): Promise<{ id: string; documentFile: RecordFile | null }[]> =>
        (await apiClient.post<ApiResponse<{ id: string; documentFile: RecordFile | null }[]>>('/api/documents/files', { ids })).data,
};
