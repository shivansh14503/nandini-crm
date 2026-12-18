import type { ApiResponse } from '../types/api.types';
import type { RunBranch, RunOutcome, WorkflowModule, WorkflowOptions, WorkflowRule, WorkflowRuleInput, WorkflowRunPage, WorkflowTestResult } from '../types/workflow.types';
import { apiClient } from './apiClient';

const ADMIN = '/api/admin/workflows';

export interface WorkflowRunQuery {
    module: WorkflowModule;
    ruleId?: string;
    outcome?: RunOutcome;
    cursor?: string;
    limit?: number;
}

/** Admin › Automation › Workflows (AUT-01): backend modules/workflows/workflow.routes.ts. */
export const workflowService = {
    async rules(module: WorkflowModule): Promise<WorkflowRule[]> {
        return (await apiClient.get<ApiResponse<WorkflowRule[]>>(`${ADMIN}/rules?module=${module}`)).data;
    },
    async create(module: WorkflowModule, input: WorkflowRuleInput): Promise<WorkflowRule> {
        return (await apiClient.post<ApiResponse<WorkflowRule>>(`${ADMIN}/rules`, { module, ...input })).data;
    },
    async update(id: string, input: WorkflowRuleInput, updatedAt: string): Promise<WorkflowRule> {
        return (await apiClient.put<ApiResponse<WorkflowRule>>(`${ADMIN}/rules/${encodeURIComponent(id)}`, { ...input, updatedAt })).data;
    },
    async setActive(id: string, isActive: boolean, updatedAt: string): Promise<WorkflowRule> {
        return (await apiClient.patch<ApiResponse<WorkflowRule>>(`${ADMIN}/rules/${encodeURIComponent(id)}/active`, { isActive, updatedAt })).data;
    },
    async remove(id: string): Promise<void> {
        await apiClient.delete(`${ADMIN}/rules/${encodeURIComponent(id)}`);
    },
    async reorder(module: WorkflowModule, ids: string[]): Promise<WorkflowRule[]> {
        return (await apiClient.put<ApiResponse<WorkflowRule[]>>(`${ADMIN}/rules/order`, { module, ids })).data;
    },
    async options(module: WorkflowModule): Promise<WorkflowOptions> {
        return (await apiClient.get<ApiResponse<WorkflowOptions>>(`${ADMIN}/options?module=${module}`)).data;
    },
    /** The signing secret of a saved rule's signed webhook (its action index in the saved rule). */
    async signingSecret(id: string, branch: RunBranch, actionIndex: number): Promise<string> {
        return (await apiClient.get<ApiResponse<{ secret: string }>>(`${ADMIN}/rules/${encodeURIComponent(id)}/signing-secret?branch=${branch}&action=${actionIndex}`)).data.secret;
    },
    async test(module: WorkflowModule, record: string, rule: WorkflowRuleInput): Promise<WorkflowTestResult> {
        return (await apiClient.post<ApiResponse<WorkflowTestResult>>(`${ADMIN}/test`, { module, record, rule })).data;
    },
    async runs(q: WorkflowRunQuery): Promise<WorkflowRunPage> {
        const params = new URLSearchParams({ module: q.module, limit: String(q.limit ?? 25) });
        if (q.ruleId) params.set('ruleId', q.ruleId);
        if (q.outcome) params.set('outcome', q.outcome);
        if (q.cursor) params.set('cursor', q.cursor);
        return (await apiClient.get<ApiResponse<WorkflowRunPage>>(`${ADMIN}/runs?${params.toString()}`)).data;
    },
};
