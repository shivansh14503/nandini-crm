import type { ApiResponse } from '../types/api.types';
import type { DiscountPolicy, DiscountPolicyStatus } from '../types/discountPolicy.types';
import { apiClient } from './apiClient';

/** Discount policy (CRM-696): backend modules/discount-policy/discountPolicy.routes.ts. The policy itself is an admin setting. */
export const discountPolicyService = {
    /** The policy as it works now: `enabled` is false while nothing would ask for approval. */
    async current(): Promise<DiscountPolicy> {
        return (await apiClient.get<ApiResponse<DiscountPolicy>>('/api/discount-policy')).data;
    },
    async status(): Promise<DiscountPolicyStatus> {
        return (await apiClient.get<ApiResponse<DiscountPolicyStatus>>('/api/admin/discount-policy/status')).data;
    },
};
