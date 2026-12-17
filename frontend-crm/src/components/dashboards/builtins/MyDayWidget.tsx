'use client';

import React from 'react';
import Link from 'next/link';
import { Alert, Box, CircularProgress, IconButton, Tooltip, Typography } from '@mui/material';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { hintSx } from '@/components/reports/reportUi';
import { useMyDay } from '@/hooks/queries/useDashboards';
import type { MyDayKey } from '@/types/dashboard.types';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { CountUp } from '../motion/CountUp';
import { MyDayRows } from '../myday/MyDayRows';
import { MY_DAY_META, tileHint } from '../myday/myDayUi';
import { widgetIconButtonSx } from '../WidgetCard';

/**
 * A "My work" widget (CRM-594): one section of My Day as a card of its own, with its number and its first rows. It
 * reads the same data as the strip (one request for both), so the two always agree.
 */

/** Rows a widget lists before "and N more". */
const WIDGET_ROWS = 6;

export function MyDayWidgetBody({ sectionKey }: { sectionKey: MyDayKey }) {
    useDisplayFormats();
    const myDay = useMyDay();
    const section = myDay.data?.sections.find((s) => s.key === sectionKey);
    if (myDay.isLoading) {
        return (
            <Box sx={{ py: 4, display: 'flex', justifyContent: 'center' }}>
                <CircularProgress size={22} aria-label="Loading" />
            </Box>
        );
    }
    if (myDay.isError && !myDay.data) return <Alert severity="error">{errorMessage(myDay.error, 'Could not load this widget.')}</Alert>;
    if (!myDay.data || !section) return <Typography sx={hintSx}>This widget isn&apos;t open to your role.</Typography>;
    const today = myDay.data.day;
    const attention = section.alert > 0;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0, flex: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, minWidth: 0 }}>
                <Typography component="span" sx={{ fontSize: '1.7rem', fontWeight: 800, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums', color: section.count === 0 ? 'var(--mui-palette-text-muted)' : 'var(--crm-slate-900)' }}>
                    <CountUp value={section.count} format={fmtCount} />
                </Typography>
                <Typography
                    sx={{
                        ...hintSx,
                        fontWeight: attention ? 700 : 500,
                        color: attention ? `var(--mui-palette-${MY_DAY_META[sectionKey].alertTone}-main)` : 'var(--mui-palette-text-secondary)',
                        minWidth: 0,
                        overflowWrap: 'anywhere',
                    }}
                >
                    {tileHint(section, today)}
                </Typography>
            </Box>
            <Box sx={{ mx: -1, display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
                <MyDayRows section={section} today={today} limit={WIDGET_ROWS} />
            </Box>
        </Box>
    );
}

/** The header button that opens the page listing the whole section. */
export function MyDayWidgetAction({ sectionKey }: { sectionKey: MyDayKey }) {
    const today = useMyDay().data?.day;
    const meta = MY_DAY_META[sectionKey];
    if (!today) return null;
    return (
        <Tooltip title={meta.allLabel}>
            <IconButton component={Link} href={meta.allHref(today)} size="small" aria-label={meta.allLabel} sx={widgetIconButtonSx}>
                <OpenInNewRoundedIcon sx={{ fontSize: 17 }} />
            </IconButton>
        </Tooltip>
    );
}
