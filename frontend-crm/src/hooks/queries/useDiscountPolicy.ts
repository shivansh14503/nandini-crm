import { useQuery } from '@tanstack/react-query';
import { discountPolicyService } from '@/services/discountPolicy.service';

export const DISCOUNT_POLICY_KEY = ['discount-policy'] as const;

/** The policy as it works now, for the limit and benefit on the opportunity form. */
export function useDiscountPolicy(enabled = true) {
    return useQuery({ queryKey: [...DISCOUNT_POLICY_KEY, 'current'], queryFn: () => discountPolicyService.current(), enabled, staleTime: 60_000 });
}

/** Whether approvals are on and ask for the policy, for Admin › Sales setup › Discount policy. */
export function useDiscountPolicyStatus() {
    return useQuery({ queryKey: [...DISCOUNT_POLICY_KEY, 'status'], queryFn: () => discountPolicyService.status(), staleTime: 30_000 });
}
