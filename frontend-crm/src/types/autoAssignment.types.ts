import type { ConditionField, ConditionGroup } from '@/lib/conditions/conditions';

/**
 * Admin › Automation › Auto-assignment (AUT-02 + F-05, Jira CRM-265). Mirrors backend modules/auto-assignment
 * (contractSync.test.ts checks the setting key, modules, methods and default).
 */

export const AUTO_ASSIGNMENT_SETTING_KEY = 'automation.autoAssignment';
export const AUTO_ASSIGN_MODULES = ['leads'] as const;
export type AutoAssignModule = (typeof AUTO_ASSIGN_MODULES)[number];

export const ASSIGN_METHODS = ['user', 'roundRobin', 'leastOpen'] as const;
export type AssignMethod = (typeof ASSIGN_METHODS)[number];

export const ASSIGN_METHOD_LABELS: Readonly<Record<AssignMethod, string>> = {
    user: 'One person',
    roundRobin: 'Take turns (round robin)',
    leastOpen: 'Fewest open records',
};

export interface ModuleAutoAssignment {
    enabled: boolean;
    fallbackOwner: string | null;
}
export type AutoAssignmentSettings = Record<AutoAssignModule, ModuleAutoAssignment>;
export const defaultAutoAssignment = (): AutoAssignmentSettings => ({ leads: { enabled: false, fallbackOwner: null } });

export interface AssignmentPool {
    users: string[];
    groupIds: number[];
}

export interface AssignmentRule {
    id: string;
    module: AutoAssignModule;
    name: string;
    sortOrder: number;
    isActive: boolean;
    conditions: ConditionGroup;
    onlyDuringBusinessHours: boolean;
    method: AssignMethod;
    assignee: string | null;
    pool: AssignmentPool;
    createdBy: string;
    updatedBy: string | null;
    updatedAt: string;
}

/** What the editor sends (create, or "Test on a record"). */
export interface AssignmentRuleInput {
    name: string;
    isActive?: boolean;
    conditions: ConditionGroup;
    onlyDuringBusinessHours: boolean;
    method: AssignMethod;
    assignee: string | null;
    pool: AssignmentPool;
}

export interface AssignmentGroupOption {
    id: number;
    name: string;
    isActive: boolean;
    parentId: number | null;
    members: number;
}

export type PassOverReason = 'inactive' | 'out_of_office' | 'unknown';
export type TrialOutcome = 'inactive' | 'closed_hours' | 'not_matched' | 'nobody_available' | 'picked';

export interface RuleTrial {
    ruleId: string;
    name: string;
    outcome: TrialOutcome;
    conditions: { text: string; matched: boolean }[];
    matchesAll: boolean;
    method?: AssignMethod;
    pool?: string[];
    passedOver?: { username: string; reason: PassOverReason }[];
    picked?: string;
}

export type DecisionOutcome = 'rule' | 'fallback' | 'creator';

export interface AssignmentExplanation {
    outcome: DecisionOutcome;
    /** Who got (or would get) the record. */
    username: string | null;
    ruleName: string | null;
    trials: RuleTrial[];
    businessOpen: boolean | null;
    fallback: { username: string; used: boolean; reason?: PassOverReason } | null;
}

export interface AssignmentDecision {
    outcome: DecisionOutcome;
    username: string;
    rule: { id: string; name: string } | null;
    trials: RuleTrial[];
    businessOpen: boolean | null;
    fallback?: { username: string; used: boolean; reason?: PassOverReason };
}

export interface AssignmentTestResult {
    record: { id: string; code: string | null; name: string | null; assignedTo: string | null };
    decision: AssignmentDecision;
    enabled: boolean;
}

export interface RuleRun {
    id: string;
    at: string;
    engine: string;
    module: string;
    entityType: string;
    entityId: string;
    entityCode: string | null;
    entityName: string | null;
    ruleId: string | null;
    ruleName: string | null;
    outcome: DecisionOutcome;
    result: string | null;
    trigger: string | null;
    actor: string;
    detail: { trials: RuleTrial[]; businessOpen: boolean | null; fallback: AssignmentExplanation['fallback'] };
}

export interface RuleRunPage {
    items: RuleRun[];
    nextCursor: string | null;
}

export type { ConditionField };
