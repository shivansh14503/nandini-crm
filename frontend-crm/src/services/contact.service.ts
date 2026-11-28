import type { Contact, ContactFormData } from '../types/contact.types';
import { createCrudService } from './base.service';
import { createListQueryApi, type ListQuery, type ListSummary, type ListSummaryQuery } from './listQuery.service';

/** Quick view pill of the Contacts list (`'all'` = none). */
export type ContactListPill = 'primary' | 'my_contacts' | 'recently_added';
/** The Contacts list has no built-in cards (only an admin's scorecard). */
export type ContactListBucket = never;
export type ContactListQuery = ListQuery<ContactListPill, ContactListBucket>;
export type ContactListSummaryQuery = ListSummaryQuery<ContactListPill>;
export type ContactListSummary = ListSummary<ContactListPill>;

const baseContactService = createCrudService<Contact, ContactFormData, Partial<ContactFormData>>('/api/contacts');

export const contactService = {
    ...baseContactService,
    /** Server-side list: page, counts, export rows and ids (POST /query, /summary, /export, /ids). Rows carry `location`. */
    ...createListQueryApi<Contact, ContactListPill, ContactListBucket>('/api/contacts'),
};
