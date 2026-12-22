'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Alert, Box, Typography } from '@mui/material';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import { hintSx } from '@/components/reports/reportUi';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useRenewals } from '@/hooks/queries/useDashboards';
import { getModuleColor } from '@/theme/moduleColors';
import type { RenewalContract } from '@/types/dashboard.types';
import { fmtCount, fmtMoney, fmtShortDay, useDisplayFormats } from '@/utils/formats';
import { useDashboardFilters } from '../filters/dashboardFilters';
import { MY_DAY_META } from '../myday/myDayUi';
import { oneLineSx, WidgetEmpty, widgetMoreLinkSx, WidgetLoading, WidgetOpenLink, widgetRowLinkSx } from '../WidgetCard';
import { FigureTabs } from './FigureTabs';

/**
 * The Contract renewals widget (CRM-674): how many contracts of the page's people end in the next 30, 31 to 60 and 61
 * to 90 days and what they are worth, and the contracts of the picked window, the soonest first.
 */

const WINDOWS = [
    { key: 'first', label: 'Next 30 days' },
    { key: 'second', label: '31 to 60 days' },
    { key: 'third', label: '61 to 90 days' },
] as const;
type WindowKey = (typeof WINDOWS)[number]['key'];

/** A contract ending within this many days is marked (My Day's "Ends soon"). */
const SOON_DAYS = 7;

const money = (value: number) => fmtMoney(value, { maxDecimals: 0 });
const timeLeft = (days: number) => (days === 0 ? 'Ends today' : days === 1 ? '1 day left' : `${fmtCount(days)} days left`);

function ContractRow({ contract }: { contract: RenewalContract }) {
    const soon = contract.daysLeft <= SOON_DAYS;
    return (
        <Box component={Link} href={ROUTES.CONTRACT_DETAIL(contract.id)} role="listitem" sx={widgetRowLinkSx}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', ...oneLineSx }}>{contract.organizationName}</Typography>
                <Typography sx={{ ...hintSx, fontSize: '0.74rem', ...oneLineSx }}>{[contract.contractTitle, contract.contractNumber, contract.ownerName].filter(Boolean).join(' · ')}</Typography>
            </Box>
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', flexShrink: 0, maxWidth: '50%' }}>
                <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: contract.value === null ? 'var(--mui-palette-text-muted)' : 'var(--crm-slate-900)' }}>
                    {contract.value === null ? 'No value' : money(contract.value)}
                </Typography>
                <Typography sx={{ ...hintSx, fontSize: '0.74rem', fontWeight: soon ? 700 : 500, whiteSpace: 'nowrap', ...(soon ? { color: 'var(--mui-palette-warning-main)' } : null) }}>
                    {fmtShortDay(contract.endDate)} · {timeLeft(contract.daysLeft)}
                </Typography>
            </Box>
        </Box>
    );
}

export function RenewalsBody() {
    useDisplayFormats();
    const page = useDashboardFilters();
    const run = useRenewals(page?.people ?? null);
    const [picked, setPicked] = useState<WindowKey | null>(null);
    if (run.isError && !run.data) return <Alert severity="error">{errorMessage(run.error, 'Could not load the renewals.')}</Alert>;
    if (!run.data) return <WidgetLoading />;
    const windows = WINDOWS.map((window, i) => ({ ...window, ...run.data.windows[i] }));
    const shown = windows.find((window) => window.key === picked) ?? windows.find((window) => window.count > 0) ?? windows[0];
    const more = shown.count - shown.contracts.length;
    return (
        // Dimmed while another person is being read: what shows is still the last pick's.
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, flex: 1, minWidth: 0, opacity: run.isPlaceholderData ? 0.55 : 1, transition: 'opacity 0.2s ease' }}>
            <FigureTabs
                label="Contracts ending in"
                tabs={windows.map(({ key, label, count, value }) => ({ key, label, count, detail: money(value), color: getModuleColor('contracts').text }))}
                selected={shown.key}
                onSelect={setPicked}
            />
            {shown.contracts.length === 0 ? (
                <WidgetEmpty Icon={EventAvailableOutlinedIcon} text="No contract ends in these days" />
            ) : (
                <Box role="list" aria-label={`Contracts ending: ${shown.label}`} sx={{ mx: -1, display: 'flex', flexDirection: 'column', gap: 0.25, minWidth: 0 }}>
                    {shown.contracts.map((contract) => (
                        <ContractRow key={contract.id} contract={contract} />
                    ))}
                </Box>
            )}
            {more > 0 && (
                <Box component={Link} href={shown.key === 'first' ? MY_DAY_META['my-renewals'].allHref('') : ROUTES.CONTRACTS} sx={{ ...widgetMoreLinkSx, mx: -1 }}>
                    and {fmtCount(more)} more
                </Box>
            )}
        </Box>
    );
}

export function RenewalsAction() {
    return <WidgetOpenLink href={ROUTES.CONTRACTS} label="Open Contracts" />;
}
