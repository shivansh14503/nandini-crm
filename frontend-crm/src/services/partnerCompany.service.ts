import type { ExtendedPartnerCompany, PartnerCompanyFormData } from '../types/partner.types';
import { createCrudService } from './base.service';
import { createListQueryApi, type ListQuery, type ListSummary, type ListSummaryQuery } from './listQuery.service';

/** Quick view tab of the Partner Companies list (`'all'` = none). */
export type PartnerCompanyListPill = 'mine' | 'recently_added';
/** The list has no built-in cards (only an admin's scorecard). */
export type PartnerCompanyListBucket = never;
export type PartnerCompanyListQuery = ListQuery<PartnerCompanyListPill, PartnerCompanyListBucket>;
export type PartnerCompanyListSummaryQuery = ListSummaryQuery<PartnerCompanyListPill>;
export type PartnerCompanyListSummary = ListSummary<PartnerCompanyListPill>;

const basePartnerCompanyService = createCrudService<ExtendedPartnerCompany, PartnerCompanyFormData, Partial<PartnerCompanyFormData>>(
    '/api/partner-companies'
);

/**
 * `/api/partner-companies` CRUD. Writes broadcast `notifyCrmUpdate('/api/partner-companies')`; QueryProvider
 * maps that to the `partnerCompanies` queries, which include the partner company / contact lookups (suggestions and
 * popups), so pickers across the app see new / renamed / deleted partners right away.
 */
export const partnerCompanyService = {
    ...basePartnerCompanyService,
    /** Server-side list: page, counts, export rows, ids, count and rows by id (POST /query, /summary, /export, /ids, /count, /rows). */
    ...createListQueryApi<ExtendedPartnerCompany, PartnerCompanyListPill, PartnerCompanyListBucket>('/api/partner-companies'),
};
