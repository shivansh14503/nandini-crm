import { referralService, type ReferralListQuery, type ReferralListSummaryQuery } from '@/services/referral.service';
import { createEntityHooks } from './createEntityHooks';
import { queryKeys } from './queryKeys';
import { useServerListPage, useServerListSummary } from './useServerList';

const referralHooks = createEntityHooks(queryKeys.referrals, referralService);

export const useReferrals = referralHooks.useList;
export const usePaginatedReferrals = referralHooks.usePaginatedList;
export const useReferral = referralHooks.useDetail;
export const useCreateReferral = referralHooks.useCreate;
export const useUpdateReferral = referralHooks.useUpdate;
export const useDeleteReferral = referralHooks.useDelete;
export const useBulkDeleteReferrals = referralHooks.useBulkDelete;

/** One page of the Referrals list from the server (POST /api/referrals/query); refreshed by every referral write. */
export function useReferralListPage(body: ReferralListQuery, options: { enabled?: boolean } = {}) {
    return useServerListPage(queryKeys.referrals.lists(), referralService, body, options);
}

/** Pill and scorecard card counts of the Referrals list (POST /api/referrals/summary). */
export function useReferralListSummary(body: ReferralListSummaryQuery, options: { enabled?: boolean } = {}) {
    return useServerListSummary(queryKeys.referrals.lists(), referralService, body, options);
}
