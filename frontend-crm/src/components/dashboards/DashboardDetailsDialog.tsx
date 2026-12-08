'use client';

import React, { useState } from 'react';
import { Alert, Autocomplete, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography } from '@mui/material';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { fieldLabelSx, hintSx } from '@/components/reports/reportUi';
import { useReportShareRoles } from '@/hooks/queries/useReports';

export interface DashboardDetailsValues {
    name: string;
    description: string | null;
    scope: 'personal' | 'role';
    roleIds: number[];
}

/**
 * A dashboard's name, description and who sees it (RPT-01). Used for a new dashboard, a copy, and to change a saved
 * one's details. Only admins who manage users and roles pick "Roles"; a saved dashboard's audience type is fixed.
 */
export function DashboardDetailsDialog({
    title,
    confirmLabel,
    initial,
    canPickScope,
    onSave,
    onClose,
}: {
    title: string;
    confirmLabel: string;
    initial: DashboardDetailsValues;
    /** A new dashboard by a role manager: "Just me" or "Roles". */
    canPickScope: boolean;
    onSave: (values: DashboardDetailsValues) => Promise<void>;
    onClose: () => void;
}) {
    const [name, setName] = useState(initial.name);
    const [description, setDescription] = useState(initial.description ?? '');
    const [scope, setScope] = useState(initial.scope);
    const [roleIds, setRoleIds] = useState<number[]>(initial.roleIds);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const roles = useReportShareRoles(scope === 'role');
    const options = roles.data ?? [];
    const picked = options.filter((r) => roleIds.includes(r.id));
    const nameError = name.trim() ? (name.trim().length > 120 ? 'A dashboard name cannot exceed 120 characters.' : null) : 'Give the dashboard a name.';

    const save = async () => {
        if (nameError) return;
        setBusy(true);
        setError(null);
        try {
            await onSave({ name: name.trim(), description: description.trim() || null, scope, roleIds: scope === 'role' ? roleIds : [] });
        } catch (err) {
            setError(errorMessage(err, 'Could not save the dashboard. Try again.'));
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
                    <Typography component="label" htmlFor="dashboard-name" sx={fieldLabelSx}>
                        Dashboard Name
                    </Typography>
                    <TextField
                        id="dashboard-name"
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
                    <LongTextInput label="Description" value={description} onChange={setDescription} name="description" placeholder="What the dashboard is for" />
                </Box>
                {canPickScope && (
                    <Box>
                        <Typography component="label" htmlFor="dashboard-scope" sx={fieldLabelSx}>
                            Who Sees It
                        </Typography>
                        <TextField id="dashboard-scope" select fullWidth size="small" value={scope} onChange={(e) => setScope(e.target.value as DashboardDetailsValues['scope'])} sx={inputSx}>
                            <MenuItem value="personal">Just me</MenuItem>
                            <MenuItem value="role">People in roles</MenuItem>
                        </TextField>
                    </Box>
                )}
                {scope === 'role' && (
                    <Box>
                        <Typography component="label" htmlFor="dashboard-roles" sx={fieldLabelSx}>
                            Roles
                        </Typography>
                        <Autocomplete
                            id="dashboard-roles"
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
                            renderInput={(params) => <TextField {...params} placeholder={picked.length ? '' : 'Pick roles'} sx={inputSx} />}
                        />
                        <Typography sx={{ ...hintSx, mt: 0.5 }}>
                            People in these roles open on this dashboard unless they choose another. Each widget shows them only the records their own role lets them view. Admins who
                            manage users and roles can change it.
                        </Typography>
                    </Box>
                )}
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
