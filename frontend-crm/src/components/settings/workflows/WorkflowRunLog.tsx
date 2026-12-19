'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Box, Button, Collapse, MenuItem, Skeleton, TextField, Typography } from '@mui/material';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import { RecordLink } from '@/components/common/RecordLink';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import { EmptyState, errorMessage, inputSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useWorkflowRuns } from '@/hooks/queries/useWorkflows';
import type { ConditionField } from '@/lib/conditions/conditions';
import { RUN_OUTCOMES, type RunOutcome, type WorkflowModule, type WorkflowRule, type WorkflowRun } from '@/types/workflow.types';
import { fmtInstant } from '@/utils/formats';
import { ACTION_LABELS, OUTCOME_LABELS, OUTCOME_SX, STATUS_COLOR, STATUS_LABELS, recordNounOf, smallText } from './workflowUi';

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
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const href = recordHref(module, run.entityId);
    const title = run.detail.record || `${recordNounOf(module)} ${run.entityId}`;
    return (
        <Box component="li" sx={{ listStyle: 'none', p: 1.5, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap' }}>
                <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        {href ? (
                            <RecordLink href={href} onOpen={() => router.push(href)} sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-text-blue-700)', overflowWrap: 'anywhere' }}>
                                {title}
                            </RecordLink>
                        ) : (
                            <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{title}</Typography>
                        )}
                        <Box component="span" sx={{ px: 1, py: 0.25, borderRadius: '999px', border: '1px solid', fontSize: '0.7rem', fontWeight: 700, ...OUTCOME_SX[run.outcome] }}>
                            {OUTCOME_LABELS[run.outcome] ?? run.outcome}
                        </Box>
                    </Box>
                    <Typography sx={{ ...smallText, mt: 0.5, color: 'var(--crm-slate-900)' }}>
                        &quot;{run.ruleName ?? 'Deleted rule'}&quot;{run.result ? `: ${run.result}` : ''}
                    </Typography>
                    <Typography sx={smallText}>
                        {fmtInstant(run.at)} · {triggerText(run.detail.trigger, run.detail.startedBy)}
                        {run.detail.depth > 1 ? ` · set off by another rule (step ${run.detail.depth})` : ''}
                        {run.detail.branch === 'else' ? ' · "Otherwise" actions' : ''}
                        {run.detail.resumed ? ' · after a wait' : ''}
                        {run.detail.waitingUntil ? ` · waiting until ${fmtInstant(run.detail.waitingUntil)}` : ''}
                    </Typography>
                </Box>
                {(run.detail.actions.length > 0 || run.detail.conditions.length > 0) && (
                    <Button
                        size="small"
                        variant="outlined"
                        onClick={() => setOpen((v) => !v)}
                        aria-expanded={open}
                        endIcon={<ExpandMoreRoundedIcon sx={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />}
                        sx={{ ...secondaryButtonSx, minHeight: 36 }}
                    >
                        {open ? 'Hide details' : 'Details'}
                    </Button>
                )}
            </Box>
            <Collapse in={open} unmountOnExit>
                <Box sx={{ mt: 1.25, p: { xs: 1, md: 1.5 }, borderRadius: '10px', backgroundColor: 'var(--mui-palette-background-subtle)', display: 'flex', flexDirection: 'column', gap: 0.5 }}>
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
                </Box>
            </Collapse>
        </Box>
    );
}

/** The run log of a module's workflow rules (newest first), filtered by rule and result, with what each action did. */
export function WorkflowRunLog({ module, rules, fields }: { module: WorkflowModule; rules: readonly WorkflowRule[]; fields: readonly ConditionField[] }) {
    const [ruleId, setRuleId] = useState('');
    const [outcome, setOutcome] = useState<RunOutcome | ''>('');
    const runs = useWorkflowRuns({ module, ruleId: ruleId || undefined, outcome: outcome || undefined });
    const items = runs.data?.pages.flatMap((p) => p.items) ?? [];

    return (
        <Box sx={{ ...surfaceSx, p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap', alignItems: 'center' }}>
                <Typography sx={{ flex: '1 1 200px', fontSize: '0.92rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Run log</Typography>
                <TextField select size="small" label="Rule" value={ruleId} onChange={(e) => setRuleId(e.target.value)} sx={{ ...inputSx, flex: '1 1 200px', maxWidth: { sm: 280 } }}>
                    <MenuItem value="">All rules</MenuItem>
                    {rules.map((r) => (
                        <MenuItem key={r.id} value={r.id}>
                            {r.name}
                        </MenuItem>
                    ))}
                </TextField>
                <TextField select size="small" label="Result" value={outcome} onChange={(e) => setOutcome(e.target.value as RunOutcome | '')} sx={{ ...inputSx, flex: '1 1 180px', maxWidth: { sm: 220 } }}>
                    <MenuItem value="">All results</MenuItem>
                    {RUN_OUTCOMES.map((o) => (
                        <MenuItem key={o} value={o}>
                            {OUTCOME_LABELS[o]}
                        </MenuItem>
                    ))}
                </TextField>
            </Box>
            <Typography sx={smallText}>Each time a rule runs (its conditions hold, or its &quot;Otherwise&quot; actions run), or goes on after a wait, the run shows here. Runs where the
                conditions didn&apos;t hold show as &quot;Didn&apos;t match&quot; for rules that log them and for every Run workflow. Entries are kept for 180 days.</Typography>
            {runs.isLoading ? (
                <Skeleton variant="rounded" height={160} />
            ) : runs.isError ? (
                <Alert severity="error">{errorMessage(runs.error, 'Could not load the run log.')}</Alert>
            ) : items.length === 0 ? (
                <EmptyState icon={<HistoryRoundedIcon sx={{ fontSize: 36 }} />} title="Nothing here yet" description="When a rule runs on a record, it shows up here with what each action did." />
            ) : (
                <>
                    <Box component="ul" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {items.map((run) => (
                            <RunRow key={run.id} run={run} module={module} fields={fields} />
                        ))}
                    </Box>
                    {runs.hasNextPage && (
                        <Button variant="outlined" sx={{ ...secondaryButtonSx, alignSelf: 'center', minHeight: 40 }} disabled={runs.isFetchingNextPage} onClick={() => void runs.fetchNextPage()}>
                            {runs.isFetchingNextPage ? 'Loading…' : 'Load more'}
                        </Button>
                    )}
                </>
            )}
        </Box>
    );
}
