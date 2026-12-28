import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { dash, ellipsis, HOVER, stillSx, tint, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import { exactMoney, plural } from '@/components/dashboards/kit/numbers';
import { StateMark } from '@/components/pulse/kit/marks';
import type { CustomerHealthRow, HealthReasonKind } from '@/types/customer360.types';
import { fmtCount } from '@/utils/formats';
import { RecordTitle } from '../kit';
import { dayText, sinceText } from '../words';
import { HealthChip } from './HealthChip';

export interface HealthListProps {
    rows: readonly CustomerHealthRow[];
    today: string;
    /** The kind of reason the list is narrowed to. */
    why: HealthReasonKind | null;
}

const LIST_LABEL = 'Customers and how they are doing';

export const CustomerName = ({ id, children }: { id: string; children: string }) => (
    <RecordTitle record={{ module: 'organizations', id }} sx={{ fontWeight: 600, color: 'var(--crm-text-blue-700)', '&:hover': { color: 'var(--crm-text-blue-600)', textDecoration: 'underline' } }}>
        {children}
    </RecordTitle>
);

/** The first reason, or the one the list is narrowed to, and how many more there are; the tooltip has them all. */
export function Why({ reasons, why = null }: Pick<CustomerHealthRow, 'reasons'> & Partial<Pick<HealthListProps, 'why'>>) {
    const first = reasons.find(({ kind }) => kind === why) ?? reasons[0];
    if (!first) return <>–</>;
    return (
        <Box component="span" data-tip={reasons.map(({ text }) => text).join('\n')} sx={{ color: dash.ink }}>
            {first.text}
            {reasons.length > 1 && <Box component="span" sx={{ color: dash.ink2 }}> +{reasons.length - 1}</Box>}
        </Box>
    );
}

function NextEnd({ end, today }: { end: CustomerHealthRow['nextEnd']; today: string }) {
    if (!end) return <>–</>;
    const day = dayText(end.day, today);
    return end.daysLeft < 0 ? <Box component="span" sx={{ color: dash.badText }}>Ended {day}</Box> : <span data-tip={end.daysLeft ? `In ${plural(end.daysLeft, 'day')}` : 'Today'}>{day}</span>;
}

export function Tickets({ tickets }: Pick<CustomerHealthRow, 'tickets'>) {
    if (!tickets) return null;
    const { open, late } = tickets;
    if (!late) return <Box component="span" sx={open ? undefined : { color: dash.muted }}>{fmtCount(open)}</Box>;
    return (
        <Box component="span" data-tip={`${plural(late, 'ticket')} late, ${fmtCount(open)} open`} sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <StateMark mark="attention" size={10} />
            {fmtCount(late)} of {fmtCount(open)}
        </Box>
    );
}

/** A cell of the list's table. */
export const cell: Sx = { height: 44, p: '0 10px', borderTop: `1px solid ${dash.line}`, textAlign: 'left', whiteSpace: 'nowrap', color: dash.ink, ...tnum };
export const right: Sx = { textAlign: 'right' };
export const Head = ({ children, sx, tip }: { children: ReactNode; sx?: Sx; tip?: string }) => (
    <Box component="th" scope="col" data-tip={tip} sx={{ p: '0 10px', height: 36, textAlign: 'left', fontWeight: 600, whiteSpace: 'nowrap', ...sx }}>
        {children}
    </Box>
);

/** All of them in one table, who needs us most first. */
export function HealthTable({ rows, today, why }: HealthListProps) {
    const money = rows.some(({ yearly }) => yearly !== null);
    const ends = rows.some(({ nextEnd }) => nextEnd !== null);
    const tickets = rows.some((row) => row.tickets !== null);
    return (
        <Box sx={{ position: 'relative', overflowX: 'auto' }}>
            <Box component="table" aria-label={LIST_LABEL} sx={{ width: '100%', minWidth: 940, borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.8125rem' }}>
                <Box component="thead" sx={{ ...type.small, color: dash.ink2 }}>
                    <tr>
                        <Head sx={{ pl: '16px' }}>Customer</Head>
                        <Head>Health</Head>
                        <Head>Why</Head>
                        {money && (
                            <Head sx={right} tip="What their contracts are worth in a year">
                                A year
                            </Head>
                        )}
                        {ends && <Head tip="The contract that ends first and isn’t renewed">Next end</Head>}
                        {tickets && (
                            <Head sx={right} tip="Open tickets">
                                Tickets
                            </Head>
                        )}
                        <Head sx={right}>Last talk</Head>
                        <Head sx={{ pl: '26px', pr: '16px' }}>Owner</Head>
                    </tr>
                </Box>
                <tbody>
                    {rows.map((row) => (
                        <Box component="tr" key={row.id} sx={{ transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: tint(dash.accent, 5) }, ...stillSx }}>
                            <Box component="td" sx={{ ...cell, pl: '16px', width: '22%', maxWidth: 0, minWidth: 170 }}>
                                <Box data-tip={row.name} sx={ellipsis}>
                                    <CustomerName id={row.id}>{row.name}</CustomerName>
                                </Box>
                            </Box>
                            <Box component="td" sx={cell}>
                                <HealthChip level={row.level} />
                            </Box>
                            <Box component="td" sx={{ ...cell, width: '32%', maxWidth: 0, minWidth: 210, ...ellipsis }}>
                                <Why reasons={row.reasons} why={why} />
                            </Box>
                            {money && (
                                <Box component="td" sx={{ ...cell, ...right }}>
                                    {row.yearly === null ? '–' : exactMoney(row.yearly)}
                                </Box>
                            )}
                            {ends && (
                                <Box component="td" sx={cell}>
                                    <NextEnd end={row.nextEnd} today={today} />
                                </Box>
                            )}
                            {tickets && (
                                <Box component="td" sx={{ ...cell, ...right }}>
                                    <Tickets tickets={row.tickets} />
                                </Box>
                            )}
                            <Box component="td" sx={{ ...cell, ...right }}>
                                {row.talk ? sinceText(row.talk, today) : 'None'}
                            </Box>
                            <Box component="td" sx={{ ...cell, pl: '26px', pr: '16px', width: '15%', maxWidth: 0, minWidth: 130, ...ellipsis }}>
                                {row.owner?.name ?? 'Nobody'}
                            </Box>
                        </Box>
                    ))}
                </tbody>
            </Box>
        </Box>
    );
}

/** The same on a phone: a block each. */
export const HealthBlocks = ({ rows, today, why }: HealthListProps) => (
    <Box component="ul" aria-label={LIST_LABEL} sx={{ listStyle: 'none', m: 0, p: 0, fontSize: '0.8125rem' }}>
        {rows.map((row) => (
            <Box component="li" key={row.id} sx={{ p: '11px 14px', borderTop: `1px solid ${dash.line}` }}>
                <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px', fontSize: '0.875rem' }}>
                    <CustomerName id={row.id}>{row.name}</CustomerName>
                    <HealthChip level={row.level} />
                </Box>
                {row.reasons.length > 0 && (
                    <Box sx={{ mt: '3px' }}>
                        <Why reasons={row.reasons} why={why} />
                    </Box>
                )}
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '1px 12px', mt: '3px', color: dash.ink2, ...tnum }}>
                    {row.yearly !== null && <span>{exactMoney(row.yearly)} a year</span>}
                    <span>{row.talk ? `Last talk ${row.talk === today ? 'today' : `${sinceText(row.talk, today)} ago`}` : 'No talk yet'}</span>
                    <span>{row.owner?.name ?? 'Nobody’s'}</span>
                </Box>
            </Box>
        ))}
    </Box>
);
