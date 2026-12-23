import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { approvalService, type ApprovalLogQuery } from '@/services/approval.service';
import { notifyCrmUpdate } from '@/services/crmSync';
import type { ApprovalModule, ApprovalProcess, ApprovalProcessInput, ApprovalRequest, MyApprovalsTab, RecordApproval } from '@/types/approval.types';

/** Approvals (AUT-03): the admin's processes and log, a person's requests, a record's standing. */
export const APPROVALS_KEY = ['approvals'] as const;

export function useApprovalProcesses(module: ApprovalModule) {
    return useQuery({ queryKey: [...APPROVALS_KEY, 'processes', module], queryFn: () => approvalService.processes(module), staleTime: 15_000 });
}

export function useApprovalOptions(module: ApprovalModule) {
    return useQuery({ queryKey: [...APPROVALS_KEY, 'options', module], queryFn: () => approvalService.options(module), staleTime: 60_000 });
}

export function useApprovalLog(q: Omit<ApprovalLogQuery, 'cursor'>) {
    return useInfiniteQuery({
        queryKey: [...APPROVALS_KEY, 'log', q],
        queryFn: ({ pageParam }) => approvalService.log({ ...q, cursor: pageParam }),
        initialPageParam: undefined as string | undefined,
        getNextPageParam: (last) => last.nextCursor ?? undefined,
        staleTime: 10_000,
    });
}

/** Process writes: the module's list refreshes after each (and the log, since turning one off cancels requests). */
export function useApprovalProcessMutations(module: ApprovalModule) {
    const queryClient = useQueryClient();
    const refresh = () => {
        void queryClient.invalidateQueries({ queryKey: [...APPROVALS_KEY, 'processes', module] });
        void queryClient.invalidateQueries({ queryKey: [...APPROVALS_KEY, 'log'] });
    };
    return {
        create: useMutation({ mutationFn: (input: ApprovalProcessInput) => approvalService.create(module, input), onSuccess: refresh }),
        update: useMutation({ mutationFn: ({ process, input }: { process: ApprovalProcess; input: ApprovalProcessInput }) => approvalService.update(process.id, input, process.updatedAt), onSuccess: refresh }),
        setActive: useMutation({ mutationFn: ({ process, isActive }: { process: ApprovalProcess; isActive: boolean }) => approvalService.setActive(process.id, isActive, process.updatedAt), onSuccess: refresh }),
        remove: useMutation({ mutationFn: (id: string) => approvalService.remove(id), onSuccess: refresh }),
        reorder: useMutation({ mutationFn: (ids: string[]) => approvalService.reorder(module, ids), onSuccess: refresh }),
    };
}

export function useMyApprovals(tab: MyApprovalsTab) {
    return useInfiniteQuery({
        queryKey: [...APPROVALS_KEY, 'mine', tab],
        queryFn: ({ pageParam }) => approvalService.mine(tab, pageParam),
        initialPageParam: undefined as string | undefined,
        getNextPageParam: (last) => last.nextCursor ?? undefined,
        staleTime: 10_000,
    });
}

/** Whether approvals are on and how many requests wait for the reader (the navbar button); refreshed every minute. */
export function useApprovalSummary(enabled = true) {
    return useQuery({ queryKey: [...APPROVALS_KEY, 'summary'], queryFn: () => approvalService.summary(), staleTime: 30_000, refetchInterval: 60_000, enabled });
}

export function useApprovalRequest(id: string | null) {
    return useQuery({ queryKey: [...APPROVALS_KEY, 'request', id], queryFn: () => approvalService.request(id as string), enabled: Boolean(id), staleTime: 5_000 });
}

/** A record's standing. Asked only while approvals are on, for a saved record of an approval module. */
export function useRecordApproval(module: ApprovalModule | null, entityId: string | null | undefined) {
    const summary = useApprovalSummary(Boolean(module && entityId));
    return useQuery({
        queryKey: [...APPROVALS_KEY, 'record', module, entityId],
        queryFn: () => approvalService.record(module as ApprovalModule, entityId as string),
        enabled: Boolean(module && entityId && summary.data?.enabled),
        staleTime: 15_000,
    });
}

/** A record's standing as it is now, asked once (after its save); null while approvals are off. */
export function useFetchRecordApproval() {
    const queryClient = useQueryClient();
    return useCallback(
        async (module: ApprovalModule, entityId: string): Promise<RecordApproval | null> => {
            const summary = await queryClient.fetchQuery({ queryKey: [...APPROVALS_KEY, 'summary'], queryFn: () => approvalService.summary(), staleTime: 60_000 });
            if (!summary.enabled) return null;
            return queryClient.fetchQuery({ queryKey: [...APPROVALS_KEY, 'record', module, entityId], queryFn: () => approvalService.record(module, entityId), staleTime: 0 });
        },
        [queryClient],
    );
}

/**
 * Approve, reject, recall and "Send for approval": every approvals list and standing refreshes after each, and the
 * record itself, whose Approval Status changed and, on a won deal, its Sales Stage too (CRM-682).
 */
export function useApprovalActions() {
    const queryClient = useQueryClient();
    const refreshRecord = (module: ApprovalModule, entityId: string) => {
        notifyCrmUpdate(`/api/${module}`, entityId);
        return queryClient.invalidateQueries({ queryKey: APPROVALS_KEY });
    };
    const refresh = (request: ApprovalRequest) => refreshRecord(request.module, request.entityId);
    return {
        approve: useMutation({ mutationFn: ({ id, comment }: { id: string; comment: string | null }) => approvalService.approve(id, comment), onSuccess: refresh }),
        reject: useMutation({ mutationFn: ({ id, comment }: { id: string; comment: string }) => approvalService.reject(id, comment), onSuccess: refresh }),
        recall: useMutation({ mutationFn: ({ id, comment }: { id: string; comment: string | null }) => approvalService.recall(id, comment), onSuccess: refresh }),
        submit: useMutation({ mutationFn: ({ module, entityId }: { module: ApprovalModule; entityId: string }) => approvalService.submit(module, entityId), onSuccess: (_, { module, entityId }) => refreshRecord(module, entityId) }),
    };
}
