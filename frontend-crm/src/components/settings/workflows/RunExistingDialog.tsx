'use client';

import React from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Skeleton, Typography, useMediaQuery, useTheme } from '@mui/material';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { errorMessage, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useWorkflowMatching, useWorkflowRun } from '@/hooks/queries/useWorkflows';
import { MAX_MANUAL_RECORDS, type WorkflowModule, type WorkflowRule } from '@/types/workflow.types';
import { moduleTitle, recordNounOf, smallText } from './workflowUi';

/**
 * "Run on existing records" (CRM-637): a rule run once on every record of its module that meets its conditions now
 * (the first MAX_MANUAL_RECORDS), queued and run within seconds. Shows how many first and asks to confirm.
 */
export function RunExistingDialog({ module, rule, onClose, onQueued }: { module: WorkflowModule; rule: WorkflowRule; onClose: () => void; onQueued: (message: string) => void }) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const matching = useWorkflowMatching(rule.id);
    const { runExisting } = useWorkflowRun();
    const noun = recordNounOf(module);
    const plural = moduleTitle(module).toLowerCase();
    const count = matching.data?.count ?? 0;
    const records = (n: number) => `${n.toLocaleString('en-IN')} ${n === 1 ? noun : plural}`;

    const start = () =>
        runExisting.mutate(rule.id, {
            onSuccess: (r) =>
                onQueued(
                    r.queued > 0
                        ? `"${rule.name}" queued on ${records(r.queued)}; the run log shows each result.${r.alreadyQueued ? ` ${r.alreadyQueued.toLocaleString('en-IN')} were already waiting.` : ''}`
                        : `No ${plural} meet the conditions of "${rule.name}" now.`,
                ),
        });

    return (
        <Dialog open onClose={runExisting.isPending ? undefined : onClose} fullScreen={phone} maxWidth="sm" fullWidth slotProps={{ paper: { sx: phone ? undefined : phoneDialogPaperSx } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>Run &quot;{rule.name}&quot; on existing {plural}</DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <Typography sx={smallText}>
                    The rule runs once on every {noun} that meets its conditions now, one after another, starting within seconds, as if its trigger had
                    happened (&quot;Only once per {noun}&quot; still applies; the daily limit doesn&apos;t). Emails, alerts and web calls in its actions go out for each.
                </Typography>
                {matching.isLoading ? (
                    <Skeleton variant="rounded" height={48} />
                ) : matching.isError ? (
                    <Alert severity="error">{errorMessage(matching.error, 'Could not count the records.')}</Alert>
                ) : count === 0 ? (
                    <Alert severity="info">No {plural} meet the conditions now.</Alert>
                ) : (
                    <Alert severity={matching.data?.more ? 'warning' : 'info'}>
                        {matching.data?.more
                            ? `More than ${MAX_MANUAL_RECORDS.toLocaleString('en-IN')} ${plural} meet the conditions; it runs on the first ${MAX_MANUAL_RECORDS.toLocaleString('en-IN')}.`
                            : `${records(count)} meet${count === 1 ? 's' : ''} the conditions now.`}
                    </Alert>
                )}
                {runExisting.isError && <Alert severity="error">{errorMessage(runExisting.error, 'Could not run the rule.')}</Alert>}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} disabled={runExisting.isPending} sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={start} disabled={!matching.data || count === 0 || runExisting.isPending} sx={primaryButtonSx}>
                    {runExisting.isPending ? 'Queuing…' : `Run on ${records(count)}`}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
