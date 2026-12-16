'use client';

import React, { useRef, useState } from 'react';
import { Alert, Box, Button, ButtonBase, Skeleton, Typography, useMediaQuery, useTheme } from '@mui/material';
import RestartAltRoundedIcon from '@mui/icons-material/RestartAltRounded';
import TravelExploreOutlinedIcon from '@mui/icons-material/TravelExploreOutlined';
import { useQueryClient } from '@tanstack/react-query';
import { AppToast } from '@/components/common/AppToast';
import { ModuleIconTile, SEARCH_CATEGORY_META } from '@/components/search/searchCategories';
import { Badge, DragHandle, errorMessage, LabeledSwitch, panelHeaderSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useDragReorder } from '@/components/settings/form-customization/useDragReorder';
import { useLeaveGuard } from '@/components/settings/useLeaveGuard';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { GLOBAL_SEARCH_QUERY_KEY, GLOBAL_SEARCH_SUMMARY_KEY, useGlobalSearchCatalog } from '@/hooks/queries/useGlobalSearch';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { ApiClientError } from '@/services/apiClient';
import type { GlobalSearchCategory } from '@/services/globalSearch.service';
import { findCrmUser } from '@/services/masterData.store';
import type { AdminSettingDto } from '@/types/adminSettings.types';
import { GLOBAL_SEARCH_SETTING_KEY, type GlobalSearchModuleSettings, type GlobalSearchSettings } from '@/types/globalSearch.types';
import { fmtInstant } from '@/utils/formats';
import { GlobalSearchModulePanel } from './GlobalSearchModulePanel';
import { builtInSettings, fitToCatalog, hasIssues, sameSettings, settingsIssues } from './globalSearchDraft';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

const LEAVE_MESSAGE = 'You have unsaved global search changes. Leave this page and lose them?';
const isConflict = (err: unknown) => err instanceof ApiClientError && (err.status === 409 || err.details?.code === 'SETTING_VERSION_CONFLICT');
const buttonSize = { minHeight: 40 } as const;

/**
 * Admin › Customization › Global Search (Jira CRM-574, CRM-584): what the search box at the top of every page can find.
 * Which modules (switch, drag to order their results), and per module the fields users can search it by (every
 * searchable field of its form under its form label, built-in and custom, each on or off; drag to order the match a
 * result names), how many suggestions it shows and what its results' title and subtitle show. One company setting
 * (`customization.globalSearch`), saved with Save changes; the built-in value is the search as it always was.
 */
export function GlobalSearchView() {
    useMasterData();
    const queryClient = useQueryClient();
    const { query, save } = useAdminSetting<GlobalSearchSettings>(GLOBAL_SEARCH_SETTING_KEY);
    const catalogQuery = useGlobalSearchCatalog();
    const [draft, setDraft] = useState<GlobalSearchSettings | null>(null);
    const [selected, setSelected] = useState<GlobalSearchCategory | null>(null);
    const [conflict, setConflict] = useState(false);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });
    // One column (phones, small tablets): the module's settings are under the list, so picking one scrolls to them.
    const stacked = useMediaQuery(useTheme().breakpoints.down('md'));
    const panelRef = useRef<HTMLDivElement>(null);

    const catalog = catalogQuery.data;
    // Take the server copy (with every field of the forms as they are now) on first load and after every save ("adjust
    // state while rendering"); `round` restarts inputs that hold typed text.
    const [syncedFrom, setSyncedFrom] = useState<AdminSettingDto<GlobalSearchSettings> | undefined>(undefined);
    const [round, setRound] = useState(0);
    if (query.data && catalog && query.data !== syncedFrom) {
        setSyncedFrom(query.data);
        setDraft(fitToCatalog(query.data.value, catalog));
        setRound(round + 1);
        setConflict(false);
    }

    const saved = query.data && catalog ? fitToCatalog(query.data.value, catalog) : null;
    const dirty = Boolean(draft && saved && !sameSettings(draft, saved));
    const pending = save.isPending;
    useLeaveGuard(dirty, LEAVE_MESSAGE);

    const modules = draft?.order.map((module) => ({ id: module })) ?? [];
    const { orderedItems, getRowDragProps } = useDragReorder({
        items: modules,
        canDrag: !pending,
        onReorder: (orderedIds) => draft && setDraft({ ...draft, order: orderedIds as GlobalSearchCategory[] }),
    });

    const failed = query.isError || catalogQuery.isError;
    if (failed) {
        return (
            <Alert
                severity="error"
                sx={{ borderRadius: '10px', alignItems: 'center' }}
                action={
                    <Button
                        size="small"
                        variant="outlined"
                        sx={{ ...secondaryButtonSx, ...buttonSize }}
                        onClick={() => {
                            void query.refetch();
                            void catalogQuery.refetch();
                        }}
                        disabled={query.isFetching || catalogQuery.isFetching}
                    >
                        Try again
                    </Button>
                }
            >
                {errorMessage(query.error ?? catalogQuery.error, 'Could not load the global search settings.')}
            </Alert>
        );
    }
    if (!draft || !catalog || !query.data) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} aria-busy="true">
                <Skeleton variant="rounded" height={84} sx={{ borderRadius: '12px' }} />
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(240px, 320px) minmax(0, 1fr)' }, gap: 2 }}>
                    <Skeleton variant="rounded" height={420} sx={{ borderRadius: '12px' }} />
                    <Skeleton variant="rounded" height={420} sx={{ borderRadius: '12px' }} />
                </Box>
            </Box>
        );
    }

    const builtIn = builtInSettings(catalog);
    const isBuiltIn = sameSettings(draft, builtIn);
    const issues = settingsIssues(draft, catalog);
    const current = selected && draft.order.includes(selected) ? selected : draft.order[0];
    const currentCatalog = catalog.modules.find((m) => m.module === current);
    const setModule = (module: GlobalSearchCategory, next: GlobalSearchModuleSettings) => setDraft({ ...draft, [module]: next });
    const changedBy = query.data.updatedBy ? findCrmUser(query.data.updatedBy)?.name || query.data.updatedBy : null;

    const onSave = async () => {
        try {
            await save.mutateAsync(draft);
            // Suggestions and the results page follow the new settings at once.
            void queryClient.invalidateQueries({ queryKey: GLOBAL_SEARCH_QUERY_KEY });
            void queryClient.invalidateQueries({ queryKey: GLOBAL_SEARCH_SUMMARY_KEY });
            setToast({ open: true, message: 'Global search saved. Everyone’s next search uses it.', severity: 'success' });
        } catch (err) {
            if (isConflict(err)) setConflict(true);
            setToast({ open: true, message: errorMessage(err, 'Could not save the global search settings.'), severity: 'error' });
        }
    };

    const replaceDraft = (next: GlobalSearchSettings) => {
        setDraft(structuredClone(next));
        setRound(round + 1);
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2 }}>
                <Box
                    sx={{
                        width: 40,
                        height: 40,
                        borderRadius: '10px',
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        border: '1px solid var(--mui-palette-primary-softBorder)',
                        color: 'var(--crm-text-blue-600)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                    }}
                >
                    <TravelExploreOutlinedIcon />
                </Box>
                <Box sx={{ flex: 1, minWidth: { xs: 0, sm: 220 }, flexBasis: { xs: 'calc(100% - 56px)', sm: 'auto' } }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        Global Search
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25 }}>
                        What the search box at the top of every page can find: the modules, the fields users can search each one by, and what each result
                        shows. Everyone still sees only modules their role can view.
                    </Typography>
                </Box>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, width: { xs: '100%', sm: 'auto' } }}>
                    <Button
                        variant="outlined"
                        startIcon={<RestartAltRoundedIcon sx={{ fontSize: 16 }} />}
                        sx={{ ...secondaryButtonSx, ...buttonSize, flex: { xs: '1 1 100%', sm: 'none' } }}
                        disabled={isBuiltIn || pending}
                        onClick={() => replaceDraft(builtIn)}
                    >
                        Reset to built-in
                    </Button>
                    <Button variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }} disabled={!dirty || pending} onClick={() => setSyncedFrom(undefined)}>
                        Cancel
                    </Button>
                    <Button
                        variant="contained"
                        sx={{ ...primaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }}
                        disabled={!dirty || pending || issues.any}
                        onClick={() => void onSave()}
                    >
                        {pending ? 'Saving…' : 'Save changes'}
                    </Button>
                </Box>
            </Box>

            {conflict && (
                <Alert
                    severity="warning"
                    sx={{ borderRadius: '10px', fontSize: '0.8rem', alignItems: 'center' }}
                    action={
                        <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSize }} onClick={() => void query.refetch()} disabled={query.isFetching}>
                            Reload
                        </Button>
                    }
                >
                    Someone else changed the global search settings while you were editing. Reload to see their version (your changes here are dropped).
                </Alert>
            )}
            {issues.noModule && (
                <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    Switch on at least one module: the search box must search something.
                </Alert>
            )}

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(240px, 320px) minmax(0, 1fr)' }, gap: 2, alignItems: 'start' }}>
                <Box component="section" aria-labelledby="global-search-modules" sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                    <Box sx={panelHeaderSx}>
                        <Typography id="global-search-modules" component="h2" sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.88rem', color: 'var(--crm-slate-900)' }}>
                            Modules
                        </Typography>
                        <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                            {draft.order.filter((m) => draft[m].enabled).length} of {draft.order.length} searched. Results show in this order. Pick a module to
                            choose the fields users can search it by.
                        </Typography>
                    </Box>
                    <Box component="ul" aria-label="Modules searched" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                        {orderedItems.map(({ id: module }, index) => {
                            const entry = draft[module];
                            const isCurrent = module === current;
                            const fieldCount = entry.fields.filter((f) => f.enabled).length;
                            const label = SEARCH_CATEGORY_META[module].label;
                            return (
                                <Box
                                    component="li"
                                    key={module}
                                    {...(!pending ? getRowDragProps({ id: module }) : {})}
                                    sx={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 0.75,
                                        pl: { xs: 1, sm: 1.25 },
                                        pr: 1,
                                        minHeight: 56,
                                        minWidth: 0,
                                        borderTop: index ? '1px solid var(--mui-palette-border-light)' : 'none',
                                        backgroundColor: isCurrent ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-paper)',
                                        boxShadow: isCurrent ? 'inset 3px 0 0 var(--mui-palette-primary-main)' : 'none',
                                    }}
                                >
                                    <DragHandle disabled={pending} title={pending ? undefined : 'Drag to reorder (or Alt + ↑ / ↓)'} />
                                    <ButtonBase
                                        onClick={() => {
                                            setSelected(module);
                                            if (stacked) requestAnimationFrame(() => panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
                                        }}
                                        aria-current={isCurrent ? 'true' : undefined}
                                        sx={{
                                            flex: 1,
                                            minWidth: 0,
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'flex-start',
                                            gap: 1,
                                            py: 1,
                                            px: 0.5,
                                            borderRadius: '8px',
                                            textAlign: 'left',
                                            '&:hover': { backgroundColor: isCurrent ? undefined : 'var(--mui-palette-background-hover)' },
                                            '&.Mui-focusVisible': { boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
                                        }}
                                    >
                                        <ModuleIconTile category={module} size={28} />
                                        <Box sx={{ minWidth: 0 }}>
                                            <Typography
                                                sx={{
                                                    fontSize: '0.85rem',
                                                    fontWeight: 700,
                                                    color: isCurrent ? 'var(--crm-text-blue-900)' : entry.enabled ? 'var(--crm-slate-900)' : 'var(--mui-palette-text-secondary)',
                                                    overflowWrap: 'anywhere',
                                                }}
                                            >
                                                {label}
                                            </Typography>
                                            <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>
                                                {entry.enabled ? `${fieldCount} ${fieldCount === 1 ? 'field' : 'fields'} on · ${entry.suggestions} suggestions` : 'Not searched'}
                                            </Typography>
                                        </Box>
                                        {hasIssues(issues.byModule[module]) && (
                                            <Box sx={{ ml: 'auto', flexShrink: 0 }}>
                                                <Badge tone="unsaved" title="This module has something to fix before saving.">
                                                    Fix
                                                </Badge>
                                            </Box>
                                        )}
                                    </ButtonBase>
                                    <LabeledSwitch
                                        label={`Search ${label}`}
                                        checked={entry.enabled}
                                        disabled={pending}
                                        onChange={(enabled) => setModule(module, { ...entry, enabled })}
                                    />
                                </Box>
                            );
                        })}
                    </Box>
                </Box>

                {currentCatalog && (
                    <Box ref={panelRef} sx={{ minWidth: 0, scrollMarginTop: 16 }}>
                        <GlobalSearchModulePanel
                            key={current}
                            catalog={currentCatalog}
                            entry={draft[current]}
                            issues={issues.byModule[current]}
                            limits={catalog.limits}
                            disabled={pending}
                            resetKey={round}
                            onChange={(next) => setModule(current, next)}
                        />
                    </Box>
                )}
            </Box>

            {changedBy && query.data.updatedAt && (
                <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-muted)' }}>
                    Last changed by {changedBy} on {fmtInstant(query.data.updatedAt)}.
                </Typography>
            )}

            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
