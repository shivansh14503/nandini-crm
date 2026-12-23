'use client';

import AssignmentLateOutlinedIcon from '@mui/icons-material/AssignmentLateOutlined';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import HourglassBottomOutlinedIcon from '@mui/icons-material/HourglassBottomOutlined';
import PersonOffOutlinedIcon from '@mui/icons-material/PersonOffOutlined';
import QuickreplyOutlinedIcon from '@mui/icons-material/QuickreplyOutlined';
import TimerOutlinedIcon from '@mui/icons-material/TimerOutlined';
import { Box } from '@mui/material';
import type { MedianDto, SupportScreenDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { staleSx } from '../../kit/dash';
import { Delta } from '../../kit/Delta';
import { TileRow } from '../../kit/Layout';
import { daysText, minutesText, shareText } from '../../kit/numbers';
import { StatTile, type StatTileProps } from '../../kit/Tiles';
import { useDesk } from '../../records/desk';
import { span } from '../../records/standing';
import { useNow } from '../../records/useNow';
import { GrowingChip } from './GrowingChip';
import { ENOUGH, queueRows, TICKET_PARTS, type TicketPart } from './ticketQueue';

export interface TicketTilesProps {
    data: SupportScreenDto;
    stale: boolean;
    /** What the list of tickets is narrowed to; null = nothing. */
    part: TicketPart | null;
    onPart: (part: TicketPart | null) => void;
}

/**
 * Are customers waiting too long? What is late, about to be and with nobody (each narrows the list of tickets), how many
 * are open, and how long an answer and a solution take. Without an SLA policy nothing measures those two.
 */
export function TicketTiles({ data, stale, part, onPart }: TicketTilesProps) {
    const desk = useDesk();
    const now = useNow();
    const { open, late, soon, unassigned, narrowed, growing, timed, response, resolution, period, day } = data;
    const later = open - late - soon;
    /** The time left (ms) of the due soon ticket that has the least. */
    const [next] = queueRows(data.queue, 'soon');
    const left = next?.at ? Date.parse(next.at) - now.getTime() : null;
    const days = daysText({ from: period.from, to: period.to < day ? period.to : day }, day);
    const against = period.previous ? daysText(period.previous, day) : undefined;
    const narrows = (key: TicketPart) => ({ label: TICKET_PARTS[key].label, value: data[key], pressed: part === key, onPress: () => onPart(part === key ? null : key) });
    return (
        <Box sx={staleSx(stale)}>
            <TileRow count={timed ? 6 : 4} label="Tickets now">
                <StatTile {...narrows('late')} Icon={AssignmentLateOutlinedIcon} tone={late ? 'bad' : undefined} note={open ? `of ${fmtCount(open)} open` : 'none open'} tip="Open tickets past their SLA time or Due Date" />
                <StatTile {...narrows('soon')} Icon={HourglassBottomOutlinedIcon} tone={soon ? 'warn' : undefined} note={left === null ? 'within 24h' : left > 0 ? `next in ${span(left)}` : 'next now'} tip="Open tickets at their SLA warning, or due within 24 hours" />
                {narrowed ? (
                    <StatTile label={TICKET_PARTS.unassigned.label} Icon={PersonOffOutlinedIcon} value="—" note="nobody’s" tip="Not counted while people are picked" />
                ) : (
                    <StatTile {...narrows('unassigned')} Icon={PersonOffOutlinedIcon} tone={unassigned ? 'warn' : undefined} note="nobody’s" tip="Open tickets that nobody has" />
                )}
                <StatTile
                    label="Open"
                    Icon={ConfirmationNumberOutlinedIcon}
                    value={open}
                    note={growing ? <GrowingChip unit={period.unit} /> : later > 0 ? `${fmtCount(later)} later` : undefined}
                    tip="Tickets that are not Resolved or Closed yet"
                    onPress={() => desk.show({ title: 'Open tickets', set: 'open-tickets' })}
                />
                {timed && (
                    <>
                        <WaitTile label="First response" Icon={QuickreplyOutlinedIcon} wait={response} against={against} tip="Median time until a ticket left New, in business hours" onPress={() => desk.show({ title: 'Answered tickets', set: 'answered-tickets', span: days })} />
                        <WaitTile label="Time to resolve" Icon={TimerOutlinedIcon} wait={resolution} against={against} tip="Median time until a ticket was Resolved or Closed, in business hours without its pauses" onPress={() => desk.show({ title: 'Resolved tickets', set: 'resolved-tickets', span: days })} />
                    </>
                )}
            </TileRow>
        </Box>
    );
}

/** Business hours, to the minute: days would leave open how long a day is. */
const exactWait = (minutes: number) => minutesText(minutes, Infinity);
/** The same at a glance: from ten hours up the minutes are left out. */
const shortWait = (minutes: number) => exactWait(minutes < 600 ? minutes : Math.floor(minutes / 60) * 60);

interface WaitTileProps extends Pick<StatTileProps, 'label' | 'Icon' | 'tip' | 'onPress'> {
    wait: MedianDto;
    /** The days it is compared with, as text. */
    against?: string;
}

/** How long customers wait: the median, how it changed, and how many got theirs in time. That comes first, and warm, when it was under half of them. */
function WaitTile({ wait, against, tip, onPress, ...face }: WaitTileProps) {
    const { value, previous, count, inTime } = wait;
    if (value === null) return <StatTile {...face} value="—" note="none yet" tip={tip} />;
    const poor = count >= ENOUGH && inTime * 2 < count;
    const met = `${fmtCount(inTime)} of ${fmtCount(count)}`;
    const share = <span>{count < ENOUGH ? met : shareText(inTime, count)} in time</span>;
    const change = previous !== null && <WaitChange value={value} previous={previous} count={count} against={against} />;
    return (
        <StatTile
            {...face}
            value={shortWait(value)}
            tone={poor ? 'warn' : undefined}
            // The second of the two wraps out of sight where the tile has no room for both.
            note={<Box component="span" sx={{ display: 'flex', flexWrap: 'wrap', columnGap: '8px', height: 17, overflow: 'hidden', whiteSpace: 'nowrap' }}>{poor && share}{change}{!poor && share}</Box>}
            tip={`${exactWait(value)}\n${tip}\n${met} in time`}
            onPress={onPress}
        />
    );
}

/** `Delta` for a length of time, which it would write without a unit: `33` for 33 minutes. */
function WaitChange({ value, previous, count, against }: { value: number; previous: number; count: number; against?: string }) {
    const tip = `${exactWait(previous)}${against ? `\n${against}` : ''}`;
    if (count < ENOUGH || previous <= 0) return <span data-tip={tip}>was {shortWait(previous)}</span>;
    return (
        <Box component="span" data-tip={tip} sx={{ '& > *': { pointerEvents: 'none' } }}>
            <Delta value={value} previous={previous} base={count} more="bad" />
        </Box>
    );
}
