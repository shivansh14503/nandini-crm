'use client';

import AssignmentLateOutlinedIcon from '@mui/icons-material/AssignmentLateOutlined';
import AutorenewOutlinedIcon from '@mui/icons-material/AutorenewOutlined';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import EventOutlinedIcon from '@mui/icons-material/EventOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import type { QueueRowDto, TodayScreenDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { TileRow } from '../../kit/Layout';
import { TickBar } from '../../kit/TickBar';
import { StatTile, type StatTileProps } from '../../kit/Tiles';
import { standingOf } from '../../records/standing';
import { useNow } from '../../records/useNow';
import { openTodayTiles, type QueuePart, type TodayTile } from './todayQueue';

export interface TodayTilesProps {
    data: TodayScreenDto;
    stale: boolean;
    title: string;
    /** Which figures, in order. */
    tiles: readonly TodayTile[];
    /** What the list beside them is narrowed to; null = nothing. */
    part: QueuePart | null;
    /** Left out where there is no list to narrow: then the figures only tell. */
    onPart?: (part: QueuePart | null) => void;
}

/** What needs the viewer, in figures: what is late, how far the day is, and what waits. A press narrows the list to it. */
export function TodayTiles({ data, stale, title, tiles, part, onPart }: TodayTilesProps) {
    const now = useNow();
    const { late, today, tickets, approvals, renewals, queue, day } = data;
    /** How long the first row that `holds` has been late or waiting: rows of a kind come the longest first. */
    const oldest = (holds: (row: QueueRowDto) => boolean) => {
        const first = queue.find(holds);
        const standing = first && standingOf(first, now, day);
        return standing ? `oldest ${standing.text.replace(' late', '')}` : undefined;
    };
    const faces: Readonly<Record<TodayTile, Omit<StatTileProps, 'onPress' | 'pressed'>>> = {
        late: { label: 'Late', Icon: AssignmentLateOutlinedIcon, value: late, tone: late ? 'bad' : undefined, note: oldest((row) => row.group === 'late') ?? 'none late', tip: 'Activities and follow-ups due before today, and tickets past their deadline' },
        today: {
            label: 'Today',
            Icon: EventOutlinedIcon,
            value: today.total ? `${fmtCount(today.done)} / ${fmtCount(today.total)}` : 0,
            ...(today.total ? { children: <TickBar share={today.done / today.total} height={17} /> } : { note: 'nothing planned' }),
            tip: 'Done, of what your calendar holds for today',
        },
        tickets: { label: 'Tickets', Icon: ConfirmationNumberOutlinedIcon, value: tickets?.open ?? 0, note: tickets?.late ? `${fmtCount(tickets.late)} late` : 'none late', tip: 'Open tickets assigned to you' },
        approvals: { label: 'Approvals', Icon: FactCheckOutlinedIcon, value: approvals ?? 0, note: oldest((row) => row.module === 'approvals') ?? 'none waiting', tip: 'Requests that wait for your decision' },
        renewals: { label: 'Renewals', Icon: AutorenewOutlinedIcon, value: renewals ?? 0, note: 'in 30 days', tip: 'Your contracts that end in the next 30 days' },
    };
    return (
        <TileRow title={title} stale={stale}>
            {openTodayTiles(data, tiles).map((tile) => (
                <StatTile key={tile} {...faces[tile]} {...(onPart ? { pressed: part === tile, onPress: () => onPart(part === tile ? null : tile) } : {})} />
            ))}
        </TileRow>
    );
}
