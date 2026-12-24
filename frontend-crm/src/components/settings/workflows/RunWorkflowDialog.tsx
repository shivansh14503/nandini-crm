'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Skeleton, TextField, Typography, useMediaQuery, useTheme } from '@mui/material';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useWorkflowOptions, useWorkflowRules, useWorkflowRun } from '@/hooks/queries/useWorkflows';
import type { WorkflowModule } from '@/types/workflow.types';
import { WorkflowRunResult } from './WorkflowRunResult';
import { moduleTitle, recordNounOf, smallText, triggerSummary } from './workflowUi';

export interface RunWorkflowDialogProps {
    open: boolean;
    module: WorkflowModule;
    /** The records to run it on: one (a record's drawer) or a list's selection. */
    ids: readonly string[];
    onClose: () => void;
}

/**
 * Run workflow (CRM-637): an Automation admin runs one of the module's rules now on a record (from its drawer) or on
 * a list's selection (Bulk action). The rule runs as its trigger would (conditions, "Otherwise", once per record) but
 * isn't held by its daily limit, and every run is logged. One record answers at once; more are queued and run within
 * seconds, one after another (their results are in the run log).
 */
export function RunWorkflowDialog({ open, module, ids, onClose }: RunWorkflowDialogProps) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const rules = useWorkflowRules(module);
    const options = useWorkflowOptions(module);
    const { run } = useWorkflowRun();
    const [ruleId, setRuleId] = useState('');
    const noun = recordNounOf(module);
    const plural = moduleTitle(module).toLowerCase();
    const one = ids.length === 1;
    // Rules for deleted records can't run on live ones; rules that are off don't run; built-in rules run inside the save.
    const runnable = useMemo(() => (rules.data ?? []).filter((r) => r.isActive && !r.builtIn && r.trigger.type !== 'deleted'), [rules.data]);
    const picked = runnable.find((r) => r.id === ruleId) ?? null;
    const result = run.data;

    const start = () => {
        if (picked) run.mutate({ module, ruleId: picked.id, ids: [...ids] });
    };

    return (
        <Dialog open={open} onClose={run.isPending ? undefined : onClose} fullScreen={phone} maxWidth="sm" fullWidth slotProps={{ paper: { sx: phone ? undefined : phoneDialogPaperSx } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>Run workflow</DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <Typography sx={smallText}>
                    {one
                        ? `Runs a rule on this ${noun} now, as its trigger would: its conditions are checked and, when they don't hold, its "Otherwise" actions run.`
                        : `Runs a rule on the ${ids.length.toLocaleString('en-IN')} selected ${plural}, one after another, starting within seconds. Each is checked against its conditions as its trigger would.`}{' '}
                    Its daily limit doesn&apos;t apply, and the run log keeps every result.
                </Typography>
                {rules.isLoading ? (
                    <Skeleton variant="rounded" height={40} />
                ) : rules.isError ? (
                    <Alert severity="error">{errorMessage(rules.error, 'Could not load the rules.')}</Alert>
                ) : runnable.length === 0 ? (
                    <Alert severity="info">
                        No rule is on for {plural}. Add or turn one on in{' '}
                        <Link href={ROUTES.ADMIN_WORKFLOWS} style={{ color: 'var(--crm-text-blue-700)' }}>
                            Admin › Workflows
                        </Link>
                        .
                    </Alert>
                ) : (
                    <TextField
                        select
                        size="small"
                        label="Rule"
                        value={ruleId}
                        slotProps={{ select: { clearTo: '' } }}
                        onChange={(e) => {
                            setRuleId(e.target.value);
                            run.reset();
                        }}
                        disabled={run.isPending}
                        sx={inputSx}
                    >
                        {runnable.map((r) => (
                            <MenuItem key={r.id} value={r.id} sx={{ whiteSpace: 'normal' }}>
                                {r.name}
                            </MenuItem>
                        ))}
                    </TextField>
                )}
                {picked && options.data && (
                    <Typography sx={smallText}>
                        <strong>Normally runs when:</strong> {triggerSummary(picked.trigger, options.data.fields, noun)}
                    </Typography>
                )}
                {run.isError && <Alert severity="error">{errorMessage(run.error, 'Could not run the rule.')}</Alert>}
                {result?.result && (
                    <Box sx={{ p: 1.5, borderRadius: '10px', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                        <WorkflowRunResult
                            label={result.result.record.label}
                            matched={result.result.matched}
                            branch={result.result.branch}
                            held={result.result.held}
                            conditions={result.result.conditions}
                            actions={result.result.actions}
                            fields={options.data?.fields ?? []}
                            mode="run"
                            noun={noun}
                        />
                    </Box>
                )}
                {result && !result.result && (
                    <Alert severity="success">
                        {result.queued > 0
                            ? `${result.queued.toLocaleString('en-IN')} ${result.queued === 1 ? noun : plural} queued; they run within seconds.`
                            : `Nothing new to run.`}
                        {result.alreadyQueued > 0 ? ` ${result.alreadyQueued.toLocaleString('en-IN')} were already waiting for this rule.` : ''} See the results in{' '}
                        <Link href={ROUTES.ADMIN_WORKFLOWS} style={{ color: 'var(--crm-text-blue-700)' }}>
                            Admin › Workflows › Run log
                        </Link>
                        .
                    </Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} disabled={run.isPending} sx={secondaryButtonSx}>
                    {result ? 'Close' : 'Cancel'}
                </Button>
                <Button variant="contained" onClick={start} disabled={!picked || run.isPending} sx={primaryButtonSx}>
                    {run.isPending ? 'Running…' : result ? 'Run again' : 'Run'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
