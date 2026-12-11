import type { ApiResponse } from '../types/api.types';
import type { DiscountPolicyOptions, MyDiscountLimits } from '../types/discountPolicy.types';
import { apiClient } from './apiClient';

/** Discount policy (SAL-03): backend modules/discount-policy/discountPolicy.routes.ts. The policy itself is an admin setting. */
export const discountPolicyService = {
    async mine(): Promise<MyDiscountLimits> {
        return (await apiClient.get<ApiResponse<MyDiscountLimits>>('/api/discount-policy/mine')).data;
    },
    async options(): Promise<DiscountPolicyOptions> {
        return (await apiClient.get<ApiResponse<DiscountPolicyOptions>>('/api/admin/discount-policy/options')).data;
    },
};
