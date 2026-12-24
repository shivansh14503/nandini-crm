'use client';

import React from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Skeleton, Typography, useMediaQuery, useTheme } from '@mui/material';
import { ImportStatusPill } from '@/components/settings/import-history/ImportStatusPill';
import { actionButtonSx, countsSummary, formatWhen, hintSx, importUndoOffer, modeLabel } from '@/components/settings/import-history/importHistoryUi';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { useOwnImports } from '@/hooks/queries/useImportHistory';
import { usePermissions } from '@/hooks/usePermissions';
import { IMPORT_UNDO_DAYS, type ImportRunDto } from '@/types/importHistory.types';
import { canUndoImportOf, type ImportEntityType } from './types';
import { ImportUndoAction } from './ImportUndoAction';

export interface OwnImportsDialogProps {
    open: boolean;
    entity: ImportEntityType;
    /** Display name of the records, e.g. "Leads". */
    plural: string;
    onClose: () => void;
}

/**
 * "Your imports" (CRM-475): the signed-in user's own imports of this module, newest first, with "Undo this import"
 * for each one that can still be undone (30 days, the module's Delete / Edit rights), so an importer finds and undoes an
 * import after its result window was closed, without Admin › Data › Import history.
 */
export function OwnImportsDialog({ open, entity, plural, onClose }: OwnImportsDialogProps) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const { can } = usePermissions();
    const list = useOwnImports(entity, open);
    const runs = list.data?.pages.flatMap((p) => p.items) ?? [];

    return (
        <Dialog
            open={open}
            onClose={onClose}
            fullScreen={phone}
            fullWidth
            maxWidth="sm"
            aria-labelledby="own-imports-title"
            slotProps={{
                paper: {
                    sx: {
                        borderRadius: phone ? 0 : '12px',
                        backgroundColor: 'var(--mui-palette-background-paper)',
                        backgroundImage: 'none',
                    },
                },
            }}
        >
            <DialogTitle
                id="own-imports-title"
                sx={{
                    fontWeight: 700,
                    fontSize: '1rem',
                    color: 'var(--crm-slate-900)',
                    pb: 0.5,
                }}
            >
                Your {plural.toLowerCase()} imports
            </DialogTitle>
            <DialogContent
                dividers
                sx={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1.25,
                    px: { xs: 2, sm: 3 },
                    borderColor: 'var(--mui-palette-border-main)',
                }}
            >
                <Typography sx={hintSx}>
                    {canUndoImportOf(entity)
                        ? `You can undo an import of yours for ${IMPORT_UNDO_DAYS} days: the records it added go to the Recycle Bin and the values it changed are put back. Records someone worked on since are kept and listed.`
                        : `These imports have no undo: to remove what one added, select those ${plural.toLowerCase()} in the list and use Bulk action › Delete Selected.`}
                </Typography>
                {list.isPending ? (
                    [0, 1, 2].map((i) => <Skeleton key={i} variant="rounded" height={72} />)
                ) : list.isError ? (
                    <Alert severity="error">{errorMessage(list.error) || 'Could not load your imports.'}</Alert>
                ) : runs.length === 0 ? (
                    <Typography
                        sx={{
                            fontSize: '0.84rem',
                            color: 'var(--mui-palette-text-secondary)',
                            py: 2,
                            textAlign: 'center',
                        }}
                    >
                        You haven&apos;t imported any {plural.toLowerCase()} yet.
                    </Typography>
                ) : (
                    runs.map((run) => <OwnImportRow key={run.id} run={run} offer={importUndoOffer(run, can)} />)
                )}
                {list.hasNextPage && (
                    <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                        <Button
                            size="small"
                            variant="outlined"
                            sx={actionButtonSx}
                            disabled={list.isFetchingNextPage}
                            onClick={() => void list.fetchNextPage()}
                        >
                            {list.isFetchingNextPage ? 'Loading…' : 'Load more'}
                        </Button>
                    </Box>
                )}
            </DialogContent>
            <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 1.5 }}>
                <Button variant="outlined" sx={{ ...actionButtonSx, minHeight: 40 }} onClick={onClose}>
                    Close
                </Button>
            </DialogActions>
        </Dialog>
    );
}

function OwnImportRow({ run, offer }: { run: ImportRunDto; offer: ReturnType<typeof importUndoOffer> }) {
    const mode = modeLabel(run);
    return (
        <Box
            sx={{
                border: '1px solid var(--mui-palette-border-main)',
                borderRadius: '10px',
                p: 1.5,
                display: 'flex',
                flexDirection: 'column',
                gap: 0.75,
                minWidth: 0,
                backgroundColor: 'var(--mui-palette-background-paper)',
            }}
        >
            <Box
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    flexWrap: 'wrap',
                    minWidth: 0,
                }}
            >
                <Typography
                    sx={{
                        fontSize: '0.86rem',
                        fontWeight: 700,
                        color: 'var(--crm-slate-900)',
                        minWidth: 0,
                        flex: 1,
                        overflowWrap: 'anywhere',
                    }}
                >
                    {run.fileName || 'Import'}
                </Typography>
                <ImportStatusPill status={run.status} undoStatus={run.undoStatus} />
            </Box>
            <Typography sx={hintSx}>
                {formatWhen(run.finishedAt ?? run.createdAt)} · {mode.title}
                {mode.detail ? ` · ${mode.detail}` : ''}
            </Typography>
            <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-700)' }}>{countsSummary(run)}</Typography>
            {offer && <ImportUndoAction compact importId={run.id} label={offer.kind === 'undo' ? 'Undo this import' : offer.label.replace(/…$/, '')} />}
        </Box>
    );
}
