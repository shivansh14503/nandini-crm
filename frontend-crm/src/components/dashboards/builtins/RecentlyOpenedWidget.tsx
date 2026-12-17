'use client';

import React from 'react';
import Link from 'next/link';
import { Alert, Box, Typography } from '@mui/material';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import { hintSx } from '@/components/reports/reportUi';
import { ModuleIconTile, SEARCH_CATEGORY_META } from '@/components/search/searchCategories';
import { relativeTime } from '@/components/settings/audit-log/auditLogUi';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { useRecentlyOpened } from '@/hooks/queries/useDashboards';
import type { RecentlyOpenedRow } from '@/types/dashboard.types';
import { useDisplayFormats } from '@/utils/formats';
import { oneLineSx, WidgetEmpty, WidgetLoading, widgetRowLinkSx } from '../WidgetCard';

/**
 * "Recently opened" (CRM-598): the records the user opened last, across modules, each as the search box shows it
 * (the admin's title and subtitle) with its module's tile, its state and when it was opened.
 */

function Row({ row }: { row: RecentlyOpenedRow }) {
    return (
        <Box component={Link} href={row.href} role="listitem" aria-label={`${SEARCH_CATEGORY_META[row.module].singular}: ${row.title}`} sx={widgetRowLinkSx}>
            <ModuleIconTile category={row.module} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', ...oneLineSx }}>{row.title}</Typography>
                {row.subtitle && <Typography sx={{ ...hintSx, fontSize: '0.74rem', ...oneLineSx }}>{row.subtitle}</Typography>}
            </Box>
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 0.25, flexShrink: 0, maxWidth: '45%', minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)', whiteSpace: 'nowrap' }}>{relativeTime(row.openedAt)}</Typography>
                {row.meta && (
                    <Box
                        component="span"
                        sx={{
                            maxWidth: '100%',
                            px: 0.75,
                            borderRadius: '999px',
                            border: '1px solid var(--mui-palette-border-main)',
                            backgroundColor: 'var(--mui-palette-background-subtle)',
                            color: 'var(--mui-palette-text-secondary)',
                            fontSize: '0.66rem',
                            fontWeight: 700,
                            lineHeight: 1.7,
                            ...oneLineSx,
                        }}
                    >
                        {row.meta}
                    </Box>
                )}
            </Box>
        </Box>
    );
}

export function RecentlyOpenedBody() {
    useDisplayFormats();
    const recent = useRecentlyOpened();
    if (recent.isLoading) return <WidgetLoading />;
    if (recent.isError && !recent.data) return <Alert severity="error">{errorMessage(recent.error, 'Could not load this widget.')}</Alert>;
    const rows = recent.data ?? [];
    if (rows.length === 0) return <WidgetEmpty Icon={HistoryRoundedIcon} text="Records you open will show up here." />;
    return (
        <Box role="list" aria-label="Recently opened" sx={{ mx: -1, display: 'flex', flexDirection: 'column', gap: 0.25, minWidth: 0 }}>
            {rows.map((row) => (
                <Row key={`${row.module}:${row.recordId}`} row={row} />
            ))}
        </Box>
    );
}
