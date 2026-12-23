'use client';

// TEMPORARY: a look at the dashboard kit with sample data while the dashboards are being rebuilt. Deleted with the work.
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import AssignmentLateOutlinedIcon from '@mui/icons-material/AssignmentLateOutlined';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import EventOutlinedIcon from '@mui/icons-material/EventOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import { Box, Button } from '@mui/material';
import { DashboardPage } from '@/components/dashboards/DashboardPage';
import { EVERYONE } from '@/components/dashboards/filters/dashboardFilters';
import { PeoplePill } from '@/components/dashboards/filters/PeoplePill';
import { PeriodPill } from '@/components/dashboards/filters/PeriodPill';
import { BarChart } from '@/components/dashboards/kit/BarChart';
import { Bullet } from '@/components/dashboards/kit/Bullet';
import { Card, LegendItem, Segmented, Swatch } from '@/components/dashboards/kit/Card';
import { barColumns, totalColumns } from '@/components/dashboards/kit/columns';
import { dash, hatch, surface, type } from '@/components/dashboards/kit/dash';
import { Delta } from '@/components/dashboards/kit/Delta';
import { MetricStrip, MetricTile } from '@/components/dashboards/kit/MetricStrip';
import { RankList } from '@/components/dashboards/kit/RankList';
import { SplitBar } from '@/components/dashboards/kit/SplitBar';
import { EmptyNote, FailNote, GhostCard } from '@/components/dashboards/kit/States';
import { StatTile } from '@/components/dashboards/kit/Tiles';
import { TickBar } from '@/components/dashboards/kit/TickBar';
import { TipLayer } from '@/components/dashboards/kit/TipLayer';
import { TotalChart } from '@/components/dashboards/kit/TotalChart';
import { RecordRows } from '@/components/dashboards/records/RecordRows';
import { RecordsDesk } from '@/components/dashboards/records/RecordsDesk';
import { DashboardTabs } from '@/components/dashboards/shell/DashboardTabs';
import { MoreMenu, UpdatedPill } from '@/components/dashboards/shell/PagePills';
import type { Period, PeopleChoice } from '@/types/dashboard.types';
import type { BucketDto, PersonDto, RecordRowDto } from '@/types/dashboardScreens.types';

const TODAY = '2026-12-22';
const day = (n: number, month = '12') => `2026-${month}-${String(n).padStart(2, '0')}`;
const buckets: BucketDto[] = Array.from({ length: 31 }, (_, i) => ({ from: day(i + 1), to: day(i + 1), state: i < 21 ? 'done' : i === 21 ? 'running' : 'ahead', before: i < 30 ? { from: day(i + 1, '11'), to: day(i + 1, '11') } : null }));
const wave = (scale: number, shift: number) => buckets.map((_, i) => (i > 21 ? null : Math.round(((Math.sin(i * 0.9 + shift) + 1.1) * scale + (i % 6 === 0 ? 0 : scale * 0.6)) * (i % 7 === 5 ? 0 : 1))));
const before = (scale: number) => buckets.map((b, i) => (b.before ? Math.round((Math.cos(i * 0.7) + 1.2) * scale) : null));
const sum = (list: (number | null)[]) => list.reduce<number>((total, value) => total + (value ?? 0), 0);
const person = (name: string, away = false): PersonDto => ({ username: name.toLowerCase().replace(' ', '.'), name, photoUrl: null, away });
const PEOPLE = { seesOthers: true, team: 4, users: ['Asha Rao', 'Farhan Ali', 'Karan Bhatt', 'Meera Nair'].map((name) => ({ username: name, name })) };
const METRICS = [
    { key: 'won', label: 'Won', money: true, hue: 'money' as const, series: { values: wave(210000, 0), previous: before(160000) }, tip: 'Grand Total of the deals won, by Closed Won On' },
    { key: 'leads', label: 'New leads', series: { values: wave(5, 1), previous: before(4) }, tip: 'Leads by the day they were created' },
    { key: 'opportunities', label: 'Opportunities', series: { values: wave(3, 2), previous: before(3) }, tip: 'Opportunities by the day they were created' },
    { key: 'quotations', label: 'Quotations', series: { values: wave(2, 3), previous: before(2) }, tip: 'Quotations made, revisions left out' },
    { key: 'deals', label: 'Deals won', series: { values: wave(1, 0), previous: before(1) }, tip: 'How many deals were won' },
];
const row = (over: Partial<RecordRowDto>): RecordRowDto => ({ key: String(over.title), module: 'opportunities', id: 'x', title: 'Row', detail: null, type: null, owner: person('Asha Rao'), amount: null, at: null, day: null, state: null, tone: 'plain', contact: null, actions: [], ...over });
const ROWS: RecordRowDto[] = [
    row({ title: 'Call Ravi about the revised quote', module: 'activities', type: 'Call', detail: 'Greenfield Agro Industries', at: '2026-12-19T05:00:00Z', state: 'late', tone: 'bad', contact: { name: 'Ravi', phone: '9812345670' }, actions: ['done', 'move'] }),
    row({ title: 'TKT-0231 Pump trips on start', module: 'tickets', detail: 'Sunrise Textiles Private Limited · Breakdown', owner: null, at: '2026-12-22T12:00:00Z', state: 'due', tone: 'warn', actions: ['take', 'assign'] }),
    row({ title: 'Solar pump upgrade for the Nashik plant', detail: 'OPP-0098 · Proposal', amount: 1845000, day: '2026-12-01', state: 'quiet', tone: 'warn', contact: { name: 'Leela', phone: '9812345671' }, actions: ['plan'] }),
    row({ title: 'Annual maintenance 2026', module: 'contracts', detail: 'CON-0044 · Kaveri Dairy', amount: 240000, day: '2027-01-04', state: 'ends', tone: 'warn', owner: person('Karan Bhatt', true), actions: ['plan'] }),
    row({ title: 'Discount above 15% on QUO-0311', module: 'approvals', detail: 'Asked by Farhan Ali', at: '2026-12-21T06:00:00Z', state: 'waits', actions: ['review'] }),
];

function Gallery() {
    const [metric, setMetric] = useState('won');
    const [point, setPoint] = useState<number | null>(null);
    const [mode, setMode] = useState<'day' | 'total'>('day');
    const [part, setPart] = useState<string | null>(null);
    const [filter, setFilter] = useState<string | null>('late');
    const [people, setPeople] = useState<PeopleChoice>(EVERYONE);
    const [period, setPeriod] = useState<Period | null>({ preset: 'this_month' });
    const chosen = METRICS.find((m) => m.key === metric)!;
    const money = Boolean(chosen.money);
    const of = { period: { unit: 'day' as const, buckets }, today: TODAY, series: chosen.series, money };
    const goal = { target: 6000000, actual: 3900000, expected: 4258064, people: 4 };
    const four = { display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' }, gap: { xs: '12px', md: '16px' } };
    return (
        <Box component="main" sx={{ maxWidth: 1688, mx: 'auto', p: { xs: '12px', md: '24px' }, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: { xs: '12px', md: '16px' } }}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                <DashboardTabs
                    screens={(['Today', 'Sales', 'Support', 'Team', 'Renewals'] as const).map((name) => ({ key: name.toLowerCase() as 'today', name, people: true, period: true, tv: true }))}
                    saved={[{ id: 'a', name: 'My board', scope: 'personal', canEdit: true, isHome: false }, { id: 'starter', name: 'Standard reports', scope: 'starter', canEdit: false, isHome: false }]}
                    homeId="today"
                    open="sales"
                    name="Sales"
                    carry=""
                    onNew={() => undefined}
                />
                <Box sx={{ ml: 'auto', order: { xs: 1, sm: 0 } }}>
                    <UpdatedPill />
                </Box>
                <Box sx={{ order: { xs: 2, sm: 0 }, display: 'flex', gap: '8px', flex: { xs: '1 1 100%', sm: '0 1 auto' }, minWidth: 0 }}>
                    <PeoplePill people={PEOPLE} value={people} onChange={setPeople} />
                    <PeriodPill value={period} opensOn="this_month" today={TODAY} max={TODAY} onChange={setPeriod} />
                </Box>
                <Box sx={{ order: { xs: 1, sm: 0 } }}>
                    <MoreMenu items={[{ label: 'Customize', Icon: EventOutlinedIcon, onClick: () => undefined }, { label: 'Reduce motion', Icon: EventOutlinedIcon, checked: true, onClick: () => undefined }, { label: 'Delete', Icon: EventOutlinedIcon, danger: true, apart: true, onClick: () => undefined }]} />
                </Box>
            </Box>
            <FailNote onRetry={() => undefined}>Couldn’t refresh. These are the numbers from 14:32.</FailNote>
            <Box sx={four}>
                <StatTile label="Late" Icon={AssignmentLateOutlinedIcon} value={7} tone="bad" note="oldest 12d" tip="Overdue work and tickets past their time" onPress={() => setFilter(filter === 'late' ? null : 'late')} pressed={filter === 'late'} />
                <StatTile label="Today" Icon={EventOutlinedIcon} value="3 / 9" tip="Done of what is planned for today" onPress={() => setFilter('today')} pressed={filter === 'today'}>
                    <TickBar share={3 / 9} height={18} />
                </StatTile>
                <StatTile label="Tickets" Icon={ConfirmationNumberOutlinedIcon} value={14} tone="warn" note="2 late" tip="Open tickets assigned to you" onPress={() => setFilter('tickets')} pressed={filter === 'tickets'} />
                <StatTile label="Approvals" Icon={FactCheckOutlinedIcon} value={0} note="none waiting" tip="Requests that wait for your decision" onPress={() => setFilter('approvals')} pressed={filter === 'approvals'} />
            </Box>
            <Box component="section" sx={{ ...surface, overflow: 'hidden' }}>
                <MetricStrip label="Sales" columns={5}>
                    {METRICS.map((m) => (
                        <MetricTile key={m.key} label={m.label} money={m.money} hue={m.hue} value={sum(m.series.values)} previous={sum(m.series.previous.slice(0, 22))} against="1–22 Nov" history={m.series.values} goal={m.key === 'won' ? goal : null} tip={m.tip} selected={m.key === metric} onSelect={() => setMetric(m.key)}
                            point={m.key === metric && point !== null && m.series.values[point] !== null ? { label: `${point + 1} Dec`, value: m.series.values[point]!, previous: m.series.previous[point] } : null} />
                    ))}
                </MetricStrip>
                <Box sx={{ borderTop: `1px solid ${dash.line}`, p: { xs: '14px', md: '16px 20px 18px' } }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
                        <Segmented label="Draw as" items={[{ key: 'day', label: 'Each day' }, { key: 'total', label: 'Running total' }]} value={mode} onChange={setMode} />
                        <Box sx={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
                            <LegendItem mark={<Swatch sx={{ backgroundColor: money ? dash.money : dash.accent }} />}>1–22 Dec</LegendItem>
                            <LegendItem mark={<Swatch sx={{ backgroundColor: dash.track }} />}>November</LegendItem>
                        </Box>
                    </Box>
                    {mode === 'day' ? <BarChart label={chosen.label} columns={barColumns(of)} money={money} hue={money ? 'money' : 'accent'} point={point} onPoint={setPoint} onPick={() => undefined} /> : <TotalChart label={chosen.label} columns={totalColumns(of)} money={money} hue={money ? 'money' : 'accent'} goal={money ? goal : null} point={point} onPoint={setPoint} onPick={() => undefined} />}
                </Box>
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(3, minmax(0, 1fr))' }, gap: { xs: '12px', md: '16px' }, alignItems: 'start' }}>
                <Card title="Sources" aside={<Segmented label="By" items={[{ key: 'a', label: 'Source' }, { key: 'b', label: 'Category', count: 5 }]} value="a" onChange={() => undefined} />}>
                    <RankList rows={[['India Mart', 1240000, 900000], ['Referral', 820000, null], ['Website', 410000, 610000], ['', 90000, 0], ['Exhibition', 700, 0]].map(([label, value, previous]) => ({ key: String(label), label: String(label), value: Number(value), previous: previous === null ? null : Number(previous), person: null }))} total={2560700} money hue="money" onPick={() => undefined} empty="Where the deals came from" />
                </Card>
                <Card title="People">
                    <RankList rows={[person('Asha Rao'), person('Farhan Ali'), person('Karan Bhatt', true), person('A very long name that has to be cut short')].map((p, i) => ({ key: p.username, label: p.name, value: 24 - i * 7, previous: 10 + i, person: p }))} total={60} onPick={() => undefined} empty="Who added them" />
                </Card>
                <Card title="Deltas" figure="8 kinds">
                    <Box sx={{ display: 'grid', gap: '10px', justifyItems: 'start' }}>
                        <Delta value={113} previous={100} against="1–22 Nov" />
                        <Delta value={80} previous={100} against="1–22 Nov" />
                        <Delta value={80} previous={100} more="bad" against="1–22 Nov" />
                        <Delta value={100} previous={100} against="1–22 Nov" />
                        <Delta value={9} previous={3} against="1–22 Nov" />
                        <Delta value={90000} previous={300} more="neutral" />
                        {[0.4, 0.75, 1.2].map((share) => (
                            <Box key={share} sx={{ width: 220 }}>
                                <Bullet value={share * 100} target={100} expected={71} max={130} behind={share < 0.6} hue="money" />
                            </Box>
                        ))}
                    </Box>
                </Card>
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 7fr) minmax(0, 5fr)' }, gap: { xs: '12px', md: '16px' }, alignItems: 'start' }}>
                <Card title="Queue" figure="5 of 34" flush>
                    <RecordRows label="Queue" rows={ROWS} lead="kind" asOf="2026-12-22T09:00:00Z" today={TODAY} amounts groupOf={(r) => (r.state === 'late' ? 'Late' : r.state === 'waits' ? 'Waiting' : 'Today')} />
                </Card>
                <Card title="Contracts" figure="23 · ₹84.2L">
                    <SplitBar
                        label="Contracts by when they end"
                        noun="contract"
                        value={part}
                        onChange={setPart}
                        parts={[
                            { key: 'ended', label: 'Ended', amount: 620000, count: 3, fill: hatch(dash.bad) },
                            { key: 'd30', label: '30 days', amount: 2400000, count: 8, fill: dash.warn, note: '2 without a value' },
                            { key: 'd60', label: '31–60', amount: 3100000, count: 7, fill: dash.money },
                            { key: 'd90', label: '61–90', amount: 2300000, count: 5, fill: dash.prev },
                        ]}
                    />
                </Card>
                <Box sx={surface}>
                    <EmptyNote Icon={InsightsOutlinedIcon} title="Won, leads and quotations over time">
                        <Button variant="contained">New lead</Button>
                    </EmptyNote>
                </Box>
                <GhostCard height={300} rows={4} />
            </Box>
            <Box sx={type.small}>end</Box>
        </Box>
    );
}

function Preview() {
    const params = useSearchParams();
    if (params.get('kit') === null) return <DashboardPage id={params.get('id')} tv={params.get('tv') === '1'} />;
    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: dash.page }}>
            <TipLayer>
                <RecordsDesk filters={{ people: EVERYONE, period: { preset: 'all' } }} today={TODAY}>
                    <Gallery />
                </RecordsDesk>
            </TipLayer>
        </Box>
    );
}

export default function Page() {
    return (
        <Suspense>
            <Preview />
        </Suspense>
    );
}
