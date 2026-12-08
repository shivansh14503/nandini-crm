'use client';

import React from 'react';
import { Box } from '@mui/material';
import IntegrationInstructionsOutlinedIcon from '@mui/icons-material/IntegrationInstructionsOutlined';
import AutorenewOutlinedIcon from '@mui/icons-material/AutorenewOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import HourglassBottomOutlinedIcon from '@mui/icons-material/HourglassBottomOutlined';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';
import type { StatusSummaryItem } from '../common/StatusSummaryCards';
import { DEV_PROJECT_DEVELOPER_STATUSES, DEV_PROJECT_ENDED_STATUSES, DEV_PROJECT_TESTING_STATUSES } from '@/types/developmentProject.types';

interface PillColors {
    bg: string;
    color: string;
    border: string;
    dot: string;
}

const scale = (hue: string): PillColors => ({
    bg: `var(--crm-${hue}-50)`,
    color: `var(--crm-${hue}-700)`,
    border: `var(--crm-${hue}-200)`,
    dot: `var(--crm-${hue}-500)`,
});

/** Each status's colour: waiting on the developer amber, on Support (testing) violet, done green, stopped grey / red. */
const STATUS_COLORS: Readonly<Record<string, PillColors>> = {
    'Project Created': scale('sky'),
    'Requirement Verification': scale('amber'),
    'Development Started': scale('cyan'),
    'Testing In Progress': scale('violet'),
    'Rework In Progress': scale('amber'),
    'Final Testing': scale('violet'),
    'Ready for Deployment': scale('emerald'),
    Deployed: scale('emerald'),
    'Project Closed': scale('green'),
    'On Hold': scale('slate'),
    Cancelled: scale('red'),
};

const FALLBACK: PillColors = { bg: 'var(--mui-palette-background-hover)', color: 'var(--crm-slate-600)', border: 'var(--mui-palette-border-main)', dot: 'var(--mui-palette-text-muted)' };

/** Project status as a rounded pill (dot + label), as contracts show theirs. */
export function DevProjectStatusPill({ status }: { status: string }) {
    if (!status) return <Box component="span" sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-muted)' }}>-</Box>;
    const colors = STATUS_COLORS[status] ?? FALLBACK;
    return (
        <Box
            component="span"
            sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 0.6,
                px: 0.9,
                py: 0.25,
                borderRadius: '12px',
                fontSize: '0.72rem',
                fontWeight: 700,
                whiteSpace: 'nowrap',
                backgroundColor: colors.bg,
                color: colors.color,
                border: `1px solid ${colors.border}`,
            }}
        >
            <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: colors.dot }} />
            {status}
        </Box>
    );
}

/** The list's built-in cards (until an admin saves a scorecard); the API's `bucket` filter has the same ids. */
export type DevProjectBucket = 'all' | 'running' | 'pending_testing' | 'pending_developer' | 'closed';

/**
 * The cards from per-status counts (the list's server summary, grouped by status): All, Running (not closed or
 * cancelled), Pending Testing, Pending Developer Reply and Closed. Also drawn by the List Scorecards preview.
 */
export function devProjectSummaryItemsFromCounts(statusCounts: readonly { value: string; count: number }[], allLabel = 'All Projects'): StatusSummaryItem<DevProjectBucket>[] {
    const counts = { running: 0, pending_testing: 0, pending_developer: 0, closed: 0 };
    let total = 0;
    for (const { value, count } of statusCounts) {
        total += count;
        if (!DEV_PROJECT_ENDED_STATUSES.includes(value)) counts.running += count;
        if (DEV_PROJECT_TESTING_STATUSES.includes(value)) counts.pending_testing += count;
        if (DEV_PROJECT_DEVELOPER_STATUSES.includes(value)) counts.pending_developer += count;
        if (value === 'Project Closed') counts.closed += count;
    }
    return [
        { id: 'all', label: allLabel, count: total, tone: 'brand', icon: <IntegrationInstructionsOutlinedIcon />, hint: 'Every status' },
        { id: 'running', label: 'Running', count: counts.running, tone: 'brand', icon: <AutorenewOutlinedIcon />, hint: 'Not closed or cancelled' },
        { id: 'pending_testing', label: 'Pending Testing', count: counts.pending_testing, tone: 'warning', icon: <FactCheckOutlinedIcon />, hint: 'A version waits for Support' },
        { id: 'pending_developer', label: 'Pending Developer Reply', count: counts.pending_developer, tone: 'warning', icon: <HourglassBottomOutlinedIcon />, hint: 'Rework or a question' },
        { id: 'closed', label: 'Closed', count: counts.closed, tone: 'success', icon: <TaskAltOutlinedIcon />, hint: 'Project Closed' },
    ];
}
