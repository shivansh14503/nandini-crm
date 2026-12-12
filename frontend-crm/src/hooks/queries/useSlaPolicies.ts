import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { slaPolicyService } from '@/services/slaPolicy.service';
import type { SlaPolicy, SlaPolicyInput, SlaReportDays } from '@/types/sla.types';
import { queryKeys } from './queryKeys';

/** SLA policies (AUT-04): Admin › Service setup › SLA Policies. */
export const SLA_POLICIES_KEY = ['sla-policies'] as const;

export function useSlaPolicies() {
    return useQuery({ queryKey: [...SLA_POLICIES_KEY, 'list'], queryFn: () => slaPolicyService.list(), staleTime: 15_000 });
}

export function useSlaPolicyOptions() {
    return useQuery({ queryKey: [...SLA_POLICIES_KEY, 'options'], queryFn: () => slaPolicyService.options(), staleTime: 60_000 });
}

export function useSlaReport(days: SlaReportDays) {
    return useQuery({ queryKey: [...SLA_POLICIES_KEY, 'report', days], queryFn: () => slaPolicyService.report(days), staleTime: 60_000 });
}

export function useSlaPolicyMutations() {
    const queryClient = useQueryClient();
    const refresh = () => {
        void queryClient.invalidateQueries({ queryKey: SLA_POLICIES_KEY });
        // Ticket reads carry the timer, and a policy change re-matches the open tickets.
        void queryClient.invalidateQueries({ queryKey: queryKeys.tickets.all });
    };
    return {
        create: useMutation({ mutationFn: (input: SlaPolicyInput) => slaPolicyService.create(input), onSuccess: refresh }),
        update: useMutation({ mutationFn: ({ policy, input }: { policy: SlaPolicy; input: SlaPolicyInput }) => slaPolicyService.update(policy.id, input, policy.updatedAt), onSuccess: refresh }),
        setActive: useMutation({ mutationFn: ({ policy, isActive }: { policy: SlaPolicy; isActive: boolean }) => slaPolicyService.setActive(policy.id, isActive, policy.updatedAt), onSuccess: refresh }),
        remove: useMutation({ mutationFn: (id: string) => slaPolicyService.remove(id), onSuccess: refresh }),
        reorder: useMutation({ mutationFn: (ids: string[]) => slaPolicyService.reorder(ids), onSuccess: refresh }),
    };
}
