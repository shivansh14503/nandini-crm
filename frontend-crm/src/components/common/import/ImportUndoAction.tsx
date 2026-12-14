'use client';

import React, { useState } from 'react';
import { Alert, Box, Button } from '@mui/material';
import UndoRoundedIcon from '@mui/icons-material/UndoRounded';
import { ImportUndoDialog } from '@/components/settings/import-history/ImportUndoDialog';
import { ImportUndoWatcher } from '@/components/settings/import-history/ImportUndoWatcher';
import { actionButtonSx, undoCountsSummary } from '@/components/settings/import-history/importHistoryUi';
import type { ImportRunDetailsDto } from '@/types/importHistory.types';

export interface ImportUndoActionProps {
    importId: string;
    /** The button's text: "Undo this import" on a result, "Undo…" / "Undo the rest…" in a list. */
    label?: string;
    /** Rendered next to the button (e.g. a list row's other actions); the outcome note goes under both. */
    compact?: boolean;
}

/**
 * The importer's own "Undo this import" (CRM-475): a button opening the same undo dialog as Admin › Data › Import
 * history, through the importer's route (/api/import/runs, no Data admin area needed), and a watcher that refreshes
 * the module's lists when the background undo ends, then shows its outcome. The caller decides when it is offered
 * (`importUndoOffer`); the dialog shows the server's refusal if it can't be undone after all.
 */
export function ImportUndoAction({ importId, label = 'Undo this import', compact = false }: ImportUndoActionProps) {
    const [open, setOpen] = useState(false);
    // Running in the background (followed by the watcher), then its outcome.
    const [state, setState] = useState<'undoing' | ImportRunDetailsDto | null>(null);
    const settled = state && state !== 'undoing' ? state : null;

    return (
        <Box
            sx={{
                display: 'flex',
                flexDirection: 'column',
                gap: 1,
                minWidth: 0,
                alignItems: compact ? 'flex-start' : 'stretch',
            }}
        >
            {!settled && (
                <Box
                    sx={{
                        display: 'flex',
                        justifyContent: compact ? 'flex-start' : 'flex-end',
                    }}
                >
                    <Button
                        size="small"
                        variant="outlined"
                        sx={{ ...actionButtonSx, minHeight: 32 }}
                        startIcon={<UndoRoundedIcon fontSize="small" />}
                        onClick={() => setOpen(true)}
                    >
                        {state === 'undoing' ? 'Undo progress' : label}
                    </Button>
                </Box>
            )}
            {settled && (
                <Alert
                    severity={settled.undoStatus === 'undone' ? 'success' : settled.undoStatus === 'undo_failed' ? 'error' : 'warning'}
                    sx={{ fontSize: '0.78rem' }}
                >
                    {settled.undoStatus === 'undone' ? 'Import undone' : settled.undoStatus === 'undo_failed' ? 'The undo failed' : 'Import partly undone'}
                    {settled.undoCounts ? `: ${undoCountsSummary(settled.undoCounts)}.` : '.'}
                </Alert>
            )}
            {open && <ImportUndoDialog own importId={importId} onClose={() => setOpen(false)} onStarted={() => setState('undoing')} />}
            {state === 'undoing' && <ImportUndoWatcher own importId={importId} onSettled={setState} />}
        </Box>
    );
}
