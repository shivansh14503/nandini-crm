'use client';

import { useState, type ReactNode } from 'react';
import { Box } from '@mui/material';
import { BarChart } from '@/components/dashboards/kit/BarChart';
import { LegendItem, MoreButton, Swatch } from '@/components/dashboards/kit/Card';
import { dash } from '@/components/dashboards/kit/dash';
import { monthName, monthTitle, plural } from '@/components/dashboards/kit/numbers';
import { useShowAll } from '@/components/dashboards/kit/useShowAll';
import { PickBars, type PickBar } from '@/components/pulse/kit/PickBars';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import type { CustomerHealthDto, HealthReasonKind } from '@/types/customer360.types';
import { fmtCount } from '@/utils/formats';
import { Aside, listEndSx, Nothing } from '../kit';
import { REASON_WORD } from '../words';

/** The contracts that end in this month and the next five: how many have their next one quoted. */
export function EndingMonths({ months, stale }: { months: NonNullable<CustomerHealthDto['months']>; stale: boolean }) {
    const [point, setPoint] = useState<number | null>(null);
    const none = months.every(({ quoted, open }) => quoted + open === 0);
    return (
        <PulseCard
            title="Contracts ending, next 6 months"
            stale={stale}
            aside={
                !none && (
                    <Box sx={{ display: 'flex', gap: '14px' }}>
                        <LegendItem mark={<Swatch sx={{ backgroundColor: dash.accent }} />}>Quoted</LegendItem>
                        <LegendItem mark={<Swatch sx={{ backgroundColor: dash.track }} />}>Not yet</LegendItem>
                    </Box>
                )
            }
        >
            {none ? (
                <Nothing>No contract ends in the next 6 months.</Nothing>
            ) : (
                <Box sx={{ p: '14px 16px 12px' }}>
                    <BarChart
                        label="Contracts by the month they end"
                        height={{ xs: 190, md: 210 }}
                        point={point}
                        onPoint={setPoint}
                        columns={months.map(({ month, quoted, open }, i) => {
                            const total = quoted + open;
                            const name = monthTitle(`${month}-01`);
                            const lines = total ? [plural(total, 'contract'), `${fmtCount(quoted)} quoted, ${fmtCount(open)} not yet`] : ['No contracts'];
                            return { key: month, axis: monthName(`${month}-01`), now: i === 0, blank: total === 0, value: quoted, behind: total, tip: [...lines, name].join('\n'), say: `${name}: ${lines.join(', ')}` };
                        })}
                    />
                </Box>
            )}
        </PulseCard>
    );
}

const FIRST = 6;
const count = (value: number) => <Box component="span" sx={{ fontWeight: 600 }}>{fmtCount(value)}</Box>;

interface BarsProps {
    title: string;
    /** How many customers they are out of. */
    of: number;
    rows: readonly (Omit<PickBar, 'mark' | 'figure' | 'share'> & { count: number })[];
    value: string | null;
    stale: boolean;
    onChange: (key: string | null) => void;
    empty: ReactNode;
}

/** Who needs us, told apart: a press narrows the list above. */
function Bars({ title, of, rows, value, stale, onChange, empty }: BarsProps) {
    const [all, showAll] = useShowAll(FIRST);
    const shown = all || rows.length <= FIRST + 1 ? rows : rows.slice(0, FIRST);
    const most = Math.max(...rows.map((row) => row.count));
    return (
        <PulseCard title={title} stale={stale} aside={rows.length > 0 && <Aside>of {fmtCount(of)}</Aside>}>
            {rows.length === 0 ? <Nothing>{empty}</Nothing> : <PickBars value={value} onChange={onChange} rows={shown.map((row) => ({ ...row, mark: null, figure: count(row.count), share: row.count / most }))} />}
            {shown.length < rows.length && (
                <Box sx={listEndSx}>
                    <MoreButton onClick={showAll}>Show all {fmtCount(rows.length)}</MoreButton>
                </Box>
            )}
        </PulseCard>
    );
}

export const WhyBars = ({ why, of, value, stale, onChange }: { why: CustomerHealthDto['why']; of: number; value: HealthReasonKind | null; stale: boolean; onChange: (kind: HealthReasonKind | null) => void }) => (
    <Bars
        title="Why"
        of={of}
        value={value}
        stale={stale}
        onChange={(key) => onChange(key as HealthReasonKind | null)}
        rows={why.map(({ kind, count }) => ({ key: kind, label: REASON_WORD[kind], count, tip: 'Show these customers' }))}
        empty="Nobody needs attention."
    />
);

const NOBODY = ' nobody';

export const OwnerBars = ({ owners, value, stale, onChange }: { owners: CustomerHealthDto['owners']; value: string | null; stale: boolean; onChange: (username: string | null) => void }) => (
    <Bars
        title="By owner"
        of={owners.reduce((sum, { count }) => sum + count, 0)}
        value={value}
        stale={stale}
        onChange={onChange}
        rows={owners.map(({ person, count }) => (person ? { key: person.username, label: person.name, count, tip: 'Show only theirs' } : { key: NOBODY, label: 'Nobody', count, tip: 'Customers without an owner', disabled: true }))}
        empty="Nobody needs attention."
    />
);
