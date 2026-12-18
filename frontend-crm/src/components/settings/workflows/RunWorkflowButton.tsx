'use client';

import React, { useState } from 'react';
import { IconButton, Tooltip } from '@mui/material';
import PlayCircleOutlineRoundedIcon from '@mui/icons-material/PlayCircleOutlineRounded';
import { useAuth } from '@/context/AuthContext';
import { WORKFLOW_MODULES, type WorkflowModule } from '@/types/workflow.types';
import { hasAdminArea } from '@/utils/adminRoles';
import { RunWorkflowDialog } from './RunWorkflowDialog';

const headerIconSx = {
    width: 34,
    height: 34,
    p: 0,
    borderRadius: '8px',
    color: 'var(--crm-text-blue-600)',
    backgroundColor: 'var(--mui-palette-primary-soft)',
    border: '1px solid var(--mui-palette-primary-softBorder)',
    transition: 'all 0.15s ease',
    '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'rgb(var(--crm-accent-rgb) / 0.16)', borderColor: 'var(--crm-blue-300)' },
} as const;

export const isWorkflowModule = (module: string): module is WorkflowModule => (WORKFLOW_MODULES as readonly string[]).includes(module);

/**
 * The record drawer's Run workflow button (CRM-637): for people with the Automation admin area, on the workflow
 * modules' records. Opens Run workflow on the record.
 */
export function RunWorkflowButton({ module, recordId }: { module: string; recordId: string }) {
    const { user } = useAuth();
    const [open, setOpen] = useState(false);
    if (!isWorkflowModule(module) || !hasAdminArea(user, 'automation')) return null;
    return (
        <>
            <Tooltip title="Run workflow">
                <IconButton size="small" aria-label="Run workflow" onClick={() => setOpen(true)} sx={headerIconSx}>
                    <PlayCircleOutlineRoundedIcon sx={{ fontSize: 19 }} />
                </IconButton>
            </Tooltip>
            {open && <RunWorkflowDialog open module={module} ids={[recordId]} onClose={() => setOpen(false)} />}
        </>
    );
}
