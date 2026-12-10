'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useReportRun } from '@/hooks/queries/useReports';
import type { ReportModule, TableDefinition } from '@/types/report.types';
import { fmtCount } from '@/utils/formats';
import type { ChartDrill } from './ReportResults';
import { TableResultView } from './ReportResults';
import { hintSx } from './reportUi';

/**
 * The records behind one mark of a report's chart (RPT-07, Jira CRM-400): the report's own conditions plus the mark's
 * value, listed with `definition`'s columns (a table report's own; the module's usual ones for a summary). The reader
 * sees only the records their role lets them view, as in the report.
 */
export function ReportDrillDialog({ module, definition, drill, onClose }: { module: ReportModule; definition: TableDefinition; drill: ChartDrill; onClose: () => void }) {
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(25);
    const run = useReportRun(module, definition, page, limit, drill.marks);
    const result = run.data?.kind === 'table' ? run.data : undefined;
    return (
        <Dialog open onClose={onClose} maxWidth="lg" fullWidth slotProps={{ paper: { sx: { borderRadius: '14px', m: 2, width: 'calc(100% - 32px)' } } }}>
            <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                <Typography component="span" sx={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                    {drill.title}
                </Typography>
                {run.isFetching ? <CircularProgress size={16} aria-label="Loading the records" /> : result ? <Typography sx={hintSx}>{fmtCount(result.total)} {result.total === 1 ? 'record' : 'records'}</Typography> : null}
            </DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pt: '4px !important', minWidth: 0 }}>
                {run.isError && <Alert severity="error">{errorMessage(run.error, 'Could not load the records. Try again.')}</Alert>}
                {!result && run.isLoading && (
                    <Box sx={{ py: 4, display: 'flex', justifyContent: 'center' }}>
                        <CircularProgress size={24} />
                    </Box>
                )}
                {result && (
                    <TableResultView
                        result={result}
                        module={module}
                        onPageChange={setPage}
                        onLimitChange={(next) => {
                            setLimit(next);
                            setPage(1);
                        }}
                    />
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={onClose} variant="outlined" sx={secondaryButtonSx}>
                    Close
                </Button>
            </DialogActions>
        </Dialog>
    );
}
