'use client';

import React from 'react';
import Link from 'next/link';
import { Alert, Box, Typography } from '@mui/material';
import EmojiEventsRoundedIcon from '@mui/icons-material/EmojiEventsRounded';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { hintSx } from '@/components/reports/reportUi';
import { relativeTime } from '@/components/settings/audit-log/auditLogUi';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { usePipeline } from '@/hooks/queries/useDashboards';
import type { DashboardFilters, PipelineDto, PipelineFigure, PipelineWin } from '@/types/dashboard.types';
import { fmtCount, fmtMoney, useDisplayFormats } from '@/utils/formats';
import { periodLabel, rangeText, useDashboardFilters } from '../../filters/dashboardFilters';
import { CountUp } from '@/components/common/motion/CountUp';
import { oneLineSx, WidgetLoading, WidgetOpenLink, widgetRowLinkSx } from '../../WidgetCard';
import { Block3D } from './Block3D';
import { WinCelebration } from './WinCelebration';
import { useWinCelebration } from './winCelebration';

/**
 * The Pipeline widget (CRM-599), the dashboard's 3D piece: every open Sales Stage as a block as wide as the value of
 * its deals, in the dropdown's order, then what was won in the page's period and the latest wins. A deal won since the
 * user last looked is celebrated (WinCelebration).
 */

/** Wins listed under the pipeline. */
const WINS_SHOWN = 3;
const money = (value: number) => fmtMoney(value, { maxDecimals: 0 });
const deals = (count: number) => `${fmtCount(count)} ${count === 1 ? 'deal' : 'deals'}`;

/** A stage's colour: the brand fill, stronger stage by stage towards the close. */
const stageColor = (index: number, total: number) =>
    `color-mix(in srgb, var(--crm-fill-blue-600) ${Math.round(58 + (42 * index) / Math.max(1, total - 1))}%, var(--mui-palette-background-paper))`;
const WON_COLOR = 'var(--mui-palette-success-main)';

const rowSx = {
    display: 'grid',
    gridTemplateColumns: { xs: 'minmax(64px, 0.9fr) minmax(0, 1.2fr) auto', sm: 'minmax(96px, 0.8fr) minmax(0, 2fr) minmax(88px, auto)' },
    alignItems: 'center',
    columnGap: { xs: 1, sm: 1.5 },
    minWidth: 0,
} as const;
// Room on the right for the side face a block turns towards the viewer.
const trackSx = { display: 'flex', justifyContent: 'center', minWidth: 0, pl: 0.5, pr: 3 } as const;

function Figures({ figure, strong = false }: { figure: PipelineFigure; strong?: boolean }) {
    const empty = figure.count === 0;
    return (
        <Box sx={{ textAlign: 'right', minWidth: 0 }}>
            <Typography sx={{ fontSize: strong ? '0.92rem' : '0.84rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: empty ? 'var(--mui-palette-text-muted)' : 'var(--crm-slate-900)' }}>
                <CountUp value={figure.amount} format={money} />
            </Typography>
            <Typography sx={{ ...hintSx, fontSize: '0.72rem', whiteSpace: 'nowrap' }}>{deals(figure.count)}</Typography>
        </Box>
    );
}

/** What of the page's period the won figure covers. */
function wonCaption(page: DashboardFilters, won: PipelineDto['won']): string {
    if (!won.period) return 'All time';
    return page.period.preset === 'custom' ? rangeText(won.period) : periodLabel(page.period);
}

function WinRow({ win }: { win: PipelineWin }) {
    return (
        <Box component={Link} href={win.href} role="listitem" sx={widgetRowLinkSx}>
            <EmojiEventsRoundedIcon aria-hidden sx={{ fontSize: 20, flexShrink: 0, color: 'var(--mui-palette-warning-main)' }} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', ...oneLineSx }}>{win.title}</Typography>
                <Typography sx={{ ...hintSx, fontSize: '0.74rem', ...oneLineSx }}>
                    {win.ownerName} · {relativeTime(win.wonAt)}
                </Typography>
            </Box>
            <Typography sx={{ flexShrink: 0, fontSize: '0.84rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: 'var(--mui-palette-success-main)' }}>{money(win.amount)}</Typography>
        </Box>
    );
}

export function PipelineBody() {
    useDisplayFormats();
    const page = useDashboardFilters();
    const { user } = useAuth();
    const run = usePipeline(page);
    const celebration = useWinCelebration(user?.username, run.data?.wins);
    if (run.isError && !run.data) return <Alert severity="error">{errorMessage(run.error, 'Could not load the pipeline.')}</Alert>;
    if (!run.data || !page) return <WidgetLoading />;
    const { stages, open, won, wins, narrowed } = run.data;
    // One scale for every block: the stage (or the won figure) worth the most fills the track.
    const top = Math.max(1, won.amount, ...stages.map((stage) => stage.amount));
    const widthOf = (figure: PipelineFigure) => (figure.count === 0 ? 14 : Math.max(10, (figure.amount / top) * 100));
    return (
        // Dimmed while another person or period is being read: what shows is still the last pick's.
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, flex: 1, minWidth: 0, opacity: run.isPlaceholderData ? 0.55 : 1, transition: 'opacity 0.2s ease' }}>
            {celebration && <WinCelebration key={celebration.win.id} celebration={celebration} />}
            <Box sx={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 1, rowGap: 0.25, minWidth: 0 }}>
                <Typography component="span" sx={{ fontSize: { xs: '1.5rem', sm: '1.8rem' }, fontWeight: 800, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums', color: 'var(--crm-slate-900)' }}>
                    <CountUp value={open.amount} format={money} />
                </Typography>
                <Typography sx={{ ...hintSx, minWidth: 0 }}>
                    open in {deals(open.count)}
                    {page.people.kind !== 'everyone' && !narrowed && ' · Everyone'}
                </Typography>
            </Box>

            <Box role="list" aria-label="Open deals by sales stage" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
                {stages.map((stage, i) => (
                    <Box key={stage.value} role="listitem" aria-label={`${stage.label}: ${deals(stage.count)}, ${money(stage.amount)}`} sx={rowSx}>
                        <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: stage.count === 0 ? 'var(--mui-palette-text-secondary)' : 'var(--crm-slate-900)', overflowWrap: 'anywhere', minWidth: 0 }}>{stage.label}</Typography>
                        <Box sx={trackSx}>
                            <Block3D color={stageColor(i, stages.length)} width={widthOf(stage)} index={i} ghost={stage.count === 0} />
                        </Box>
                        <Figures figure={stage} />
                    </Box>
                ))}
            </Box>

            <Box aria-label={`Won, ${wonCaption(page, won)}: ${deals(won.count)}, ${money(won.amount)}`} sx={{ ...rowSx, pt: 1.5, pb: 0.5, borderTop: '1px solid var(--mui-palette-border-light)' }}>
                <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--mui-palette-success-main)' }}>Won</Typography>
                    <Typography sx={{ ...hintSx, fontSize: '0.72rem', overflowWrap: 'anywhere' }}>{wonCaption(page, won)}</Typography>
                </Box>
                <Box sx={trackSx}>
                    <Block3D color={WON_COLOR} width={widthOf(won)} index={stages.length} ghost={won.count === 0} />
                </Box>
                <Figures figure={won} strong />
            </Box>

            {wins.length > 0 && (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25, minWidth: 0 }}>
                    <Typography component="h4" sx={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)', ...sectionTitleCaseSx }}>
                        Latest wins
                    </Typography>
                    <Box role="list" aria-label="Latest wins" sx={{ mx: -1, display: 'flex', flexDirection: 'column', gap: 0.25, minWidth: 0 }}>
                        {wins.slice(0, WINS_SHOWN).map((win) => (
                            <WinRow key={win.id} win={win} />
                        ))}
                    </Box>
                </Box>
            )}
        </Box>
    );
}

export function PipelineAction() {
    return <WidgetOpenLink href={ROUTES.OPPORTUNITIES} label="Open Opportunities" />;
}
