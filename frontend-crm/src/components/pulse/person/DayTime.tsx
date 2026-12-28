'use client';

import { useState } from 'react';
import { Box } from '@mui/material';
import { Segmented } from '@/components/dashboards/kit/Card';
import { dash, MORPH, stillSx, tint, tnum } from '@/components/dashboards/kit/dash';
import type { PulsePersonDay } from '@/types/pulseScreens.types';
import { fmtLongDay } from '@/utils/formats';
import { Bars, ModuleBars } from '../kit/Bars';
import { PulseCard } from '../kit/PulseCard';
import { RecordName } from '../kit/RecordName';
import { lengthText } from '../kit/time';

type By = 'modules' | 'records';
const BY = [
    { key: 'modules', label: 'Modules' },
    { key: 'records', label: 'Records' },
] as const satisfies readonly { key: By; label: string }[];

/** The active time by what it was spent on. */
export function WhereTimeWent({ modules, records, activeSeconds, stale }: Pick<PulsePersonDay, 'modules' | 'records'> & { activeSeconds: number; stale: boolean }) {
    const [by, setBy] = useState<By>('modules');
    const empty = by === 'modules' ? 'No active time.' : 'No record was open.';
    return (
        <PulseCard title="Where the time went" hint="Active time by the part of the CRM, or the record, that was open." stale={stale} aside={<Segmented label="Show time by" items={BY} value={by} onChange={setBy} />}>
            {by === 'modules' ? (
                <ModuleBars rows={modules} text={lengthText} total={activeSeconds} empty={empty} />
            ) : (
                <Bars rows={records.map(({ record, seconds }, i) => ({ key: record.id ?? `hidden${i}`, module: record.module, label: <RecordName record={record} />, value: seconds }))} text={lengthText} total={activeSeconds} empty={empty} />
            )}
        </PulseCard>
    );
}

const CHART_HEIGHT = 84;

/** Active time on the last working days, the open day last. */
export function LastDays({ days, today, stale }: Pick<PulsePersonDay, 'days' | 'today'> & { stale: boolean }) {
    const max = Math.max(...days.map((one) => one.activeSeconds), 1);
    return (
        <PulseCard title={`Active time, last ${days.length} working days`} hint="Hours spent using the CRM, day by day." stale={stale}>
            <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: '10px', p: '14px 16px 12px' }}>
                {days.map(({ day, activeSeconds }) => {
                    const isToday = day === today;
                    return (
                        <Box key={day} data-tip={`${lengthText(activeSeconds)}${isToday ? ' so far' : ''}\n${fmtLongDay(day)}`} aria-label={`${fmtLongDay(day)}: ${lengthText(activeSeconds)}`} role="img" sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', fontSize: '0.72rem', color: dash.ink2, ...tnum }}>
                            <span>{(activeSeconds / 3600).toFixed(1)}h</span>
                            <Box
                                data-ink
                                sx={{
                                    width: '100%',
                                    maxWidth: 44,
                                    boxSizing: 'border-box',
                                    borderRadius: '6px 6px 0 0',
                                    transition: `height ${MORPH}`,
                                    // Today isn't over yet.
                                    ...(isToday ? { border: `1px dashed ${dash.accent}`, borderBottom: 0, backgroundColor: tint(dash.accent, 9) } : { borderTop: `4px solid ${dash.accent}`, backgroundColor: tint(dash.accent, 20) }),
                                    ...stillSx,
                                }}
                                style={{ height: Math.max(4, Math.round((CHART_HEIGHT * activeSeconds) / max)) }}
                            />
                            <Box component="span" sx={isToday ? { fontWeight: 600, color: dash.accentText } : {}}>
                                {isToday ? 'Today' : weekdayOf(day)}
                            </Box>
                        </Box>
                    );
                })}
            </Box>
        </PulseCard>
    );
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const weekdayOf = (day: string) => WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()];
