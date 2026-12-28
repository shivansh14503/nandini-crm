import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { dash, focusRing, HOVER, stillSx, tint, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import type { PulseDays, PulseUsageRow } from '@/types/pulseScreens.types';
import { fmtCount } from '@/utils/formats';
import { ShareMeter } from '../kit/GoalMeter';
import { WarnChip } from '../kit/marks';
import { PersonName } from '../kit/PersonName';
import { lengthText } from '../kit/time';
import { modulesTip, seenText, unknownText } from './usageText';

export interface UsageListProps {
    rows: readonly PulseUsageRow[];
    period: PulseDays;
    today: string;
    /** Pulse records which pages people open. */
    withModules: boolean;
    /** The query of this screen, for the way back from a person's day. */
    back: string;
}

/** On how many of the days they used it; of one day whether they did. */
function Days({ row, period, today }: { row: PulseUsageRow } & Pick<UsageListProps, 'period' | 'today'>) {
    const oneDay = period.from === period.to;
    const unknown = unknownText(row, oneDay);
    if (unknown) {
        return (
            <Box component="span" sx={{ color: dash.muted, whiteSpace: 'nowrap' }}>
                {unknown}
            </Box>
        );
    }
    if (oneDay) return row.days ? <>Yes</> : <WarnChip dashed>{period.from === today ? 'Not yet' : 'No'}</WarnChip>;
    const count = `${row.days} of ${row.of}`;
    if (row.level === 'never') return <WarnChip dashed>{count}</WarnChip>;
    if (row.level === 'hardly') return <WarnChip>{count}</WarnChip>;
    return (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '9px', color: dash.ink2, whiteSpace: 'nowrap', ...tnum }}>
            <ShareMeter share={row.days / row.of} sx={{ width: 56 }} />
            {count}
        </Box>
    );
}

/** How many modules they used, out of those they can open. */
const Modules = ({ row }: { row: PulseUsageRow }) => {
    const tip = modulesTip(row);
    if (!tip) return <>–</>;
    return (
        <Box component="span" data-tip={tip} tabIndex={0} sx={{ borderRadius: '5px', whiteSpace: 'nowrap', ...focusRing }}>
            {row.unused.length ? `${row.modules.length} of ${row.modules.length + row.unused.length}` : row.modules.length}
        </Box>
    );
};

const activeText = (row: PulseUsageRow) => (row.activeSeconds ? lengthText(row.activeSeconds) : '–');

const cell: Sx = { height: 42, p: '0 10px', borderTop: `1px solid ${dash.line}`, textAlign: 'left', whiteSpace: 'nowrap', color: dash.ink2, ...tnum };
const number: Sx = { ...cell, textAlign: 'right' };
const Head = ({ children, sx, tip }: { children: ReactNode; sx?: Sx; tip?: string }) => (
    <Box component="th" scope="col" data-tip={tip} sx={{ p: '0 10px', height: 32, textAlign: 'left', fontWeight: 'inherit', whiteSpace: 'nowrap', ...sx }}>
        {children}
    </Box>
);
const right: Sx = { textAlign: 'right' };

/** Everybody in one table: who uses the CRM least first. */
export function UsageTable({ rows, period, today, withModules, back }: UsageListProps) {
    const oneDay = period.from === period.to;
    return (
        <Box sx={{ position: 'relative', overflowX: 'auto' }}>
            <Box component="table" aria-label="How often people use the CRM" sx={{ width: '100%', minWidth: 760, borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.8125rem' }}>
                <Box component="thead" sx={{ ...type.small, color: dash.ink2 }}>
                    <tr>
                        <Head sx={{ pl: '16px' }}>Person</Head>
                        <Head tip={`Opened the CRM, signed in or changed something${oneDay ? '' : '\nOut of the working days they weren’t away'}`}>{oneDay ? 'Used it' : 'Days used'}</Head>
                        <Head>Last seen</Head>
                        <Head sx={right} tip={oneDay ? 'Time using the CRM' : 'Average on the days they were active'}>
                            {oneDay ? 'Active time' : 'Active a day'}
                        </Head>
                        <Head sx={right} tip="Records they created, changed or deleted">
                            Changes
                        </Head>
                        {withModules && (
                            <Head sx={{ ...right, pr: '16px' }} tip="Out of those their role opens">
                                Modules
                            </Head>
                        )}
                    </tr>
                </Box>
                <tbody>
                    {rows.map((row) => (
                        <Box component="tr" key={row.person.username} sx={{ transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: tint(dash.accent, 5) }, ...stillSx }}>
                            <Box component="td" sx={{ ...cell, pl: '16px', width: '30%', maxWidth: 0, minWidth: 180 }}>
                                <Box data-tip={`${row.person.name}\n${row.person.role}`} sx={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
                                    <UserAvatar name={row.person.name} photoUrl={row.person.photoUrl} size={24} />
                                    <PersonName person={row.person} back={back} />
                                </Box>
                            </Box>
                            <Box component="td" sx={cell}>
                                <Days row={row} period={period} today={today} />
                            </Box>
                            <Box component="td" sx={cell}>
                                {seenText(row, today)}
                            </Box>
                            <Box component="td" sx={number}>
                                {activeText(row)}
                            </Box>
                            <Box component="td" sx={number}>
                                {fmtCount(row.changes)}
                            </Box>
                            {withModules && (
                                <Box component="td" sx={{ ...number, pr: '16px' }}>
                                    <Modules row={row} />
                                </Box>
                            )}
                        </Box>
                    ))}
                </tbody>
            </Box>
        </Box>
    );
}

/** The same on a phone: a block each. */
export function UsageBlocks({ rows, period, today, withModules, back }: UsageListProps) {
    return (
        <Box component="ul" aria-label="How often people use the CRM" sx={{ listStyle: 'none', m: 0, p: 0, fontSize: '0.8125rem' }}>
            {rows.map((row) => (
                <Box component="li" key={row.person.username} sx={{ p: '11px 14px', '&:not(:first-of-type)': { borderTop: `1px solid ${dash.line}` } }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <PersonName person={row.person} back={back} sx={{ flex: 1, fontSize: '0.875rem' }} />
                        <Days row={row} period={period} today={today} />
                    </Box>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px', mt: '4px', color: dash.ink2, ...tnum }}>
                        <span>{row.lastSeen === null && row.invited ? seenText(row, today) : `Seen: ${seenText(row, today)}`}</span>
                        {row.activeSeconds > 0 && <span>{activeText(row)} {period.from === period.to ? 'active' : 'a day'}</span>}
                        {row.changes > 0 && <span>{fmtCount(row.changes)} changes</span>}
                        {withModules && modulesTip(row) && (
                            <span>
                                <Modules row={row} /> modules
                            </span>
                        )}
                    </Box>
                </Box>
            ))}
        </Box>
    );
}
