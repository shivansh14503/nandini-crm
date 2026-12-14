'use client';

import React, { useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import UndoRoundedIcon from '@mui/icons-material/UndoRounded';
import { errorMessage, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { countOf, hintSx } from '@/components/settings/mass-update/massUpdateUi';
import { useUndoMassRun } from '@/hooks/queries/useMassActions';
import type { MassActionDto } from '@/types/massActions.types';
import { fmtCount } from '@/utils/formats';

export interface UndoRunButtonProps {
    run: MassActionDto;
    /** Through Admin › Data's route (any run, Data area); else the user's own bulk update. */
    admin?: boolean;
    /** The undo run once it started, to follow it. */
    onStarted: (undoRun: MassActionDto) => void;
}

/**
 * "Undo this bulk update" (CRM-469) with its confirmation: puts back every record the run changed (deleted records come
 * back from the Recycle bin). A field someone changed again since is left as it is, and the undo lists that record.
 * Shown only while the run can be undone (`canUndo`).
 */
export function UndoRunButton({ run, admin = false, onStarted }: UndoRunButtonProps) {
    const [open, setOpen] = useState(false);
    const undo = useUndoMassRun(admin);
    if (!run.canUndo) return null;
    const what = run.action === 'delete' ? 'restores the deleted records' : 'puts the changed fields back to what they were';

    return (
        <>
            <Button size="small" variant="outlined" sx={secondaryButtonSx} startIcon={<UndoRoundedIcon />} onClick={() => setOpen(true)}>
                {run.source === 'list' ? 'Undo this bulk update' : 'Undo this run'}
            </Button>
            <Dialog open={open} onClose={undo.isPending ? undefined : () => setOpen(false)} fullWidth maxWidth="xs" slotProps={{ paper: { sx: { borderRadius: '12px' } } }}>
                <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>Undo this change?</DialogTitle>
                <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                    <Typography sx={{ fontSize: '0.86rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{run.summary}</Typography>
                    <Typography sx={hintSx}>
                        Undo {what} on the {countOf(run.module, run.succeeded)} it changed. A field someone changed again since is left as it is, and
                        that record is listed. Each record is saved with its usual checks. It runs in the background.
                        {run.failed + run.skipped > 0 ? ` The ${fmtCount(run.failed + run.skipped)} records it didn't change are left alone.` : ''}
                    </Typography>
                    {undo.isError && <Alert severity="error">{errorMessage(undo.error)}</Alert>}
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                    <Button variant="outlined" sx={secondaryButtonSx} onClick={() => setOpen(false)} disabled={undo.isPending}>
                        Keep the change
                    </Button>
                    <Button
                        variant="contained"
                        sx={{ ...primaryButtonSx, color: '#ffffff' }}
                        startIcon={<UndoRoundedIcon />}
                        disabled={undo.isPending}
                        onClick={async () => {
                            try {
                                const undoRun = await undo.mutateAsync(run.id);
                                setOpen(false);
                                onStarted(undoRun);
                            } catch {
                                // Shown in the dialog.
                            }
                        }}
                    >
                        {undo.isPending ? 'Starting…' : 'Undo'}
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
}
