'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import type { ConditionField } from '@/lib/conditions/conditions';
import type { ActionResult, ConditionRuleResult, RunBranch } from '@/types/workflow.types';
import { ACTION_LABELS, STATUS_COLOR, STATUS_LABELS } from './workflowUi';

export interface WorkflowRunResultProps {
    /** The record's number and name. */
    label: string;
    matched: boolean;
    branch: RunBranch | null;
    /** `once`: the rule had already run on the record (runs once per record) or, a date rule, for its date (Run workflow). */
    held?: 'once' | 'capped' | null;
    conditions: readonly ConditionRuleResult[];
    actions: readonly ActionResult[] | null;
    fields: readonly ConditionField[];
    /** `test`: what the rule would do ("Test on a record"); `run`: what it did (Run workflow, CRM-637). */
    mode: 'test' | 'run';
    /** "lead". */
    noun: string;
}

/** What a rule did (or would do) on one record: why, each condition, and each action's result. */
export function WorkflowRunResult({ label, matched, branch, held = null, conditions, actions, fields, mode, noun }: WorkflowRunResultProps) {
    const test = mode === 'test';
    const verdict =
        held === 'once'
            ? `not run: the rule already ran on this ${noun} and runs only once (per ${noun}, or per date for a date rule)`
            : matched
              ? 'the conditions hold'
              : branch === 'else'
                ? `the conditions don't hold, so the "Otherwise" actions ${test ? 'would run' : 'ran'}`
                : `the conditions don't hold, so nothing ${test ? 'would happen' : 'ran'}`;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                {label}: {verdict}
            </Typography>
            {conditions.map((c, i) => (
                <Typography key={`c${i}`} sx={{ fontSize: '0.8rem', color: c.matched ? 'var(--mui-palette-success-main)' : 'var(--mui-palette-error-main)' }}>
                    {c.matched ? '✓' : '✗'} {fields.find((f) => f.key === c.field)?.label ?? c.field}
                </Typography>
            ))}
            {(actions ?? []).map((a, i) => (
                <Typography key={`a${i}`} sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-700)', overflowWrap: 'anywhere' }}>
                    <Box component="span" sx={{ fontWeight: 700, color: STATUS_COLOR[a.status] }}>
                        {i + 1}. {ACTION_LABELS[a.type] ?? a.type} ({(STATUS_LABELS[a.status] ?? a.status).toLowerCase()}):
                    </Box>{' '}
                    {a.message}
                </Typography>
            ))}
        </Box>
    );
}
