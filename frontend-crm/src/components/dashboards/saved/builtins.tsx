'use client';

import { useState, type ComponentType, type ReactNode } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import AssignmentLateOutlinedIcon from '@mui/icons-material/AssignmentLateOutlined';
import AutorenewOutlinedIcon from '@mui/icons-material/AutorenewOutlined';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import EventOutlinedIcon from '@mui/icons-material/EventOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import TodayOutlinedIcon from '@mui/icons-material/TodayOutlined';
import { useDashboards } from '@/hooks/queries/useDashboards';
import type { BuiltInWidgetKey, DashboardFilters, ScreenInput, WidgetDto } from '@/types/dashboard.types';
import type { RenewalsScreenDto, RenewalWindowKey, SalesScreenDto, SupportScreenDto, TeamFlag, TeamScreenDto } from '@/types/dashboardScreens.types';
import { Card } from '../kit/Card';
import { GhostRows } from '../kit/States';
import { ContractsPanel } from '../screens/renewals/ContractsPanel';
import { RenewalMonthsPanel } from '../screens/renewals/RenewalMonthsPanel';
import { openSlipTiles, peopleLists, rowsBeside as rowsOfBoth, SLIP_TILES } from '../screens/renewals/renewalParts';
import { RenewalPeoplePanel } from '../screens/renewals/RenewalPeoplePanel';
import { SlipTiles } from '../screens/renewals/SlipTiles';
import { UnbilledPanel } from '../screens/renewals/UnbilledPanel';
import { BreakdownPanel } from '../screens/sales/BreakdownPanel';
import { PipelinePanel } from '../screens/sales/PipelinePanel';
import { PushPanel } from '../screens/sales/PushPanel';
import { openPushLists, PUSH_LISTS, rowsBeside as rowsBesideStages, SALES_METRIC_KEYS, type BreakdownKey } from '../screens/sales/salesMetrics';
import { SalesTrendPanel } from '../screens/sales/SalesTrendPanel';
import { TicketLoadPanel } from '../screens/support/TicketLoadPanel';
import { openTicketTiles, TICKET_TILES, TICKET_TOPIC_KEYS, type TicketPart } from '../screens/support/ticketQueue';
import { TicketQueuePanel } from '../screens/support/TicketQueuePanel';
import { TicketTiles } from '../screens/support/TicketTiles';
import { TicketTopicsPanel } from '../screens/support/TicketTopicsPanel';
import { TicketTrendPanel } from '../screens/support/TicketTrendPanel';
import { openTeamTiles, TEAM_COLUMNS, TEAM_TILES } from '../screens/team/teamFigures';
import { TeamTablePanel } from '../screens/team/TeamTablePanel';
import { TeamTiles } from '../screens/team/TeamTiles';
import { NextUpPanel } from '../screens/today/NextUpPanel';
import { OwnGoalsPanel } from '../screens/today/OwnGoalsPanel';
import { QueuePanel } from '../screens/today/QueuePanel';
import { openTodayTiles, TODAY_TILES, type QueuePart } from '../screens/today/todayQueue';
import { TodayTiles } from '../screens/today/TodayTiles';
import { WeekPanel } from '../screens/today/WeekPanel';
import { dashboardHref } from '../shell/links';
import { goalsInput } from './dashlet/asks';
import { usePick } from './dashlet/picks';
import { limitOf, measureOf, partsOf } from './dashlet/settings';
import { FEW, shapeBefore } from './tabShape';
import { NeedsAttention } from './widgets/NeedsAttention';
import { PinnedDesk } from './widgets/PinnedDesk';
import { RecentlyOpened } from './widgets/RecentlyOpened';
import { ScreenWidget, type Shape } from './widgets/ScreenWidget';
import { SignedInNow } from './widgets/SignedInNow';
import { SystemHealth } from './widgets/SystemHealth';
import { TeamGoals } from './widgets/TeamGoals';

/** The dashlets that draw themselves: each is a panel of a built-in tab, or a card with an answer of its own, with what somebody set on it (`dashlet/specs.ts`). */

export interface BuiltInProps {
    widget: WidgetDto;
    /** What it is called on this board. */
    name: string;
    /** It stands on a built-in tab, whose lists are as long as what stands beside them. */
    tab: boolean;
    /** Whose records and which days: its own, else the page's; null while it isn't known yet whom the viewer may pick. */
    filters: DashboardFilters | null;
    /** What it asks of the tab it is a part of; null = not yet, or it isn't part of one. */
    input: ScreenInput | null;
}

/** Rows of a list while it is read for the first time, and what will stand over the first and under the last of them (px). */
const listOf = (rows: number, height = 56, { over = 0, under = 0 } = {}): Shape => ({ rows, height, over, under });
/** "Show all" under the rows, less the space a list that runs to the edges of its card doesn't leave there. */
const MORE = 26;
/** The heading of a group; the names of the columns of a table; a choice between two lists; an amount split into its parts. */
const GROUP = 22;
const COLUMNS = 32;
const CHOICE = 40;
const SPLIT = 81;

/** What a panel says while there is nothing to count, and the icon over it. */
interface Nothing {
    Icon: SvgIconComponent;
    none: string;
}

// ── The viewer's own day ─────────────────────────────────────────────────────

function MyDay({ widget, name, input }: BuiltInProps) {
    const tiles = partsOf(widget, TODAY_TILES);
    const [part, setPart, heard] = usePick<QueuePart>('today', input);
    return (
        <ScreenWidget screen="today" input={input} title={name} shape={{ tiles: tiles.length, height: 116 }} Icon={TodayOutlinedIcon} none="What is late, planned for today and waiting for you" has={(data) => openTodayTiles(data, tiles).length > 0}>
            {(data, stale) => <TodayTiles data={data} stale={stale} title={name} tiles={tiles} part={part} onPart={heard ? setPart : undefined} />}
        </ScreenWidget>
    );
}

function ToDo({ widget, name, input }: BuiltInProps) {
    const [part, setPart] = usePick<QueuePart>('today', input, true);
    return (
        <ScreenWidget screen="today" input={input} title={name} shape={listOf(limitOf(widget))} Icon={TodayOutlinedIcon} none="Your calls and meetings of the day, what is late, and what waits for you">
            {(data, stale) => <QueuePanel data={data} stale={stale} title={name} part={part} onClear={() => setPart(null)} limit={limitOf(widget)} />}
        </ScreenWidget>
    );
}

/** One kind of what needs the viewer. */
const Mine = ({ widget, name, input, part, Icon, none }: BuiltInProps & Nothing & { part: QueuePart }) => (
    <ScreenWidget screen="today" input={input} title={name} shape={listOf(limitOf(widget))} Icon={Icon} none={none}>
        {(data, stale) => <QueuePanel data={data} stale={stale} title={name} part={part} limit={limitOf(widget)} />}
    </ScreenWidget>
);

const NextUp = ({ name, input }: BuiltInProps) => (
    <ScreenWidget screen="today" input={input} title={name} shape={{ height: 74 }} Icon={EventOutlinedIcon} none="The next thing with a time today">
        {(data, stale) => <NextUpPanel data={data} stale={stale} title={name} />}
    </ScreenWidget>
);

const ComingUp = ({ name, input }: BuiltInProps) => (
    <ScreenWidget screen="today" input={input} title={name} shape={{ height: 112 }} Icon={EventOutlinedIcon} none="How much is planned on each of the next days">
        {(data, stale) => <WeekPanel data={data} stale={stale} title={name} />}
    </ScreenWidget>
);

const MyGoals = ({ name, input }: BuiltInProps) => (
    <ScreenWidget screen="today" input={input} title={name} shape={listOf(3, 84)} Icon={FlagOutlinedIcon} none="Your goals of the month, and what is left to do">
        {(data, stale) => <OwnGoalsPanel data={data} stale={stale} title={name} />}
    </ScreenWidget>
);

/** This month's goals: the team's for whoever has the Team tab, else the viewer's own. */
function MonthlyGoals({ name, filters }: BuiltInProps) {
    const screens = useDashboards().data?.screens;
    if (!screens || !filters) {
        return (
            <Card title={name}>
                <GhostRows rows={3} height={84} />
            </Card>
        );
    }
    const none = 'Goals for deals won, new leads and activities done';
    if (screens.some(({ key }) => key === 'team')) {
        // Goals are set for a month: whatever period the page shows, these are this month's.
        const month = goalsInput(filters.people);
        return (
            <PinnedDesk input={month}>
                <ScreenWidget screen="team" input={month} title={name} shape={listOf(3, 84)} Icon={FlagOutlinedIcon} none={none}>
                    {(data, stale) => <TeamGoals data={data} stale={stale} title={name} href={dashboardHref('team')} />}
                </ScreenWidget>
            </PinnedDesk>
        );
    }
    return (
        <PinnedDesk input={{ people: { kind: 'me' }, period: { preset: 'all' } }}>
            <ScreenWidget screen="today" input={{}} title={name} shape={listOf(3, 84)} Icon={FlagOutlinedIcon} none={none}>
                {(data, stale) => <OwnGoalsPanel data={data} stale={stale} title={name} />}
            </ScreenWidget>
        </PinnedDesk>
    );
}

// ── Sales ────────────────────────────────────────────────────────────────────

type SalesProps = BuiltInProps & { shape: Shape; none: string; has: (data: SalesScreenDto) => boolean; children: (data: SalesScreenDto, stale: boolean) => ReactNode };
const Sales = ({ name, input, shape, none, has, children }: SalesProps) => (
    <ScreenWidget screen="sales" input={input} title={name} shape={shape} Icon={InsightsOutlinedIcon} none={none} has={has}>
        {children}
    </ScreenWidget>
);

function SalesTrend(props: BuiltInProps) {
    const figures = partsOf(props.widget, SALES_METRIC_KEYS);
    return (
        <Sales {...props} shape={{ height: { xs: 624, md: 472 } }} none="Deals won, new leads and quotations over time" has={({ metrics }) => metrics.some(({ key }) => figures.includes(key))}>
            {(data, stale) => <SalesTrendPanel data={data} stale={stale} title={props.name} figures={figures} />}
        </Sales>
    );
}

/** What a sales figure is made up of. */
function Breakdown({ by, none, ...props }: BuiltInProps & { by: BreakdownKey; none: string }) {
    const { widget, name } = props;
    const measure = measureOf(widget, SALES_METRIC_KEYS);
    return (
        <Sales {...props} shape={listOf(limitOf(widget) + 1, 44)} none={none} has={({ metrics }) => metrics.some(({ key }) => !measure || key === measure)}>
            {(data, stale) => <BreakdownPanel data={data} stale={stale} title={name} by={by} measure={measure} limit={limitOf(widget)} />}
        </Sales>
    );
}

function NeedsPush(props: BuiltInProps) {
    const { widget, name, tab } = props;
    const lists = partsOf(widget, PUSH_LISTS);
    return (
        <Sales {...props} shape={listOf(limitOf(widget))} none="Deals gone quiet, and quotations about to expire" has={(data) => openPushLists(data, lists).length > 0}>
            {(data, stale) => <PushPanel data={data} stale={stale} title={name} lists={lists} limit={limitOf(widget, tab ? rowsBesideStages(data) : undefined)} />}
        </Sales>
    );
}

// ── Contracts and billing ────────────────────────────────────────────────────

type RenewalsProps = BuiltInProps & Nothing & { shape: Shape; has: (data: RenewalsScreenDto) => boolean; children: (data: RenewalsScreenDto, stale: boolean) => ReactNode };
const Renewals = ({ name, input, shape, Icon, none, has, children }: RenewalsProps) => (
    <ScreenWidget screen="renewals" input={input} title={name} shape={shape} Icon={Icon} none={none} has={has}>
        {children}
    </ScreenWidget>
);

/** An amount over its parts, and the first of its records: at most seven beside each other on the tab. Contracts of a time of the dashlet's own have no parts. */
const splitOf = ({ widget, tab, input }: BuiltInProps): Shape => listOf(limitOf(widget, tab ? 7 : undefined), 61, { over: input?.records?.contracts?.within?.field === 'endDate' ? 0 : SPLIT, under: MORE });

function AboutToSlip(props: BuiltInProps) {
    const { widget, name, input } = props;
    const tiles = partsOf(widget, SLIP_TILES);
    const [window, setWindow, heard] = usePick<RenewalWindowKey>('contracts', input);
    return (
        <Renewals {...props} shape={{ tiles: tiles.length, height: 114 }} Icon={AutorenewOutlinedIcon} none="Contracts that end and deals still to bill, before they slip" has={(data) => openSlipTiles(data, tiles).length > 0}>
            {(data, stale) => <SlipTiles data={data} stale={stale} title={name} tiles={tiles} window={window} onWindow={heard ? setWindow : undefined} />}
        </Renewals>
    );
}

function Contracts(props: BuiltInProps) {
    const { widget, name, input, tab } = props;
    const [window, setWindow] = usePick<RenewalWindowKey>('contracts', input, true);
    return (
        <Renewals {...props} shape={splitOf(props)} Icon={AutorenewOutlinedIcon} none="Contracts that end within 90 days" has={({ contracts }) => contracts !== null}>
            {(data, stale) => <ContractsPanel data={data} stale={stale} title={name} window={window} onWindow={setWindow} limit={limitOf(widget, tab ? rowsOfBoth(data) : undefined)} />}
        </Renewals>
    );
}

const NotBilled = (props: BuiltInProps) => (
    <Renewals {...props} shape={splitOf(props)} Icon={ReceiptLongOutlinedIcon} none="Won deals that still have to be billed" has={({ unbilled }) => unbilled !== null}>
        {(data, stale) => <UnbilledPanel data={data} stale={stale} title={props.name} limit={limitOf(props.widget, props.tab ? (rowsOfBoth(data) ?? 8) : undefined)} />}
    </Renewals>
);

const RenewalMonths = (props: BuiltInProps) => (
    <Renewals {...props} shape={{ height: { xs: 232, md: 304 } }} Icon={AutorenewOutlinedIcon} none="Contracts that end within a year, month by month" has={({ contracts }) => contracts !== null}>
        {(data, stale) => <RenewalMonthsPanel data={data} stale={stale} title={props.name} />}
    </Renewals>
);

const RenewalPeople = (props: BuiltInProps) => (
    <Renewals {...props} shape={listOf(limitOf(props.widget) + 1, 44, { over: CHOICE })} Icon={GroupsOutlinedIcon} none="Who has the contracts that end and the deals to bill, side by side" has={(data) => peopleLists(data).length > 0}>
        {/* On the tab six are as tall as the chart beside them; without contracts there is no chart. */}
        {(data, stale) => <RenewalPeoplePanel data={data} lists={peopleLists(data)} stale={stale} title={props.name} limit={limitOf(props.widget, props.tab && !data.contracts ? 12 : undefined)} />}
    </Renewals>
);

// ── Tickets ──────────────────────────────────────────────────────────────────

type SupportProps = BuiltInProps & { shape: Shape; none: string; has?: (data: SupportScreenDto) => boolean; children: (data: SupportScreenDto, stale: boolean) => ReactNode };
const Support = ({ name, input, shape, none, has, children }: SupportProps) => (
    <ScreenWidget screen="support" input={input} title={name} shape={shape} Icon={ConfirmationNumberOutlinedIcon} none={none} has={has}>
        {children}
    </ScreenWidget>
);

function TicketsNow(props: BuiltInProps) {
    const { widget, name, input } = props;
    const tiles = partsOf(widget, TICKET_TILES);
    const [picked, setPicked, heard] = usePick<TicketPart>('tickets', input);
    return (
        <Support {...props} shape={{ tiles: tiles.length, height: 114 }} none="Tickets that are late, due soon or with nobody, and how fast they are answered" has={(data) => openTicketTiles(data, tiles).length > 0}>
            {(data, stale) => <TicketTiles data={data} stale={stale} title={name} tiles={tiles} part={partIn(data, picked)} onPart={heard ? setPicked : undefined} />}
        </Support>
    );
}

/** Few people had open tickets when Support was last read on this device. What stands there until it is read again goes by that. */
function useFewBefore(): boolean {
    const [few] = useState(() => {
        const { hidden, short } = shapeBefore('support');
        return [...hidden, ...short].includes('tab-ticket-load');
    });
    return few;
}

function TicketQueue(props: BuiltInProps) {
    const { widget, name, input, tab } = props;
    const few = useFewBefore();
    // On the tab as long as what stands beside it.
    const limit = (people: number) => limitOf(widget, !tab ? undefined : people > FEW ? 8 : 10);
    const [picked, setPicked] = usePick<TicketPart>('tickets', input, true);
    return (
        <Support {...props} shape={listOf(limit(few ? FEW : FEW + 1), 56, { over: GROUP, under: MORE })} none="Open tickets, the most urgent first">
            {(data, stale) => <TicketQueuePanel data={data} stale={stale} title={name} part={partIn(data, picked)} onClear={() => setPicked(null)} limit={limit(data.load.length)} />}
        </Support>
    );
}

/** Nobody's tickets aren't counted once people are picked. */
const partIn = ({ narrowed }: SupportScreenDto, part: TicketPart | null) => (narrowed && part === 'unassigned' ? null : part);

function TicketLoad(props: BuiltInProps) {
    const few = useFewBefore();
    return (
        <Support {...props} shape={listOf(props.tab && few ? FEW : 6, 48)} none="Who has the open tickets, side by side" has={({ load }) => load.length > 0}>
            {(data, stale) => <TicketLoadPanel data={data} stale={stale} title={props.name} limit={limitOf(props.widget)} />}
        </Support>
    );
}

const TicketTrend = (props: BuiltInProps) => (
    <Support {...props} shape={{ height: { xs: 404, md: 462 } }} none="Tickets opened and closed over time">
        {(data, stale) => <TicketTrendPanel data={data} stale={stale} title={props.name} />}
    </Support>
);

const TicketTopics = (props: BuiltInProps) => (
    <Support {...props} shape={listOf(limitOf(props.widget, props.tab ? 9 : undefined), 44, { over: CHOICE })} none="What tickets are about">
        {/* On the tab longer under the load of several people, whose rows it makes up the column with. */}
        {(data, stale) => <TicketTopicsPanel data={data} stale={stale} title={props.name} topic={measureOf(props.widget, TICKET_TOPIC_KEYS)} limit={limitOf(props.widget, props.tab && data.load.length > 1 ? 10 : undefined)} />}
    </Support>
);

// ── The team ─────────────────────────────────────────────────────────────────

type TeamProps = BuiltInProps & { shape: Shape; none: string; has: (data: TeamScreenDto) => boolean; children: (data: TeamScreenDto, stale: boolean) => ReactNode };
const Team = ({ name, input, shape, none, has, children }: TeamProps) => (
    <ScreenWidget screen="team" input={input} title={name} shape={shape} Icon={GroupsOutlinedIcon} none={none} has={has}>
        {children}
    </ScreenWidget>
);

function TeamFigures(props: BuiltInProps) {
    const { widget, name, input } = props;
    const tiles = partsOf(widget, TEAM_TILES);
    const [flag, setFlag, heard] = usePick<TeamFlag>('team', input);
    return (
        <Team {...props} shape={{ tiles: tiles.length, height: 152 }} none="What the team won and did, and what is overdue" has={(data) => openTeamTiles(data, tiles).length > 0}>
            {(data, stale) => <TeamTiles data={data} stale={stale} title={name} tiles={tiles} flag={flag} onFlag={heard ? setFlag : undefined} />}
        </Team>
    );
}

/** Everyone side by side. `filtered`: it can be narrowed to the people with one problem, by itself and by the figures over it. */
function TeamTable({ filtered = false, ...props }: BuiltInProps & { filtered?: boolean }) {
    const { widget, name, input } = props;
    const [flag, setFlag] = usePick<TeamFlag>('team', input, filtered);
    return (
        <Team {...props} shape={listOf(limitOf(widget), 52, { over: COLUMNS, under: MORE })} none="How everyone is doing, side by side" has={({ people }) => people.length > 0}>
            {(data, stale) => <TeamTablePanel data={data} stale={stale} title={name} columns={partsOf(widget, TEAM_COLUMNS)} flag={filtered ? flag : null} onFlag={filtered ? setFlag : undefined} limit={limitOf(widget)} />}
        </Team>
    );
}

/** How each dashlet of the library is drawn. */
export const BUILT_INS: Readonly<Record<BuiltInWidgetKey, ComponentType<BuiltInProps>>> = {
    'today-tiles': MyDay,
    'today-queue': ToDo,
    'next-up': NextUp,
    'week-ahead': ComingUp,
    'my-goals': MyGoals,
    'today-schedule': (props) => <Mine {...props} part="today" Icon={TodayOutlinedIcon} none="Your calls, meetings and follow-ups of the day" />,
    'overdue-work': (props) => <Mine {...props} part="overdue" Icon={AssignmentLateOutlinedIcon} none="Your work that is overdue" />,
    'approvals-waiting': (props) => <Mine {...props} part="approvals" Icon={FactCheckOutlinedIcon} none="Requests that wait for your approval" />,
    'my-tickets': (props) => <Mine {...props} part="tickets" Icon={ConfirmationNumberOutlinedIcon} none="Your open tickets" />,
    'my-renewals': (props) => <Mine {...props} part="renewals" Icon={AutorenewOutlinedIcon} none="Your contracts that end in the next 30 days" />,
    'needs-attention': NeedsAttention,
    'recently-opened': RecentlyOpened,
    'monthly-goals': MonthlyGoals,
    'sales-trend': SalesTrend,
    'sales-pipeline': (props) => (
        <Sales {...props} shape={listOf(9, 44)} none="Open deals by Sales Stage" has={({ pipeline }) => pipeline !== null}>
            {(data, stale) => <PipelinePanel pipeline={data.pipeline!} stale={stale} title={props.name} />}
        </Sales>
    ),
    'deals-to-push': NeedsPush,
    'sales-sources': (props) => <Breakdown {...props} by="sources" none="Where sales come from" />,
    'sales-people': (props) => <Breakdown {...props} by="people" none="Who sales come from" />,
    'sales-categories': (props) => <Breakdown {...props} by="categories" none="What was sold, by product category" />,
    'lead-sources': (props) => <Breakdown {...props} by="sources" none="Where new leads come from" />,
    'product-categories': (props) => <Breakdown {...props} by="categories" none="What was won, by product category" />,
    'renewal-tiles': AboutToSlip,
    'contract-renewals': Contracts,
    'renewal-calendar': RenewalMonths,
    'won-and-billed': NotBilled,
    'renewal-people': RenewalPeople,
    'ticket-tiles': TicketsNow,
    'ticket-queue': TicketQueue,
    'ticket-load': TicketLoad,
    'ticket-trend': TicketTrend,
    'ticket-topics': TicketTopics,
    'team-tiles': TeamFigures,
    'team-table': (props) => <TeamTable {...props} filtered />,
    'team-leaderboard': TeamTable,
    'team-workload': TeamTable,
    'system-health': SystemHealth,
    'signed-in-now': SignedInNow,
};
