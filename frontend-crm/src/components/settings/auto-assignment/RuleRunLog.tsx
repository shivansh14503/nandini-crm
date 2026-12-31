'use client';

import React, { useState } from 'react';
import { AssignmentExplanation, personName } from '@/components/common/AssignmentExplanation';
import { RunLogPanel, RunLogRow } from '@/components/settings/RunLog';
import { useRuleRuns } from '@/hooks/queries/useAutoAssignment';
import type { AssignmentRule, AutoAssignModule, DecisionOutcome, RuleRun } from '@/types/autoAssignment.types';
import { fmtInstant } from '@/utils/formats';
import { ASSIGNMENT_MODULE_TEXT, type AssignmentModuleText } from './assignmentModules';

const OUTCOME_LABELS: Record<DecisionOutcome, string> = { rule: 'By a rule', fallback: 'Fallback owner', creator: 'Kept by creator' };

const OUTCOME_SX: Record<DecisionOutcome, object> = {
    rule: { backgroundColor: 'var(--mui-palette-success-soft)', color: 'var(--mui-palette-success-main)', borderColor: 'var(--mui-palette-success-softBorder)' },
    fallback: { backgroundColor: 'var(--mui-palette-warning-soft)', color: 'var(--crm-amber-700)', borderColor: 'var(--mui-palette-warning-softBorder)' },
    creator: { backgroundColor: 'var(--mui-palette-background-subtle)', color: 'var(--mui-palette-text-secondary)', borderColor: 'var(--mui-palette-border-main)' },
};

const TRIGGER_LABELS: Record<string, string> = { UI: 'Form', IMPORT: 'Import', API: 'API', JOB: 'Background job' };

function RunRow({ run, text }: { run: RuleRun; text: AssignmentModuleText }) {
    const team = run.detail?.team ?? null;
    return (
        <RunLogRow
            title={[run.entityCode, run.entityName].filter(Boolean).join(' · ') || `${text.title} ${run.entityId}`}
            href={text.href(run.entityId)}
            pill={{ label: OUTCOME_LABELS[run.outcome], sx: OUTCOME_SX[run.outcome] }}
            summary={
                <>
                    {run.result ? (
                        <>
                            Assigned to <strong>{personName(run.result)}</strong>
                            {team ? ` in ${team}` : ''}
                        </>
                    ) : (
                        <>
                            Left in the queue of <strong>{team ?? 'its helpdesk team'}</strong>
                        </>
                    )}
                    {run.outcome === 'rule' ? ` by "${run.ruleName ?? 'deleted rule'}"` : ''}
                </>
            }
            lines={
                <>
                    {fmtInstant(run.at)} · {TRIGGER_LABELS[run.trigger ?? ''] ?? run.trigger ?? 'Unknown source'} · by {personName(run.actor)}
                </>
            }
            detailsLabel="Why?"
            details={
                <AssignmentExplanation
                    explanation={{
                        outcome: run.outcome,
                        username: run.result,
                        team,
                        ruleName: run.ruleName,
                        trials: run.detail?.trials ?? [],
                        businessOpen: run.detail?.businessOpen ?? null,
                        fallback: run.detail?.fallback ?? null,
                    }}
                />
            }
        />
    );
}

const OUTCOME_OPTIONS = (Object.keys(OUTCOME_LABELS) as DecisionOutcome[]).map((value) => ({ value, label: OUTCOME_LABELS[value] }));

/** F-05 run log: every assignment the rules made (newest first), filtered by rule and outcome, with the reasoning. */
export function RuleRunLog({ module, rules }: { module: AutoAssignModule; rules: readonly AssignmentRule[] }) {
    const [ruleId, setRuleId] = useState('');
    const [outcome, setOutcome] = useState<DecisionOutcome | ''>('');
    const runs = useRuleRuns({ module, ruleId: ruleId || undefined, outcome: outcome || undefined });
    const items = runs.data?.pages.flatMap((p) => p.items) ?? [];
    const text = ASSIGNMENT_MODULE_TEXT[module];

    return (
        <RunLogPanel
            rules={rules}
            ruleId={ruleId}
            onRuleChange={setRuleId}
            outcomes={OUTCOME_OPTIONS}
            outcome={outcome}
            onOutcomeChange={setOutcome}
            note="Entries are kept for 180 days."
            runs={runs}
            isEmpty={items.length === 0}
            emptyDescription={`Each ${text.one} the rules assign shows up here, with why it went where it did.`}
        >
            {items.map((run) => (
                <RunRow key={run.id} run={run} text={text} />
            ))}
        </RunLogPanel>
    );
}
