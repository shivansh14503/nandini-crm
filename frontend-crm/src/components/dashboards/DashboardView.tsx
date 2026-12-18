'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Box, Button, CircularProgress, IconButton, ListItemIcon, ListSubheader, Menu, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import DashboardCustomizeOutlinedIcon from '@mui/icons-material/DashboardCustomizeOutlined';
import MoreVertRoundedIcon from '@mui/icons-material/MoreVertRounded';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import SpaceDashboardOutlinedIcon from '@mui/icons-material/SpaceDashboardOutlined';
import TvRoundedIcon from '@mui/icons-material/TvRounded';
import { AppToast } from '@/components/common/AppToast';
import { ClampedText } from '@/components/common/ClampedText';
import { SaveActions, saveActionButtonSx } from '@/components/common/SaveActions';
import { Badge, ConfirmDeleteDialog, EmptyState, errorMessage, inputSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { hintSx } from '@/components/reports/reportUi';
import { ScheduleButton } from '@/components/reports/schedules/ScheduleButton';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { DASHBOARD_REFRESH_MS, useDashboard, useDashboardMutations, useDashboardPeople, useDashboardRefresh, useDashboards } from '@/hooks/queries/useDashboards';
import { MAX_WIDGETS, toWidget, type DashboardPeople, type DashboardSummaryDto, type WidgetDto } from '@/types/dashboard.types';
import { hasAdminArea } from '@/utils/adminRoles';
import { businessWallClock, fmtLongDay, useDisplayFormats } from '@/utils/formats';
import { DashboardDetailsDialog, type DashboardDetailsValues } from './DashboardDetailsDialog';
import { DashboardGrid, DashboardGridEditor } from './DashboardGrid';
import { DashboardFilterBar } from './filters/DashboardFilterBar';
import { DashboardFiltersContext, setStoredFilters, usableFilters, useStoredFilters } from './filters/dashboardFilters';
import { beatSx, MotionContext, spinSx } from '@/components/common/motion/motion';
import { setReducedMotion, useReducedMotion } from '@/components/common/motion/motionPreference';
import { MyDayStrip } from './myday/MyDayStrip';
import { DashboardTv } from './tv/DashboardTv';
import { enterFullscreen, leaveFullscreen } from './tv/tvScreen';
import { WidgetDialog } from './WidgetDialog';
import { WidgetLibraryDrawer } from './WidgetLibraryDrawer';

/**
 * The Dashboard page (RPT-01, Jira CRM-322; redesign CRM-594): a greeting, My Day (what waits for the user today), then
 * the user's home dashboard (or the one picked) with its widgets on a grid. Customize turns the grid into its own
 * editor (drag, resize, the widget library); the page also makes dashboards: new, copy, details, delete and "Open on
 * this dashboard". Admins who manage users and roles also make role dashboards. Everything on the page is read again
 * every two minutes, and it moves (cards rise, numbers count up, charts draw in) unless motion is reduced.
 *
 * The dashboard's filters (CRM-595) narrow its report widgets to the user, their team or one person, and to a period.
 *
 * A role dashboard (CRM-596) is the role's default: the admin locks the widgets everyone keeps, and everyone else
 * customizes an arrangement of their own, which "Reset to my role's default" drops again.
 *
 * TV mode (CRM-609, `tv` in the address) shows the dashboard alone on the whole screen, for an office display.
 */

/** Nobody to pick: what the people picker falls back to when the people can't be read. */
const NO_PEOPLE: DashboardPeople = { seesOthers: false, team: 0, users: [] };

type DialogState = { kind: 'new' | 'details' | 'delete' | 'reset' } | { kind: 'copy'; customize: boolean } | null;

const iconButtonSx = {
    width: 36,
    height: 36,
    border: '1px solid var(--mui-palette-border-main)',
    borderRadius: '8px',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
} as const;

/** "Good morning" by the business clock, so everyone in the company is greeted by the same day. */
function greetingOf(wall: string | null): string {
    const hour = wall ? Number(wall.slice(11, 13)) : 12;
    return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

const subheaderSx = { fontSize: '0.7rem', fontWeight: 700, lineHeight: '28px', color: 'var(--mui-palette-text-secondary)', backgroundColor: 'var(--mui-palette-background-paper)' } as const;

const SCOPE_GROUPS: { scope: DashboardSummaryDto['scope']; label: string }[] = [
    { scope: 'personal', label: 'MY DASHBOARDS' },
    { scope: 'role', label: 'ROLE DASHBOARDS' },
    { scope: 'starter', label: 'STARTER' },
];

const RESET_LABEL = 'Reset to my role’s default';

const hrefOf = (id: string, tv = false) => `${ROUTES.DASHBOARD}?id=${encodeURIComponent(id)}${tv ? '&tv=1' : ''}`;

function DashboardPicker({ value, dashboards, onPick }: { value: string; dashboards: DashboardSummaryDto[]; onPick: (id: string) => void }) {
    return (
        <TextField
            select
            size="small"
            value={dashboards.some((d) => d.id === value) ? value : ''}
            onChange={(e) => onPick(String(e.target.value))}
            sx={{ ...inputSx, flex: { xs: '1 1 100%', sm: '0 0 auto' }, width: { sm: 260 }, minWidth: 0 }}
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

function NoWidgets({ canEdit, onCustomize }: { /** The user can add widgets to it: their own dashboard, or their own arrangement of a role's. */ canEdit: boolean; onCustomize: () => void }) {
    return (
        <Box sx={surfaceSx}>
            <EmptyState
                icon={<SpaceDashboardOutlinedIcon sx={{ fontSize: 36 }} />}
                title="No widgets yet"
                description={canEdit ? 'Add your day, your work and your reports from the widget library.' : 'Nothing has been added to this dashboard yet.'}
                action={
                    canEdit ? (
                        <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={onCustomize} sx={{ ...primaryButtonSx, minHeight: 36 }}>
                            Add widgets
                        </Button>
                    ) : undefined
                }
            />
        </Box>
    );
}

export function DashboardView({ id, tv = false }: { id: string | null; /** Open in TV mode. */ tv?: boolean }) {
    useDisplayFormats();
    const router = useRouter();
    const { user } = useAuth();
    const list = useDashboards();
    const dashboard = useDashboard(id, tv);
    const mutations = useDashboardMutations();
    const { refresh, refreshing } = useDashboardRefresh();
    const reducedMotion = useReducedMotion();
    const storedFilters = useStoredFilters();
    const peopleQuery = useDashboardPeople();
    const people = peopleQuery.data ?? (peopleQuery.isError ? NO_PEOPLE : undefined);
    const managesRoles = hasAdminArea(user, 'users');
    const [editing, setEditing] = useState<{ id: string; widgets: WidgetDto[] } | null>(null);
    const [libraryOpen, setLibraryOpen] = useState(false);
    const [changing, setChanging] = useState<WidgetDto | null>(null);
    const [dialog, setDialog] = useState<DialogState>(null);
    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
    const [toast, setToast] = useState<{ message: string; severity: 'success' | 'error' } | null>(null);
    const [openedAt] = useState(() => businessWallClock(new Date()));

    const current = dashboard.data;
    const filters = usableFilters(storedFilters, people, current?.defaultPeriod ?? null);
    const draft = editing && current && editing.id === current.id ? editing.widgets : null;
    const greetingName = user?.firstName?.trim() || user?.fullName?.trim() || user?.username || '';
    const setDraft = (widgets: WidgetDto[]) => current && setEditing({ id: current.id, widgets });

    // Their role's dashboard is customized as an arrangement of their own; the starter, as a copy of their own.
    const customize = () => {
        if (!current) return;
        if (current.canEdit || current.canPersonalize) setEditing({ id: current.id, widgets: current.widgets });
        else setDialog({ kind: 'copy', customize: true });
    };
    const stopEditing = () => {
        setEditing(null);
        setLibraryOpen(false);
        setChanging(null);
    };

    const saving = mutations.update.isPending || mutations.saveLayout.isPending;
    const saveWidgets = async () => {
        if (!current?.updatedAt || !draft) return;
        const widgets = draft.map(toWidget);
        try {
            if (current.canEdit) await mutations.update.mutateAsync({ id: current.id, widgets, updatedAt: current.updatedAt });
            else await mutations.saveLayout.mutateAsync({ id: current.id, widgets });
            stopEditing();
            setToast({ message: current.canEdit ? 'Dashboard saved.' : 'Your arrangement of the dashboard is saved.', severity: 'success' });
        } catch (err) {
            setToast({ message: errorMessage(err, 'Could not save the dashboard. Try again.'), severity: 'error' });
        }
    };

    const create = async (values: DashboardDetailsValues, widgets: WidgetDto[], thenCustomize: boolean) => {
        const saved = await mutations.create.mutateAsync({ ...values, widgets: widgets.filter((w) => w.report || w.builtin).map(toWidget) });
        setDialog(null);
        router.push(hrefOf(saved.id));
        // A new empty dashboard, and a copy made to customize, open ready to be changed.
        if (thenCustomize || saved.widgets.length === 0) setEditing({ id: saved.id, widgets: saved.widgets });
        setToast({ message: 'Dashboard saved.', severity: 'success' });
    };

    const saveDetails = async (values: DashboardDetailsValues) => {
        if (!current?.updatedAt) return;
        await mutations.update.mutateAsync({
            id: current.id,
            name: values.name,
            description: values.description,
            ...(current.scope === 'role' ? { roleIds: values.roleIds } : {}),
            defaultPeriod: values.defaultPeriod,
            updatedAt: current.updatedAt,
        });
        setDialog(null);
        setToast({ message: 'Dashboard saved.', severity: 'success' });
    };

    const resetLayout = async () => {
        if (!current) return;
        try {
            await mutations.resetLayout.mutateAsync(current.id);
            stopEditing();
            setToast({ message: 'The dashboard is back to your role’s default.', severity: 'success' });
        } catch (err) {
            setToast({ message: errorMessage(err, 'Could not reset the dashboard. Try again.'), severity: 'error' });
        }
        setDialog(null);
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
        if (!current) return;
        try {
            await mutations.setHome.mutateAsync(current.id);
            setToast({ message: `The Dashboard page now opens on "${current.name}".`, severity: 'success' });
        } catch (err) {
            setToast({ message: errorMessage(err, 'Could not change your home dashboard. Try again.'), severity: 'error' });
        }
    };

    const menuItem = (label: string, onClick: () => void, checked?: boolean) => (
        <MenuItem
            role={checked === undefined ? undefined : 'menuitemcheckbox'}
            aria-checked={checked}
            onClick={() => {
                setMenuAnchor(null);
                onClick();
            }}
            sx={{ fontSize: '0.84rem' }}
        >
            {checked !== undefined && <ListItemIcon sx={{ minWidth: 28 }}>{checked && <CheckRoundedIcon sx={{ fontSize: 16, color: 'var(--crm-text-blue-600)' }} />}</ListItemIcon>}
            {label}
        </MenuItem>
    );

    // The click is what lets the browser fill the display; a bookmarked TV address opens in the window as it is.
    const openTv = () => {
        if (!current) return;
        enterFullscreen();
        router.push(hrefOf(current.id, true));
    };
    const leaveTv = () => {
        if (!current) return;
        leaveFullscreen();
        router.replace(hrefOf(current.id));
    };

    if (tv && current && !draft) {
        return (
            <MotionContext.Provider value={!reducedMotion}>
                <DashboardFiltersContext.Provider value={filters}>
                    <DashboardTv dashboard={current} filters={filters} people={people} onExit={leaveTv} />
                </DashboardFiltersContext.Provider>
            </MotionContext.Provider>
        );
    }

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
        // The grid stays still while it is being changed: a card that rises would fight the drag.
        <MotionContext.Provider value={!reducedMotion && !draft}>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: { xs: 2, md: 2.5 }, minWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: { xs: 'stretch', md: 'center' }, gap: 1.5, flexDirection: { xs: 'column', md: 'row' }, minWidth: 0 }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        {openedAt && <Typography sx={{ ...hintSx, fontWeight: 600 }}>{fmtLongDay(openedAt.slice(0, 10))}</Typography>}
                        <Typography component="h1" sx={{ fontWeight: 800, fontSize: { xs: '1.25rem', md: '1.5rem' }, lineHeight: 1.25, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                            {greetingName ? `${greetingOf(openedAt)}, ${greetingName}` : 'Dashboard'}
                        </Typography>
                    </Box>
                    {draft ? (
                        <SaveActions
                            onSave={() => void saveWidgets()}
                            onCancel={stopEditing}
                            saving={saving}
                            reset={current?.personalized ? { label: RESET_LABEL, onClick: () => setDialog({ kind: 'reset' }) } : undefined}
                            extra={
                                <Tooltip title={draft.length >= MAX_WIDGETS ? `A dashboard can hold at most ${MAX_WIDGETS} widgets.` : ''}>
                                    <span>
                                        <Button
                                            variant="outlined"
                                            startIcon={<AddRoundedIcon />}
                                            disabled={saving || draft.length >= MAX_WIDGETS}
                                            onClick={() => setLibraryOpen(true)}
                                            sx={{ ...secondaryButtonSx, ...saveActionButtonSx }}
                                        >
                                            Add widget
                                        </Button>
                                    </span>
                                </Tooltip>
                            }
                        />
                    ) : (
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', justifyContent: { md: 'flex-end' } }}>
                            {list.data && current && <DashboardPicker value={current.id} dashboards={list.data.dashboards} onPick={(next) => router.push(hrefOf(next))} />}
                            {current && <ScheduleButton preset={{ targetKind: 'dashboard', reportSource: null, targetId: current.id, name: current.name }} />}
                            {current && (
                                <Button variant="outlined" startIcon={<DashboardCustomizeOutlinedIcon />} onClick={customize} sx={{ ...secondaryButtonSx, minHeight: 36 }}>
                                    Customize
                                </Button>
                            )}
                            <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setDialog({ kind: 'new' })} sx={{ ...primaryButtonSx, minHeight: 36 }}>
                                New dashboard
                            </Button>
                            <Tooltip title="More">
                                <IconButton aria-label="More dashboard actions" onClick={(e) => setMenuAnchor(e.currentTarget)} sx={iconButtonSx}>
                                    <MoreVertRoundedIcon sx={{ fontSize: 20 }} />
                                </IconButton>
                            </Tooltip>
                            <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)}>
                                {current && !current.isHome && menuItem('Open on this dashboard', () => void setHome())}
                                {current && menuItem('Save a copy', () => setDialog({ kind: 'copy', customize: false }))}
                                {current?.canEdit && menuItem('Details', () => setDialog({ kind: 'details' }))}
                                {current?.canEdit && menuItem('Delete', () => setDialog({ kind: 'delete' }))}
                                {current?.personalized && menuItem(RESET_LABEL, () => setDialog({ kind: 'reset' }))}
                                {menuItem('Reduce motion', () => setReducedMotion(!reducedMotion), reducedMotion)}
                            </Menu>
                        </Box>
                    )}
                </Box>

                <MyDayStrip />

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

                {current && (
                    <Box component="section" aria-label={current.name} sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
                        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap', minWidth: 0 }}>
                            <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', minWidth: 0 }}>
                                    <Typography component="h2" sx={{ fontWeight: 700, fontSize: '1.02rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                                        {current.name}
                                    </Typography>
                                    {scopeBadge}
                                    {current.personalized && <Badge tone="neutral">Arranged by you</Badge>}
                                    {current.isHome && <Badge tone="active">Home</Badge>}
                                </Box>
                                {draft ? (
                                    <Typography sx={{ ...hintSx, mt: 0.25 }}>
                                        Drag a widget by its grip to move it, drag its right edge or use its width menu to resize it.{' '}
                                        {current.canEdit
                                            ? current.scope === 'role' && 'Lock the widgets everyone in the roles must keep. '
                                            : 'This is your own arrangement: nobody else’s dashboard changes, and locked widgets stay. '}
                                        Nothing is saved until you save.
                                    </Typography>
                                ) : (
                                    current.description && (
                                        <Box sx={{ ...hintSx, mt: 0.25 }}>
                                            <ClampedText>{current.description}</ClampedText>
                                        </Box>
                                    )
                                )}
                            </Box>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap', minWidth: 0, flex: { xs: '1 1 100%', md: '0 1 auto' }, justifyContent: { md: 'flex-end' } }}>
                                <DashboardFilterBar
                                    pick={{ people: filters?.people ?? storedFilters.people, period: storedFilters.period }}
                                    people={people}
                                    defaultPeriod={current.defaultPeriod}
                                    onChange={setStoredFilters}
                                />
                                {!draft && (
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexShrink: 0, ml: 'auto' }}>
                                        <Box aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: 'var(--mui-palette-success-main)', ...beatSx(!reducedMotion) }} />
                                        <Typography sx={{ ...hintSx, fontWeight: 600, display: { xs: 'none', sm: 'block' } }}>Live</Typography>
                                        <Tooltip title={`Refreshes every ${DASHBOARD_REFRESH_MS / 60_000} minutes. Refresh now`}>
                                            <IconButton aria-label="Refresh the dashboard" onClick={refresh} sx={iconButtonSx}>
                                                <RefreshRoundedIcon sx={{ fontSize: 19, ...spinSx(!reducedMotion, refreshing) }} />
                                            </IconButton>
                                        </Tooltip>
                                        <Tooltip title="TV mode: this dashboard alone on the whole screen, for an office display">
                                            <IconButton aria-label="Open TV mode" onClick={openTv} sx={iconButtonSx}>
                                                <TvRoundedIcon sx={{ fontSize: 19 }} />
                                            </IconButton>
                                        </Tooltip>
                                    </Box>
                                )}
                            </Box>
                        </Box>
                        <DashboardFiltersContext.Provider value={filters}>
                            {draft ? (
                                <DashboardGridEditor
                                    widgets={draft}
                                    locks={!current.canEdit ? 'obey' : current.scope === 'role' ? 'set' : 'none'}
                                    onChange={setDraft}
                                    onEdit={setChanging}
                                    onAdd={() => setLibraryOpen(true)}
                                />
                            ) : current.widgets.length === 0 ? (
                                <NoWidgets canEdit={current.canEdit || current.canPersonalize} onCustomize={customize} />
                            ) : (
                                <DashboardGrid widgets={current.widgets} />
                            )}
                        </DashboardFiltersContext.Provider>
                    </Box>
                )}

                {draft && <WidgetLibraryDrawer open={libraryOpen} widgets={draft} onAdd={(widget) => setDraft([...draft, widget])} onClose={() => setLibraryOpen(false)} />}
                {draft && changing && (
                    <WidgetDialog
                        widget={changing}
                        onSave={(widget) => {
                            setDraft(draft.map((w) => (w.id === widget.id ? widget : w)));
                            setChanging(null);
                        }}
                        onClose={() => setChanging(null)}
                    />
                )}
                {dialog?.kind === 'new' && (
                    <DashboardDetailsDialog
                        title="New dashboard"
                        confirmLabel="Create"
                        initial={{ name: '', description: null, scope: 'personal', roleIds: [], defaultPeriod: null }}
                        canPickScope={managesRoles}
                        onSave={(values) => create(values, [], true)}
                        onClose={() => setDialog(null)}
                    />
                )}
                {dialog?.kind === 'copy' && current && (
                    <DashboardDetailsDialog
                        title={dialog.customize ? 'Make this dashboard yours' : 'Save a copy'}
                        confirmLabel={dialog.customize ? 'Copy and customize' : 'Save copy'}
                        initial={{ name: (dialog.customize ? `My ${current.name}` : `${current.name} (copy)`).slice(0, 120), description: current.description, scope: 'personal', roleIds: [], defaultPeriod: current.defaultPeriod }}
                        canPickScope={managesRoles && !dialog.customize}
                        onSave={(values) => create(values, current.widgets, dialog.customize)}
                        onClose={() => setDialog(null)}
                    />
                )}
                {dialog?.kind === 'details' && current && current.scope !== 'starter' && (
                    <DashboardDetailsDialog
                        title="Dashboard details"
                        confirmLabel="Save"
                        initial={{ name: current.name, description: current.description, scope: current.scope, roleIds: current.roleIds, defaultPeriod: current.defaultPeriod }}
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
                {dialog?.kind === 'reset' && current && (
                    <ConfirmDeleteDialog open title="Reset to your role’s default?" confirmLabel="Reset" confirmDisabled={mutations.resetLayout.isPending} onConfirm={() => void resetLayout()} onClose={() => setDialog(null)}>
                        <Typography sx={{ fontSize: '0.85rem' }}>
                            Your own arrangement of &quot;{current.name}&quot; (the widgets you added, removed, moved and resized) will be dropped, and you will see the dashboard as your admin
                            set it up. Reports are not touched.
                        </Typography>
                    </ConfirmDeleteDialog>
                )}
                <AppToast open={Boolean(toast)} message={toast?.message ?? ''} severity={toast?.severity} onClose={() => setToast(null)} />
            </Box>
        </MotionContext.Provider>
    );
}
