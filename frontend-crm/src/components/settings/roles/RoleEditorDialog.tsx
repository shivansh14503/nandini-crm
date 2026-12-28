'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography, useMediaQuery, useTheme } from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { apiFieldErrors } from '@/components/settings/users/userAdminUi';
import { useCreateRole, useUpdateRole } from '@/hooks/queries/useRoles';
import { type RoleDto, type RolePayload } from '@/types/role.types';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { OWN_RECORDS_PERMISSIONS, PERMISSION_MODULES, normalizePermissions } from '@/utils/permissions';
import { ROLE_NAME_MAX_LENGTH } from '@/utils/roleAccess';
import { PermissionGrid } from './PermissionGrid';
import { AdminAccessSection } from './AdminAccessSection';
import { PulseRightsSection } from './PulseRightsSection';
import { adminAccessModeOf, adminAreasPayload, roleAdminAreas, type AdminAccessMode } from './adminAccess';
import { useAuth } from '@/context/AuthContext';
import type { AdminAreaKey } from '@/config/adminPages';
import { ALL_ADMIN_AREA_KEYS, adminAreasNotHeld, adminAreasShortLabel, adminGrantOf, mayGiveEveryone } from '@/utils/adminRoles';

export interface RoleEditorDialogProps {
    open: boolean;
    /** The role to edit; null for a new role. */
    role: RoleDto | null;
    /** Values a new role starts from (Duplicate). */
    template?: RolePayload | null;
    onClose: () => void;
    onSaved: (role: RoleDto, created: boolean) => void;
}

/** Admin › Roles export limit bounds (backend role.validator MAX_EXPORT_ROW_LIMIT, listQuery MAX_EXPORT_ROWS). */
const MAX_EXPORT_ROW_LIMIT = 1_000_000;
const SYSTEM_EXPORT_LIMIT = 10_000;

/** Mounts a fresh form each time it opens. */
export function RoleEditorDialog(props: RoleEditorDialogProps) {
    return props.open ? <RoleEditor {...props} /> : null;
}

function initialValues(role: RoleDto | null, template?: RolePayload | null): RolePayload {
    if (role) return { name: role.name, description: role.description, adminAreas: roleAdminAreas(role), permissions: normalizePermissions(role.permissions), exportRowLimit: role.exportRowLimit ?? null, pulse: role.pulse };
    if (template) return { ...template, permissions: normalizePermissions(template.permissions) };
    return { name: '', description: null, adminAreas: [], permissions: OWN_RECORDS_PERMISSIONS, pulse: { view: 'team', export: false, location: false } };
}

function RoleEditor({ open, role, template, onClose, onSaved }: RoleEditorDialogProps) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const { user } = useAuth();
    const actor = adminGrantOf(user);
    const [values, setValues] = useState<RolePayload>(() => initialValues(role, template));
    // Admin access is edited as a choice plus ticked areas; `values.adminAreas` is the saved value it started from.
    const [accessMode, setAccessMode] = useState<AdminAccessMode>(() => adminAccessModeOf(values.adminAreas));
    // A full admin role starts with every area ticked, so "Some areas" narrows it down.
    const [ticked, setTicked] = useState<AdminAreaKey[]>(() => values.adminAreas ?? [...ALL_ADMIN_AREA_KEYS]);
    /** Admin areas the role holds now that the signed-in admin doesn't: only an admin holding them may change it (API rule). */
    const notHeld = role && !role.isSystem ? adminAreasNotHeld(actor, roleAdminAreas(role)) : [];
    const lockedByAreas = notHeld === 'full' || notHeld.length > 0;
    /** The same for a role that sees everyone in Pulse. */
    const lockedByPulse = !lockedByAreas && role !== null && !role.isSystem && role.pulse.view === 'all' && !mayGiveEveryone(actor);
    const readOnly = Boolean(role?.isSystem) || lockedByAreas || lockedByPulse;
    // The export limit as typed (blank = no limit beyond the system's).
    const [exportLimitText, setExportLimitText] = useState(() => (values.exportRowLimit ? String(values.exportRowLimit) : ''));
    /** Some module may export: the Export limit is shown only then (CRM-483). */
    const anyExport = PERMISSION_MODULES.some((m) => (values.permissions[m.key]?.export ?? 'none') !== 'none');
    const [touched, setTouched] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const create = useCreateRole();
    const update = useUpdateRole();
    const saving = create.isPending || update.isPending;

    const set = <K extends keyof RolePayload>(key: K, value: RolePayload[K]) => {
        setValues((v) => ({ ...v, [key]: value }));
        setFieldErrors((e) => (e[key] ? { ...e, [key]: '' } : e));
    };

    const nameError = fieldErrors.name || (touched && !values.name.trim() ? 'Role Name is required.' : '');

    const save = async () => {
        setTouched(true);
        if (readOnly || !values.name.trim()) return;
        if (accessMode === 'some' && ticked.length === 0) {
            setFieldErrors({ adminAreas: 'Tick at least one area, or choose No admin access.' });
            return;
        }
        // Hidden while no module may export (CRM-483): the stored limit is kept as it was, for when Export comes back.
        const limitText = exportLimitText.trim().replace(/,/g, '');
        const exportRowLimit = !anyExport ? (values.exportRowLimit ?? null) : limitText ? Number(limitText) : null;
        if (anyExport && exportRowLimit !== null && (!Number.isInteger(exportRowLimit) || exportRowLimit < 1 || exportRowLimit > MAX_EXPORT_ROW_LIMIT)) {
            setFieldErrors({ exportRowLimit: 'Enter a whole number of rows from 1 to 1,000,000, or leave it blank.' });
            return;
        }
        setError(null);
        setFieldErrors({});
        const payload: RolePayload = {
            ...values,
            exportRowLimit,
            name: values.name.trim(),
            description: values.description?.trim() || null,
            adminAreas: adminAreasPayload(accessMode, ticked),
        };
        try {
            const saved = role ? await update.mutateAsync({ id: role.id, payload }) : await create.mutateAsync(payload);
            onSaved(saved, !role);
        } catch (err) {
            const fields = apiFieldErrors(err);
            setFieldErrors(fields);
            setError(fields.name || fields.description || fields.adminAreas || fields.exportRowLimit || fields.pulse ? null : errorMessage(err, 'Could not save the role.'));
        }
    };

    const clearAreasError = () => setFieldErrors((e) => (e.adminAreas ? { ...e, adminAreas: '' } : e));
    const title = readOnly ? role!.name : role ? 'Edit Role' : 'New Role';

    return (
        <Dialog
            open={open}
            onClose={saving ? undefined : onClose}
            fullWidth
            maxWidth="xl"
            fullScreen={phone}
            slotProps={{ paper: { sx: { borderRadius: phone ? 0 : '12px' } } }}
        >
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', display: 'flex', alignItems: 'center', gap: 1 }}>
                {readOnly && <LockOutlinedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)' }} />}
                {title}
            </DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2, borderColor: 'var(--mui-palette-border-main)' }}>
                {role?.isSystem && (
                    <Alert severity="info" sx={{ fontSize: '0.8rem' }}>
                        Super Admin always has full access to every module and the admin panel. It can’t be changed, renamed or deleted.
                    </Alert>
                )}
                {lockedByAreas && (
                    <Alert severity="info" sx={{ fontSize: '0.8rem' }}>
                        {notHeld === 'full'
                            ? 'This role is a full admin and you aren’t one, so you can look at it but not change it. Ask a full admin.'
                            : `This role has admin areas you don’t have (${adminAreasShortLabel(notHeld)}), so you can look at it but not change it. Ask an admin who has them.`}
                    </Alert>
                )}
                {lockedByPulse && (
                    <Alert severity="info" sx={{ fontSize: '0.8rem' }}>
                        This role sees everyone’s activity in Pulse and yours doesn’t, so you can look at it but not change it. Ask an admin whose role does.
                    </Alert>
                )}
                <Box
                    component="form"
                    onSubmit={(e) => {
                        e.preventDefault();
                        void save();
                    }}
                    sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 2fr)' } }}
                >
                    <TextField
                        label="Role Name"
                        required
                        size="small"
                        value={values.name}
                        onChange={(e) => set('name', e.target.value)}
                        onBlur={() => setTouched(true)}
                        error={Boolean(nameError)}
                        helperText={nameError || ' '}
                        disabled={readOnly || saving}
                        slotProps={{ htmlInput: { maxLength: ROLE_NAME_MAX_LENGTH } }}
                        sx={inputSx}
                        autoFocus={!role}
                    />
                    <LongTextInput
                        label="Description"
                        inputLabel="Description"
                        name="description"
                        value={values.description ?? ''}
                        onChange={(v) => set('description', v)}
                        error={fieldErrors.description || undefined}
                        helperText="What the role is for, shown on the role card."
                        disabled={readOnly || saving}
                        crmFieldStyle={false}
                        sx={inputSx}
                    />
                    <button type="submit" hidden aria-hidden tabIndex={-1} />
                </Box>

                <AdminAccessSection
                    mode={accessMode}
                    ticked={ticked}
                    onModeChange={(mode) => {
                        setAccessMode(mode);
                        clearAreasError();
                    }}
                    onTickedChange={(areas) => {
                        setTicked(areas);
                        clearAreasError();
                    }}
                    disabled={readOnly || saving}
                    actor={actor}
                    error={fieldErrors.adminAreas || undefined}
                />

                <Box>
                    <Typography sx={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)', mb: 0.25 }}>Module permissions</Typography>
                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', mb: 1.25 }}>
                        All: every record. Group: records of anyone in the user’s security groups. Own: records the user is assigned to or created.
                        View is the module’s list only: set to None, the list and its menu item are hidden, while Create, Edit,
                        Delete and Import still work, and single records open from search, links and duplicate checks. Export needs View.
                        Bulk action No hides the list’s Bulk action menu.
                    </Typography>
                    <PermissionGrid value={values.permissions} onChange={(permissions) => set('permissions', permissions)} disabled={readOnly || saving} />
                    {fieldErrors.permissions && <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-error-main)', mt: 0.75 }}>{fieldErrors.permissions}</Typography>}
                </Box>

                {anyExport && (
                <Box>
                    <Typography sx={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)', mb: 0.25 }}>Export limit</Typography>
                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', mb: 1.25 }}>
                        {`The most rows one export from a list may hold for people with this role. Leave blank for no limit beyond the system's ${SYSTEM_EXPORT_LIMIT.toLocaleString()} rows per export. Who may export at all is the Export permission above.`}
                    </Typography>
                    <TextField
                        label="Rows per export"
                        size="small"
                        value={exportLimitText}
                        onChange={(e) => {
                            setExportLimitText(e.target.value);
                            setFieldErrors((f) => (f.exportRowLimit ? { ...f, exportRowLimit: '' } : f));
                        }}
                        placeholder="No limit"
                        error={Boolean(fieldErrors.exportRowLimit)}
                        helperText={fieldErrors.exportRowLimit || ' '}
                        disabled={readOnly || saving}
                        slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 9 } }}
                        sx={{ ...inputSx, width: { xs: '100%', sm: 240 }, maxWidth: '100%' }}
                    />
                </Box>
                )}

                <PulseRightsSection value={values.pulse} onChange={(pulse) => set('pulse', pulse)} disabled={readOnly || saving} mayGiveEveryone={mayGiveEveryone(actor)} error={fieldErrors.pulse || undefined} />

                {error && (
                    <Alert severity="error" sx={{ fontSize: '0.8rem' }}>
                        {error}
                    </Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5, flexWrap: 'wrap', gap: 1 }}>
                <Button variant="outlined" sx={secondaryButtonSx} onClick={onClose} disabled={saving}>
                    {readOnly ? 'Close' : 'Cancel'}
                </Button>
                {!readOnly && (
                    <Button
                        variant="contained"
                        sx={primaryButtonSx}
                        onClick={() => void save()}
                        disabled={saving}
                        startIcon={saving ? <CircularProgress size={14} color="inherit" /> : undefined}
                    >
                        {role ? 'Save' : 'Create Role'}
                    </Button>
                )}
            </DialogActions>
        </Dialog>
    );
}
