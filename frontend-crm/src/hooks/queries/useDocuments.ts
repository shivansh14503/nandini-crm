import { documentService, type DocumentListQuery, type DocumentListSummaryQuery } from '@/services/document.service';
import { createEntityHooks } from './createEntityHooks';
import { queryKeys } from './queryKeys';
import { useServerListPage, useServerListSummary } from './useServerList';

/** Activities › Documents: list and detail only (documents are written from the opportunity form). */
const documentHooks = createEntityHooks(queryKeys.documents, documentService);

export const useDocuments = documentHooks.useList;
export const useDocument = documentHooks.useDetail;

/**
 * One page of the Documents list from the server (filters, pill, search and sort run in SQL). Keeps the previous
 * page on screen while the next one loads. Under `documents › list`, so the opportunity writes that refresh
 * documents refresh it too.
 */
export function useDocumentListPage(body: DocumentListQuery, options: { enabled?: boolean } = {}) {
    return useServerListPage(queryKeys.documents.lists(), documentService, body, options);
}

/** Pill counts of the Documents list. */
export function useDocumentListSummary(body: DocumentListSummaryQuery, options: { enabled?: boolean } = {}) {
    return useServerListSummary(queryKeys.documents.lists(), documentService, body, options);
}
