'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { SvgIconComponent } from '@mui/icons-material';
import AddCircleOutlinedIcon from '@mui/icons-material/AddCircleOutlined';
import CallOutlinedIcon from '@mui/icons-material/CallOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import EventOutlinedIcon from '@mui/icons-material/EventOutlined';
import EventRepeatOutlinedIcon from '@mui/icons-material/EventRepeatOutlined';
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined';
import MailOutlinedIcon from '@mui/icons-material/MailOutlined';
import { Box } from '@mui/material';
import { BarChart } from '@/components/dashboards/kit/BarChart';
import { dash, staleSx, surface, type, type Sx } from '@/components/dashboards/kit/dash';
import { plural } from '@/components/dashboards/kit/numbers';
import { FailNote, GhostCard } from '@/components/dashboards/kit/States';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { usePulseOverview } from '@/hooks/queries/usePulse';
import type { PulseMe } from '@/types/pulse.types';
import type { PulseOverview, PulseWorkKind } from '@/types/pulseScreens.types';
import { fmtCount, fmtLongDay, fmtShortDay } from '@/utils/formats';
import { TakenIcon } from '../exports/TakenList';
import { TAKEN_KINDS } from '../exports/takenText';
import { Bars } from '../kit/Bars';
import { FigureTile, figureTilesSx } from '../kit/FigureTile';
import { LevelMark } from '../kit/marks';
import { PickBars } from '../kit/PickBars';
import { TeamPill } from '../kit/pills';
import { PulseCard } from '../kit/PulseCard';
import { lengthText } from '../kit/time';
import { PulseFrame } from '../PulseFrame';
import { PulseOff } from '../PulseOff';
import { pulseHref, type PulseTab, type TeamPeriodPick } from '../tabs';
import { PeriodPill } from '../team/PeriodPill';
import { levelsOver } from '../usage/usageText';

export interface OverviewTabProps {
    tabs: readonly PulseTab[];
    me: PulseMe;
    team: string | null;
    period: TeamPeriodPick;
}

/** Pulse › Overview (CRM-730): everybody on one page, each part a press away from the tab that tells who. */
export function OverviewTab({ tabs, me, team, period }: OverviewTabProps) {
    const router = useRouter();
    const { data, isError, error, isPlaceholderData: stale, refetch } = usePulseOverview({ team, ...period }, me.enabled);

    if (!me.enabled) {
        return (
            <PulseFrame tabs={tabs} open="overview">
                <PulseOff me={me} />
            </PulseFrame>
        );
    }
    return (
        <PulseFrame
            tabs={tabs}
            open="overview"
            team={team}
            actions={
                data && (
                    <>
                        <TeamPill teams={data.teams} value={team} onChange={(next) => router.replace(pulseHref('overview', next, period), { scroll: false })} />
                        <PeriodPill value={period} today={data.today} onChange={(next) => router.replace(pulseHref('overview', team, next), { scroll: false })} />
                    </>
                )
            }
        >
            {isError && <FailNote onRetry={() => void refetch()}>{errorMessage(error, 'Couldn’t read the overview.')}</FailNote>}
            {data && !isError && data.people.total === 0 && <Box sx={{ ...surface, ...type.label, color: dash.muted, p: '22px 16px', textAlign: 'center' }}>Nobody reports to this manager.</Box>}
            {data && !isError && data.people.total > 0 && (
                <>
                    <Tiles data={data} stale={stale} />
                    <Box sx={rowSx}>
                        {/* One day has no chart: the other three stand side by side. */}
                        {data.days.length > 1 && <DayChart data={data} stale={stale} onDay={(day) => router.push(pulseHref('team', team, { period: 'custom', from: day, to: day }))} />}
                        <Levels data={data} stale={stale} hrefOf={(level) => pulseHref('usage', team, { ...period, level })} />
                        <Work work={data.work} stale={stale} sx={data.days.length > 1 ? wideSx : narrowSx} />
                        <Taken taken={data.taken} stale={stale} href={pulseHref('exports', team, period)} />
                    </Box>
                </>
            )}
            {!data && !isError && (
                <>
                    <GhostCard height={92} />
                    <Box sx={rowSx}>
                        <GhostCard height={300} sx={wideSx} />
                        <GhostCard height={300} sx={narrowSx} />
                    </Box>
                </>
            )}
        </PulseFrame>
    );
}

const rowSx: Sx = { display: 'flex', flexWrap: 'wrap', gap: { xs: '12px', md: '14px' } };
const wideSx: Sx = { flex: '999 1 620px', maxWidth: '100%' };
const narrowSx: Sx = { flex: '1 1 340px', maxWidth: '100%' };
const Nothing = ({ children }: { children: ReactNode }) => <Box sx={{ ...type.label, color: dash.muted, p: '22px 16px', textAlign: 'center' }}>{children}</Box>;

const sumOf = (work: PulseOverview['work'], kinds: readonly PulseWorkKind[]) => work.reduce((sum, { kind, count }) => sum + (kinds.includes(kind) ? count : 0), 0);

function Tiles({ data: { people, averageSeconds, activeSeconds, work, period, today, since }, stale }: { data: PulseOverview; stale: boolean }) {
    const isToday = period.from === today;
    const oneDay = period.from === period.to;
    return (
        <Box sx={{ ...surface, overflow: 'hidden', ...staleSx(stale) }}>
            <Box sx={{ ...figureTilesSx, borderRight: 0 }}>
                <FigureTile
                    label={isToday ? 'Used the CRM today' : 'Used the CRM'}
                    value={`${fmtCount(people.used)} of ${fmtCount(people.total)}`}
                    note={people.onLeave ? `${fmtCount(people.onLeave)} on leave` : ''}
                    tip={`People who opened the CRM, signed in or changed something${isToday ? ' today so far' : oneDay ? ' that day' : ' on any of these days'}\nOut of everybody whose activity you see`}
                />
                <FigureTile
                    label={oneDay ? 'Active time a person' : 'Active time a person a day'}
                    value={lengthText(averageSeconds)}
                    note={isToday ? 'so far' : ''}
                    tip={`Time spent using the CRM: clicking, typing or scrolling\nThe average of everybody${oneDay ? '' : ' on a working day'}, those who didn’t open it included`}
                />
                <FigureTile label="Active time in all" value={lengthText(activeSeconds)} note={isToday ? 'so far' : ''} tip="The active time of everybody added up" />
                <FigureTile label="Changes made" value={fmtCount(sumOf(work, ['created', 'changed', 'imported']))} note="" tip="Records that were created, changed, deleted or imported" />
            </Box>
            {since && (
                <Box sx={{ ...type.small, color: dash.ink2, p: '8px 18px', borderTop: `1px solid ${dash.line}` }}>
                    Counted from {fmtShortDay(since)}, when Pulse began recording. Exports, PDFs and prints are counted over all the days.
                </Box>
            )}
        </Box>
    );
}

/** Everybody's active time day by day; a day opens Team on it. */
function DayChart({ data: { days, today }, stale, onDay }: { data: PulseOverview; stale: boolean; onDay: (day: string) => void }) {
    const [point, setPoint] = useState<number | null>(null);
    const none = days.every(({ activeSeconds }) => activeSeconds === 0);
    return (
        <PulseCard title="Active time by day" hint="Hours of everybody added up. Press a day to see who did what on it." stale={stale} sx={wideSx}>
            {none ? (
                <Nothing>Nobody was active on these days.</Nothing>
            ) : (
                <Box sx={{ p: '14px 16px 12px' }}>
                    <BarChart
                        label="Active hours by day"
                        height={{ xs: 190, md: 216 }}
                        point={point}
                        onPoint={setPoint}
                        onPick={(index) => onDay(days[index].day)}
                        columns={days.map(({ day, activeSeconds, people }) => {
                            const isToday = day === today;
                            const lines = [`${lengthText(activeSeconds)}${isToday ? ' so far' : ''}`, plural(people, 'person', 'people')];
                            return { key: day, axis: fmtShortDay(day), now: isToday, running: isToday, value: activeSeconds / 3600, tip: [...lines, fmtLongDay(day)].join('\n'), say: `${fmtLongDay(day)}: ${lines.join(', ')}` };
                        })}
                    />
                </Box>
            )}
        </PulseCard>
    );
}

const Count = ({ children }: { children: number }) => (
    <Box component="span" sx={{ fontWeight: 600, color: dash.ink }}>
        {fmtCount(children)}
    </Box>
);

/** How many people are at each level; each opens CRM usage with those people. */
function Levels({ data, stale, hrefOf }: { data: PulseOverview; stale: boolean; hrefOf: (level: keyof PulseOverview['levels']) => string }) {
    const { levels, people, period, today } = data;
    const judged = Object.values(levels).reduce((sum, count) => sum + count, 0);
    const others = people.total - judged;
    const when = period.from === today ? 'today so far' : period.from === period.to ? 'that day' : 'on an average working day';
    return (
        <PulseCard title="How much people use it" hint={`By their active time ${when}. Press a level to see who.`} stale={stale} sx={narrowSx}>
            {judged === 0 ? (
                <Nothing>{period.from === period.to ? 'This was a day off.' : 'No working day is over yet.'}</Nothing>
            ) : (
                <PickBars
                    rows={levelsOver(data).map(({ key, label, range, tip }) => ({
                        key,
                        href: hrefOf(key),
                        mark: <LevelMark level={key} size={14} />,
                        label,
                        figure: (
                            <>
                                <Box component="span" sx={{ fontSize: '0.75rem', color: dash.muted, whiteSpace: 'nowrap' }}>
                                    {range}
                                </Box>
                                <Box component="span" sx={{ minWidth: 28, textAlign: 'right' }}>
                                    <Count>{levels[key]}</Count>
                                </Box>
                            </>
                        ),
                        share: levels[key] / judged,
                        tip: `${plural(levels[key], 'person', 'people')}\n${tip}`,
                    }))}
                />
            )}
            {judged > 0 && others > 0 && <Box sx={{ ...type.small, color: dash.ink2, px: '16px', pb: '12px' }}>{plural(others, 'person', 'people')} on leave or away on all of it.</Box>}
        </PulseCard>
    );
}

const WORK: Readonly<Record<PulseWorkKind, { label: string; Icon: SvgIconComponent }>> = {
    created: { label: 'Records created', Icon: AddCircleOutlinedIcon },
    changed: { label: 'Changes to records', Icon: EditOutlinedIcon },
    imported: { label: 'Records imported', Icon: FileUploadOutlinedIcon },
    followUps: { label: 'Follow-ups made', Icon: EventRepeatOutlinedIcon },
    calls: { label: 'Calls', Icon: CallOutlinedIcon },
    meetings: { label: 'Meetings and visits', Icon: EventOutlinedIcon },
    emails: { label: 'Emails sent', Icon: MailOutlinedIcon },
};

function Work({ work, stale, sx }: { work: PulseOverview['work']; stale: boolean; sx: Sx }) {
    return (
        <PulseCard title="What got done" hint="Everybody’s work added up, the most first." stale={stale} sx={sx}>
            <Bars
                empty="Nothing was done on these days."
                text={fmtCount}
                rows={work.map(({ kind, count, people }) => {
                    const { label, Icon } = WORK[kind];
                    return {
                        key: kind,
                        mark: <Icon aria-hidden sx={{ fontSize: 17, flexShrink: 0, color: dash.ink2 }} />,
                        label: (
                            <>
                                {label}
                                <Box component="span" sx={{ ml: '8px', fontSize: '0.75rem', color: dash.muted }}>
                                    by {plural(people, 'person', 'people')}
                                </Box>
                            </>
                        ),
                        value: count,
                    };
                })}
            />
        </PulseCard>
    );
}

function Taken({ taken, stale, href }: { taken: PulseOverview['taken']; stale: boolean; href: string }) {
    const most = Math.max(1, ...Object.values(taken));
    return (
        <PulseCard title="What left the CRM" hint="Exported files, PDFs of records and printed pages. Press one to see who took what." stale={stale} sx={narrowSx}>
            <PickBars rows={TAKEN_KINDS.map(({ key, label, tip }) => ({ key, href, mark: <TakenIcon kind={key} />, label, figure: <Count>{taken[key]}</Count>, share: taken[key] / most, tip }))} />
        </PulseCard>
    );
}
