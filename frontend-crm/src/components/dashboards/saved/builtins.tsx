'use client';

import { useState, type ComponentType, type ReactNode } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import AssignmentLateOutlinedIcon from '@mui/icons-material/AssignmentLateOutlined';
import AutorenewOutlinedIcon from '@mui/icons-material/AutorenewOutlined';
import CategoryOutlinedIcon from '@mui/icons-material/CategoryOutlined';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import TodayOutlinedIcon from '@mui/icons-material/TodayOutlined';
import { Box } from '@mui/material';
import { useDashboards } from '@/hooks/queries/useDashboards';
import type { BuiltInWidgetKey, DashboardFilters } from '@/types/dashboard.types';
import type { RenewalsScreenDto, SalesMetricKey, SalesScreenDto, SupportScreenDto } from '@/types/dashboardScreens.types';
import type { Sx } from '../kit/dash';
import { GhostCard } from '../kit/States';
import { ContractsPanel } from '../screens/renewals/ContractsPanel';
import { RenewalMonthsPanel } from '../screens/renewals/RenewalMonthsPanel';
import { UnbilledPanel } from '../screens/renewals/UnbilledPanel';
import { BreakdownPanel, type BreakdownPanelProps } from '../screens/sales/BreakdownPanel';
import { PipelinePanel } from '../screens/sales/PipelinePanel';
import { PushPanel } from '../screens/sales/PushPanel';
import { SalesTrendPanel } from '../screens/sales/SalesTrendPanel';
import { TicketQueuePanel } from '../screens/support/TicketQueuePanel';
import { TicketTopicsPanel } from '../screens/support/TicketTopicsPanel';
import { TicketTrendPanel } from '../screens/support/TicketTrendPanel';
import { TeamTablePanel, type TeamColumn } from '../screens/team/TeamTablePanel';
import { OwnGoalsPanel } from '../screens/today/OwnGoalsPanel';
import { QueuePanel } from '../screens/today/QueuePanel';
import type { QueuePart } from '../screens/today/todayQueue';
import { dashboardHref } from '../shell/links';
import { NeedsAttention } from './widgets/NeedsAttention';
import { PinnedDesk } from './widgets/PinnedDesk';
import { RecentlyOpened } from './widgets/RecentlyOpened';
import { growSx } from './widgets/reportForm';
import { ScreenWidget } from './widgets/ScreenWidget';
import { SignedInNow } from './widgets/SignedInNow';
import { SystemHealth } from './widgets/SystemHealth';
import { TeamGoals } from './widgets/TeamGoals';

export interface BuiltInProps {
    /** What the widget is called on this dashboard. */
    title: string;
    /** The people and period of the page; null while it isn't known yet whom the viewer may pick. */
    filters: DashboardFilters | null;
}

/** Rows of a list before "Show all". */
const ROWS = 6;

// ── The viewer's own day ─────────────────────────────────────────────────────

/** A part of the day's queue, always the viewer's own whoever the page is narrowed to. */
const Queue = ({ title, filters, part, Icon, none }: BuiltInProps & { part: QueuePart; Icon: SvgIconComponent; none: string }) => (
    <ScreenWidget screen="today" input={filters && {}} title={title} rows={ROWS} Icon={Icon} none={none}>
        {(data, stale) => <QueuePanel data={data} stale={stale} title={title} part={part} limit={ROWS} />}
    </ScreenWidget>
);

// ── Goals ────────────────────────────────────────────────────────────────────

/** Side by side where the card is wide enough. */
const GOALS_ACROSS: Sx = { '& ul': { gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', columnGap: '16px' } };
const NO_GOALS = 'Goals for deals won, new leads and activities done';

/** This month's goals: the team's for whoever has the Team screen, else the viewer's own. */
function MonthlyGoals({ title, filters }: BuiltInProps) {
    const screens = useDashboards().data?.screens;
    if (!screens || !filters) return <GhostCard rows={4} />;
    if (screens.some(({ key }) => key === 'team')) {
        // Goals are set for a month: whatever period the page shows, these are this month's.
        const month: DashboardFilters = { people: filters.people, period: { preset: 'this_month' } };
        return (
            <PinnedDesk filters={month}>
                <ScreenWidget screen="team" input={month} title={title} rows={4} Icon={FlagOutlinedIcon} none={NO_GOALS}>
                    {(data, stale) => <TeamGoals title={title} data={data} stale={stale} href={dashboardHref('team')} />}
                </ScreenWidget>
            </PinnedDesk>
        );
    }
    return (
        <PinnedDesk filters={{ people: { kind: 'me' }, period: { preset: 'all' } }}>
            <ScreenWidget screen="today" input={{}} title={title} rows={3} Icon={FlagOutlinedIcon} none={NO_GOALS} has={({ goals }) => goals.length > 0}>
                {(data, stale) => <OwnGoalsPanel data={data} stale={stale} sx={GOALS_ACROSS} />}
            </ScreenWidget>
        </PinnedDesk>
    );
}

// ── Sales ────────────────────────────────────────────────────────────────────

/** On a card narrower than the window the figures stand two by two, as on a phone. */
const STRIP: Sx = {
    containerType: 'inline-size',
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    minWidth: 0,
    '@container (max-width: 719px)': {
        '& [role="group"][aria-label="Figures"]': { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
        '& [role="group"][aria-label="Figures"] > :first-of-type:nth-last-of-type(odd)': { gridColumn: '1 / -1' },
    },
};

function SalesTrend({ title, filters }: BuiltInProps) {
    const [metric, setMetric] = useState<SalesMetricKey>('won');
    return (
        <ScreenWidget screen="sales" input={filters} title={title} Icon={InsightsOutlinedIcon} none="Deals won, new leads and quotations over time" has={({ metrics }) => metrics.length > 0}>
            {(data, stale) => (
                <Box sx={STRIP}>
                    <SalesTrendPanel data={data} stale={stale} metric={metric} onMetric={setMetric} />
                </Box>
            )}
        </ScreenWidget>
    );
}

/** A long list on a wide card stands in two or three columns: a name and its figure stay close enough to be read together. */
const RANKS_ACROSS: Sx = {
    containerType: 'inline-size',
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    minWidth: 0,
    '& ul': { columnGap: '36px' },
    '& ul > li': { breakInside: 'avoid' },
    '@container (min-width: 800px)': { '& ul': { columnCount: 2 } },
    '@container (min-width: 1220px)': { '& ul': { columnCount: 3 } },
};

/** What a figure of the Sales screen is made up of. */
function Breakdown({ title, filters, by, of, Icon, none }: BuiltInProps & Pick<BreakdownPanelProps, 'by'> & { of: SalesMetricKey; Icon: SvgIconComponent; none: string }) {
    const metricOf = ({ metrics }: SalesScreenDto) => metrics.find(({ key }) => key === of);
    return (
        <ScreenWidget screen="sales" input={filters} title={title} rows={ROWS} Icon={Icon} none={none} has={(data) => Boolean(metricOf(data))}>
            {(data, stale) => (
                <Box sx={RANKS_ACROSS}>
                    <BreakdownPanel by={by} metric={metricOf(data)!} data={data} stale={stale} />
                </Box>
            )}
        </ScreenWidget>
    );
}

// ── Contracts and billing, tickets, the team ─────────────────────────────────

/** Contracts and what is left to bill are shown as they stand now: only the picked people narrow them. */
const Renewals = ({ title, filters, rows, Icon, none, has, children }: BuiltInProps & { rows?: number; Icon: SvgIconComponent; none: string; has: (data: RenewalsScreenDto) => boolean; children: (data: RenewalsScreenDto, stale: boolean) => ReactNode }) => (
    <ScreenWidget screen="renewals" input={filters && { people: filters.people }} title={title} rows={rows} Icon={Icon} none={none} has={has}>
        {children}
    </ScreenWidget>
);

const Support = ({ title, filters, rows, none, children }: BuiltInProps & { rows?: number; none: string; children: (data: SupportScreenDto, stale: boolean) => ReactNode }) => (
    <ScreenWidget screen="support" input={filters} title={title} rows={rows} Icon={ConfirmationNumberOutlinedIcon} none={none}>
        {children}
    </ScreenWidget>
);

/** Everyone side by side, with only the figures that belong to the widget. */
const Team = ({ title, filters, columns }: BuiltInProps & { columns: readonly TeamColumn[] }) => (
    <ScreenWidget screen="team" input={filters} title={title} rows={8} Icon={GroupsOutlinedIcon} none="How everyone is doing, side by side" has={({ people }) => people.length > 0}>
        {(data, stale) => <TeamTablePanel data={data} stale={stale} title={title} columns={columns} />}
    </ScreenWidget>
);
const LEADERBOARD: readonly TeamColumn[] = ['won', 'deals', 'leads', 'activities'];
const WORKLOAD: readonly TeamColumn[] = ['overdue', 'openDeals', 'tickets', 'days'];

/** How each widget of the library is drawn: the panel of the fixed screen it belongs to, or a card of its own. */
export const BUILT_INS: Readonly<Record<BuiltInWidgetKey, ComponentType<BuiltInProps>>> = {
    'today-schedule': (props) => <Queue {...props} part="today" Icon={TodayOutlinedIcon} none="Your calls, meetings and follow-ups of the day" />,
    'overdue-work': (props) => <Queue {...props} part="overdue" Icon={AssignmentLateOutlinedIcon} none="Your work that is overdue" />,
    'approvals-waiting': (props) => <Queue {...props} part="approvals" Icon={FactCheckOutlinedIcon} none="Requests that wait for your approval" />,
    'my-tickets': (props) => <Queue {...props} part="tickets" Icon={ConfirmationNumberOutlinedIcon} none="Your open tickets" />,
    'my-renewals': (props) => <Queue {...props} part="renewals" Icon={AutorenewOutlinedIcon} none="Your contracts that end in the next 30 days" />,
    'needs-attention': NeedsAttention,
    'recently-opened': ({ title }) => <RecentlyOpened title={title} />,
    'monthly-goals': MonthlyGoals,
    'sales-trend': SalesTrend,
    'sales-pipeline': ({ title, filters }) => (
        <ScreenWidget screen="sales" input={filters} title={title} rows={ROWS} Icon={InsightsOutlinedIcon} none="Open deals by Sales Stage" has={({ pipeline }) => pipeline !== null}>
            {(data, stale) => <PipelinePanel pipeline={data.pipeline!} stale={stale} />}
        </ScreenWidget>
    ),
    'deals-to-push': ({ title, filters }) => (
        <ScreenWidget screen="sales" input={filters} title={title} rows={ROWS} Icon={InsightsOutlinedIcon} none="Deals gone quiet, and quotations about to expire" has={({ quiet, expiring }) => Boolean(quiet || expiring)}>
            {(data, stale) => <PushPanel data={data} stale={stale} limit={ROWS} />}
        </ScreenWidget>
    ),
    'lead-sources': (props) => <Breakdown {...props} by="sources" of="leads" Icon={InsightsOutlinedIcon} none="Where new leads come from" />,
    'product-categories': (props) => <Breakdown {...props} by="categories" of="won" Icon={CategoryOutlinedIcon} none="What was won, by product category" />,
    'contract-renewals': (props) => (
        <Renewals {...props} rows={ROWS} Icon={AutorenewOutlinedIcon} none="Contracts that end within 90 days" has={({ contracts }) => contracts !== null}>
            {(data, stale) => <ContractsPanel data={data} stale={stale} limit={ROWS} />}
        </Renewals>
    ),
    'renewal-calendar': (props) => (
        <Renewals {...props} Icon={AutorenewOutlinedIcon} none="Contracts that end within a year, month by month" has={({ contracts }) => contracts !== null}>
            {(data, stale) => (
                <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0, ...growSx }}>
                    <RenewalMonthsPanel data={data} stale={stale} />
                </Box>
            )}
        </Renewals>
    ),
    'won-and-billed': (props) => (
        <Renewals {...props} rows={ROWS} Icon={ReceiptLongOutlinedIcon} none="Won deals that still have to be billed" has={({ unbilled }) => unbilled !== null}>
            {(data, stale) => <UnbilledPanel data={data} stale={stale} limit={ROWS} />}
        </Renewals>
    ),
    'ticket-queue': (props) => (
        <Support {...props} rows={ROWS} none="Open tickets, the most urgent first">
            {(data, stale) => <TicketQueuePanel data={data} stale={stale} limit={ROWS} />}
        </Support>
    ),
    'ticket-trend': (props) => (
        <Support {...props} none="Tickets opened and closed over time">
            {(data, stale) => <TicketTrendPanel data={data} stale={stale} />}
        </Support>
    ),
    'ticket-topics': (props) => (
        <Support {...props} rows={ROWS} none="What tickets are about">
            {(data, stale) => (
                <Box sx={RANKS_ACROSS}>
                    <TicketTopicsPanel data={data} stale={stale} />
                </Box>
            )}
        </Support>
    ),
    'team-leaderboard': (props) => <Team {...props} columns={LEADERBOARD} />,
    'team-workload': (props) => <Team {...props} columns={WORKLOAD} />,
    'system-health': ({ title }) => <SystemHealth title={title} />,
    'signed-in-now': ({ title }) => <SignedInNow title={title} />,
};
