'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Box, MenuItem, TextField, Typography } from '@mui/material';
import DynamicFeedOutlinedIcon from '@mui/icons-material/DynamicFeedOutlined';
import { AppToast } from '@/components/common/AppToast';
import { errorMessage, inputSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { MASS_ACTIONS_KEY, useCancelMassAction, useMassAction, useMassActionHistory } from '@/hooks/queries/useMassActions';
import { notifyCrmUpdate } from '@/services/crmSync';
import { isMassActionActive, type MassActionDto, type MassActionModule } from '@/types/massActions.types';
import { useDisplayFormats } from '@/utils/formats';
import { MassHistory, MassRunDetailsDialog } from './MassHistory';
import { MassRunCard } from './MassRunCard';
import { MassUpdateForm } from './MassUpdateForm';
import { countOf, MASS_MODULES, moduleLabel, runModules, STATUS_STYLE } from './massUpdateUi';

/**
 * Admin › Data › Mass Update (DAT-03): change the owner of, set a field on, or delete many records of one module,
 * picked with the module's Filter dialog. Runs in the background (one at a time) with live progress and a history.
 */
export function MassUpdateView() {
    useDisplayFormats(); // dates and counts follow an admin's format change
    const queryClient = useQueryClient();
    const [module, setModule] = useState<MassActionModule>('leads');
    const [trackedId, setTrackedId] = useState<string | null>(null);
    const [dismissedId, setDismissedId] = useState<string | null>(null);
    const [detailsId, setDetailsId] = useState<string | null>(null);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' }>({ open: false, message: '', severity: 'success' });

    // The run shown in the progress card: the one started here, else one still going (started by anyone, e.g. before a reload).
    const history = useMassActionHistory(20);
    const activeInHistory = history.data?.find(isMassActionActive) ?? null;
    // Follow a run that is still going until it ends (so its outcome stays on the card), unless it was closed here.
    if (!trackedId && activeInHistory && activeInHistory.id !== dismissedId) setTrackedId(activeInHistory.id);
    const shownId = trackedId ?? activeInHistory?.id ?? null;
    const tracked = useMassAction(shownId);
    const shownRun: MassActionDto | null = (tracked.data?.id === shownId ? tracked.data : null) ?? (activeInHistory?.id === shownId ? activeInHistory : null);
    const cardRun = shownRun && shownRun.id !== dismissedId ? shownRun : null;
    // Only one run at a time across the app.
    const blockingRun = shownRun && isMassActionActive(shownRun) ? shownRun : activeInHistory;

    const cancel = useCancelMassAction();

    // When a run finishes: refresh open lists of its module, the history and the counts, and say how it went.
    const finished = useRef<Set<string>>(new Set());
    const seenActive = useRef<Set<string>>(new Set());
    useEffect(() => {
        if (!shownRun) return;
        if (isMassActionActive(shownRun)) {
            seenActive.current.add(shownRun.id);
            return;
        }
        if (!seenActive.current.has(shownRun.id) || finished.current.has(shownRun.id)) return;
        finished.current.add(shownRun.id);
        for (const m of runModules(shownRun.module)) notifyCrmUpdate(`/api/${m}`);
        void queryClient.invalidateQueries({ queryKey: MASS_ACTIONS_KEY });
        const status = STATUS_STYLE[shownRun.status]?.label ?? shownRun.status;
        setToast({
            open: true,
            severity: shownRun.status === 'completed' ? 'success' : shownRun.status === 'failed' ? 'error' : 'info',
            message: `${status}: ${shownRun.succeeded} of ${countOf(shownRun.module, shownRun.total)} changed, ${shownRun.skipped} skipped, ${shownRun.failed} failed.`,
        });
    }, [shownRun, queryClient]);

    const onStarted = (run: MassActionDto) => {
        setTrackedId(run.id);
        setDismissedId(null);
        if (isMassActionActive(run)) seenActive.current.add(run.id);
        setToast({ open: true, severity: 'success', message: `Run started on ${countOf(run.module, run.total)}.` });
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            {/* Header */}
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', gap: 1.5, alignItems: 'flex-start', flexWrap: { xs: 'wrap', md: 'nowrap' } }}>
                <Box
                    sx={{
                        width: 40,
                        height: 40,
                        borderRadius: '10px',
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        border: '1px solid var(--mui-palette-primary-softBorder)',
                        color: 'var(--crm-text-blue-600)',
                    }}
                >
                    <DynamicFeedOutlinedIcon />
                </Box>
                <Box sx={{ minWidth: 0, flex: '1 1 260px' }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        Mass Update
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25, lineHeight: 1.55 }}>
                        Change the owner of, set a field on, or delete many records of one module at once. Pick them with the module&apos;s Filter, check the preview,
                        then run it in the background. Every record is changed as if you edited it, so your access and the module&apos;s rules apply, and each
                        change is in the audit log.
                    </Typography>
                </Box>
                <TextField
                    select
                    size="small"
                    label="Module"
                    value={module}
                    onChange={(e) => setModule(e.target.value as MassActionModule)}
                    sx={{ ...inputSx, width: { xs: '100%', md: 240 }, flexShrink: 0 }}
                >
                    {MASS_MODULES.map((m) => (
                        <MenuItem key={m} value={m}>
                            {moduleLabel(m)}
                        </MenuItem>
                    ))}
                </TextField>
            </Box>

            {cardRun && (
                <MassRunCard
                    run={cardRun}
                    cancelling={cancel.isPending}
                    onCancel={() =>
                        cancel.mutate(cardRun.id, {
                            onError: (err) => setToast({ open: true, severity: 'error', message: errorMessage(err, 'Could not cancel the run.') }),
                        })
                    }
                    onDetails={() => setDetailsId(cardRun.id)}
                    onDismiss={() => {
                        setDismissedId(cardRun.id);
                        setTrackedId(null);
                    }}
                />
            )}

            <MassUpdateForm key={module} module={module} blockingRun={blockingRun} onStarted={onStarted} />

            <MassHistory onDetails={setDetailsId} />

            <MassRunDetailsDialog id={detailsId} onClose={() => setDetailsId(null)} onOpenRun={setDetailsId} />
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
