import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { autoAssignmentService, type RuleRunQuery } from '@/services/autoAssignment.service';
import {
    AUTO_ASSIGNMENT_SETTING_KEY,
    type AssignmentRule,
    type AssignmentRuleInput,
    type AutoAssignModule,
    type AutoAssignmentSettings,
} from '@/types/autoAssignment.types';
import { useAdminSetting } from './useAdminSetting';

/** Admin › Automation › Auto-assignment (AUT-02 + F-05). */
export const AUTO_ASSIGNMENT_KEY = ['auto-assignment'] as const;

export const useAutoAssignmentSetting = () => useAdminSetting<AutoAssignmentSettings>(AUTO_ASSIGNMENT_SETTING_KEY);

export function useAssignmentRules(module: AutoAssignModule) {
    return useQuery({ queryKey: [...AUTO_ASSIGNMENT_KEY, 'rules', module], queryFn: () => autoAssignmentService.rules(module), staleTime: 15_000 });
}

export function useAssignmentFields(module: AutoAssignModule) {
    return useQuery({ queryKey: [...AUTO_ASSIGNMENT_KEY, 'fields', module], queryFn: () => autoAssignmentService.fields(module), staleTime: 60_000 });
}

export function useAssignmentGroups() {
    return useQuery({ queryKey: [...AUTO_ASSIGNMENT_KEY, 'groups'], queryFn: () => autoAssignmentService.groups(), staleTime: 60_000 });
}

/** The helpdesk teams a ticket rule can send to (asked only for modules with teams). */
export function useAssignmentTeams(enabled = true) {
    return useQuery({ queryKey: [...AUTO_ASSIGNMENT_KEY, 'teams'], queryFn: () => autoAssignmentService.teams(), staleTime: 60_000, enabled });
}

export function useRuleRuns(q: Omit<RuleRunQuery, 'cursor'>, enabled = true) {
    return useInfiniteQuery({
        queryKey: [...AUTO_ASSIGNMENT_KEY, 'runs', q],
        queryFn: ({ pageParam }) => autoAssignmentService.runs({ ...q, cursor: pageParam }),
        initialPageParam: undefined as string | undefined,
        getNextPageParam: (last) => last.nextCursor ?? undefined,
        staleTime: 10_000,
        enabled,
    });
}

/** Rule writes: the list refreshes after each. */
export function useAssignmentRuleMutations(module: AutoAssignModule) {
    const queryClient = useQueryClient();
    const refresh = () => queryClient.invalidateQueries({ queryKey: [...AUTO_ASSIGNMENT_KEY, 'rules', module] });
    return {
        create: useMutation({ mutationFn: (input: AssignmentRuleInput) => autoAssignmentService.create(module, input), onSuccess: refresh }),
        update: useMutation({
            mutationFn: ({ rule, input }: { rule: AssignmentRule; input: Partial<AssignmentRuleInput> }) => autoAssignmentService.update(rule.id, input, rule.updatedAt),
            onSuccess: refresh,
        }),
        remove: useMutation({ mutationFn: (id: string) => autoAssignmentService.remove(id), onSuccess: refresh }),
        reorder: useMutation({ mutationFn: (ids: string[]) => autoAssignmentService.reorder(module, ids), onSuccess: refresh }),
    };
}

export function useAssignmentTest() {
    return useMutation({
        mutationFn: ({ module, record, rule }: { module: AutoAssignModule; record: string; rule?: AssignmentRuleInput }) => autoAssignmentService.test(module, record, rule),
    });
}

/** Whether a module's new records may leave Assigned To blank (any signed-in user; the lead and ticket forms read it). */
export function useAutoAssignmentStatus(enabled = true) {
    return useQuery({ queryKey: [...AUTO_ASSIGNMENT_KEY, 'status'], queryFn: () => autoAssignmentService.status(), staleTime: 60_000, enabled });
}

/** "Why was this assigned?" of a record. */
export function useAssignmentWhy(module: AutoAssignModule, id: string | null | undefined, enabled = true) {
    return useQuery({ queryKey: [...AUTO_ASSIGNMENT_KEY, 'why', module, id], queryFn: () => autoAssignmentService.why(module, id as string), enabled: Boolean(id) && enabled, staleTime: 30_000 });
}
