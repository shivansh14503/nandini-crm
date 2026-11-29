import { contactService, type ContactListQuery, type ContactListSummaryQuery } from '@/services/contact.service';
import { createEntityHooks } from './createEntityHooks';
import { queryKeys } from './queryKeys';
import { useServerListPage, useServerListSummary } from './useServerList';

const contactHooks = createEntityHooks(queryKeys.contacts, contactService);

/** Query options for one record (`queryClient.fetchQuery`), shared with the record page and forms. */
export const contactDetailQuery = contactHooks.detailQuery;

export const usePaginatedContacts = contactHooks.usePaginatedList;
export const useContact = contactHooks.useDetail;
export const useCreateContact = contactHooks.useCreate;
export const useUpdateContact = contactHooks.useUpdate;
export const useDeleteContact = contactHooks.useDelete;
export const useBulkDeleteContacts = contactHooks.useBulkDelete;

/**
 * One page of the Contacts list from the server (filters, pill, card, search and sort run in SQL). Keeps the previous
 * page on screen while the next one loads. Under `contacts › list`, so every contact write refreshes it.
 */
export function useContactListPage(body: ContactListQuery, options: { enabled?: boolean } = {}) {
    return useServerListPage(queryKeys.contacts.lists(), contactService, body, options);
}

/** Pill and card counts of the Contacts list. */
export function useContactListSummary(body: ContactListSummaryQuery, options: { enabled?: boolean } = {}) {
    return useServerListSummary(queryKeys.contacts.lists(), contactService, body, options);
}
