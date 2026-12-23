'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Box, Button, IconButton, MenuItem, Skeleton, Switch, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import RuleRoundedIcon from '@mui/icons-material/RuleRounded';
import { AppToast } from '@/components/common/AppToast';
import { stepSummary } from '@/components/approvals/approvalUi';
import { deleteIconButtonSx, iconButtonSx } from '@/components/settings/duplicate-rules/duplicateRulesUi';
import { Badge, ConfirmDeleteDialog, DragHandle, EmptyState, LabeledSwitch, PillTabs, errorMessage, inputSx, primaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useDragReorder } from '@/components/settings/form-customization/useDragReorder';
import { conditionsSummary, moduleTitle, recordNounOf, smallText } from '@/components/settings/workflows/workflowUi';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { APPROVALS_KEY, useApprovalOptions, useApprovalProcessMutations, useApprovalProcesses } from '@/hooks/queries/useApprovals';
import { useQueryClient } from '@tanstack/react-query';
import { getCrmUsers } from '@/services/masterData.store';
import { APPROVALS_SETTING_KEY, APPROVAL_MODULES, type ApprovalModule, type ApprovalProcess, type ApprovalProcessInput, type ApprovalSettings } from '@/types/approval.types';
import { ApprovalProcessDialog } from './ApprovalProcessDialog';
import { ApprovalRequestLog } from './ApprovalRequestLog';

type Tab = 'processes' | 'requests';

/** "Reminder after 8 business hours · escalated after 24 to Asha Rao". */
function waitSummary(process: ApprovalProcess, userName: (username: string) => string): string {
    const parts: string[] = [];
    if (process.reminderHours !== null) parts.push(`Reminder after ${process.reminderHours} business hours`);
    if (process.escalateHours !== null) parts.push(`${parts.length ? 'escalated' : 'Escalated'} after ${process.escalateHours} to ${process.escalateTo ? userName(process.escalateTo) : "each approver's manager"}`);
    return parts.join(' · ');
}

/**
 * Admin › Automation › Approvals (AUT-03, Jira CRM-419): the on / off switch and, per module, the approval processes
 * (which records need approval, the steps and who approves each, reminders and escalation), their order (drag: the
 * first process whose conditions hold is the one used), and every request made.
 */
export function ApprovalsAdminView() {
    const queryClient = useQueryClient();
    const [module, setModule] = useState<ApprovalModule>('quotations');
    const [tab, setTab] = useState<Tab>('processes');
    const setting = useAdminSetting<ApprovalSettings>(APPROVALS_SETTING_KEY);
    const processes = useApprovalProcesses(module);
    const options = useApprovalOptions(module);
    const mutations = useApprovalProcessMutations(module);
    const [editing, setEditing] = useState<ApprovalProcess | 'new' | null>(null);
    const [deleting, setDeleting] = useState<ApprovalProcess | null>(null);
    const [turningOff, setTurningOff] = useState(false);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });
    const notify = (message: string, severity: 'success' | 'error' = 'success') => setToast({ open: true, message, severity });

    const enabled = setting.query.data?.value.enabled ?? false;
    const list = processes.data ?? [];
    const activeCount = list.filter((p) => p.isActive).length;
    const fields = options.data?.fields ?? [];
    const noun = recordNounOf(module);
    const busy = mutations.reorder.isPending || mutations.setActive.isPending || mutations.remove.isPending;

    const names = useMemo(() => {
        const users = new Map(getCrmUsers().map((u) => [u.username.toLowerCase(), u.name || u.username]));
        return {
            users,
            roles: new Map((options.data?.roles ?? []).map((r) => [r.id, r.name])),
            groups: new Map((options.data?.groups ?? []).map((g) => [g.id, g.name])),
        };
    }, [options.data]);
    const userName = (username: string) => names.users.get(username.toLowerCase()) ?? username;

    const { orderedItems, getRowDragProps } = useDragReorder({
        items: list,
        canDrag: !busy,
        onReorder: (ids) => mutations.reorder.mutate(ids, { onError: (err) => notify(errorMessage(err, 'Could not change the order.'), 'error') }),
    });

    const setEnabled = (next: boolean) =>
        setting.save.mutate(
            { enabled: next },
            {
                onSuccess: () => {
                    // The navbar button, record banners and the request log follow the switch.
                    void queryClient.invalidateQueries({ queryKey: APPROVALS_KEY });
                    notify(next ? 'Approvals are on. Records are checked the next time they are saved.' : 'Approvals are off. Waiting requests were cancelled.');
                },
                onError: (err) => notify(errorMessage(err, 'Could not change the switch.'), 'error'),
            },
        );

    const toggle = (process: ApprovalProcess, isActive: boolean) =>
        mutations.setActive.mutate(
            { process, isActive },
            {
                onSuccess: () => notify(isActive ? `"${process.name}" is on.` : `"${process.name}" is off. Its waiting requests were cancelled.`),
                onError: (err) => notify(errorMessage(err, 'Could not change the process.'), 'error'),
            },
        );

    const saveProcess = async (input: ApprovalProcessInput) => {
        if (editing && editing !== 'new') await mutations.update.mutateAsync({ process: editing, input });
        else await mutations.create.mutateAsync(input);
        notify(editing === 'new' ? 'Process added.' : 'Process saved.');
        setEditing(null);
    };

    const confirmDelete = () => {
        if (!deleting) return;
        const name = deleting.name;
        mutations.remove.mutate(deleting.id, {
            onSuccess: () => notify(`"${name}" deleted.`),
            onError: (err) => notify(errorMessage(err, 'Could not delete the process.'), 'error'),
        });
        setDeleting(null);
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <Box sx={{ flex: '1 1 320px', minWidth: 0 }}>
                    <Typography component="h1" sx={{ fontSize: { xs: '1.15rem', md: '1.3rem' }, fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                        Approvals
                    </Typography>
                    <Typography sx={{ mt: 0.5, fontSize: '0.85rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 820 }}>
                        Records that must be approved before they go further, for example a quotation with a large discount. The person who saves one is asked to send it for approval (an opportunity only when it is changed to Closed Won); while a request waits, the record
                        can&apos;t be changed, and a quotation&apos;s PDF and emails are held until it is approved. Approvers decide from their notifications, the
                        Approvals page or the record.
                    </Typography>
                </Box>
                <TextField
                    select
                    size="small"
                    label="Module"
                    value={module}
                    onChange={(e) => {
                        setModule(e.target.value as ApprovalModule);
                        setEditing(null);
                    }}
                    sx={{ ...inputSx, width: { xs: '100%', md: 240 }, flexShrink: 0 }}
                >
                    {APPROVAL_MODULES.map((m) => (
                        <MenuItem key={m} value={m}>
                            {moduleTitle(m)}
                        </MenuItem>
                    ))}
                </TextField>
            </Box>

            <Box sx={{ ...surfaceSx, p: { xs: 1.5, md: 2 }, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', minWidth: 0 }}>
                <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                        {setting.query.isLoading ? 'Approvals' : enabled ? 'Approvals are on' : 'Approvals are off'}
                    </Typography>
                    <Typography sx={smallText}>
                        {enabled
                            ? 'Every module’s processes that are on apply. Turning approvals off cancels the requests that are waiting.'
                            : 'Nothing needs approval, in any module. Set up the processes first, then turn approvals on.'}
                    </Typography>
                    {setting.query.isError && (
                        <Alert severity="error" sx={{ mt: 1 }}>
                            {errorMessage(setting.query.error, 'Could not load the switch.')}
                        </Alert>
                    )}
                </Box>
                <LabeledSwitch
                    label="Approvals on"
                    checked={enabled}
                    disabled={!setting.query.data || setting.save.isPending}
                    onChange={(next) => (next ? setEnabled(true) : setTurningOff(true))}
                />
            </Box>

            <PillTabs<Tab>
                items={[
                    { key: 'processes', label: 'Processes', icon: <RuleRoundedIcon sx={{ fontSize: 18 }} />, count: list.length },
                    { key: 'requests', label: 'Requests', icon: <HistoryRoundedIcon sx={{ fontSize: 18 }} /> },
                ]}
                value={tab}
                onChange={setTab}
            />

            {tab === 'processes' ? (
                <Box sx={{ ...surfaceSx, p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
                            <Typography sx={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                                {moduleTitle(module)} processes{list.length ? ` (${activeCount} of ${list.length} on)` : ''}
                            </Typography>
                            {list.length > 1 && <Typography sx={smallText}>A {noun} follows the first process whose conditions hold. Drag a process by its grip to change the order.</Typography>}
                        </Box>
                        <Button variant="contained" startIcon={<AddRoundedIcon />} sx={{ ...primaryButtonSx, minHeight: 40 }} onClick={() => setEditing('new')} disabled={!options.data}>
                            Add process
                        </Button>
                    </Box>
                    {options.isError && <Alert severity="error">{errorMessage(options.error, 'Could not load the fields of this module.')}</Alert>}
                    {processes.isLoading ? (
                        <Skeleton variant="rounded" height={120} />
                    ) : processes.isError ? (
                        <Alert severity="error">{errorMessage(processes.error, 'Could not load the processes.')}</Alert>
                    ) : orderedItems.length === 0 ? (
                        <EmptyState
                            icon={<FactCheckOutlinedIcon sx={{ fontSize: 36 }} />}
                            title="No processes yet"
                            description={
                                module === 'quotations'
                                    ? 'Add a process, for example: a quotation with a line discount over 15% needs its sales person’s manager to approve.'
                                    : `Add a process: say which ${moduleTitle(module).toLowerCase()} need approval and who approves them.`
                            }
                        />
                    ) : (
                        <Box component="ol" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                            {orderedItems.map((process, i) => {
                                const waits = waitSummary(process, userName);
                                return (
                                    <Box
                                        component="li"
                                        key={process.id}
                                        {...getRowDragProps(process)}
                                        sx={{
                                            listStyle: 'none',
                                            p: 1.5,
                                            borderRadius: '10px',
                                            border: '1px solid var(--mui-palette-border-main)',
                                            backgroundColor: process.isActive ? 'var(--mui-palette-background-paper)' : 'var(--mui-palette-background-subtle)',
                                            display: 'flex',
                                            gap: 1.25,
                                            flexWrap: 'wrap',
                                            alignItems: 'flex-start',
                                            minWidth: 0,
                                        }}
                                    >
                                        <Box sx={{ pt: 0.25 }}>
                                            <DragHandle title="Drag to reorder" disabled={busy} />
                                        </Box>
                                        <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                                <Typography sx={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                                                    {i + 1}. {process.name}
                                                </Typography>
                                                {!process.isActive && <Badge tone="neutral">Off</Badge>}
                                            </Box>
                                            <Typography sx={{ ...smallText, mt: 0.5 }}>
                                                <strong>For:</strong> {process.conditions.conditions.length ? conditionsSummary(process.conditions, fields) : `Every ${noun}`}
                                            </Typography>
                                            <Typography component="div" sx={smallText}>
                                                <strong>Approved by:</strong>{' '}
                                                {process.steps.length === 1 ? (
                                                    stepSummary(process.steps[0], names)
                                                ) : (
                                                    <Box component="ol" sx={{ m: 0, pl: 2.5 }}>
                                                        {process.steps.map((step, j) => (
                                                            <li key={j}>{stepSummary(step, names)}</li>
                                                        ))}
                                                    </Box>
                                                )}
                                            </Typography>
                                            {waits && <Typography sx={smallText}>{waits}</Typography>}
                                        </Box>
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', ml: 'auto' }}>
                                            <Tooltip title={process.isActive ? 'Turn off' : 'Turn on'}>
                                                <Switch
                                                    size="small"
                                                    checked={process.isActive}
                                                    disabled={busy}
                                                    onChange={(e) => toggle(process, e.target.checked)}
                                                    slotProps={{ input: { 'aria-label': `${process.name} on` } }}
                                                />
                                            </Tooltip>
                                            <Tooltip title="Edit">
                                                <span>
                                                    <IconButton aria-label={`Edit ${process.name}`} sx={iconButtonSx} disabled={!options.data} onClick={() => setEditing(process)}>
                                                        <EditOutlinedIcon fontSize="small" />
                                                    </IconButton>
                                                </span>
                                            </Tooltip>
                                            <Tooltip title="Delete">
                                                <IconButton aria-label={`Delete ${process.name}`} sx={deleteIconButtonSx} disabled={busy} onClick={() => setDeleting(process)}>
                                                    <DeleteOutlineRoundedIcon fontSize="small" />
                                                </IconButton>
                                            </Tooltip>
                                        </Box>
                                    </Box>
                                );
                            })}
                        </Box>
                    )}
                </Box>
            ) : (
                <ApprovalRequestLog key={module} module={module} processes={list} onDone={notify} />
            )}

            {editing && options.data && (
                <ApprovalProcessDialog
                    key={`${module}:${editing === 'new' ? 'new' : editing.id}`}
                    module={module}
                    process={editing === 'new' ? null : editing}
                    options={options.data}
                    saving={mutations.create.isPending || mutations.update.isPending}
                    onSave={saveProcess}
                    onClose={() => setEditing(null)}
                />
            )}
            <ConfirmDeleteDialog open={Boolean(deleting)} title="Delete this process?" onConfirm={confirmDelete} onClose={() => setDeleting(null)}>
                <Typography sx={{ fontSize: '0.85rem', overflowWrap: 'anywhere' }}>
                    &quot;{deleting?.name}&quot; stops asking for approval and its waiting requests are cancelled. Requests already decided stay in the list.
                </Typography>
            </ConfirmDeleteDialog>
            <ConfirmDeleteDialog
                open={turningOff}
                title="Turn approvals off?"
                confirmLabel="Turn off"
                onConfirm={() => {
                    setTurningOff(false);
                    setEnabled(false);
                }}
                onClose={() => setTurningOff(false)}
            >
                <Typography sx={{ fontSize: '0.85rem' }}>
                    Every request that is waiting, in every module, is cancelled and its record can be changed again. The processes are kept for when approvals are turned back on.
                </Typography>
            </ConfirmDeleteDialog>
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
