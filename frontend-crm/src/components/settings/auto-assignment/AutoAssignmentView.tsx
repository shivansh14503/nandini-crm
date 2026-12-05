'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Autocomplete, Box, Button, IconButton, Skeleton, Switch, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded';
import ArrowDownwardRoundedIcon from '@mui/icons-material/ArrowDownwardRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import AltRouteRoundedIcon from '@mui/icons-material/AltRouteRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import RuleRoundedIcon from '@mui/icons-material/RuleRounded';
import { AppToast } from '@/components/common/AppToast';
import { personName } from '@/components/common/AssignmentExplanation';
import { deleteIconButtonSx, iconButtonSx } from '@/components/settings/duplicate-rules/duplicateRulesUi';
import { Badge, ConfirmDeleteDialog, EmptyState, PillTabs, errorMessage, inputSx, primaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useAssignmentFields, useAssignmentGroups, useAssignmentRuleMutations, useAssignmentRules, useAutoAssignmentSetting } from '@/hooks/queries/useAutoAssignment';
import { describeRule, isConditionGroup, type ConditionField } from '@/lib/conditions/conditions';
import { getCrmUsers } from '@/services/masterData.store';
import {
    ASSIGN_METHOD_LABELS,
    defaultAutoAssignment,
    type AssignmentGroupOption,
    type AssignmentRule,
    type AssignmentRuleInput,
    type AutoAssignModule,
    type AutoAssignmentSettings,
} from '@/types/autoAssignment.types';
import { RuleEditorDialog } from './RuleEditorDialog';
import { RuleRunLog } from './RuleRunLog';

type Tab = 'rules' | 'log';

const MODULE: AutoAssignModule = 'leads';

const smallText = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;

/** "Status is New and Source is IndiaMART", or "Every lead". */
function conditionsSummary(rule: AssignmentRule, fields: readonly ConditionField[]): string {
    const list = rule.conditions.conditions;
    if (!list.length) return 'Every lead';
    const joiner = rule.conditions.match === 'any' ? ' or ' : ' and ';
    return list.map((c) => (isConditionGroup(c) ? '(a group of conditions)' : describeRule(c, fields))).join(joiner);
}

function targetSummary(rule: AssignmentRule, groups: readonly AssignmentGroupOption[]): string {
    if (rule.method === 'user') return `${ASSIGN_METHOD_LABELS.user}: ${personName(rule.assignee)}`;
    const names = [...rule.pool.users.map(personName), ...rule.pool.groupIds.map((id) => `${groups.find((g) => g.id === id)?.name ?? `Group ${id}`} (group)`)];
    return `${ASSIGN_METHOD_LABELS[rule.method]} between ${names.join(', ') || 'nobody'}`;
}

/**
 * Admin › Automation › Auto-assignment (AUT-02 + F-05, Jira CRM-265): the on/off switch and fallback owner of lead
 * auto-assignment, the ordered rules (the first whose conditions match and who has someone available picks the
 * owner), and the run log of every assignment the rules made.
 */
export function AutoAssignmentView() {
    const [tab, setTab] = useState<Tab>('rules');
    const { query: settingQuery, save: saveSetting } = useAutoAssignmentSetting();
    const rules = useAssignmentRules(MODULE);
    const fields = useAssignmentFields(MODULE);
    const groups = useAssignmentGroups();
    const mutations = useAssignmentRuleMutations(MODULE);
    const [editing, setEditing] = useState<AssignmentRule | 'new' | null>(null);
    const [deleting, setDeleting] = useState<AssignmentRule | null>(null);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });
    const notify = (message: string, severity: 'success' | 'error' = 'success') => setToast({ open: true, message, severity });

    const settings: AutoAssignmentSettings = settingQuery.data?.value ?? defaultAutoAssignment();
    const moduleSetting = settings[MODULE] ?? defaultAutoAssignment()[MODULE];
    const activeUsers = useMemo(() => getCrmUsers().filter((u) => u.listed !== false && (!u.status || u.status === 'Active')), []);
    const list = rules.data ?? [];
    const activeCount = list.filter((r) => r.isActive).length;

    const saveModule = (patch: Partial<typeof moduleSetting>) =>
        saveSetting.mutate(
            { ...settings, [MODULE]: { ...moduleSetting, ...patch } },
            {
                onSuccess: () => notify('Auto-assignment settings saved.'),
                onError: (err) => notify(errorMessage(err, 'Could not save the settings.'), 'error'),
            },
        );

    const move = (index: number, by: -1 | 1) => {
        const ids = list.map((r) => r.id);
        const target = index + by;
        if (target < 0 || target >= ids.length) return;
        [ids[index], ids[target]] = [ids[target], ids[index]];
        mutations.reorder.mutate(ids, { onError: (err) => notify(errorMessage(err, 'Could not change the order.'), 'error') });
    };

    const toggle = (rule: AssignmentRule, isActive: boolean) =>
        mutations.update.mutate(
            { rule, input: { isActive } },
            { onSuccess: () => notify(isActive ? `"${rule.name}" is on.` : `"${rule.name}" is off.`), onError: (err) => notify(errorMessage(err, 'Could not change the rule.'), 'error') },
        );

    const saveRule = async (input: AssignmentRuleInput) => {
        if (editing && editing !== 'new') await mutations.update.mutateAsync({ rule: editing, input });
        else await mutations.create.mutateAsync(input);
        notify(editing === 'new' ? 'Rule added.' : 'Rule saved.');
        setEditing(null);
    };

    const confirmDelete = () => {
        if (!deleting) return;
        const name = deleting.name;
        mutations.remove.mutate(deleting.id, {
            onSuccess: () => notify(`"${name}" deleted.`),
            onError: (err) => notify(errorMessage(err, 'Could not delete the rule.'), 'error'),
        });
        setDeleting(null);
    };

    const busy = mutations.reorder.isPending || mutations.update.isPending || mutations.remove.isPending;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box>
                <Typography component="h1" sx={{ fontSize: { xs: '1.15rem', md: '1.3rem' }, fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                    Auto-assignment
                </Typography>
                <Typography sx={{ mt: 0.5, fontSize: '0.85rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 820 }}>
                    When a lead is created or imported with Assigned To left blank, these rules pick its owner. The rules are tried from the top; the first whose
                    conditions match and who has someone available wins. Inactive and out-of-office people are skipped.
                </Typography>
            </Box>

            {/* On/off and fallback owner */}
            <Box sx={{ ...surfaceSx, p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                {settingQuery.isLoading ? (
                    <Skeleton variant="rounded" height={88} />
                ) : settingQuery.isError ? (
                    <Alert severity="error">{errorMessage(settingQuery.error, 'Could not load the auto-assignment settings.')}</Alert>
                ) : (
                    <>
                        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap' }}>
                            <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                                <Typography sx={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Auto-assign new leads</Typography>
                                <Typography sx={smallText}>
                                    {moduleSetting.enabled
                                        ? 'On: the lead form leaves Assigned To blank, and a blank Assigned To (form or import) goes through the rules.'
                                        : 'Off: Assigned To is required on every new lead, as before.'}
                                </Typography>
                            </Box>
                            <Switch
                                checked={moduleSetting.enabled}
                                disabled={saveSetting.isPending}
                                onChange={(e) => saveModule({ enabled: e.target.checked })}
                                slotProps={{ input: { 'aria-label': 'Auto-assign new leads' } }}
                            />
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                            <Autocomplete
                                size="small"
                                sx={{ flex: '1 1 260px', maxWidth: 420, minWidth: 0 }}
                                options={activeUsers}
                                value={activeUsers.find((u) => u.username === moduleSetting.fallbackOwner) ?? null}
                                getOptionLabel={(u) => u.name || u.username}
                                isOptionEqualToValue={(a, b) => a.username === b.username}
                                disabled={saveSetting.isPending}
                                onChange={(_, u) => saveModule({ fallbackOwner: u?.username ?? null })}
                                renderInput={(params) => <TextField {...params} label="Fallback owner" placeholder="The person who created the lead" sx={inputSx} />}
                            />
                            <Typography sx={{ ...smallText, flex: '1 1 260px' }}>
                                Gets the lead when no rule picks anyone. With no fallback owner (or when they are away), the lead stays with the person who created it.
                            </Typography>
                        </Box>
                        {moduleSetting.fallbackOwner && !activeUsers.some((u) => u.username === moduleSetting.fallbackOwner) && (
                            <Alert severity="warning">The fallback owner, {personName(moduleSetting.fallbackOwner)}, is no longer active. Pick someone else.</Alert>
                        )}
                    </>
                )}
            </Box>

            <PillTabs<Tab>
                items={[
                    { key: 'rules', label: 'Rules', icon: <RuleRoundedIcon sx={{ fontSize: 18 }} />, count: list.length },
                    { key: 'log', label: 'Run log', icon: <HistoryRoundedIcon sx={{ fontSize: 18 }} /> },
                ]}
                value={tab}
                onChange={setTab}
            />

            {tab === 'rules' ? (
                <Box sx={{ ...surfaceSx, p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Typography sx={{ flex: '1 1 200px', fontSize: '0.92rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                            Lead rules{list.length ? ` (${activeCount} of ${list.length} on)` : ''}
                        </Typography>
                        <Button variant="contained" startIcon={<AddRoundedIcon />} sx={{ ...primaryButtonSx, minHeight: 40 }} onClick={() => setEditing('new')} disabled={!fields.data}>
                            Add rule
                        </Button>
                    </Box>
                    {!moduleSetting.enabled && list.length > 0 && (
                        <Alert severity="info">Auto-assignment is off, so these rules don&apos;t run yet. Turn it on above. You can still test a rule while editing it.</Alert>
                    )}
                    {rules.isLoading ? (
                        <Skeleton variant="rounded" height={120} />
                    ) : rules.isError ? (
                        <Alert severity="error">{errorMessage(rules.error, 'Could not load the rules.')}</Alert>
                    ) : list.length === 0 ? (
                        <EmptyState
                            icon={<AltRouteRoundedIcon sx={{ fontSize: 36 }} />}
                            title="No rules yet"
                            description="Add a rule to say who gets which leads, for example IndiaMART leads take turns between the inside sales team."
                        />
                    ) : (
                        <Box component="ol" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                            {list.map((rule, i) => (
                                <Box
                                    component="li"
                                    key={rule.id}
                                    sx={{
                                        listStyle: 'none',
                                        p: 1.5,
                                        borderRadius: '10px',
                                        border: '1px solid var(--mui-palette-border-main)',
                                        backgroundColor: rule.isActive ? 'var(--mui-palette-background-paper)' : 'var(--mui-palette-background-subtle)',
                                        display: 'flex',
                                        gap: 1.5,
                                        flexWrap: 'wrap',
                                        alignItems: 'flex-start',
                                        minWidth: 0,
                                    }}
                                >
                                    <Box sx={{ flex: '1 1 280px', minWidth: 0 }}>
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                            <Typography sx={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                                                {i + 1}. {rule.name}
                                            </Typography>
                                            {!rule.isActive && <Badge tone="neutral">Off</Badge>}
                                            {rule.onlyDuringBusinessHours && <Badge tone="shared">Business hours only</Badge>}
                                        </Box>
                                        <Typography sx={{ ...smallText, mt: 0.5 }}>
                                            <strong>When:</strong> {conditionsSummary(rule, fields.data ?? [])}
                                        </Typography>
                                        <Typography sx={smallText}>
                                            <strong>Assign:</strong> {targetSummary(rule, groups.data ?? [])}
                                        </Typography>
                                    </Box>
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                                        <Tooltip title={rule.isActive ? 'Turn off' : 'Turn on'}>
                                            <Switch size="small" checked={rule.isActive} disabled={busy} onChange={(e) => toggle(rule, e.target.checked)} slotProps={{ input: { 'aria-label': `${rule.name} on` } }} />
                                        </Tooltip>
                                        <Tooltip title="Move up">
                                            <span>
                                                <IconButton aria-label={`Move ${rule.name} up`} sx={iconButtonSx} disabled={busy || i === 0} onClick={() => move(i, -1)}>
                                                    <ArrowUpwardRoundedIcon fontSize="small" />
                                                </IconButton>
                                            </span>
                                        </Tooltip>
                                        <Tooltip title="Move down">
                                            <span>
                                                <IconButton aria-label={`Move ${rule.name} down`} sx={iconButtonSx} disabled={busy || i === list.length - 1} onClick={() => move(i, 1)}>
                                                    <ArrowDownwardRoundedIcon fontSize="small" />
                                                </IconButton>
                                            </span>
                                        </Tooltip>
                                        <Tooltip title="Edit">
                                            <span>
                                                <IconButton aria-label={`Edit ${rule.name}`} sx={iconButtonSx} disabled={!fields.data} onClick={() => setEditing(rule)}>
                                                    <EditOutlinedIcon fontSize="small" />
                                                </IconButton>
                                            </span>
                                        </Tooltip>
                                        <Tooltip title="Delete">
                                            <IconButton aria-label={`Delete ${rule.name}`} sx={deleteIconButtonSx} disabled={busy} onClick={() => setDeleting(rule)}>
                                                <DeleteOutlineRoundedIcon fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                    </Box>
                                </Box>
                            ))}
                        </Box>
                    )}
                </Box>
            ) : (
                <RuleRunLog module={MODULE} rules={list} />
            )}

            {editing && fields.data && (
                <RuleEditorDialog
                    module={MODULE}
                    rule={editing === 'new' ? null : editing}
                    fields={fields.data}
                    saving={mutations.create.isPending || mutations.update.isPending}
                    onSave={saveRule}
                    onClose={() => setEditing(null)}
                />
            )}
            <ConfirmDeleteDialog open={Boolean(deleting)} title="Delete this rule?" onConfirm={confirmDelete} onClose={() => setDeleting(null)}>
                <Typography sx={{ fontSize: '0.85rem', overflowWrap: 'anywhere' }}>
                    &quot;{deleting?.name}&quot; stops assigning leads. Leads it already assigned keep their owner, and the run log keeps its entries.
                </Typography>
            </ConfirmDeleteDialog>
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
