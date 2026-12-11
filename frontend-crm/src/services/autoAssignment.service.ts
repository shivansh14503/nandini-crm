import type { ApiResponse } from '../types/api.types';
import type { ConditionField } from '../lib/conditions/conditions';
import type {
    AssignmentGroupOption,
    AssignmentRule,
    AssignmentRuleInput,
    AssignmentTeamOption,
    AssignmentTestResult,
    AutoAssignModule,
    DecisionOutcome,
    RuleRun,
    RuleRunPage,
} from '../types/autoAssignment.types';
import { apiClient } from './apiClient';

const ADMIN = '/api/admin/auto-assignment';

export interface RuleRunQuery {
    module: AutoAssignModule;
    ruleId?: string;
    outcome?: DecisionOutcome;
    cursor?: string;
    limit?: number;
}

/** Admin › Automation › Auto-assignment (AUT-02 + F-05): backend modules/auto-assignment/autoAssign.routes.ts. */
export const autoAssignmentService = {
    async rules(module: AutoAssignModule): Promise<AssignmentRule[]> {
        return (await apiClient.get<ApiResponse<AssignmentRule[]>>(`${ADMIN}/rules?module=${module}`)).data;
    },
    async create(module: AutoAssignModule, input: AssignmentRuleInput): Promise<AssignmentRule> {
        return (await apiClient.post<ApiResponse<AssignmentRule>>(`${ADMIN}/rules`, { module, ...input })).data;
    },
    async update(id: string, input: Partial<AssignmentRuleInput>, updatedAt: string): Promise<AssignmentRule> {
        return (await apiClient.patch<ApiResponse<AssignmentRule>>(`${ADMIN}/rules/${encodeURIComponent(id)}`, { ...input, updatedAt })).data;
    },
    async remove(id: string): Promise<void> {
        await apiClient.delete(`${ADMIN}/rules/${encodeURIComponent(id)}`);
    },
    async reorder(module: AutoAssignModule, ids: string[]): Promise<AssignmentRule[]> {
        return (await apiClient.put<ApiResponse<AssignmentRule[]>>(`${ADMIN}/rules/order`, { module, ids })).data;
    },
    async fields(module: AutoAssignModule): Promise<ConditionField[]> {
        return (await apiClient.get<ApiResponse<ConditionField[]>>(`${ADMIN}/fields?module=${module}`)).data;
    },
    async groups(): Promise<AssignmentGroupOption[]> {
        return (await apiClient.get<ApiResponse<AssignmentGroupOption[]>>(`${ADMIN}/groups`)).data;
    },
    /** The helpdesk teams a ticket rule can send to. */
    async teams(): Promise<AssignmentTeamOption[]> {
        return (await apiClient.get<ApiResponse<AssignmentTeamOption[]>>(`${ADMIN}/teams`)).data;
    },
    async test(module: AutoAssignModule, record: string, rule?: AssignmentRuleInput): Promise<AssignmentTestResult> {
        return (await apiClient.post<ApiResponse<AssignmentTestResult>>(`${ADMIN}/test`, { module, record, ...(rule ? { rule } : {}) })).data;
    },
    async runs(q: RuleRunQuery): Promise<RuleRunPage> {
        const params = new URLSearchParams({ module: q.module, limit: String(q.limit ?? 25) });
        if (q.ruleId) params.set('ruleId', q.ruleId);
        if (q.outcome) params.set('outcome', q.outcome);
        if (q.cursor) params.set('cursor', q.cursor);
        return (await apiClient.get<ApiResponse<RuleRunPage>>(`${ADMIN}/runs?${params.toString()}`)).data;
    },
    /** Whether a new record's Assigned To may be left blank (any signed-in user). */
    async status(): Promise<Record<AutoAssignModule, { enabled: boolean }>> {
        return (await apiClient.get<ApiResponse<Record<AutoAssignModule, { enabled: boolean }>>>('/api/auto-assignment/status')).data;
    },
    /** "Why was this assigned?": the record's latest assignment run, or null. */
    async why(module: AutoAssignModule, id: string): Promise<RuleRun | null> {
        return (await apiClient.get<ApiResponse<RuleRun | null>>(`/api/auto-assignment/why/${module}/${encodeURIComponent(id)}`)).data;
    },
};
