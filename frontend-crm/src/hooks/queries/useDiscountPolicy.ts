import { useQuery } from '@tanstack/react-query';
import { discountPolicyService } from '@/services/discountPolicy.service';

export const DISCOUNT_POLICY_KEY = ['discount-policy'] as const;

/** The signed-in user's discount limits (the hint over the line items of a quotation or opportunity form). */
export function useMyDiscountLimits() {
    return useQuery({ queryKey: [...DISCOUNT_POLICY_KEY, 'mine'], queryFn: () => discountPolicyService.mine(), staleTime: 60_000 });
}

/** Roles and whether approvals are on, for Admin › Sales setup › Discount policy. */
export function useDiscountPolicyOptions() {
    return useQuery({ queryKey: [...DISCOUNT_POLICY_KEY, 'options'], queryFn: () => discountPolicyService.options(), staleTime: 30_000 });
}
