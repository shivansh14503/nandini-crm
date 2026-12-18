'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, IconButton, MenuItem, Skeleton, Switch, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import BoltOutlinedIcon from '@mui/icons-material/BoltOutlined';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import RuleRoundedIcon from '@mui/icons-material/RuleRounded';
import { AppToast } from '@/components/common/AppToast';
import { deleteIconButtonSx, iconButtonSx } from '@/components/settings/duplicate-rules/duplicateRulesUi';
import { Badge, ConfirmDeleteDialog, DragHandle, EmptyState, PillTabs, errorMessage, inputSx, primaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useDragReorder } from '@/components/settings/form-customization/useDragReorder';
import { useWorkflowOptions, useWorkflowRuleMutations, useWorkflowRules } from '@/hooks/queries/useWorkflows';
import { WORKFLOW_MODULES, type WorkflowModule, type WorkflowRule, type WorkflowRuleInput } from '@/types/workflow.types';
import { WorkflowEditorDialog } from './WorkflowEditorDialog';
import { WorkflowRunLog } from './WorkflowRunLog';
import { actionSummary, conditionsSummary, moduleTitle, recordNounOf, smallText, triggerSummary } from './workflowUi';

type Tab = 'rules' | 'log';

/**
 * Admin › Automation › Workflows (AUT-01, Jira CRM-341): per module, the workflow rules (when a record is created,
 * updated, chosen fields change or a date comes up, and its conditions hold: set fields, change the owner, create an
 * activity, email the customer, alert people, call a web address), their order (drag), on / off, and the run log.
 */
export function WorkflowsView() {
    const [module, setModule] = useState<WorkflowModule>('leads');
    const [tab, setTab] = useState<Tab>('rules');
    const rules = useWorkflowRules(module);
    const options = useWorkflowOptions(module);
    const mutations = useWorkflowRuleMutations(module);
    const [editing, setEditing] = useState<WorkflowRule | 'new' | null>(null);
    const [deleting, setDeleting] = useState<WorkflowRule | null>(null);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });
    const notify = (message: string, severity: 'success' | 'error' = 'success') => setToast({ open: true, message, severity });

    const list = rules.data ?? [];
    const activeCount = list.filter((r) => r.isActive).length;
    const fields = options.data?.fields ?? [];
    const noun = recordNounOf(module);
    const busy = mutations.reorder.isPending || mutations.setActive.isPending || mutations.remove.isPending;

    const { orderedItems, getRowDragProps } = useDragReorder({
        items: list,
        canDrag: !busy,
        onReorder: (ids) => mutations.reorder.mutate(ids, { onError: (err) => notify(errorMessage(err, 'Could not change the order.'), 'error') }),
    });

    const toggle = (rule: WorkflowRule, isActive: boolean) =>
        mutations.setActive.mutate(
            { rule, isActive },
            { onSuccess: () => notify(isActive ? `"${rule.name}" is on.` : `"${rule.name}" is off.`), onError: (err) => notify(errorMessage(err, 'Could not change the rule.'), 'error') },
        );

    const saveRule = async (input: WorkflowRuleInput) => {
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

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <Box sx={{ flex: '1 1 320px', minWidth: 0 }}>
                    <Typography component="h1" sx={{ fontSize: { xs: '1.15rem', md: '1.3rem' }, fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                        Workflows
                    </Typography>
                    <Typography sx={{ mt: 0.5, fontSize: '0.85rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 820 }}>
                        Rules that act on their own when a record is created or changed, or when one of its dates comes up: set a field, change the owner, create a
                        follow-up, email the customer, alert people or call another system. Every rule that holds runs, from the top; changes they make are in the
                        audit log as the user &quot;workflow&quot;.
                    </Typography>
                </Box>
                <TextField
                    select
                    size="small"
                    label="Module"
                    value={module}
                    onChange={(e) => {
                        setModule(e.target.value as WorkflowModule);
                        setEditing(null);
                    }}
                    sx={{ ...inputSx, width: { xs: '100%', md: 240 }, flexShrink: 0 }}
                >
                    {WORKFLOW_MODULES.map((m) => (
                        <MenuItem key={m} value={m}>
                            {moduleTitle(m)}
                        </MenuItem>
                    ))}
                </TextField>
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
                        <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
                            <Typography sx={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                                {moduleTitle(module)} rules{list.length ? ` (${activeCount} of ${list.length} on)` : ''}
                            </Typography>
                            {list.length > 1 && <Typography sx={smallText}>Drag a rule by its grip to change the order they run in.</Typography>}
                        </Box>
                        <Button variant="contained" startIcon={<AddRoundedIcon />} sx={{ ...primaryButtonSx, minHeight: 40 }} onClick={() => setEditing('new')} disabled={!options.data}>
                            Add rule
                        </Button>
                    </Box>
                    {options.isError && <Alert severity="error">{errorMessage(options.error, 'Could not load the fields of this module.')}</Alert>}
                    {rules.isLoading ? (
                        <Skeleton variant="rounded" height={120} />
                    ) : rules.isError ? (
                        <Alert severity="error">{errorMessage(rules.error, 'Could not load the rules.')}</Alert>
                    ) : orderedItems.length === 0 ? (
                        <EmptyState
                            icon={<BoltOutlinedIcon sx={{ fontSize: 36 }} />}
                            title="No rules yet"
                            description={`Add a rule, for example: when a ${noun} is created with Rating Hot, alert its owner and create a call for tomorrow.`}
                        />
                    ) : (
                        <Box component="ol" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                            {orderedItems.map((rule, i) => (
                                <Box
                                    component="li"
                                    key={rule.id}
                                    {...getRowDragProps(rule)}
                                    sx={{
                                        listStyle: 'none',
                                        p: 1.5,
                                        borderRadius: '10px',
                                        border: '1px solid var(--mui-palette-border-main)',
                                        backgroundColor: rule.isActive ? 'var(--mui-palette-background-paper)' : 'var(--mui-palette-background-subtle)',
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
                                                {i + 1}. {rule.name}
                                            </Typography>
                                            {!rule.isActive && <Badge tone="neutral">Off</Badge>}
                                            {rule.runOnce && <Badge tone="shared">Once per {noun}</Badge>}
                                            {rule.stopLater && <Badge tone="shared">Stops later rules</Badge>}
                                        </Box>
                                        <Typography sx={{ ...smallText, mt: 0.5 }}>
                                            <strong>When:</strong> {triggerSummary(rule.trigger, fields, noun)}
                                        </Typography>
                                        <Typography sx={smallText}>
                                            <strong>If:</strong> {conditionsSummary(rule.conditions, fields)}
                                        </Typography>
                                        <Typography component="div" sx={smallText}>
                                            <strong>Then:</strong>{' '}
                                            {rule.actions.length === 1 ? (
                                                actionSummary(rule.actions[0], options.data)
                                            ) : (
                                                <Box component="ol" sx={{ m: 0, pl: 2.5 }}>
                                                    {rule.actions.map((a, j) => (
                                                        <li key={j}>{actionSummary(a, options.data)}</li>
                                                    ))}
                                                </Box>
                                            )}
                                        </Typography>
                                        {rule.elseActions.length > 0 && (
                                            <Typography component="div" sx={smallText}>
                                                <strong>Otherwise:</strong>{' '}
                                                {rule.elseActions.length === 1 ? (
                                                    actionSummary(rule.elseActions[0], options.data)
                                                ) : (
                                                    <Box component="ol" sx={{ m: 0, pl: 2.5 }}>
                                                        {rule.elseActions.map((a, j) => (
                                                            <li key={j}>{actionSummary(a, options.data)}</li>
                                                        ))}
                                                    </Box>
                                                )}
                                            </Typography>
                                        )}
                                    </Box>
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', ml: 'auto' }}>
                                        <Tooltip title={rule.isActive ? 'Turn off' : 'Turn on'}>
                                            <Switch size="small" checked={rule.isActive} disabled={busy} onChange={(e) => toggle(rule, e.target.checked)} slotProps={{ input: { 'aria-label': `${rule.name} on` } }} />
                                        </Tooltip>
                                        <Tooltip title="Edit">
                                            <span>
                                                <IconButton aria-label={`Edit ${rule.name}`} sx={iconButtonSx} disabled={!options.data} onClick={() => setEditing(rule)}>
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
                <WorkflowRunLog key={module} module={module} rules={list} fields={fields} />
            )}

            {editing && options.data && (
                <WorkflowEditorDialog
                    key={`${module}:${editing === 'new' ? 'new' : editing.id}`}
                    module={module}
                    rule={editing === 'new' ? null : editing}
                    options={options.data}
                    saving={mutations.create.isPending || mutations.update.isPending}
                    onSave={saveRule}
                    onClose={() => setEditing(null)}
                />
            )}
            <ConfirmDeleteDialog open={Boolean(deleting)} title="Delete this rule?" onConfirm={confirmDelete} onClose={() => setDeleting(null)}>
                <Typography sx={{ fontSize: '0.85rem', overflowWrap: 'anywhere' }}>
                    &quot;{deleting?.name}&quot; stops running. What it already did stays, and the run log keeps its entries.
                </Typography>
            </ConfirmDeleteDialog>
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
