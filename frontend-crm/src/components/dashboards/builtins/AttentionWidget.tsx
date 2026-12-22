'use client';

import React, { useState } from 'react';
import { Alert, Box, Typography } from '@mui/material';
import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded';
import { hintSx } from '@/components/reports/reportUi';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useAttention } from '@/hooks/queries/useDashboards';
import type { AttentionKind } from '@/types/dashboard.types';
import { useDashboardFilters } from '../filters/dashboardFilters';
import { WorkRows } from '../myday/MyDayRows';
import { WidgetEmpty, WidgetLoading } from '../WidgetCard';
import { FigureTabs } from './FigureTabs';

/**
 * The Needs attention widget (CRM-672): what is slipping among the page's people, one figure per kind and the rows of
 * the picked one. It opens on the first kind that has something; approvals are always the viewer's own.
 */

interface KindMeta {
    label: string;
    /** What the picked kind lists, in one line. */
    hint: string;
    clear: string;
    tone: 'error' | 'warning';
    allHref: string;
}

const KIND_META: Record<AttentionKind, KindMeta> = {
    tickets: { label: 'Tickets near SLA', hint: 'Close to their SLA limit, or past it', clear: 'No ticket is close to its SLA limit', tone: 'error', allHref: ROUTES.TICKETS },
    followups: { label: 'Missed follow-ups', hint: 'Due before today and still open', clear: 'No follow-up was missed', tone: 'error', allHref: ROUTES.ACTIVITIES },
    approvals: { label: 'Approvals', hint: 'Waiting for your decision', clear: 'Nothing waits on you', tone: 'warning', allHref: ROUTES.APPROVALS },
    deals: { label: 'Quiet deals', hint: 'Open, untouched for 14 days and nothing planned', clear: 'Every open deal is moving', tone: 'warning', allHref: ROUTES.OPPORTUNITIES },
};

export function AttentionBody() {
    const page = useDashboardFilters();
    const run = useAttention(page?.people ?? null);
    const [picked, setPicked] = useState<AttentionKind | null>(null);
    if (run.isError && !run.data) return <Alert severity="error">{errorMessage(run.error, 'Could not load this widget.')}</Alert>;
    if (!run.data) return <WidgetLoading />;
    const { day, groups } = run.data;
    if (groups.length === 0) return <Typography sx={hintSx}>This widget isn&apos;t open to your role.</Typography>;
    const shown = groups.find((group) => group.kind === picked) ?? groups.find((group) => group.count > 0) ?? groups[0];
    const meta = KIND_META[shown.kind];
    const clear = groups.every((group) => group.count === 0);
    return (
        // Dimmed while another person is being read: what shows is still the last pick's.
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, flex: 1, minWidth: 0, opacity: run.isPlaceholderData ? 0.55 : 1, transition: 'opacity 0.2s ease' }}>
            <FigureTabs
                label="What needs attention"
                tabs={groups.map(({ kind, count }) => ({ key: kind, label: KIND_META[kind].label, count, color: `var(--mui-palette-${KIND_META[kind].tone}-main)` }))}
                selected={shown.kind}
                onSelect={setPicked}
            />
            {clear ? (
                <WidgetEmpty Icon={CheckCircleOutlineRoundedIcon} text="Nothing needs attention" tone="success" />
            ) : (
                <>
                    <Typography sx={{ ...hintSx, fontSize: '0.74rem', fontWeight: 600 }}>{meta.hint}</Typography>
                    <Box sx={{ mx: -1, display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
                        <WorkRows rows={shown.rows} label={meta.label} today={day} clear={meta.clear} more={Math.max(0, shown.count - shown.rows.length)} allHref={meta.allHref} />
                    </Box>
                </>
            )}
        </Box>
    );
}
