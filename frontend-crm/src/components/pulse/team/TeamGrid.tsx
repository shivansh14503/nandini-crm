'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Box } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { LegendItem, Segmented, Swatch } from '@/components/dashboards/kit/Card';
import { dash, ellipsis, focusRing, HOVER, plainButton, srOnly, stillSx, tint, tnum, type, wash, type Sx } from '@/components/dashboards/kit/dash';
import { daysText } from '@/components/dashboards/kit/numbers';
import type { PulseCell, PulseDays, PulseTeamRow, PulseTeamWork, PulseWork } from '@/types/pulseScreens.types';
import { fmtShortDay } from '@/utils/formats';
import { goalLines } from '../kit/goals';
import { PersonName } from '../kit/PersonName';
import { PulseCard } from '../kit/PulseCard';
import { lengthText } from '../kit/time';
import { RemindButton } from '../now/RemindButton';
import { personHref } from '../tabs';

type Show = 'onTime' | 'active';
const SHOWS = [
    { key: 'onTime', label: 'Done on time' },
    { key: 'active', label: 'Active time' },
] as const satisfies readonly { key: Show; label: string }[];
const SHOWS_TODAY = [{ key: 'onTime', label: 'Done so far' }, SHOWS[1]] as const;

// ── What a cell looks like ───────────────────────────────────────────────────

/** From this share on, and how deep its blue is. Below the limit of the settings a cell is a warning instead. */
const BANDS = [
    { from: 90, tint: 34 },
    { from: 80, tint: 20 },
    { from: 0, tint: 9 },
] as const;
const bandsAbove = (below: number | null) => BANDS.filter((band, i) => i === 0 || BANDS[i - 1].from > (below ?? 0)).map((band) => ({ ...band, from: Math.max(band.from, below ?? 0) }));
const shareOf = ({ total, onTime }: PulseCell) => (total ? Math.round((100 * onTime) / total) : null);

const warnSx: Sx = { backgroundColor: tint(dash.warn, 22), color: dash.warnText, fontWeight: 700, textDecoration: 'underline' };
const openSx: Sx = { border: `1px solid ${dash.lineStrong}`, color: dash.ink2 };
const awaySx: Sx = { border: `1px dashed ${dash.lineStrong}` };

interface CellLook {
    text: string;
    tip: string;
    sx: Sx;
}

/** What one cell says and how. Today's work isn't judged before the day is over. */
function cellLook(cell: PulseCell, column: PulseDays, show: Show, { today, onTimeBelow, longest }: { today: string; onTimeBelow: number | null; longest: number }): CellLook {
    const days = daysText(column, today);
    if (cell.away) return { text: '', tip: `On leave\n${days}`, sx: awaySx };
    if (show === 'active') {
        const { activeSeconds } = cell;
        if (!activeSeconds) return { text: '–', tip: `Not in the CRM\n${days}`, sx: { color: dash.muted } };
        return { text: `${(activeSeconds / 3600).toFixed(1)}h`, tip: `Active ${lengthText(activeSeconds)}${column.from === column.to ? '' : ' a day'}\n${days}`, sx: { backgroundColor: tint(dash.accent, 6 + Math.round((28 * activeSeconds) / longest)) } };
    }
    const share = shareOf(cell);
    if (share === null) return { text: '–', tip: `Nothing ${column.from === today ? 'is' : 'was'} due\n${days}`, sx: { color: dash.muted } };
    if (column.from === today) return { text: `${cell.onTime} of ${cell.total}`, tip: `${cell.onTime} of ${cell.total} done so far today\nThe day isn’t over, so there is no % yet`, sx: openSx };
    const tip = `${share}% on time\n${cell.onTime} of the ${cell.total} due were done on time\n${days}`;
    if (onTimeBelow !== null && share < onTimeBelow) return { text: `${share}%`, tip, sx: warnSx };
    return { text: `${share}%`, tip, sx: { backgroundColor: tint(dash.accent, bandsAbove(onTimeBelow).find((band) => share >= band.from)?.tint ?? 9) } };
}

const cellSx: Sx = { display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', height: 32, borderRadius: '8px', fontSize: '0.78rem', fontWeight: 500, color: dash.ink2, whiteSpace: 'nowrap', ...tnum };

// ── Sorting ──────────────────────────────────────────────────────────────────

type SortKey = 'name' | keyof PulseWork;
const valueOf = (row: PulseTeamRow, key: Exclude<SortKey, 'name'>) => (key === 'goals' ? row.goals?.share : row[key]) ?? -1;

function sorted(rows: readonly PulseTeamRow[], { key, down }: { key: SortKey; down: boolean }): PulseTeamRow[] {
    const byName = (a: PulseTeamRow, b: PulseTeamRow) => a.person.name.localeCompare(b.person.name);
    return [...rows].sort((a, b) => (key === 'name' ? byName(a, b) * (down ? -1 : 1) : (valueOf(b, key) - valueOf(a, key)) * (down ? 1 : -1) || byName(a, b)));
}

// ── The table ────────────────────────────────────────────────────────────────

const cell: Sx = { p: '0 3px', height: 42, borderTop: `1px solid ${dash.line}`, transition: `background-color ${HOVER}` };
const number: Sx = { ...cell, textAlign: 'right', px: '8px', whiteSpace: 'nowrap', color: dash.ink2, ...tnum };
/** The names stay in view while the days scroll. */
const pinned: Sx = { position: 'sticky', left: 0, zIndex: 1, textAlign: 'left', pl: '16px', pr: '10px', borderRight: { xs: `1px solid ${dash.line}`, lg: 0 } };

export interface TeamGridProps {
    data: PulseTeamWork;
    stale: boolean;
    /** The query of this screen, for the way back from a person's day. */
    back: string;
    /** The viewer: nobody reminds themselves. */
    self: string;
    sending: string | null;
    onRemind: (username: string) => void;
}

/** Everybody's days beside each other, and what they got done. */
export function TeamGrid({ data, stale, back, self, sending, onRemind }: TeamGridProps) {
    const { people, columns, total, today, onTimeBelow } = data;
    const [show, setShow] = useState<Show>('onTime');
    const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({ key: 'name', down: false });
    const look = { today, onTimeBelow, longest: Math.max(1, ...people.flatMap((row) => row.cells.map((one) => one.activeSeconds))) };
    const withBusy = total.calls !== null;
    const withGoals = total.goals !== null;
    const single = columns.every(({ from, to }) => from === to);
    /** Today alone has no share on time yet: the boxes say what is done so far. */
    const onlyToday = data.period.from === today;

    const head = (key: SortKey, label: string, tip: string, sx: Sx = {}) => {
        const on = sort.key === key;
        return (
            <Box component="th" scope="col" aria-sort={on ? (sort.down ? 'descending' : 'ascending') : 'none'} sx={{ p: 0, px: '8px', textAlign: 'right', fontWeight: 'inherit', ...sx }}>
                <Box
                    component="button"
                    type="button"
                    data-tip={`${tip}\nPress to sort by it`}
                    // Names from A, numbers from the most.
                    onClick={() => setSort({ key, down: on ? !sort.down : key !== 'name' })}
                    sx={{ ...plainButton, display: 'inline-flex', alignItems: 'center', gap: '3px', minHeight: 32, borderRadius: '5px', whiteSpace: 'nowrap', color: on ? dash.ink : 'inherit', fontWeight: on ? 600 : 'inherit', '&:hover': { color: 'var(--crm-text-blue-700)' }, ...focusRing }}
                >
                    {label}
                    {on && <span aria-hidden>{sort.down ? '↓' : '↑'}</span>}
                </Box>
            </Box>
        );
    };
    const figures = (row: PulseWork, sx: Sx = {}): ReactNode => (
        <>
            {!onlyToday && (
                <Box component="td" sx={{ ...number, fontWeight: 600, color: dash.ink, ...sx }}>
                    {row.onTime === null ? '–' : `${row.onTime}%`}
                </Box>
            )}
            {withGoals && (
                <Box component="td" data-tip={row.goals ? `${goalLines(row.goals)}\nOn the working days before today` : undefined} sx={{ ...number, ...sx }}>
                    {row.goals ? `${row.goals.share}%` : '–'}
                </Box>
            )}
            <Box component="td" sx={{ ...number, ...sx }}>
                {row.followUps}
            </Box>
            {withBusy && (
                <>
                    <Box component="td" sx={{ ...number, ...sx }}>
                        {row.calls}
                    </Box>
                    <Box component="td" sx={{ ...number, ...sx }}>
                        {row.meetings}
                    </Box>
                </>
            )}
            <Box component="td" sx={{ ...number, ...sx }}>
                {row.emails}
            </Box>
            <Box component="td" sx={{ ...number, ...sx }}>
                {row.activeSeconds ? lengthText(row.activeSeconds) : '–'}
            </Box>
        </>
    );

    return (
        <PulseCard
            title="Person by person"
            hint={
                show === 'active'
                    ? `Each box says how many hours they used the CRM ${single ? 'that day' : 'a day in that week'}. A dash (–) means they weren’t in it.`
                    : onlyToday
                      ? 'Each box says how much of the work due today is done so far. The day isn’t over, so nothing counts as late yet. A dash (–) means nothing is due.'
                      : `Each box says how much of the work due ${single ? 'that day' : 'in that week'} was done on time. A dash (–) means nothing was due.`
            }
            stale={stale}
            aside={<Segmented label="Show in the boxes" items={onlyToday ? SHOWS_TODAY : SHOWS} value={show} onChange={setShow} />}
        >
            <Legend onTimeBelow={onTimeBelow} show={show} judged={!onlyToday} help={people.some((row) => row.needsHelp)} />
            <Box sx={{ position: 'relative', overflowX: 'auto' }}>
                <Box component="table" sx={{ borderCollapse: 'separate', borderSpacing: 0, width: '100%', minWidth: 'max-content', fontSize: '0.8125rem' }}>
                    <Box component="caption" sx={srOnly}>
                        {`${show === 'active' ? 'Active time' : onlyToday ? 'Done so far' : 'Done on time'} by person, ${daysText(data.period, today)}`}
                    </Box>
                    <Box component="thead" sx={{ ...type.small, color: dash.ink2 }}>
                        <tr>
                            {head('name', 'Person', 'Everybody you can see', { ...pinned, backgroundColor: dash.card })}
                            {columns.map((column) => (
                                <Box component="th" scope="col" key={column.from} data-tip={daysText(column, today)} sx={{ p: '4px 3px', fontWeight: column.to === today && single ? 600 : 'inherit', color: column.to === today && single ? dash.accentText : 'inherit', whiteSpace: 'nowrap', minWidth: 46 }}>
                                    {single ? fmtShortDay(column.from, { weekday: true }).split(' ').slice(0, 2).join(' ') : fmtShortDay(column.from)}
                                </Box>
                            ))}
                            {!onlyToday && head('onTime', 'On time', 'Share of their work done by its due date, for work due before today')}
                            {withGoals && head('goals', 'Goals', 'How much of their daily goals they reached, before today')}
                            {head('followUps', 'Follow-ups', 'Follow-ups made on leads and opportunities')}
                            {withBusy && head('calls', 'Calls', 'Calls that took place')}
                            {withBusy && head('meetings', 'Meetings', 'Meetings and visits that took place')}
                            {head('emails', 'Emails', 'Emails sent from the CRM or a connected mailbox')}
                            {data.period.from === data.period.to ? head('activeSeconds', 'Active time', 'Time using the CRM') : head('activeSeconds', 'Active a day', 'Average time using the CRM, on the days they were in it')}
                            <th>
                                <Box component="span" sx={srOnly}>
                                    Remind
                                </Box>
                            </th>
                        </tr>
                    </Box>
                    <tbody>
                        {sorted(people, sort).map((row) => {
                            const { person, cells, needsHelp, remindedAt, late } = row;
                            const ground = needsHelp ? wash(dash.warn, 6) : dash.card;
                            return (
                                <Box component="tr" key={person.username} sx={{ '& > *': { backgroundColor: ground }, '&:hover > *': { backgroundColor: needsHelp ? wash(dash.warn, 11) : wash(dash.accent, 5) }, ...stillSx }}>
                                    <Box component="th" scope="row" sx={{ ...cell, ...pinned }}>
                                        <Box data-tip={`${person.name}\n${person.role}${late ? `\n${late} late now` : ''}`} sx={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0, maxWidth: { xs: 118, sm: 220 } }}>
                                            <Box sx={{ display: { xs: 'none', sm: 'flex' }, flexShrink: 0 }}>
                                                <UserAvatar name={person.name} photoUrl={person.photoUrl} size={26} />
                                            </Box>
                                            <PersonName person={person} back={back} />
                                        </Box>
                                    </Box>
                                    {cells.map((one, i) => {
                                        const { text, tip, sx } = cellLook(one, columns[i], show, look);
                                        return (
                                            <Box component="td" key={columns[i].from} sx={cell}>
                                                {single ? (
                                                    <Box component={Link} href={personHref(person.username, { days: columns[i].from === today ? null : columns[i], back })} data-tip={tip} aria-label={`${person.name}, ${tip.split('\n').reverse().join(': ')}`} sx={{ ...cellSx, textDecoration: 'none', '&:hover': { boxShadow: `inset 0 0 0 1.5px ${tint(dash.accent, 60)}` }, ...focusRing, ...sx }}>
                                                        {text}
                                                    </Box>
                                                ) : (
                                                    <Box data-tip={tip} sx={{ ...cellSx, ...sx }}>
                                                        {text}
                                                    </Box>
                                                )}
                                            </Box>
                                        );
                                    })}
                                    {figures(row)}
                                    <Box component="td" sx={{ ...cell, textAlign: 'right', pl: '8px', pr: '12px', minWidth: 92 }}>
                                        {person.username !== self && (needsHelp || remindedAt) && <RemindButton name={person.name} remindedAt={remindedAt} sending={sending === person.username} onRemind={() => onRemind(person.username)} />}
                                    </Box>
                                </Box>
                            );
                        })}
                    </tbody>
                    {people.length > 1 && (
                        <tfoot>
                            <Box component="tr" sx={{ '& > *': { backgroundColor: dash.soft } }}>
                                <Box component="th" scope="row" sx={{ ...cell, ...pinned, fontWeight: 700, color: dash.ink, ...ellipsis }}>
                                    Together
                                </Box>
                                {total.cells.map((one, i) => {
                                    const { text, tip } = cellLook(one, columns[i], show, look);
                                    return (
                                        <Box component="td" key={columns[i].from} data-tip={tip} sx={{ ...cell, textAlign: 'center', fontWeight: 700, color: dash.ink, ...tnum }}>
                                            {text}
                                        </Box>
                                    );
                                })}
                                {figures(total, { fontWeight: 700, color: dash.ink })}
                                <Box component="td" sx={cell} />
                            </Box>
                        </tfoot>
                    )}
                </Box>
            </Box>
        </PulseCard>
    );
}

/** What the colours stand for; `judged`: there are shares on time; `help`: a row of somebody who needs it is among them. */
function Legend({ onTimeBelow, show, judged, help }: { onTimeBelow: number | null; show: Show; judged: boolean; help: boolean }) {
    const bands = show === 'onTime' && judged ? bandsAbove(onTimeBelow) : [];
    return (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '3px 16px', px: '16px', pt: '10px', pb: '4px' }}>
            {bands.map((band, i) => (
                <LegendItem key={band.tint} mark={<Swatch sx={{ backgroundColor: tint(dash.accent, band.tint) }} />}>
                    {i === 0 ? `${band.from}% or more` : `${band.from} to ${bands[i - 1].from - 1}%`}
                </LegendItem>
            ))}
            {show === 'active' && <LegendItem mark={<Swatch sx={{ width: 26, background: `linear-gradient(90deg, ${tint(dash.accent, 6)}, ${tint(dash.accent, 34)})` }} />}>Darker = more hours</LegendItem>}
            {show === 'onTime' && judged && onTimeBelow !== null && <LegendItem mark={<Swatch sx={{ backgroundColor: tint(dash.warn, 22), border: `1px solid ${dash.warn}`, boxSizing: 'border-box' }} />}>Low: under {onTimeBelow}%</LegendItem>}
            <LegendItem mark={<Swatch sx={{ ...awaySx, boxSizing: 'border-box' }} />}>On leave</LegendItem>
            {help && <LegendItem mark={<Swatch sx={{ width: 18, backgroundColor: wash(dash.warn, 11), border: `1px solid ${tint(dash.warn, 35)}`, boxSizing: 'border-box' }} />}>Orange row: needs help, little done on time or a lot late</LegendItem>}
        </Box>
    );
}
