'use client';

import { Box } from '@mui/material';
import type { QueueRowDto, TodayScreenDto } from '@/types/dashboardScreens.types';
import { businessWallClock, fmtTime } from '@/utils/formats';
import { Card } from '../../kit/Card';
import { dash, focusRing, plainButton, type, type Sx } from '../../kit/dash';
import { useDesk } from '../../records/desk';
import { RowActions, StandingChip } from '../../records/RecordRows';
import { countdown } from '../../records/standing';
import { useNow } from '../../records/useNow';

/** From this close on, the time left is a warning. */
const SOON_MS = 15 * 60_000;

/** The next thing with a time of its own today; null when the day holds nothing more. */
export const nextUp = ({ queue }: Pick<TodayScreenDto, 'queue'>, now: Date): QueueRowDto | null => queue.find((row) => row.group === 'today' && row.state === 'due' && row.at !== null && Date.parse(row.at) > now.getTime()) ?? null;

/** What comes next, and how long until then. It stands apart because a long list of late work would push it out of sight. */
export function NextUpPanel({ data, stale, sx }: { data: TodayScreenDto; stale: boolean; sx?: Sx }) {
    const desk = useDesk();
    const now = useNow();
    const row = nextUp(data, now);
    if (!row?.at) return null;
    const left = Date.parse(row.at) - now.getTime();
    const time = fmtTime((businessWallClock(row.at) ?? '').slice(11, 16));
    return (
        <Card title="Next up" aside={<StandingChip text={`in ${countdown(left)}`} tone={left <= SOON_MS ? 'warn' : 'plain'} />} stale={stale} sx={sx}>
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
        </Card>
    );
}
