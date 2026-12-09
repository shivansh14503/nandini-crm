'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Box, Button, CircularProgress, IconButton, ListSubheader, Menu, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import MoreVertRoundedIcon from '@mui/icons-material/MoreVertRounded';
import SpaceDashboardOutlinedIcon from '@mui/icons-material/SpaceDashboardOutlined';
import { AppToast } from '@/components/common/AppToast';
import { ClampedText } from '@/components/common/ClampedText';
import { Badge, ConfirmDeleteDialog, EmptyState, errorMessage, inputSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { hintSx } from '@/components/reports/reportUi';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { useDashboard, useDashboardMutations, useDashboards } from '@/hooks/queries/useDashboards';
import { toWidget, type DashboardDto, type DashboardSummaryDto, type WidgetDto } from '@/types/dashboard.types';
import { hasAdminArea } from '@/utils/adminRoles';
import { DashboardDetailsDialog, type DashboardDetailsValues } from './DashboardDetailsDialog';
import { ScheduleButton } from '@/components/reports/schedules/ScheduleButton';
import { DashboardEditor } from './DashboardEditor';
import { DashboardWidget } from './DashboardWidget';

/**
 * The Dashboard page (RPT-01, Jira CRM-322): the user's home dashboard (or the one picked), its widgets in a grid, and
 * the tools to make dashboards: new, copy, change widgets, details, delete, and "Open on this dashboard". Admins who
 * manage users and roles also make role dashboards.
 */

type DialogState = { kind: 'new' | 'copy' | 'details' | 'delete' } | null;

const subheaderSx = { fontSize: '0.7rem', fontWeight: 700, lineHeight: '28px', color: 'var(--mui-palette-text-secondary)', backgroundColor: 'var(--mui-palette-background-paper)' } as const;

const SCOPE_GROUPS: { scope: DashboardSummaryDto['scope']; label: string }[] = [
    { scope: 'personal', label: 'MY DASHBOARDS' },
    { scope: 'role', label: 'ROLE DASHBOARDS' },
    { scope: 'starter', label: 'STARTER' },
];

const hrefOf = (id: string) => `${ROUTES.DASHBOARD}?id=${encodeURIComponent(id)}`;

function DashboardPicker({ value, dashboards, onPick }: { value: string; dashboards: DashboardSummaryDto[]; onPick: (id: string) => void }) {
    return (
        <TextField
            select
            size="small"
            value={dashboards.some((d) => d.id === value) ? value : ''}
            onChange={(e) => onPick(String(e.target.value))}
            sx={{ ...inputSx, flex: { xs: '1 1 100%', sm: '0 1 280px' }, minWidth: 0 }}
            slotProps={{ htmlInput: { 'aria-label': 'Dashboard' } }}
        >
            {SCOPE_GROUPS.flatMap(({ scope, label }) => {
                const list = dashboards.filter((d) => d.scope === scope);
                if (list.length === 0) return [];
                return [
                    <ListSubheader key={`h-${scope}`} sx={subheaderSx}>
                        {label}
                    </ListSubheader>,
                    ...list.map((d) => (
                        <MenuItem key={d.id} value={d.id} sx={{ fontSize: '0.84rem' }}>
                            {d.name}
                            {d.isHome ? ' (home)' : ''}
                        </MenuItem>
                    )),
                ];
            })}
        </TextField>
    );
}

function WidgetGrid({ dashboard, onEdit }: { dashboard: DashboardDto; onEdit: () => void }) {
    if (dashboard.widgets.length === 0) {
        return (
            <Box sx={surfaceSx}>
                <EmptyState
                    icon={<SpaceDashboardOutlinedIcon sx={{ fontSize: 36 }} />}
                    title="No widgets yet"
                    description={dashboard.canEdit ? 'Add widgets that show your reports as numbers, charts or lists.' : 'Nothing has been added to this dashboard yet.'}
                    action={
                        dashboard.canEdit ? (
                            <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={onEdit} sx={{ ...primaryButtonSx, minHeight: 36 }}>
                                Add widgets
                            </Button>
                        ) : undefined
                    }
                />
            </Box>
        );
    }
    return (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(12, minmax(0, 1fr))', gap: { xs: 1.5, md: 2 }, minWidth: 0 }}>
            {dashboard.widgets.map((widget) => (
                <DashboardWidget key={widget.id} widget={widget} />
            ))}
        </Box>
    );
}

export function DashboardView({ id }: { id: string | null }) {
    const router = useRouter();
    const { user } = useAuth();
    const list = useDashboards();
    const dashboard = useDashboard(id);
    const mutations = useDashboardMutations();
    const managesRoles = hasAdminArea(user, 'users');
    const [editing, setEditing] = useState<{ id: string; widgets: WidgetDto[] } | null>(null);
    const [dialog, setDialog] = useState<DialogState>(null);
    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
    const [toast, setToast] = useState<{ message: string; severity: 'success' | 'error' } | null>(null);

    const current = dashboard.data;
    const draft = editing && current && editing.id === current.id ? editing.widgets : null;
    const greetingName = user?.firstName?.trim() || user?.fullName?.trim() || user?.username || '';

    const startEdit = () => current && setEditing({ id: current.id, widgets: current.widgets });

    const saveWidgets = async () => {
        if (!current?.updatedAt || !draft) return;
        try {
            await mutations.update.mutateAsync({ id: current.id, widgets: draft.map(toWidget), updatedAt: current.updatedAt });
            setEditing(null);
            setToast({ message: 'Dashboard saved.', severity: 'success' });
        } catch (err) {
            setToast({ message: errorMessage(err, 'Could not save the dashboard. Try again.'), severity: 'error' });
        }
    };

    const create = async (values: DashboardDetailsValues, widgets: WidgetDto[]) => {
        const saved = await mutations.create.mutateAsync({ ...values, widgets: widgets.filter((w) => w.report).map(toWidget) });
        setDialog(null);
        router.push(hrefOf(saved.id));
        // A new empty dashboard opens ready for its first widgets.
        if (saved.widgets.length === 0) setEditing({ id: saved.id, widgets: [] });
        setToast({ message: 'Dashboard saved.', severity: 'success' });
    };

    const saveDetails = async (values: DashboardDetailsValues) => {
        if (!current?.updatedAt) return;
        await mutations.update.mutateAsync({
            id: current.id,
            name: values.name,
            description: values.description,
            ...(current.scope === 'role' ? { roleIds: values.roleIds } : {}),
            updatedAt: current.updatedAt,
        });
        setDialog(null);
        setToast({ message: 'Dashboard saved.', severity: 'success' });
    };

    const remove = async () => {
        if (!current) return;
        try {
            await mutations.remove.mutateAsync(current.id);
            setDialog(null);
            router.push(ROUTES.DASHBOARD);
            setToast({ message: 'Dashboard deleted.', severity: 'success' });
        } catch (err) {
            setDialog(null);
            setToast({ message: errorMessage(err, 'Could not delete the dashboard. Try again.'), severity: 'error' });
        }
    };

    const setHome = async () => {
        setMenuAnchor(null);
        if (!current) return;
        try {
            await mutations.setHome.mutateAsync(current.id);
            setToast({ message: `The Dashboard page now opens on "${current.name}".`, severity: 'success' });
        } catch (err) {
            setToast({ message: errorMessage(err, 'Could not change your home dashboard. Try again.'), severity: 'error' });
        }
    };

    const menuItem = (label: string, onClick: () => void) => (
        <MenuItem
            onClick={() => {
                setMenuAnchor(null);
                onClick();
            }}
            sx={{ fontSize: '0.84rem' }}
        >
            {label}
        </MenuItem>
    );

    const scopeBadge =
        current &&
        (current.scope === 'starter' ? (
            <Badge tone="system">Starter</Badge>
        ) : current.scope === 'role' ? (
            <Badge tone="shared">Role dashboard</Badge>
        ) : (
            <Badge tone="neutral">Personal</Badge>
        ));

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: { xs: 'stretch', md: 'flex-start' }, gap: 1.5, flexDirection: { xs: 'column', md: 'row' }, minWidth: 0 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    {greetingName && <Typography sx={{ ...hintSx, fontWeight: 600 }}>Welcome back, {greetingName}</Typography>}
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', minWidth: 0 }}>
                        <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.15rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                            {current?.name ?? 'Dashboard'}
                        </Typography>
                        {scopeBadge}
                        {current?.isHome && <Badge tone="active">Home</Badge>}
                    </Box>
                    {current?.description && (
                        <Box sx={{ ...hintSx, mt: 0.25 }}>
                            <ClampedText>{current.description}</ClampedText>
                        </Box>
                    )}
                </Box>
                {!draft && (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        {list.data && current && <DashboardPicker value={current.id} dashboards={list.data.dashboards} onPick={(next) => router.push(hrefOf(next))} />}
                        {current && <ScheduleButton preset={{ targetKind: 'dashboard', reportSource: null, targetId: current.id, name: current.name }} />}
                        {current?.canEdit && (
                            <Button variant="outlined" startIcon={<EditOutlinedIcon />} onClick={startEdit} sx={{ ...secondaryButtonSx, minHeight: 36 }}>
                                Edit
                            </Button>
                        )}
                        <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setDialog({ kind: 'new' })} sx={{ ...primaryButtonSx, minHeight: 36 }}>
                            New dashboard
                        </Button>
                        {current && (
                            <Tooltip title="More">
                                <IconButton
                                    aria-label="More dashboard actions"
                                    onClick={(e) => setMenuAnchor(e.currentTarget)}
                                    sx={{
                                        width: 36,
                                        height: 36,
                                        border: '1px solid var(--mui-palette-border-main)',
                                        borderRadius: '8px',
                                        color: 'var(--mui-palette-text-secondary)',
                                        backgroundColor: 'var(--mui-palette-background-paper)',
                                        '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
                                    }}
                                >
                                    <MoreVertRoundedIcon sx={{ fontSize: 20 }} />
                                </IconButton>
                            </Tooltip>
                        )}
                        <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)}>
                            {current && !current.isHome && menuItem('Open on this dashboard', () => void setHome())}
                            {menuItem('Save a copy', () => setDialog({ kind: 'copy' }))}
                            {current?.canEdit && menuItem('Details', () => setDialog({ kind: 'details' }))}
                            {current?.canEdit && menuItem('Delete', () => setDialog({ kind: 'delete' }))}
                        </Menu>
                    </Box>
                )}
            </Box>

            {(dashboard.isLoading || list.isLoading) && !current && (
                <Box sx={{ py: 6, display: 'flex', justifyContent: 'center' }}>
                    <CircularProgress size={26} aria-label="Loading" />
                </Box>
            )}
            {dashboard.isError && (
                <Alert
                    severity="error"
                    action={
                        id ? (
                            <Button color="inherit" size="small" onClick={() => router.push(ROUTES.DASHBOARD)}>
                                Go to my dashboard
                            </Button>
                        ) : undefined
                    }
                >
                    {errorMessage(dashboard.error, 'Could not open the dashboard.')}
                </Alert>
            )}

            {current && draft && (
                <Box sx={{ ...surfaceSx, p: { xs: 1.5, sm: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: { xs: 'stretch', sm: 'center' }, gap: 1, flexDirection: { xs: 'column', sm: 'row' } }}>
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Typography component="h2" sx={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--crm-slate-900)' }}>
                                Widgets
                            </Typography>
                            <Typography sx={hintSx}>Each widget shows one report. On a phone they stack in this order.</Typography>
                        </Box>
                        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                            <Button variant="outlined" disabled={mutations.update.isPending} onClick={() => setEditing(null)} sx={{ ...secondaryButtonSx, minHeight: 36 }}>
                                Cancel
                            </Button>
                            <Button variant="contained" disabled={mutations.update.isPending} onClick={() => void saveWidgets()} sx={{ ...primaryButtonSx, minHeight: 36 }}>
                                {mutations.update.isPending ? 'Saving…' : 'Save'}
                            </Button>
                        </Box>
                    </Box>
                    <DashboardEditor widgets={draft} onChange={(widgets) => setEditing({ id: current.id, widgets })} />
                </Box>
            )}
            {current && !draft && <WidgetGrid dashboard={current} onEdit={startEdit} />}

            {dialog?.kind === 'new' && (
                <DashboardDetailsDialog
                    title="New dashboard"
                    confirmLabel="Create"
                    initial={{ name: '', description: null, scope: 'personal', roleIds: [] }}
                    canPickScope={managesRoles}
                    onSave={(values) => create(values, [])}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog?.kind === 'copy' && current && (
                <DashboardDetailsDialog
                    title="Save a copy"
                    confirmLabel="Save copy"
                    initial={{ name: `${current.name} (copy)`.slice(0, 120), description: current.description, scope: 'personal', roleIds: [] }}
                    canPickScope={managesRoles}
                    onSave={(values) => create(values, current.widgets)}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog?.kind === 'details' && current && current.scope !== 'starter' && (
                <DashboardDetailsDialog
                    title="Dashboard details"
                    confirmLabel="Save"
                    initial={{ name: current.name, description: current.description, scope: current.scope, roleIds: current.roleIds }}
                    canPickScope={false}
                    onSave={saveDetails}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog?.kind === 'delete' && current && (
                <ConfirmDeleteDialog open title="Delete dashboard?" confirmDisabled={mutations.remove.isPending} onConfirm={() => void remove()} onClose={() => setDialog(null)}>
                    <Typography sx={{ fontSize: '0.85rem' }}>
                        &quot;{current.name}&quot; will be deleted{current.scope === 'role' ? ' for everyone in its roles' : ''}. Its reports are not touched.
                    </Typography>
                </ConfirmDeleteDialog>
            )}
            <AppToast open={Boolean(toast)} message={toast?.message ?? ''} severity={toast?.severity} onClose={() => setToast(null)} />
        </Box>
    );
}
