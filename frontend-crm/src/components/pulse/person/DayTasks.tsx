'use client';

import { useState } from 'react';
import { Box } from '@mui/material';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, tint, tnum, type } from '@/components/dashboards/kit/dash';
import { daysApart, plural } from '@/components/dashboards/kit/numbers';
import type { PulseTask } from '@/types/pulseScreens.types';
import { WarnChip } from '../kit/marks';
import { PulseCard } from '../kit/PulseCard';
import { RecordName } from '../kit/RecordName';
import { clockOf } from '../kit/time';
import { RemindButton } from '../now/RemindButton';
import { placeName } from '../places';

const FIRST = 6;

export interface DayTasksProps {
    tasks: readonly PulseTask[];
    today: string;
    stale: boolean;
    /** Whom a reminder goes to; null on one's own day. */
    remind: { name: string; /** The record being reminded of. */ sending: string | null; onRemind: (record: { module: string; id: string }) => void } | null;
}

/** What is left of today: what is late first, with a reminder for each. */
export function DayTasks({ tasks, today, stale, remind }: DayTasksProps) {
    const [all, setAll] = useState(false);
    const shown = all || tasks.length <= FIRST + 1 ? tasks : tasks.slice(0, FIRST);
    return (
        <PulseCard title="Still to do" hint="Not done yet: what is late first, then what is due today." stale={stale}>
            {tasks.length === 0 && <Box sx={{ ...type.label, color: dash.muted, p: '16px' }}>Nothing left for today.</Box>}
            <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                {shown.map(({ record, type: kind, due, at, late, remindedAt }, i) => {
                    const days = daysApart(due, today);
                    const { module, id } = record;
                    return (
                        <Box component="li" key={id ?? `hidden${i}`} sx={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: 48, px: '16px', py: '5px', '&:not(:first-of-type)': { borderTop: `1px solid ${dash.line}` }, ...(late ? { backgroundColor: tint(dash.warn, 6) } : {}) }}>
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                <Box sx={{ display: 'flex', fontSize: '0.84rem', fontWeight: 600, color: dash.ink }}>
                                    <RecordName record={record} />
                                </Box>
                                <Box sx={{ fontSize: '0.75rem', color: dash.ink2 }}>{[kind, record.name ? placeName(module) : null].filter(Boolean).join(' · ')}</Box>
                            </Box>
                            {late ? <WarnChip>{days > 0 ? `${plural(days, 'day')} late` : 'Late'}</WarnChip> : <Box sx={{ fontSize: '0.79rem', color: dash.ink2, whiteSpace: 'nowrap', ...tnum }}>{at ? clockOf(at) : 'Today'}</Box>}
                            {remind && id && (late || remindedAt) && <RemindButton name={`${remind.name} of ${record.name ?? placeName(module)}`} remindedAt={remindedAt} sending={remind.sending === id} onRemind={() => remind.onRemind({ module, id })} />}
                        </Box>
                    );
                })}
            </Box>
            {tasks.length > shown.length && (
                <Box sx={{ display: 'flex', justifyContent: 'center', borderTop: `1px solid ${dash.line}`, pb: '4px' }}>
                    <MoreButton onClick={() => setAll(true)}>Show all {tasks.length}</MoreButton>
                </Box>
            )}
        </PulseCard>
    );
}
