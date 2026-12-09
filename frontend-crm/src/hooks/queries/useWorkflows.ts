import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { workflowService, type WorkflowRunQuery } from '@/services/workflow.service';
import type { WorkflowModule, WorkflowRule, WorkflowRuleInput } from '@/types/workflow.types';

/** Admin › Automation › Workflows (AUT-01). */
export const WORKFLOWS_KEY = ['workflows'] as const;

export function useWorkflowRules(module: WorkflowModule) {
    return useQuery({ queryKey: [...WORKFLOWS_KEY, 'rules', module], queryFn: () => workflowService.rules(module), staleTime: 15_000 });
}

export function useWorkflowOptions(module: WorkflowModule) {
    return useQuery({ queryKey: [...WORKFLOWS_KEY, 'options', module], queryFn: () => workflowService.options(module), staleTime: 60_000 });
}

export function useWorkflowRuns(q: Omit<WorkflowRunQuery, 'cursor'>) {
    return useInfiniteQuery({
        queryKey: [...WORKFLOWS_KEY, 'runs', q],
        queryFn: ({ pageParam }) => workflowService.runs({ ...q, cursor: pageParam }),
        initialPageParam: undefined as string | undefined,
        getNextPageParam: (last) => last.nextCursor ?? undefined,
        staleTime: 10_000,
    });
}

/** Rule writes: the module's list refreshes after each. */
export function useWorkflowRuleMutations(module: WorkflowModule) {
    const queryClient = useQueryClient();
    const refresh = () => queryClient.invalidateQueries({ queryKey: [...WORKFLOWS_KEY, 'rules', module] });
    return {
        create: useMutation({ mutationFn: (input: WorkflowRuleInput) => workflowService.create(module, input), onSuccess: refresh }),
        update: useMutation({ mutationFn: ({ rule, input }: { rule: WorkflowRule; input: WorkflowRuleInput }) => workflowService.update(rule.id, input, rule.updatedAt), onSuccess: refresh }),
        setActive: useMutation({ mutationFn: ({ rule, isActive }: { rule: WorkflowRule; isActive: boolean }) => workflowService.setActive(rule.id, isActive, rule.updatedAt), onSuccess: refresh }),
        remove: useMutation({ mutationFn: (id: string) => workflowService.remove(id), onSuccess: refresh }),
        reorder: useMutation({ mutationFn: (ids: string[]) => workflowService.reorder(module, ids), onSuccess: refresh }),
    };
}

export function useWorkflowTest() {
    return useMutation({ mutationFn: ({ module, record, rule }: { module: WorkflowModule; record: string; rule: WorkflowRuleInput }) => workflowService.test(module, record, rule) });
}
