'use client';

import React, { useState } from 'react';
import { Alert, Autocomplete, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useReportShareRoles } from '@/hooks/queries/useReports';
import { fieldLabelSx, hintSx } from './reportUi';

export interface SaveReportValues {
    name: string;
    description: string | null;
    sharedRoleIds: number[];
}

/**
 * Name, description and the roles a report is shared with (read only for them). Used to save a new report, to save a
 * copy ("Save as"), and to change a saved report's details.
 */
export function SaveReportDialog({
    title,
    confirmLabel,
    initial,
    onSave,
    onClose,
}: {
    title: string;
    confirmLabel: string;
    initial: SaveReportValues;
    onSave: (values: SaveReportValues) => Promise<void>;
    onClose: () => void;
}) {
    const [name, setName] = useState(initial.name);
    const [description, setDescription] = useState(initial.description ?? '');
    const [roleIds, setRoleIds] = useState<number[]>(initial.sharedRoleIds);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const roles = useReportShareRoles(true);
    const options = roles.data ?? [];
    const picked = options.filter((r) => roleIds.includes(r.id));
    const nameError = name.trim() ? (name.trim().length > 120 ? 'A report name cannot exceed 120 characters.' : null) : 'Give the report a name.';

    const save = async () => {
        if (nameError) return;
        setBusy(true);
        setError(null);
        try {
            await onSave({ name: name.trim(), description: description.trim() || null, sharedRoleIds: roleIds });
        } catch (err) {
            setError(errorMessage(err, 'Could not save the report. Try again.'));
            setBusy(false);
        }
    };

    return (
        <Dialog
            open
            onClose={busy ? undefined : onClose}
            maxWidth="sm"
            fullWidth
            slotProps={{ paper: { sx: { borderRadius: '14px', m: 2, width: 'calc(100% - 32px)' } } }}
        >
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>{title}</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '4px !important' }}>
                {error && <Alert severity="error">{error}</Alert>}
                <Box>
                    <Typography component="label" htmlFor="report-name" sx={fieldLabelSx}>
                        Report Name
                    </Typography>
                    <TextField
                        id="report-name"
                        autoFocus
                        fullWidth
                        size="small"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') void save();
                        }}
                        error={Boolean(name) && Boolean(nameError)}
                        helperText={name && nameError ? nameError : undefined}
                        slotProps={{ htmlInput: { maxLength: 120 } }}
                        sx={inputSx}
                    />
                </Box>
                <Box>
                    <Typography sx={fieldLabelSx}>Description</Typography>
                    <LongTextInput label="Description" value={description} onChange={setDescription} name="description" placeholder="What the report shows and who it is for" />
                </Box>
                <Box>
                    <Typography component="label" htmlFor="report-share" sx={fieldLabelSx}>
                        Share With Roles
                    </Typography>
                    <Autocomplete
                        id="report-share"
                        multiple
                        disableCloseOnSelect
                        size="small"
                        options={options}
                        value={picked}
                        loading={roles.isLoading}
                        getOptionLabel={(o) => o.name}
                        isOptionEqualToValue={(a, b) => a.id === b.id}
                        onChange={(_e, value) => setRoleIds(value.map((r) => r.id))}
                        renderOption={(props, option, { selected }) => {
                            const { key, ...rest } = props as typeof props & { key: React.Key };
                            return (
                                <li key={key} {...rest}>
                                    <Checkbox size="small" checked={selected} sx={{ mr: 1, p: 0.25 }} />
                                    {option.name}
                                </li>
                            );
                        }}
                        renderInput={(params) => <TextField {...params} placeholder={picked.length ? '' : 'Only you'} sx={inputSx} />}
                    />
                    <Typography sx={{ ...hintSx, mt: 0.5 }}>
                        People in these roles can open and run the report but not change it. They only see records their own role lets them view.
                    </Typography>
                </Box>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button onClick={onClose} disabled={busy} variant="outlined" sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button onClick={() => void save()} disabled={busy || Boolean(nameError)} variant="contained" sx={primaryButtonSx}>
                    {busy ? 'Saving…' : confirmLabel}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
