'use client';

import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import { Box } from '@mui/material';
import type { QueueRowDto, TodayScreenDto } from '@/types/dashboardScreens.types';
import { businessWallClock, fmtTime } from '@/utils/formats';
import { Card } from '../../kit/Card';
import { dash, focusRing, plainButton, type } from '../../kit/dash';
import { EmptyNote } from '../../kit/States';
import { useDesk } from '../../records/desk';
import { RowActions, StandingChip } from '../../records/RecordRows';
import { countdown } from '../../records/standing';
import { useNow } from '../../records/useNow';
import { nextUp } from './todayQueue';

/** From this close on, the time left is a warning. */
const SOON_MS = 15 * 60_000;

/** What comes next, and how long until then. It stands apart because a long list of late work would push it out of sight. */
export function NextUpPanel({ data, stale, title }: { data: TodayScreenDto; stale: boolean; title: string }) {
    const now = useNow();
    const row = nextUp(data, now.getTime());
    if (!row?.at) {
        return (
            <Card title={title} stale={stale}>
                <EmptyNote Icon={EventAvailableOutlinedIcon} title="Nothing more with a time today" sx={{ minHeight: 96, py: 1 }} />
            </Card>
        );
    }
    const left = Date.parse(row.at) - now.getTime();
    return (
        <Card title={title} aside={<StandingChip text={`in ${countdown(left)}`} tone={left <= SOON_MS ? 'warn' : 'plain'} />} stale={stale}>
            <Next row={row} time={fmtTime((businessWallClock(row.at) ?? '').slice(11, 16))} />
        </Card>
    );
}

/** Its time large, what it is, and who to call about it. */
function Next({ row, time }: { row: QueueRowDto; time: string }) {
    const desk = useDesk();
    return (
        <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1 }}>
            <Box component="button" type="button" onClick={() => desk.open(row)} sx={{ ...plainButton, flex: 1, minWidth: 0, borderRadius: '8px', ...focusRing, '&:hover .next-title': { color: 'var(--crm-text-blue-700)' } }}>
                <Box component="span" sx={{ display: 'block', ...type.value }}>
                    {time}
                </Box>
                <Box component="span" className="next-title" sx={{ display: 'block', ...type.body, fontWeight: 500, overflowWrap: 'anywhere' }}>
                    {row.title}
                </Box>
                {row.detail && (
                    <Box component="span" sx={{ display: 'block', ...type.small, color: dash.muted, overflowWrap: 'anywhere' }}>
                        {row.detail}
                    </Box>
                )}
            </Box>
            <RowActions row={{ ...row, actions: [] }} />
        </Box>
    );
}
