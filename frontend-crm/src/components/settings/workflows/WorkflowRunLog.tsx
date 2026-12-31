'use client';

import React, { useState } from 'react';
import { Box, Typography } from '@mui/material';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import { RunLogPanel, RunLogRow } from '@/components/settings/RunLog';
import { useWorkflowRuns } from '@/hooks/queries/useWorkflows';
import type { ConditionField } from '@/lib/conditions/conditions';
import { RUN_OUTCOMES, type RunOutcome, type WorkflowModule, type WorkflowRule, type WorkflowRun } from '@/types/workflow.types';
import { fmtInstant } from '@/utils/formats';
import { ACTION_LABELS, OUTCOME_LABELS, OUTCOME_SX, STATUS_COLOR, STATUS_LABELS, recordNounOf } from './workflowUi';

/** "created", "fieldChanged", "date 2026-12-09", "manual" (by whom) → words. */
function triggerText(trigger: string, startedBy?: string): string {
    if (trigger === 'manual') return `Run workflow${startedBy ? ` by ${startedBy}` : ''}`;
    if (trigger.startsWith('date')) return `Date rule${trigger.length > 5 ? ` (${trigger.slice(5)})` : ''}`;
    if (trigger.startsWith('schedule')) return `Scheduled${trigger.length > 9 ? ` (${trigger.slice(9)})` : ''}`;
    const labels: Record<string, string> = {
        created: 'Created',
        updated: 'Updated',
        fieldChanged: 'Field changed',
        ownerChanged: 'Owner changed',
        converted: 'Converted',
        deleted: 'Deleted',
        restored: 'Restored',
        saved: 'Saved',
        save: 'In the save',
        test: 'Test',
    };
    return labels[trigger] ?? (trigger || 'Unknown');
}

function RunRow({ run, module, fields }: { run: WorkflowRun; module: WorkflowModule; fields: readonly ConditionField[] }) {
    return (
        <RunLogRow
            title={run.detail.record || `${recordNounOf(module)} ${run.entityId}`}
            href={recordHref(module, run.entityId)}
            pill={{ label: OUTCOME_LABELS[run.outcome] ?? run.outcome, sx: OUTCOME_SX[run.outcome] }}
            summary={
                <>
                    &quot;{run.ruleName ?? 'Deleted rule'}&quot;{run.result ? `: ${run.result}` : ''}
                </>
            }
            lines={
                <>
                    {fmtInstant(run.at)} · {triggerText(run.detail.trigger, run.detail.startedBy)}
                    {run.detail.depth > 1 ? ` · set off by another rule (step ${run.detail.depth})` : ''}
                    {run.detail.branch === 'else' ? ' · "Otherwise" actions' : ''}
                    {run.detail.resumed ? ' · after a wait' : ''}
                    {run.detail.waitingUntil ? ` · waiting until ${fmtInstant(run.detail.waitingUntil)}` : ''}
                </>
            }
            details={
                (run.detail.actions.length > 0 || run.detail.conditions.length > 0) && (
                    <>
                        {run.detail.conditions.map((c, i) => (
                            <Typography key={`c${i}`} sx={{ fontSize: '0.8rem', color: c.matched ? 'var(--mui-palette-success-main)' : 'var(--mui-palette-error-main)' }}>
                                {c.matched ? '✓' : '✗'} {fields.find((f) => f.key === c.field)?.label ?? c.field}
                            </Typography>
                        ))}
                        {run.detail.actions.map((a, i) => (
                            <Typography key={`a${i}`} sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-700)', overflowWrap: 'anywhere' }}>
                                <Box component="span" sx={{ fontWeight: 700, color: STATUS_COLOR[a.status] }}>
                                    {i + 1}. {ACTION_LABELS[a.type] ?? a.type} ({(STATUS_LABELS[a.status] ?? a.status).toLowerCase()}):
                                </Box>{' '}
                                {a.message}
                            </Typography>
                        ))}
                    </>
                )
            }
        />
    );
}

const OUTCOME_OPTIONS = RUN_OUTCOMES.map((value) => ({ value, label: OUTCOME_LABELS[value] }));

/** The run log of a module's workflow rules (newest first), filtered by rule and result, with what each action did. */
export function WorkflowRunLog({ module, rules, fields }: { module: WorkflowModule; rules: readonly WorkflowRule[]; fields: readonly ConditionField[] }) {
    const [ruleId, setRuleId] = useState('');
    const [outcome, setOutcome] = useState<RunOutcome | ''>('');
    const runs = useWorkflowRuns({ module, ruleId: ruleId || undefined, outcome: outcome || undefined });
    const items = runs.data?.pages.flatMap((p) => p.items) ?? [];

    return (
        <RunLogPanel
            rules={rules}
            ruleId={ruleId}
            onRuleChange={setRuleId}
            outcomes={OUTCOME_OPTIONS}
            outcome={outcome}
            onOutcomeChange={setOutcome}
            note={
                <>
                    Each time a rule runs (its conditions hold, or its &quot;Otherwise&quot; actions run), or goes on after a wait, the run shows here. Runs where the
                    conditions didn&apos;t hold show as &quot;Didn&apos;t match&quot; for rules that log them and for every Run workflow. Entries are kept for 180 days.
                </>
            }
            runs={runs}
            isEmpty={items.length === 0}
            emptyDescription="When a rule runs on a record, it shows up here with what each action did."
        >
            {items.map((run) => (
                <RunRow key={run.id} run={run} module={module} fields={fields} />
            ))}
        </RunLogPanel>
    );
}
