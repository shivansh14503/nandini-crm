'use client';

import { useState } from 'react';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import { Box } from '@mui/material';
import type { TodayScreenDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { Card, MoreButton } from '../../kit/Card';
import { type } from '../../kit/dash';
import { FilterChip } from '../../kit/FilterChip';
import { EmptyNote } from '../../kit/States';
import { RecordRows } from '../../records/RecordRows';
import { groupOf, isToday, nothingIn, QUEUE_PARTS, rowsIn, type QueuePart } from './todayQueue';

export interface QueuePanelProps {
    data: TodayScreenDto;
    stale: boolean;
    title: string;
    /** Only this part of the queue; null = all of it. */
    part: QueuePart | null;
    /** Takes the narrowing off again; left out where the part is all the card is for. */
    onClear?: () => void;
    /** Rows before "Show all". */
    limit: number;
}

/**
 * What needs the viewer, in the order to work through it: late first, then the day by time, then what waits. Asked for
 * other days it is what is planned for them, day by day.
 */
export function QueuePanel({ data, stale, title, part, onClear, limit }: QueuePanelProps) {
    /** The part that was opened in full. */
    const [all, setAll] = useState<QueuePart | 'all' | null>(null);
    const { days, day, asOf } = data;
    const { rows, count } = rowsIn(part, data);
    const open = all === (part ?? 'all');
    // One hidden row is worth its place more than a button that says so.
    const shown = open || rows.length <= limit + 1 ? rows : rows.slice(0, limit);
    // Of several days each is named, also when only one of them holds something.
    const grouped = days.from !== days.to || new Set(rows.map((row) => row.group)).size > 1;
    return (
        <Card title={title} figure={count > 0 && fmtCount(count)} aside={part && onClear && <FilterChip label={QUEUE_PARTS[part].label} onClear={onClear} />} stale={stale} flush>
            {rows.length === 0 ? (
                <EmptyNote Icon={TaskAltIcon} title={nothingIn(part, data)} />
            ) : (
                <>
                    <RecordRows key={part ?? 'all'} label={title} rows={shown} lead="kind" asOf={asOf} today={day} underDay={!isToday(days, day)} groupOf={grouped ? (row) => groupOf(row, day) : undefined} />
                    {rows.length > shown.length ? (
                        <MoreButton onClick={() => setAll(part ?? 'all')} sx={{ mx: { xs: '6px', md: '10px' } }}>
                            Show all {fmtCount(rows.length)}
                        </MoreButton>
                    ) : (
                        count > rows.length && (
                            <Box sx={{ ...type.small, px: { xs: '16px', md: '20px' }, py: '10px' }}>
                                {fmtCount(rows.length)} of {fmtCount(count)}
                            </Box>
                        )
                    )}
                </>
            )}
        </Card>
    );
}
