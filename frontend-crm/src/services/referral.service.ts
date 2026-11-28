import type { Referral, ReferralFormData } from '../types/referral.types';
import { createCrudService } from './base.service';
import { createListQueryApi, type ListQuery, type ListSummary, type ListSummaryQuery } from './listQuery.service';

/** Quick view pill of the Referrals list (`'all'` = none). */
export type ReferralListPill = 'active' | 'inactive' | 'my_referrals';
/** Referrals have no built-in cards (only an admin's scorecard). */
export type ReferralListBucket = never;
export type ReferralListQuery = ListQuery<ReferralListPill, ReferralListBucket>;
export type ReferralListSummaryQuery = ListSummaryQuery<ReferralListPill>;
export type ReferralListSummary = ListSummary<ReferralListPill>;

const baseReferralService = createCrudService<Referral, ReferralFormData, Partial<ReferralFormData>>('/api/referrals');

/** `/api/referrals` CRUD. Active referrals feed the Referred By picker on leads and opportunities. */
export const referralService = {
    ...baseReferralService,
    /** Server-side list: page, counts, export rows and ids (POST /query, /summary, /export, /ids). */
    ...createListQueryApi<Referral, ReferralListPill, ReferralListBucket>('/api/referrals'),
};
