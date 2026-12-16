'use client';

import React, { useEffect, useRef } from 'react';
import { Alert, Box, Button, LinearProgress, Typography } from '@mui/material';
import { ExistingRecordMatches } from '@/components/forms/ExistingRecordMatches';
import { secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { countOf, hintSx, sectionTitleSx } from '@/components/settings/mass-update/massUpdateUi';
import { MassStatusPill } from '@/components/settings/mass-update/MassStatusPill';
import { useBulkRun, useCancelBulkRun } from '@/hooks/queries/useMassActions';
import { notifyCrmUpdate } from '@/services/crmSync';
import { isMassActionActive, type MassActionDto } from '@/types/massActions.types';
import { fmtCount } from '@/utils/formats';
import { UndoRunButton } from './UndoRunButton';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

/**
 * A list's bulk update while it runs and once it ends: progress, counts, Cancel, then every record that was skipped
 * or refused with why. A record refused by a duplicate rule shows what it matched with a View link (new tab), through
 * the shared ExistingRecordMatches. When the run ends the module's open lists refresh. An ended run that changed records
 * offers "Undo this bulk update" (CRM-469), whose own run then shows here (`onRunChange`).
 */
export function BulkUpdateProgress({ initial, onRunChange }: { initial: MassActionDto; onRunChange: (run: MassActionDto) => void }) {
    const query = useBulkRun(initial.id);
    const cancel = useCancelBulkRun();
    const run = query.data ?? initial;
    const active = isMassActionActive(run);
    const percent = run.total > 0 ? Math.min(100, (run.processed / run.total) * 100) : 0;

    // Open lists of the module refresh once, when the run ends having changed something.
    const refreshed = useRef(false);
    useEffect(() => {
        if (active || refreshed.current || run.succeeded === 0) return;
        refreshed.current = true;
        notifyCrmUpdate(`/api/${run.module}`);
    }, [active, run.succeeded, run.module]);

    const failed = run.details.filter((d) => d.kind === 'failed');
    const skipped = run.details.filter((d) => d.kind === 'skipped');

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box role="status" aria-live="polite" sx={{ ...surfaceSx, p: { xs: 1.75, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <Typography sx={{ ...sectionTitleSx, flex: '1 1 220px', minWidth: 0, overflowWrap: 'anywhere' }}>{run.summary}</Typography>
                    <MassStatusPill status={run.status} />
                    {active ? (
                        <Button size="small" variant="outlined" sx={secondaryButtonSx} disabled={cancel.isPending || run.cancelRequested} onClick={() => cancel.mutate(run.id)}>
                            {run.cancelRequested ? 'Stopping…' : 'Stop'}
                        </Button>
                    ) : (
                        <UndoRunButton run={run} onStarted={onRunChange} />
                    )}
                </Box>
                {active &&
                    (run.status === 'queued' ? (
                        <LinearProgress sx={{ height: 6, borderRadius: 3 }} />
                    ) : (
                        <LinearProgress variant="determinate" value={Math.round(percent)} sx={{ height: 6, borderRadius: 3 }} />
                    ))}
                {run.message && (
                    <Alert severity={run.status === 'failed' ? 'error' : 'info'} sx={{ py: 0, fontSize: '0.8rem' }}>
                        {run.message}
                    </Alert>
                )}
                {run.undoneBy && (
                    <Alert severity="info" sx={{ py: 0, fontSize: '0.8rem' }}>
                        {run.undoneBy.status === 'queued' || run.undoneBy.status === 'running' ? 'This bulk update is being undone.' : 'This bulk update was undone.'}
                    </Alert>
                )}
                <Typography sx={hintSx}>
                    {fmtCount(run.processed)} of {countOf(run.module, run.total)} done: {fmtCount(run.succeeded)} changed · {fmtCount(run.skipped)} skipped ·{' '}
                    {fmtCount(run.failed)} not changed.
                    {active ? ' You can close this window; the update carries on.' : ''}
                </Typography>
            </Box>

            {[
                { title: 'Not changed', hint: 'The record was left as it was.', items: failed },
                { title: 'Skipped', hint: 'Nothing to change, or the record carries its own value.', items: skipped },
            ].map(
                (group) =>
                    group.items.length > 0 && (
                        <Box key={group.title} sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                            <Box sx={{ px: 2, py: 1.25, borderBottom: '1px solid var(--mui-palette-border-light)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                                <Typography sx={{ ...sectionTitleSx, ...sectionTitleCaseSx }}>
                                    {group.title} ({fmtCount(group.items.length)})
                                </Typography>
                                <Typography sx={hintSx}>{group.hint}</Typography>
                            </Box>
                            <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                                {group.items.map((d, i) => (
                                    <Box component="li" key={`${d.id}-${i}`} sx={{ px: 2, py: 1.1, borderTop: i ? '1px solid var(--mui-palette-border-light)' : 'none', minWidth: 0 }}>
                                        <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{d.label || d.id}</Typography>
                                        {d.matches?.length ? (
                                            <ExistingRecordMatches matches={d.matches} showMatchedOn />
                                        ) : (
                                            <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{d.reason}</Typography>
                                        )}
                                    </Box>
                                ))}
                            </Box>
                        </Box>
                    ),
            )}
            {!active && run.details.length >= 500 && run.skipped + run.failed > run.details.length && (
                <Typography sx={hintSx}>The first 500 records that weren&apos;t changed are listed.</Typography>
            )}
        </Box>
    );
}
