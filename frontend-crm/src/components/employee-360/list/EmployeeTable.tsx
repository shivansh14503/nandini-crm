import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { cell, Head, right } from '@/components/customer-360/health/HealthList';
import { dash, ellipsis, hatch, HOVER, stillSx, tint, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import { plural } from '@/components/dashboards/kit/numbers';
import { StateMark } from '@/components/pulse/kit/marks';
import type { EmployeeRow } from '@/types/employee360.types';
import { fmtCount } from '@/utils/formats';
import { LoadChip, MarkedBar } from '../kit';
import { awayText, firstName, reasonText } from '../words';
import { EmployeeName } from './EmployeeName';

export interface EmployeeListProps {
    rows: readonly EmployeeRow[];
    /** The most open work of anybody: the longest bar. */
    most: number;
    /** `December`. */
    month: string;
}

const LABEL = 'Employees and how much they have to do';
const None = () => <Box component="span" sx={{ color: dash.muted }}>–</Box>;

/** What somebody has to do as a bar, the late part first. */
const WorkBar = ({ row: { late, load }, most }: { row: EmployeeRow; most: number }) => (
    <Box data-tip={`${plural(load.open, 'thing')} open, ${late ? `${fmtCount(late)} late` : 'none late'}${load.others === null ? '' : `\nOthers in ${load.team.name} have ${fmtCount(load.others)}`}`} sx={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <Box aria-hidden sx={{ flex: 1, minWidth: 0 }}>
            <Box sx={{ display: 'flex', gap: '2px', height: 6 }} style={{ width: `${(100 * load.open) / Math.max(most, 1)}%` }}>
                {late > 0 && <Box data-ink sx={{ minWidth: 4, borderRadius: '2px', background: hatch(dash.warn) }} style={{ flex: late }} />}
                {load.open > late && <Box data-ink sx={{ minWidth: 3, borderRadius: '2px', backgroundColor: dash.accent }} style={{ flex: load.open - late }} />}
            </Box>
        </Box>
        <Box component="span" sx={{ width: 34, textAlign: 'right', fontWeight: 600 }}>{fmtCount(load.open)}</Box>
    </Box>
);

/** The first reason they may need help, and how many more there are. */
function WhyHelp({ row: { reasons, person } }: { row: EmployeeRow }) {
    if (!reasons.length) return <None />;
    const texts = reasons.map((reason) => reasonText(reason, firstName(person.name)));
    return (
        <Box component="span" data-tip={texts.join('\n')}>
            {texts[0]}
            {texts.length > 1 && <Box component="span" sx={{ color: dash.ink2 }}> +{texts.length - 1}</Box>}
        </Box>
    );
}

const InNeed = ({ customers }: Pick<EmployeeRow, 'customers'>) =>
    customers ? (
        <>
            {fmtCount(customers.need)}
            <Box component="span" sx={{ color: dash.ink2 }}> of {fmtCount(customers.total)}</Box>
        </>
    ) : (
        <None />
    );

const Goals = ({ goals }: Pick<EmployeeRow, 'goals'>) =>
    goals === null ? (
        <None />
    ) : (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
            <MarkedBar share={goals / 100} sx={{ width: 54 }} />
            <Box component="span" sx={{ minWidth: 34 }}>{goals}%</Box>
        </Box>
    );

const OnTime = ({ row: { onTime, reasons } }: { row: EmployeeRow }) =>
    onTime === null ? (
        <None />
    ) : (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
            {reasons.some(({ kind }) => kind === 'onTime') && <StateMark mark="attention" size={10} />}
            {onTime}%
        </Box>
    );

const Away = ({ row: { onLeave, away } }: { row: EmployeeRow }) => (onLeave ? 'On leave' : away ? awayText(away) : <None />);

interface Column {
    key: string;
    label: string;
    tip?: string;
    sx?: Sx;
    cellSx?: Sx;
    show: (row: EmployeeRow) => ReactNode;
}

/** All of them in one table, who needs help first. */
export function EmployeeTable({ rows, most, month }: EmployeeListProps) {
    const columns: Column[] = [
        { key: 'name', label: 'Employee', sx: { pl: '16px' }, cellSx: { width: '19%', maxWidth: 0, minWidth: 190 }, show: ({ person }) => <EmployeeName person={person} about={person.job} /> },
        { key: 'load', label: 'Workload', tip: 'Heavy or Light: a third more or less open work\nthan the others of the team have on average', show: ({ load }) => (load.level ? <LoadChip level={load.level} /> : <None />) },
        { key: 'open', label: 'Open work', cellSx: { width: '18%', minWidth: 170 }, show: (row) => <WorkBar row={row} most={most} /> },
        { key: 'why', label: 'Why', cellSx: { width: '16%', maxWidth: 0, minWidth: 170, ...ellipsis }, show: (row) => <WhyHelp row={row} /> },
        ...(rows.some(({ customers }) => customers) ? [{ key: 'customers', label: 'Customers in need', tip: 'Customers they own that are at risk or to be watched', sx: right, show: ({ customers }: EmployeeRow) => <InNeed customers={customers} /> }] : []),
        ...(rows.some(({ goals }) => goals !== null) ? [{ key: 'goals', label: `${month} goals`, tip: 'How far they are, over all of their goals', sx: right, show: ({ goals }: EmployeeRow) => <Goals goals={goals} /> }] : []),
        { key: 'onTime', label: 'On time', tip: 'Work of this month that was done by its day', sx: right, show: (row) => <OnTime row={row} /> },
        { key: 'away', label: 'Away', sx: { pl: '26px', pr: '16px' }, show: (row) => <Away row={row} /> },
    ];
    return (
        <Box sx={{ position: 'relative', overflowX: 'auto' }}>
            <Box component="table" aria-label={LABEL} sx={{ width: '100%', minWidth: 1080, borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.8125rem' }}>
                <Box component="thead" sx={{ ...type.small, color: dash.ink2 }}>
                    <tr>
                        {columns.map(({ key, label, tip, sx }) => (
                            <Head key={key} tip={tip} sx={{ ...sx, borderTop: `1px solid ${dash.line}` }}>
                                {label}
                            </Head>
                        ))}
                    </tr>
                </Box>
                <tbody>
                    {rows.map((row) => (
                        <Box component="tr" key={row.person.username} sx={{ transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: tint(dash.accent, 5) }, ...stillSx }}>
                            {columns.map(({ key, sx, cellSx, show }) => (
                                <Box component="td" key={key} sx={{ ...cell, height: 51, ...sx, ...cellSx }}>
                                    {show(row)}
                                </Box>
                            ))}
                        </Box>
                    ))}
                </tbody>
            </Box>
        </Box>
    );
}

/** The same on a phone: a block each. */
export const EmployeeBlocks = ({ rows, most, month }: EmployeeListProps) => (
    <Box component="ul" aria-label={LABEL} sx={{ listStyle: 'none', m: 0, p: 0, fontSize: '0.8125rem' }}>
        {rows.map((row) => {
            const { person, load, reasons, customers, goals, onTime, onLeave, away } = row;
            return (
                <Box component="li" key={person.username} sx={{ p: '12px 14px', borderTop: `1px solid ${dash.line}` }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                        <EmployeeName person={person} about={person.job} />
                        {load.level && <LoadChip level={load.level} />}
                    </Box>
                    <Box sx={{ mt: '8px', color: dash.ink, ...tnum }}>
                        <WorkBar row={row} most={most} />
                    </Box>
                    {reasons.length > 0 && (
                        <Box sx={{ mt: '4px', color: dash.ink }}>
                            <WhyHelp row={row} />
                        </Box>
                    )}
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '1px 12px', mt: '3px', color: dash.ink2, ...tnum }}>
                        {customers && <span>{fmtCount(customers.need)} of {plural(customers.total, 'customer')} in need</span>}
                        {goals !== null && <span>{month} goals {goals}%</span>}
                        {onTime !== null && <span>On time {onTime}%</span>}
                        {(onLeave || away) && <span>{onLeave ? 'On leave' : `Away ${awayText(away!)}`}</span>}
                    </Box>
                </Box>
            );
        })}
    </Box>
);
