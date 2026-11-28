import { getCountryNameByCode } from '@/data/addressMaster';
import { findCrmUser } from '@/services/masterData.store';
import type { ExtendedPartnerCompany } from '@/types/partner.types';

// Display values shared by the table cells, the search results' search and sort, and the CSV export.
export const primaryEmail = (p: ExtendedPartnerCompany) =>
    (p.emailAddress?.find((e) => e.isPrimary) ?? p.emailAddress?.[0])?.email || p.email || '';
export const cityOf = (p: ExtendedPartnerCompany) => p.billingCity || p.city || '';
export const countryOf = (p: ExtendedPartnerCompany) => getCountryNameByCode(p.billingCountry) || p.billingCountry || '';
export const assigneeOf = (p: ExtendedPartnerCompany) => findCrmUser(p.assignedTo)?.name || p.assignedTo || '';
