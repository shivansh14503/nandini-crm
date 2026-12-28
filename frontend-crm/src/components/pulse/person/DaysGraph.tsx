'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Box, useMediaQuery, useTheme } from '@mui/material';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, ellipsis, focusRing, HOVER, plainButton, stillSx, tint, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import { plural } from '@/components/dashboards/kit/numbers';
import type { PulseDayRow, PulsePersonDay } from '@/types/pulseScreens.types';
import { fmtShortDay } from '@/utils/formats';
import { DayStrip, HourAxis, StripLegend } from '../kit/DayStrip';
import { PulseCard } from '../kit/PulseCard';
import { lengthText } from '../kit/time';

/** Several days of one person under each other (CRM-725), all along the same hours, each a press away from its own page. */

const FIRST = 14;

/** What is counted of a day, in the order of the columns. */
const COUNTS = [
    { key: 'calls', label: 'Calls', one: 'call', many: 'calls' },
    { key: 'meetings', label: 'Meetings', one: 'meeting', many: 'meetings' },
    { key: 'followUps', label: 'Follow-ups', one: 'follow-up', many: 'follow-ups' },
    { key: 'emails', label: 'Emails', one: 'email', many: 'emails' },
    { key: 'changes', label: 'Changes', one: 'change', many: 'changes' },
] as const satisfies readonly { key: keyof PulseDayRow; label: string; one: string; many: string }[];

export interface DaysGraphProps {
    data: Pick<PulsePersonDay, 'rows' | 'today' | 'asOf' | 'detailsFrom'>;
    stale: boolean;
    /** Where one of the days opens: an address, or what to do in place. */
    open: { href: (day: string) => string } | { onOpen: (day: string) => void };
}

export function DaysGraph({ data, stale, open }: DaysGraphProps) {
    const { rows } = data;
    const phone = useMediaQuery(useTheme().breakpoints.down('md'));
    const [all, setAll] = useState(false);
    const shown = all || rows.length <= FIRST + 1 ? rows : rows.slice(0, FIRST);
    const List = phone ? DayBlocks : DayTable;
    return (
        <PulseCard title="Day by day" hint="One line for each day, the newest first. Press a day to see it hour by hour." stale={stale} aside={<StripLegend />}>
            {rows.length === 0 ? <Box sx={{ ...type.label, color: dash.muted, p: '22px 16px', textAlign: 'center' }}>No working day among these days.</Box> : <List data={data} rows={shown} open={open} />}
            {rows.length > shown.length && (
                <Box sx={{ display: 'flex', justifyContent: 'center', borderTop: `1px solid ${dash.line}`, pb: '4px' }}>
                    <MoreButton onClick={() => setAll(true)}>Show all {rows.length} days</MoreButton>
                </Box>
            )}
        </PulseCard>
    );
}

interface ListProps extends Pick<DaysGraphProps, 'data' | 'open'> {
    rows: readonly PulseDayRow[];
}

const nameSx: Sx = { fontWeight: 600, color: dash.ink, whiteSpace: 'nowrap', textDecoration: 'none', borderRadius: '4px', transition: `color ${HOVER}`, '&:hover': { color: 'var(--crm-text-blue-700)', textDecoration: 'underline' }, ...focusRing, ...stillSx };

function DayName({ day, today, open }: { day: string; today: string; open: DaysGraphProps['open'] }) {
    const text = day === today ? 'Today' : fmtShortDay(day, { weekday: true });
    return 'href' in open ? (
        <Box component={Link} href={open.href(day)} sx={nameSx}>
            {text}
        </Box>
    ) : (
        <Box component="button" type="button" onClick={() => open.onOpen(day)} sx={{ ...plainButton, ...nameSx }}>
            {text}
        </Box>
    );
}

/** The strip of a day, or why it has none. */
function Strip({ row: { day, workday, hours, stretches, activeSeconds, changes }, data: { today, asOf, detailsFrom } }: { row: PulseDayRow; data: ListProps['data'] }) {
    if (day < detailsFrom) return <Quiet>Too long ago: only the totals are kept</Quiet>;
    if (stretches.length === 0) return <Quiet>{changes > 0 ? 'No time was recorded on this day' : day === today ? 'Not in the CRM yet' : workday ? 'Not in the CRM on this day' : 'Day off'}</Quiet>;
    return <DayStrip day={stretches} hours={hours} activeSeconds={activeSeconds} now={day === today && asOf < hours.to ? asOf : null} />;
}
const Quiet = ({ children }: { children: ReactNode }) => <Box sx={{ fontSize: '0.75rem', color: dash.muted, ...ellipsis }}>{children}</Box>;

const rowSx: Sx = { display: 'grid', alignItems: 'center', columnGap: '14px', px: '16px' };
const numberSx: Sx = { textAlign: 'right', whiteSpace: 'nowrap', ...tnum };

function DayTable({ data, rows, open }: ListProps) {
    const counts = COUNTS.filter(({ key }) => rows[0][key] !== null);
    const gridTemplateColumns = `92px minmax(240px, 1fr) 68px ${counts.map(() => '70px').join(' ')}`;
    return (
        <Box sx={{ position: 'relative', overflowX: 'auto' }}>
            <Box role="table" aria-label="Day by day" sx={{ minWidth: 800, fontSize: '0.8125rem' }}>
                <Box role="row" sx={{ ...rowSx, gridTemplateColumns, minHeight: 32, ...type.small, color: dash.ink2 }}>
                    <Box role="columnheader">Day</Box>
                    <Box role="columnheader" aria-label="Hours of the day">
                        <HourAxis hours={rows[0].hours} />
                    </Box>
                    <Box role="columnheader" data-tip="Time spent using the CRM" sx={numberSx}>
                        Active
                    </Box>
                    {counts.map(({ key, label }) => (
                        <Box key={key} role="columnheader" sx={numberSx}>
                            {label}
                        </Box>
                    ))}
                </Box>
                {rows.map((row) => (
                    <Box key={row.day} role="row" sx={{ ...rowSx, gridTemplateColumns, minHeight: 38, borderTop: `1px solid ${dash.line}`, transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: tint(dash.accent, 5) }, ...stillSx }}>
                        <Box role="cell">
                            <DayName day={row.day} today={data.today} open={open} />
                        </Box>
                        <Box role="cell" sx={{ minWidth: 0 }}>
                            <Strip row={row} data={data} />
                        </Box>
                        <Box role="cell" sx={{ ...numberSx, fontWeight: 600, color: row.activeSeconds ? dash.ink : dash.muted }}>
                            {lengthText(row.activeSeconds)}
                        </Box>
                        {counts.map(({ key }) => (
                            <Box key={key} role="cell" sx={{ ...numberSx, color: row[key] ? dash.ink2 : dash.muted }}>
                                {row[key]}
                            </Box>
                        ))}
                    </Box>
                ))}
            </Box>
        </Box>
    );
}

/** The same on a phone: a block each. */
const DayBlocks = ({ data, rows, open }: ListProps) => (
    <Box component="ul" aria-label="Day by day" sx={{ listStyle: 'none', m: 0, p: 0, fontSize: '0.8125rem' }}>
        <Box component="li" aria-hidden sx={{ px: '14px', pt: '8px', ...type.small, color: dash.ink2 }}>
            <HourAxis hours={rows[0].hours} step={4} />
        </Box>
        {rows.map((row) => {
            const did = COUNTS.flatMap(({ key, one, many }) => (row[key] ? [plural(row[key], one, many)] : [])).join(' · ');
            return (
                <Box component="li" key={row.day} sx={{ p: '10px 14px', '&:not(:first-of-type)': { borderTop: `1px solid ${dash.line}` } }}>
                    <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '10px', mb: '7px' }}>
                        <DayName day={row.day} today={data.today} open={open} />
                        <Box component="span" sx={{ color: dash.ink2, ...tnum }}>
                            {lengthText(row.activeSeconds)} active
                        </Box>
                    </Box>
                    <Strip row={row} data={data} />
                    {did && <Box sx={{ mt: '6px', fontSize: '0.75rem', color: dash.ink2 }}>{did}</Box>}
                </Box>
            );
        })}
    </Box>
);
