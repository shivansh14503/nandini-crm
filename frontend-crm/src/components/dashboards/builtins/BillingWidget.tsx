'use client';

import React from 'react';
import Link from 'next/link';
import { Alert, Box, Typography } from '@mui/material';
import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded';
import { CountUp } from '@/components/common/motion/CountUp';
import { chartMotionSx, useMotion } from '@/components/common/motion/motion';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { hintSx } from '@/components/reports/reportUi';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useBilling } from '@/hooks/queries/useDashboards';
import type { BillingDeal } from '@/types/dashboard.types';
import { fmtCount, fmtMoney, useDisplayFormats } from '@/utils/formats';
import { periodLabel, rangeText, useDashboardFilters } from '../filters/dashboardFilters';
import { oneLineSx, WidgetEmpty, widgetMoreLinkSx, WidgetLoading, widgetRowLinkSx } from '../WidgetCard';

/**
 * The Won and billed widget (CRM-673): what the deals won in the page's period are worth and how much of it is billed,
 * then every deal that still has an amount to bill (whatever the period), the largest first. A deal's billed part is
 * the one its Billing Details show.
 */

const BILLED_COLOR = 'var(--mui-palette-success-main)';

const money = (value: number) => fmtMoney(value, { maxDecimals: 0 });
const deals = (count: number) => `${fmtCount(count)} ${count === 1 ? 'deal' : 'deals'}`;
const share = (part: number, whole: number) => (whole > 0 ? Math.min(100, (part / whole) * 100) : 0);

function BilledBar({ percent, height }: { percent: number; height: number }) {
    return (
        <Box aria-hidden sx={{ height, borderRadius: '999px', overflow: 'hidden', backgroundColor: 'var(--mui-palette-background-hover)', minWidth: 0 }}>
            <Box data-mark="bar" sx={{ height: '100%', width: `${percent}%`, borderRadius: '999px', backgroundColor: BILLED_COLOR }} />
        </Box>
    );
}

function Figure({ label, value, detail, color }: { label: string; value: number; detail: string; color?: string }) {
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)' }}>{label}</Typography>
            <Typography sx={{ fontSize: '1.25rem', fontWeight: 800, lineHeight: 1.2, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere', color: value === 0 ? 'var(--mui-palette-text-muted)' : (color ?? 'var(--crm-slate-900)') }}>
                <CountUp value={value} format={money} />
            </Typography>
            <Typography sx={{ ...hintSx, fontSize: '0.72rem', overflowWrap: 'anywhere' }}>{detail}</Typography>
        </Box>
    );
}

function DealRow({ deal }: { deal: BillingDeal }) {
    const progress = deal.billed > 0 ? `${money(deal.billed)} of ${money(deal.amount)} billed` : 'Not billed';
    return (
        <Box component={Link} href={ROUTES.OPPORTUNITY_DETAIL(deal.id)} role="listitem" sx={widgetRowLinkSx}>
            <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
                <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, minWidth: 0 }}>
                    <Typography sx={{ flex: 1, minWidth: 0, fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', ...oneLineSx }}>{deal.organizationName}</Typography>
                    <Typography sx={{ flexShrink: 0, fontSize: '0.84rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: 'var(--crm-slate-900)' }}>{money(deal.unbilled)}</Typography>
                </Box>
                <Typography sx={{ ...hintSx, fontSize: '0.74rem', ...oneLineSx }}>{[deal.code, deal.salesStage, deal.ownerName].filter(Boolean).join(' · ')}</Typography>
                {deal.billed > 0 && <BilledBar percent={share(deal.billed, deal.amount)} height={4} />}
                <Typography sx={{ ...hintSx, fontSize: '0.72rem', fontVariantNumeric: 'tabular-nums', ...oneLineSx }}>
                    {progress}
                    {deal.inProcess > 0 && ` · ${money(deal.inProcess)} in process`}
                </Typography>
            </Box>
        </Box>
    );
}

export function BillingBody() {
    useDisplayFormats();
    const motion = useMotion();
    const page = useDashboardFilters();
    const run = useBilling(page);
    if (run.isError && !run.data) return <Alert severity="error">{errorMessage(run.error, 'Could not load this widget.')}</Alert>;
    if (!run.data || !page) return <WidgetLoading />;
    const { won, period, unbilled, deals: listed } = run.data;
    const billed = share(won.billed, won.amount);
    const when = period && page.period.preset === 'custom' ? rangeText(period) : periodLabel(page.period);
    const more = unbilled.count - listed.length;
    return (
        // Dimmed while another person or period is being read: what shows is still the last pick's.
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, flex: 1, minWidth: 0, opacity: run.isPlaceholderData ? 0.55 : 1, transition: 'opacity 0.2s ease', ...chartMotionSx(motion) }}>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0 }}>
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 1.5, minWidth: 0 }}>
                    <Figure label="Won" value={won.amount} detail={`${deals(won.count)} · ${when}`} />
                    <Figure label="Billed of that" value={won.billed} detail={won.amount > 0 ? `${fmtCount(Math.floor(billed))}% of what was won` : 'Nothing won yet'} color={BILLED_COLOR} />
                </Box>
                <BilledBar percent={billed} height={8} />
            </Box>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, flex: 1, minWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.25, minWidth: 0 }}>
                    <Typography component="h4" sx={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)', ...sectionTitleCaseSx }}>
                        Not billed yet
                    </Typography>
                    {unbilled.count > 0 && (
                        <Typography sx={{ ...hintSx, fontSize: '0.74rem', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                            {money(unbilled.amount)} in {deals(unbilled.count)}
                        </Typography>
                    )}
                </Box>
                {listed.length === 0 ? (
                    <WidgetEmpty Icon={CheckCircleOutlineRoundedIcon} text="Everything is billed" tone="success" />
                ) : (
                    <Box role="list" aria-label="Deals with an amount to bill" sx={{ mx: -1, display: 'flex', flexDirection: 'column', gap: 0.25, minWidth: 0 }}>
                        {listed.map((deal) => (
                            <DealRow key={deal.id} deal={deal} />
                        ))}
                    </Box>
                )}
                {more > 0 && (
                    <Box component={Link} href={ROUTES.OPPORTUNITIES} sx={{ ...widgetMoreLinkSx, mx: -1 }}>
                        and {fmtCount(more)} more
                    </Box>
                )}
            </Box>
        </Box>
    );
}
