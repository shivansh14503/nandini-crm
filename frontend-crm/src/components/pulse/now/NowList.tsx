'use client';

import type { ReactNode } from 'react';
import CallOutlinedIcon from '@mui/icons-material/CallOutlined';
import EventOutlinedIcon from '@mui/icons-material/EventOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import { Box } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { dash, ellipsis, focusRing, HOVER, srOnly, stillSx, tint, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import type { PulseBusyKind, PulseNow, PulseNowRow } from '@/types/pulseScreens.types';
import { DayStrip, HourAxis } from '../kit/DayStrip';
import { StateMark, WarnChip } from '../kit/marks';
import { GoalMeter } from '../kit/GoalMeter';
import { goalLines } from '../kit/goals';
import { PersonName } from '../kit/PersonName';
import { RecordName } from '../kit/RecordName';
import { lengthText } from '../kit/time';
import { nowWords, stripOf } from './nowText';
import { RemindButton } from './RemindButton';

export interface NowListProps {
    data: Pick<PulseNow, 'asOf' | 'day' | 'hours'>;
    rows: readonly PulseNowRow[];
    /** The query of this screen, for the way back from a person's day. */
    back: string;
    /** The viewer: nobody reminds themselves. */
    self: string;
    /** The person a reminder is being sent to. */
    sending: string | null;
    onRemind: (username: string) => void;
}

const BUSY_ICONS = { call: CallOutlinedIcon, meeting: EventOutlinedIcon, visit: PlaceOutlinedIcon } as const satisfies Record<PulseBusyKind, unknown>;
const small: Sx = { fontSize: '0.75rem', color: dash.ink2, ...ellipsis };
const flaggedSx = (row: PulseNowRow): Sx => (row.flags.length ? { backgroundColor: tint(dash.warn, 6) } : {});

/** What somebody is doing now. */
function Now({ row, data }: { row: PulseNowRow; data: NowListProps['data'] }) {
    const { kind, main, record, sub, time, tip } = nowWords(row, data);
    const BusyIcon = row.busy && BUSY_ICONS[row.busy.kind];
    return (
        <Box data-tip={tip || undefined} sx={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0, minHeight: 24 }}>
            {kind === 'missing' || kind === 'idle' ? (
                <WarnChip dashed={kind === 'missing'}>{main}</WarnChip>
            ) : (
                <>
                    {BusyIcon && kind === 'busy' ? <BusyIcon aria-hidden sx={{ fontSize: 14, color: dash.ink2, flexShrink: 0 }} /> : <StateMark mark={row.state} />}
                    <Box component="span" sx={{ fontWeight: 500, color: dash.ink2, ...ellipsis, flexShrink: record ? 1 : 0 }}>
                        {record ? <RecordName record={record} /> : main}
                    </Box>
                </>
            )}
            {sub && (
                <Box component="span" sx={{ ...small, flex: 1 }}>
                    {sub}
                </Box>
            )}
            {time && (
                <Box component="span" sx={{ ...small, ...tnum, ml: 'auto', flexShrink: 0 }}>
                    {time}
                </Box>
            )}
        </Box>
    );
}

/** Late work, and work that often isn't done on time; `plain` also for late work that is no reason to worry yet. */
function DueNote({ row: { flags, due, onTime }, plain = true }: { row: PulseNowRow; plain?: boolean }) {
    if (flags.includes('late')) return <WarnChip tip={onTime === null ? undefined : `${onTime}% on time over the last working days`}>{due.late} late</WarnChip>;
    if (flags.includes('slipping')) return <WarnChip tip="Done on time over the last working days">{onTime}% on time</WarnChip>;
    return plain && due.late > 0 ? <Box component="span" sx={{ fontSize: '0.75rem', color: dash.ink2, whiteSpace: 'nowrap' }}>{due.late} late</Box> : null;
}

const DueCount = ({ row: { due } }: { row: PulseNowRow }) =>
    due.total > 0 ? (
        <Box component="span" sx={{ whiteSpace: 'nowrap', color: dash.ink2, ...tnum }}>
            <Box component="span" sx={{ fontWeight: 600, color: dash.ink }}>
                {due.done}
            </Box>{' '}
            of {due.total}
        </Box>
    ) : null;

/** How much of today's goals is reached. */
const GoalShare = ({ row: { goals } }: { row: PulseNowRow }) =>
    goals && (
        <Box component="span" data-tip={goalLines(goals)} tabIndex={0} sx={{ display: 'inline-flex', alignItems: 'center', gap: '7px', borderRadius: '5px', whiteSpace: 'nowrap', color: dash.ink2, ...tnum, ...focusRing }}>
            <GoalMeter share={goals.share / 100} sx={{ width: 34 }} />
            {goals.share}%
        </Box>
    );

/** For who needs attention, and who was just reminded. */
function Remind({ row, self, sending, onRemind }: { row: PulseNowRow } & Pick<NowListProps, 'self' | 'sending' | 'onRemind'>) {
    const { username, name } = row.person;
    if (username === self || (row.flags.length === 0 && row.remindedAt === null)) return null;
    return <RemindButton name={name} remindedAt={row.remindedAt} sending={sending === username} onRemind={() => onRemind(username)} />;
}

/** The goals have a column once somebody has one. */
const columnsOf = (goals: boolean) => (goals ? 'minmax(150px, .85fr) minmax(220px, 1.6fr) minmax(190px, 2.1fr) 58px 78px 128px 84px' : 'minmax(150px, .85fr) minmax(250px, 1.6fr) minmax(220px, 2.1fr) 58px 128px 84px');
const rowSx: Sx = { display: 'grid', alignItems: 'center', columnGap: '14px', pl: '16px', pr: '12px' };
const Cell = ({ children, sx }: { children?: ReactNode; sx?: Sx }) => (
    <Box role="cell" sx={{ minWidth: 0, ...sx }}>
        {children}
    </Box>
);
const Head = ({ children, tip, sx }: { children: ReactNode; tip?: string; sx?: Sx }) => (
    <Box role="columnheader" data-tip={tip} sx={{ minWidth: 0, ...sx }}>
        {children}
    </Box>
);

/** Everybody in one table: a line each. */
export function NowTable({ data, rows, back, ...remind }: NowListProps) {
    const withGoals = rows.some((row) => row.goals !== null);
    const gridTemplateColumns = columnsOf(withGoals);
    return (
        <Box sx={{ position: 'relative', overflowX: 'auto' }}>
            <Box role="table" aria-label="Everyone today" sx={{ minWidth: withGoals ? 1020 : 980, fontSize: '0.8125rem' }}>
                <Box role="row" sx={{ ...rowSx, gridTemplateColumns, minHeight: 30, ...type.small, color: dash.ink2 }}>
                    <Head>Person</Head>
                    <Head tip="What they have open at this moment, and for how long">Doing now</Head>
                    <Head>
                        <Box component="span" sx={srOnly}>
                            The day
                        </Box>
                        <HourAxis hours={data.hours} />
                    </Head>
                    <Head tip={'Active time today\nHow long they used the CRM: clicking, typing or scrolling'} sx={{ textAlign: 'right' }}>
                        Active
                    </Head>
                    {withGoals && (
                        <Head tip={'Today’s goals\nHow much of their goals for calls, meetings and follow-ups is done'} sx={{ textAlign: 'right' }}>
                            Goals
                        </Head>
                    )}
                    <Head tip={'Done of what is due today\nFollow-ups, tasks, calls, meetings and tickets\nLate: not done, and past its date'} sx={{ textAlign: 'right' }}>
                        Due today
                    </Head>
                    <Head>
                        <Box component="span" sx={srOnly}>
                            Remind
                        </Box>
                    </Head>
                </Box>
                {rows.map((row) => (
                    <Box
                        key={row.person.username}
                        role="row"
                        sx={{ ...rowSx, gridTemplateColumns, minHeight: 38, overflow: 'hidden', borderTop: `1px solid ${dash.line}`, ...flaggedSx(row), transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: row.flags.length ? tint(dash.warn, 11) : tint(dash.accent, 5) }, ...stillSx }}
                    >
                        <Cell>
                            <Box data-tip={`${row.person.name}\n${row.person.role}`} sx={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
                                <UserAvatar name={row.person.name} photoUrl={row.person.photoUrl} size={24} />
                                <PersonName person={row.person} back={back} />
                            </Box>
                        </Cell>
                        <Cell>
                            <Now row={row} data={data} />
                        </Cell>
                        <Cell>
                            <DayStrip {...stripOf(row, data)} bleed={12} />
                        </Cell>
                        <Cell sx={{ textAlign: 'right', whiteSpace: 'nowrap', color: row.activeSeconds ? dash.ink2 : dash.muted, ...tnum }}>{lengthText(row.activeSeconds)}</Cell>
                        {withGoals && (
                            <Cell sx={{ textAlign: 'right' }}>
                                <GoalShare row={row} />
                            </Cell>
                        )}
                        <Cell>
                            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px' }}>
                                <DueNote row={row} />
                                <DueCount row={row} />
                            </Box>
                        </Cell>
                        <Cell sx={{ textAlign: 'right' }}>
                            <Remind row={row} {...remind} />
                        </Cell>
                    </Box>
                ))}
            </Box>
        </Box>
    );
}

/** The same on a phone: a block each. */
export function NowBlocks({ data, rows, back, ...remind }: NowListProps) {
    return (
        <Box component="ul" aria-label="Everyone today" sx={{ listStyle: 'none', m: 0, p: 0, fontSize: '0.8125rem' }}>
            {rows.map((row) => (
                <Box component="li" key={row.person.username} sx={{ p: '11px 14px', '&:not(:first-of-type)': { borderTop: `1px solid ${dash.line}` }, ...flaggedSx(row) }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                                <PersonName person={row.person} back={back} sx={{ flex: 1, fontSize: '0.875rem' }} />
                                <DueCount row={row} />
                            </Box>
                            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 8px', mt: '2px' }}>
                                <Box sx={{ flex: '1 1 auto', minWidth: 0, maxWidth: '100%' }}>
                                    <Now row={row} data={data} />
                                </Box>
                                <GoalShare row={row} />
                                <DueNote row={row} />
                            </Box>
                        </Box>
                        <Remind row={row} {...remind} />
                    </Box>
                    {row.state !== 'leave' && (
                        <Box sx={{ mt: '9px' }}>
                            <DayStrip {...stripOf(row, data)} height={10} />
                        </Box>
                    )}
                </Box>
            ))}
        </Box>
    );
}
