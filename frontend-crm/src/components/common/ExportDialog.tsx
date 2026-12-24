'use client';

import React, { useEffect, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    MenuItem,
    Radio,
    RadioGroup,
    Typography,
} from '@mui/material';
import { Select } from '@/components/common/Select';
import { useQuery } from '@tanstack/react-query';
import { exportCutNote, type ExportFieldSetOption, type ExportFileFormat, type ExportFileRequest, type ExportFileResult } from '@/services/listQuery.service';
import { saveBlob } from '@/utils/csvExport';

/** A list's server-built export (DAT-05 PR B): its field sets and the file download. */
export interface ServerExport {
    /** The admin's export field sets of the module (Admin › Data › Export fields), default first. */
    fieldSets: () => Promise<ExportFieldSetOption[]>;
    /** The file for the current view, or the selection. Null: the module has no form (use the browser CSV). */
    download: (file: ExportFileRequest, signal?: AbortSignal) => Promise<ExportFileResult | null>;
    /** How many records are selected (0: everything matching the view is exported). */
    selected: number;
}

interface ExportDialogProps {
    /** Query key part: the list's file name base (`leads`). */
    listKey: string;
    noun: { singular: string; plural: string };
    server: ServerExport;
    onClose: () => void;
    /** Downloaded: the message for the list's toast. */
    onDone: (message: string, severity: 'success' | 'warning') => void;
    /** The module has no server export: fall back to the browser CSV. */
    onFallback: () => void;
}

const ALL_FIELDS = '__all';
const FORMAT_KEY = 'crm.export.format';

function readFormat(): ExportFileFormat {
    try {
        return window.localStorage.getItem(FORMAT_KEY) === 'xlsx' ? 'xlsx' : 'csv';
    } catch {
        return 'csv';
    }
}

function rememberFormat(format: ExportFileFormat): void {
    try {
        window.localStorage.setItem(FORMAT_KEY, format);
    } catch {
        // Private windows: the next export starts on CSV again.
    }
}

const labelSx = { fontSize: '0.78rem', fontWeight: 700, color: 'var(--crm-slate-700)', mb: 0.5 } as const;
const textBtnSx = { textTransform: 'none', fontWeight: 600, color: 'var(--crm-slate-600)' } as const;
const primaryBtnSx = {
    background: 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)',
    color: '#fff',
    textTransform: 'none',
    fontWeight: 700,
    borderRadius: '8px',
    px: 2.5,
    boxShadow: 'none',
    '&:hover': { background: 'linear-gradient(135deg, var(--crm-fill-blue-800) 0%, var(--crm-fill-blue-700) 100%)', boxShadow: 'none' },
} as const;

/**
 * The Export dialog of a list (DAT-05 PR B): CSV or Excel, and which fields (an admin's export field set, or all of
 * them). The server builds the file from the module's Form Builder fields, so it holds up to 100,000 rows (or the
 * role's export limit). Mounted only while open.
 */
export function ExportDialog({ listKey, noun, server, onClose, onDone, onFallback }: ExportDialogProps) {
    const [format, setFormat] = useState<ExportFileFormat>(readFormat);
    const [fieldSet, setFieldSet] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [controller] = useState(() => new AbortController());
    const sets = useQuery({ queryKey: ['export-field-sets', listKey], queryFn: server.fieldSets, staleTime: 60_000 });
    const defaultSet = sets.data?.find((s) => s.isDefault)?.id ?? ALL_FIELDS;
    const picked = fieldSet ?? defaultSet;

    useEffect(() => () => controller.abort(), [controller]);

    const download = async () => {
        setBusy(true);
        setError(null);
        rememberFormat(format);
        try {
            const file = await server.download(picked === ALL_FIELDS ? { format, allFields: true } : { format, fieldSetId: picked }, controller.signal);
            if (!file) {
                onFallback();
                return;
            }
            if (file.rows === 0) {
                onDone(`There are no ${noun.plural} to export.`, 'success');
                return;
            }
            saveBlob(file.blob, file.fileName);
            const note = exportCutNote({ truncated: file.total > file.rows, total: file.total, limitedBy: file.limitedBy, data: { length: file.rows } as unknown[] }, noun.plural);
            const done = `Exported ${file.rows.toLocaleString()} ${file.rows === 1 ? noun.singular : noun.plural}.`;
            onDone(note ? `${done} ${note}` : done, note ? 'warning' : 'success');
        } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') return;
            setError(err instanceof Error && err.message ? err.message : `Couldn't export the ${noun.plural}. Try again.`);
        } finally {
            setBusy(false);
        }
    };

    const scope = server.selected > 0 ? `${server.selected.toLocaleString()} selected ${server.selected === 1 ? noun.singular : noun.plural}` : `Every ${noun.singular} matching the current view`;

    return (
        <Dialog
            open
            onClose={busy ? undefined : onClose}
            maxWidth="xs"
            fullWidth
            slotProps={{ paper: { sx: { borderRadius: '14px', m: 2, width: 'calc(100% - 32px)' } } }}
        >
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)', textTransform: 'none' }}>{`Export ${noun.plural}`}</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)' }}>{scope}.</Typography>
                <Box>
                    <Typography id="export-format-label" sx={labelSx}>
                        File type
                    </Typography>
                    <RadioGroup row aria-labelledby="export-format-label" value={format} onChange={(e) => setFormat(e.target.value as ExportFileFormat)} sx={{ columnGap: 2 }}>
                        <FormControlLabel value="csv" control={<Radio size="small" />} label="CSV" sx={{ '& .MuiFormControlLabel-label': { fontSize: '0.84rem' } }} />
                        <FormControlLabel value="xlsx" control={<Radio size="small" />} label="Excel (.xlsx)" sx={{ '& .MuiFormControlLabel-label': { fontSize: '0.84rem' } }} />
                    </RadioGroup>
                </Box>
                <Box>
                    <Typography id="export-fields-label" sx={labelSx}>
                        Fields
                    </Typography>
                    <Select
                        size="small"
                        fullWidth
                        labelId="export-fields-label"
                        value={sets.isLoading ? ALL_FIELDS : picked}
                        clearTo={ALL_FIELDS}
                        disabled={busy || sets.isLoading}
                        onChange={(e) => setFieldSet(String(e.target.value))}
                        sx={{ fontSize: '0.84rem', backgroundColor: 'var(--mui-palette-background-paper)' }}
                    >
                        <MenuItem value={ALL_FIELDS} sx={{ fontSize: '0.84rem' }}>
                            All form fields
                        </MenuItem>
                        {(sets.data ?? []).map((s) => (
                            <MenuItem key={s.id} value={s.id} sx={{ fontSize: '0.84rem', overflowWrap: 'anywhere', whiteSpace: 'normal' }}>
                                {s.isDefault ? `${s.name} (default)` : s.name}
                            </MenuItem>
                        ))}
                    </Select>
                    <Typography sx={{ mt: 0.75, fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                        {sets.isError
                            ? "Couldn't load the field sets; the file will hold every field on the form."
                            : 'Field sets are set up by your admins in Admin › Data › Export fields.'}
                    </Typography>
                </Box>
                {error && (
                    <Alert severity="error" sx={{ fontSize: '0.8rem' }}>
                        {error}
                    </Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, flexWrap: 'wrap', gap: 1 }}>
                <Button onClick={onClose} disabled={busy} sx={textBtnSx}>
                    Cancel
                </Button>
                <Button
                    variant="contained"
                    onClick={download}
                    disabled={busy}
                    startIcon={busy ? <CircularProgress size={14} color="inherit" /> : undefined}
                    sx={primaryBtnSx}
                >
                    {busy ? 'Preparing file…' : 'Download'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
