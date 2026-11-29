import type { Contact, ContactFormData } from '../types/contact.types';
import { createCrudService } from './base.service';
import { createListQueryApi, createResolveApi, type ListQuery, type ListSummary, type ListSummaryQuery } from './listQuery.service';

/** Quick view pill of the Contacts list (`'all'` = none). */
export type ContactListPill = 'primary' | 'my_contacts' | 'recently_added';
/** The Contacts list has no built-in cards (only an admin's scorecard). */
export type ContactListBucket = never;
export type ContactListQuery = ListQuery<ContactListPill, ContactListBucket>;
export type ContactListSummaryQuery = ListSummaryQuery<ContactListPill>;
export type ContactListSummary = ListSummary<ContactListPill>;

/**
 * A contact as the server-side list returns it (POST /query, /rows, /export and global search): the contact plus its
 * organization's Customer Type (matched like `location`: by organization id, else by name; '' when none).
 */
export type ContactListRow = Contact & { organizationCustomerType?: string };

const baseContactService = createCrudService<Contact, ContactFormData, Partial<ContactFormData>>('/api/contacts');

export const contactService = {
    ...baseContactService,
    /**
     * Server-side list: page, counts, export rows, ids, count and rows by id (POST /query, /summary, /export, /ids,
     * /count, /rows). Rows carry `location` and `organizationCustomerType`.
     */
    ...createListQueryApi<ContactListRow, ContactListPill, ContactListBucket>('/api/contacts'),
    /** The contacts named exactly so (POST /resolve), those still in their job first. */
    ...createResolveApi<ContactListRow>('/api/contacts'),
};
