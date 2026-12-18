'use client';

import React, { useMemo, useState } from 'react';
import { Box, Button, IconButton, Menu, MenuItem, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import { deleteIconButtonSx } from '@/components/settings/duplicate-rules/duplicateRulesUi';
import { DragHandle, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useDragReorder } from '@/components/settings/form-customization/useDragReorder';
import type { MergeCatalog } from '@/lib/merge-fields/mergeFields';
import type { CrmUser } from '@/types/user.types';
import { MAX_ACTIONS, type RunBranch, type WorkflowActionType, type WorkflowModule, type WorkflowOptions, type WorkflowRule } from '@/types/workflow.types';
import { newDraftAction, WorkflowActionEditor, type DraftAction } from './WorkflowActionEditor';
import { ACTION_LABELS, hintSx } from './workflowUi';

interface WorkflowActionListProps {
    module: WorkflowModule;
    /** Which of the rule's lists this is: its actions, or "Otherwise". */
    branch: RunBranch;
    actions: DraftAction[];
    onChange: (next: DraftAction[]) => void;
    /** Action types the "Add action" menu offers. */
    types: readonly WorkflowActionType[];
    options: WorkflowOptions;
    catalog: MergeCatalog | undefined;
    catalogLoading: boolean;
    users: readonly CrmUser[];
    /** Each action's problem, by its key; shown once the user tried to save. */
    issues: Record<string, string | null>;
    showIssues: boolean;
    savedRule: WorkflowRule | null;
    disabled: boolean;
    /** Shown while the list is empty. */
    emptyText: string;
    emptyIsError: boolean;
}

/** An ordered list of workflow actions: each with its settings, dragged by its grip into order, added from a menu. */
export function WorkflowActionList({
    module,
    branch,
    actions,
    onChange,
    types,
    options,
    catalog,
    catalogLoading,
    users,
    issues,
    showIssues,
    savedRule,
    disabled,
    emptyText,
    emptyIsError,
}: WorkflowActionListProps) {
    const [addAnchor, setAddAnchor] = useState<HTMLElement | null>(null);
    const rows = useMemo(() => actions.map((a) => ({ id: a.key, action: a })), [actions]);
    const { orderedItems, getRowDragProps } = useDragReorder({
        items: rows,
        canDrag: !disabled,
        onReorder: (ids) => {
            const byKey = new Map(actions.map((a) => [a.key, a]));
            onChange(ids.map((id) => byKey.get(id)).filter((a): a is DraftAction => Boolean(a)));
        },
    });
    const what = branch === 'else' ? '"Otherwise" action' : 'action';

    return (
        <>
            {orderedItems.length === 0 ? (
                <Typography sx={{ fontSize: '0.82rem', color: emptyIsError ? 'var(--mui-palette-error-main)' : 'var(--mui-palette-text-secondary)' }}>{emptyText}</Typography>
            ) : (
                <Box component="ol" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {orderedItems.map(({ action }, i) => (
                        <Box
                            component="li"
                            key={action.key}
                            {...getRowDragProps({ id: action.key, action })}
                            sx={{ listStyle: 'none', p: 1.25, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', minWidth: 0 }}
                        >
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                                <DragHandle title="Drag to change the order" />
                                <Typography sx={{ flex: 1, minWidth: 0, fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                                    {i + 1}. {ACTION_LABELS[action.type]}
                                </Typography>
                                <Tooltip title={`Remove ${what}`}>
                                    <IconButton aria-label={`Remove ${what} ${i + 1}`} sx={deleteIconButtonSx} onClick={() => onChange(actions.filter((a) => a.key !== action.key))}>
                                        <DeleteOutlineRoundedIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                            </Box>
                            <WorkflowActionEditor
                                module={module}
                                branch={branch}
                                action={action}
                                options={options}
                                catalog={catalog}
                                catalogLoading={catalogLoading}
                                users={users}
                                issue={showIssues ? issues[action.key] : null}
                                savedRule={savedRule}
                                onChange={(next) => onChange(actions.map((a) => (a.key === action.key ? next : a)))}
                            />
                        </Box>
                    ))}
                </Box>
            )}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Button
                    variant="outlined"
                    startIcon={<AddRoundedIcon />}
                    onClick={(e) => setAddAnchor(e.currentTarget)}
                    disabled={disabled || actions.length >= MAX_ACTIONS}
                    aria-haspopup="menu"
                    sx={{ ...secondaryButtonSx, minHeight: 40 }}
                >
                    Add {what}
                </Button>
                <Typography sx={hintSx}>Actions run from the top. Drag one by its grip to change the order. A failed action doesn&apos;t stop the next.</Typography>
            </Box>
            <Menu anchorEl={addAnchor} open={Boolean(addAnchor)} onClose={() => setAddAnchor(null)}>
                {types.map((type) => (
                    <MenuItem
                        key={type}
                        onClick={() => {
                            onChange([...actions, newDraftAction(type, options)]);
                            setAddAnchor(null);
                        }}
                        sx={{ fontSize: '0.86rem' }}
                    >
                        {ACTION_LABELS[type]}
                    </MenuItem>
                ))}
            </Menu>
        </>
    );
}
