'use client';

import React, { useState } from 'react';
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Switch, TextField, Typography } from '@mui/material';

export type SaveMappingDialogMode = 'create' | 'rename' | 'delete';

interface SaveMappingDialogProps {
    mode: SaveMappingDialogMode;
    /** The mapping's name (rename / delete). */
    initialName?: string;
    initialShared?: boolean;
    /** Data admins may share a mapping with everyone. */
    canShare: boolean;
    plural: string;
    busy: boolean;
    error: string | null;
    onClose: () => void;
    onSubmit: (value: { name: string; shared: boolean }) => void;
}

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
    '&.Mui-disabled': { background: 'var(--crm-slate-300)', color: '#fff' },
} as const;

const dangerBtnSx = {
    ...primaryBtnSx,
    background: 'var(--crm-fill-red-700)',
    '&:hover': { background: 'var(--crm-fill-red-800)', boxShadow: 'none' },
} as const;

/** Save, rename or delete a saved column mapping (DAT-04 PR E). Mounted only while open. */
export function SaveMappingDialog(props: SaveMappingDialogProps) {
    const { mode } = props;
    const [name, setName] = useState(props.initialName ?? '');
    const [shared, setShared] = useState(props.initialShared ?? false);
    const trimmed = name.trim();
    const title = mode === 'create' ? 'Save column mapping' : mode === 'rename' ? 'Rename mapping' : 'Delete mapping?';

    const submit = (e?: React.FormEvent) => {
        e?.preventDefault();
        if (mode !== 'delete' && !trimmed) return;
        props.onSubmit({ name: trimmed, shared });
    };

    return (
        <Dialog
            open
            onClose={props.busy ? undefined : props.onClose}
            maxWidth="xs"
            fullWidth
            slotProps={{ paper: { component: 'form', onSubmit: submit, sx: { borderRadius: '14px', m: 2, width: 'calc(100% - 32px)' } } as object }}
        >
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>{title}</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                {mode === 'delete' ? (
                    <Typography sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-700)', overflowWrap: 'anywhere' }}>
                        {`"${props.initialName}" will no longer be offered${props.initialShared ? ' to anyone' : ''}. Imports already made with it are not affected.`}
                    </Typography>
                ) : (
                    <>
                        {mode === 'create' && (
                            <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                                {`Keeps which column fills each field, and this import's choices, for the next ${props.plural.toLowerCase()} file. A file with the same columns gets it automatically.`}
                            </Typography>
                        )}
                        <TextField
                            autoFocus
                            size="small"
                            label="Name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            slotProps={{ htmlInput: { maxLength: 120 } }}
                            placeholder="Tally export"
                            fullWidth
                            sx={{ mt: 0.5 }}
                        />
                        {props.canShare && (
                            <FormControlLabel
                                control={<Switch checked={shared} onChange={(e) => setShared(e.target.checked)} />}
                                label="Share with everyone who imports"
                                sx={{ '& .MuiFormControlLabel-label': { fontSize: '0.82rem', color: 'var(--crm-slate-700)' } }}
                            />
                        )}
                    </>
                )}
                {props.error && (
                    <Alert severity="error" sx={{ fontSize: '0.8rem' }}>
                        {props.error}
                    </Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={props.onClose} disabled={props.busy} sx={textBtnSx}>
                    Cancel
                </Button>
                <Button
                    type="submit"
                    variant="contained"
                    disabled={props.busy || (mode !== 'delete' && !trimmed)}
                    startIcon={props.busy ? <CircularProgress size={14} color="inherit" /> : undefined}
                    sx={mode === 'delete' ? dangerBtnSx : primaryBtnSx}
                >
                    {mode === 'delete' ? 'Delete' : 'Save'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
