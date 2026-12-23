'use client';

import { useState } from 'react';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import { Box } from '@mui/material';
import type { QueueGroup, TodayScreenDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { Card, MoreButton } from '../../kit/Card';
import { type, type Sx } from '../../kit/dash';
import { FilterChip } from '../../kit/FilterChip';
import { EmptyNote } from '../../kit/States';
import { RecordRows } from '../../records/RecordRows';
import { QUEUE_PARTS, type QueuePart } from './todayQueue';

export interface QueuePanelProps {
    data: TodayScreenDto;
    stale: boolean;
    title: string;
    /** Only this part of the queue; null = all of it. */
    part: QueuePart | null;
    /** Takes the narrowing off again; left out where the part is all the card is for. */
    onClear?: () => void;
    /** Rows before "Show all". */
    limit?: number;
    sx?: Sx;
}

const GROUPS: Readonly<Record<QueueGroup, string>> = { late: 'Late', today: 'Today', waiting: 'Waiting' };

/** What needs the viewer, in the order to work through it: late first, then the day by time, then what waits. */
export function QueuePanel({ data, stale, title, part, onClear, limit = 10, sx }: QueuePanelProps) {
    /** The part that was opened in full. */
    const [all, setAll] = useState<QueuePart | 'all' | null>(null);
    const face = part && QUEUE_PARTS[part];
    const rows = face ? data.queue.filter(face.holds) : data.queue;
    const count = face ? face.count(data) : data.queue.length + data.more;
    const open = all === (part ?? 'all');
    // One hidden row is worth its place more than a button that says so.
    const shown = open || rows.length <= limit + 1 ? rows : rows.slice(0, limit);
    const mixed = new Set(rows.map((row) => row.group)).size > 1;
    return (
        <Card title={title} figure={count > 0 && fmtCount(count)} aside={face && onClear && <FilterChip label={face.label} onClear={onClear} />} stale={stale} flush sx={sx}>
            {rows.length === 0 ? (
                <EmptyNote Icon={TaskAltIcon} title={face?.none ?? 'Nothing left for today'} />
            ) : (
                <>
                    <RecordRows key={part ?? 'all'} label={title} rows={shown} lead="kind" asOf={data.asOf} today={data.day} groupOf={mixed ? (row) => GROUPS[row.group] : undefined} />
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
