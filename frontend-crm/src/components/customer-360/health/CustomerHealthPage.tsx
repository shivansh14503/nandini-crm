'use client';

import { useRouter } from 'next/navigation';
import FavoriteBorderIcon from '@mui/icons-material/FavoriteBorder';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import { Box, useMediaQuery, useTheme } from '@mui/material';
import { AppBreadcrumbsBar } from '@/components/common/AppBreadcrumbsBar';
import { AppToast } from '@/components/common/AppToast';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, surface, type } from '@/components/dashboards/kit/dash';
import { failureText } from '@/components/dashboards/kit/failureText';
import { FilterChip } from '@/components/dashboards/kit/FilterChip';
import { EmptyNote, FailNote, GhostCard } from '@/components/dashboards/kit/States';
import { ChoicePills } from '@/components/pulse/kit/ChoicePills';
import { ExportButton } from '@/components/pulse/kit/ExportButton';
import { PersonPill } from '@/components/pulse/kit/pills';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import { useBackInView } from '@/components/pulse/kit/useBackInView';
import { PulseShell } from '@/components/pulse/PulseShell';
import { ROUTES } from '@/config/constants';
import { MORE_CUSTOMERS, useCustomerHealth, useExportCustomerHealth } from '@/hooks/queries/useCustomer360';
import { ApiClientError } from '@/services/apiClient';
import type { HealthFilter } from '@/services/customer360.service';
import { HEALTH_VIEWS } from '@/types/customer360.types';
import { fmtCount } from '@/utils/formats';
import { listEndSx, PAD } from '../kit';
import { REASON_WORD, VIEW_WORD } from '../words';
import { healthHref } from './filter';
import { EndingMonths, OwnerBars, WhyBars } from './HealthCards';
import { HealthBlocks, HealthTable } from './HealthList';
import { HealthTiles } from './HealthTiles';

const CRUMBS = [{ label: 'Sales' }, { label: 'Organizations', href: ROUTES.ORGANIZATIONS }, { label: 'Customer health' }];
const GAP = { xs: '12px', md: '14px' } as const;

/** Sales › Organizations › Customer health (CRM-718): which customers need us and why, how many there are, and whose they are. */
export function CustomerHealthPage({ filter }: { filter: HealthFilter }) {
    const router = useRouter();
    const phone = useMediaQuery(useTheme().breakpoints.down('md'));
    const { data, error, isPlaceholderData: stale, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = useCustomerHealth(filter);
    const file = useExportCustomerHealth();
    const { list, bringBack } = useBackInView<HTMLDivElement>();
    const last = data?.pages.at(-1);
    const rows = data?.pages.flatMap((page) => page.rows) ?? [];
    const { level, why, owner } = filter;
    const narrow = (change: Partial<HealthFilter>) => router.replace(healthHref({ ...filter, ...change }), { scroll: false });
    /** From a card under the list. */
    const narrowBelow = (change: Partial<HealthFilter>) => {
        narrow(change);
        if (Object.values(change).some(Boolean)) bringBack();
    };

    const refused = error instanceof ApiClientError && error.status === 403;
    const body = () => {
        if (refused) return <EmptyNote Icon={LockOutlinedIcon} title={error.message} sx={surface} />;
        if (error && !last) return <FailNote onRetry={() => void refetch()}>{failureText(error, 'Couldn’t read how the customers are doing.')}</FailNote>;
        if (!last) {
            return (
                <>
                    <GhostCard height={92} />
                    <GhostCard rows={10} />
                </>
            );
        }
        if (last.total === 0 && !owner) return <EmptyNote Icon={FavoriteBorderIcon} title="An organization is a customer once an opportunity of it is won, or it has a contract." sx={surface} />;
        const List = phone ? HealthBlocks : HealthTable;
        const left = last.found - rows.length;
        return (
            <>
                {error && <FailNote onRetry={() => void refetch()}>Couldn’t refresh. These are the numbers from before.</FailNote>}
                <HealthTiles data={last} stale={stale} />
                <Box ref={list} sx={{ scrollMarginTop: '90px' }}>
                    <PulseCard title="Who needs us" stale={stale} aside={why && <FilterChip label={REASON_WORD[why]} onClear={() => narrow({ why: null })} />}>
                        <Box sx={{ px: PAD, py: '11px' }}>
                            <ChoicePills
                                label="Show"
                                choices={HEALTH_VIEWS.filter((key) => key !== 'new' || level === 'new' || last.counts.new > 0).map((key) => ({ key, label: VIEW_WORD[key], count: last.counts[key] }))}
                                value={level}
                                onChange={(next) => narrow({ level: next, why: null })}
                            />
                        </Box>
                        {rows.length > 0 ? <List rows={rows} today={last.day} why={why} /> : <EmptyNote Icon={TaskAltIcon} title={level === 'attention' && !why ? 'Nobody needs attention.' : 'None of these.'} sx={{ borderTop: `1px solid ${dash.line}` }} />}
                        {hasNextPage && (
                            <Box sx={listEndSx}>
                                <MoreButton onClick={() => void fetchNextPage()}>{isFetchingNextPage ? 'Reading…' : left > MORE_CUSTOMERS ? `Show ${MORE_CUSTOMERS} more of ${fmtCount(last.found)}` : `Show all ${fmtCount(last.found)}`}</MoreButton>
                            </Box>
                        )}
                    </PulseCard>
                </Box>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'stretch', gap: GAP, '& > *': { flex: '1 1 320px', maxWidth: '100%' } }}>
                    {last.months && <EndingMonths months={last.months} stale={stale} />}
                    <WhyBars why={last.why} of={last.counts.attention} value={why} stale={stale} onChange={(next) => narrowBelow({ why: next, level: 'attention' })} />
                    <OwnerBars owners={last.owners} value={owner} stale={stale} onChange={(next) => narrowBelow({ owner: next })} />
                </Box>
            </>
        );
    };

    return (
        <PulseShell>
            <AppBreadcrumbsBar items={CRUMBS} sx={{ mb: 0 }} />
            <Box component="header" sx={{ ...surface, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', px: { xs: '14px', md: '18px' }, py: '12px' }}>
                <Box component="h1" sx={{ m: 0, flex: { xs: '1 1 100%', sm: '1 1 auto' }, ...type.title, fontSize: { xs: '1.0625rem', md: '1.25rem' }, fontWeight: 700 }}>
                    Customer health
                </Box>
                {last && (last.people.length > 1 || owner) && <PersonPill label="All owners" people={last.people} value={owner} onChange={(next) => narrow({ owner: next })} />}
                {last?.can.export && last.found > 0 && <ExportButton busy={file.isPending} onClick={() => file.mutate(filter)} />}
            </Box>
            {body()}
            <AppToast open={file.isError} severity="error" message={failureText(file.error, 'Couldn’t make the file. Try again.')} onClose={file.reset} />
        </PulseShell>
    );
}
