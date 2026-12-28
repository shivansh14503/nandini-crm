'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { Aside, listEndSx, listSx, Nothing, PAD } from '@/components/customer-360/kit';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, tnum, type } from '@/components/dashboards/kit/dash';
import { plural } from '@/components/dashboards/kit/numbers';
import { SignChip } from '@/components/dashboards/kit/SignChip';
import { useShowAll } from '@/components/dashboards/kit/useShowAll';
import { WarnChip } from '@/components/pulse/kit/marks';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import { RowButton } from '@/components/pulse/kit/RowButton';
import { ROUTES } from '@/config/constants';
import type { EmployeeRow, EmployeesDto } from '@/types/employee360.types';
import { fmtCount } from '@/utils/formats';
import { BarRow, barListSx } from '../kit';
import { awayText, KIND_WORD } from '../words';
import { EmployeeName } from './EmployeeName';

/** People in a card before "Show all". */
const FIRST = 5;

interface PeopleCardProps {
    title: string;
    aside?: ReactNode;
    rows: readonly EmployeeRow[];
    empty: string;
    stale: boolean;
    about: (row: EmployeeRow) => string;
    /** At the right end of a row. */
    children: (row: EmployeeRow) => ReactNode;
}

function PeopleCard({ title, aside, rows, empty, stale, about, children }: PeopleCardProps) {
    const [all, showAll] = useShowAll(FIRST);
    const shown = all || rows.length <= FIRST + 1 ? rows : rows.slice(0, FIRST);
    return (
        <PulseCard title={title} aside={aside && <Aside>{aside}</Aside>} stale={stale}>
            {rows.length === 0 ? (
                <Nothing>{empty}</Nothing>
            ) : (
                <Box component="ul" sx={listSx}>
                    {shown.map((row) => (
                        <Box component="li" key={row.person.username} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', minHeight: 58, px: PAD, py: '7px' }}>
                            <EmployeeName person={row.person} about={about(row)} />
                            {children(row)}
                        </Box>
                    ))}
                </Box>
            )}
            {rows.length > shown.length && (
                <Box sx={listEndSx}>
                    <MoreButton onClick={showAll}>Show all {fmtCount(rows.length)}</MoreButton>
                </Box>
            )}
        </PulseCard>
    );
}

/** Who is away within the month ahead, and how much falls due on those days. */
export const AwaySoon = ({ rows, stale }: { rows: readonly EmployeeRow[]; stale: boolean }) => (
    <PeopleCard title="Away soon" rows={rows.filter(({ away }) => away).sort((a, b) => a.away!.from.localeCompare(b.away!.from))} empty="Nobody has set days away in the next month." stale={stale} about={({ away }) => awayText(away!)}>
        {({ away, person: { username, name } }) => {
            const { due, handed } = away!;
            const others = handed > 0 ? `${plural(handed, 'thing')} with others` : '';
            if (due === 0) return handed > 0 ? <SignChip tone="good" tip={others}>Handed over</SignChip> : <Box component="span" sx={{ ...type.small, color: dash.ink2, whiteSpace: 'nowrap' }}>Nothing due</Box>;
            return (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                    <WarnChip tip={[`${plural(due, 'thing')} due on the days away`, others].filter(Boolean).join('\n')}>{fmtCount(due)} due</WarnChip>
                    <RowButton href={ROUTES.EMPLOYEE_AWAY(username)} label={`Hand over the work of ${name}`} tip="Choose who does it meanwhile">
                        Hand over
                    </RowButton>
                </Box>
            );
        }}
    </PeopleCard>
);

/** Who can take more on, the least busy first. */
export const HaveRoom = ({ rows, stale }: { rows: readonly EmployeeRow[]; stale: boolean }) => (
    <PeopleCard title="Have room" aside="Nothing late" rows={rows.filter(({ room }) => room).sort((a, b) => a.load.open - b.load.open)} empty="Nobody has room right now." stale={stale} about={({ goodAt, person }) => (goodAt ? `Good at ${goodAt}` : person.job)}>
        {({ load }) => (
            <Box sx={{ textAlign: 'right', whiteSpace: 'nowrap', ...tnum }}>
                <Box sx={{ fontSize: '1rem', lineHeight: 1.3, fontWeight: 600, color: dash.ink }}>{fmtCount(load.open)}</Box>
                <Box sx={{ ...type.small, color: dash.ink2 }}>open</Box>
            </Box>
        )}
    </PeopleCard>
);

/** What the late work of all of them is. */
export function LateKinds({ data: { lateKinds, totals }, stale }: { data: EmployeesDto; stale: boolean }) {
    const most = Math.max(...lateKinds.map(({ count }) => count), 1);
    return (
        <PulseCard title="Late, by kind" aside={totals.late > 0 && <Aside>of {fmtCount(totals.late)}</Aside>} stale={stale}>
            {lateKinds.length === 0 ? (
                <Nothing>Nothing is late.</Nothing>
            ) : (
                <Box component="ul" sx={barListSx}>
                    {lateKinds.map(({ kind, count }) => (
                        <BarRow key={kind} label={KIND_WORD[kind]} figure={fmtCount(count)} tip={`${fmtCount(count)} of the ${plural(totals.late, 'late thing')}`} share={count / most} behind />
                    ))}
                </Box>
            )}
        </PulseCard>
    );
}
