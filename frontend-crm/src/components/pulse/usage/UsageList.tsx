import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { dash, focusRing, HOVER, stillSx, tint, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import { plural } from '@/components/dashboards/kit/numbers';
import type { PulseUsageRow } from '@/types/pulseScreens.types';
import { fmtCount } from '@/utils/formats';
import { ShareMeter } from '../kit/GoalMeter';
import { LevelMark, WarnChip } from '../kit/marks';
import { PersonName } from '../kit/PersonName';
import { lengthText } from '../kit/time';
import { modulesTip, seenText, unknownText, type UsageLevel } from './usageText';

export interface UsageListProps {
    rows: readonly PulseUsageRow[];
    levels: readonly UsageLevel[];
    /** Of one day there is nothing to average. */
    oneDay: boolean;
    today: string;
    /** Pulse records which pages people open. */
    withModules: boolean;
    /** The query of this screen, for the way back from a person's day. */
    back: string;
}

/** How much they use it, or why that can't be told. */
function Use({ row, levels, oneDay }: { row: PulseUsageRow } & Pick<UsageListProps, 'levels' | 'oneDay'>) {
    const level = levels.find(({ key }) => key === row.level);
    if (!level) {
        return (
            <Box component="span" sx={{ color: dash.muted, whiteSpace: 'nowrap' }}>
                {unknownText(row, oneDay)}
            </Box>
        );
    }
    if (level.key === 'inactive' || level.key === 'low') {
        return (
            <WarnChip dashed={level.key === 'inactive'} tip={level.tip}>
                {level.short}
            </WarnChip>
        );
    }
    return (
        <Box component="span" data-tip={level.tip} sx={{ display: 'inline-flex', alignItems: 'center', gap: '7px', color: dash.ink, whiteSpace: 'nowrap' }}>
            <LevelMark level={level.key} />
            {level.short}
        </Box>
    );
}

/** On how many of the days they used it. */
const Days = ({ row: { days, of } }: { row: PulseUsageRow }) =>
    of === 0 ? (
        <>–</>
    ) : (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '9px', whiteSpace: 'nowrap', ...tnum }}>
            <ShareMeter share={days / of} sx={{ width: 56 }} />
            {days} of {of}
        </Box>
    );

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
export function UsageTable({ rows, levels, oneDay, today, withModules, back }: UsageListProps) {
    return (
        <Box sx={{ position: 'relative', overflowX: 'auto' }}>
            <Box component="table" aria-label="How much people use the CRM" sx={{ width: '100%', minWidth: 820, borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.8125rem' }}>
                <Box component="thead" sx={{ ...type.small, color: dash.ink2 }}>
                    <tr>
                        <Head sx={{ pl: '16px' }}>Person</Head>
                        <Head tip="How much they use the CRM, by the time they are active in it">Use</Head>
                        <Head sx={right} tip={oneDay ? 'Time using the CRM: clicking, typing or scrolling' : 'Time using the CRM on an average working day, days they didn’t open it included\nDays off and days away don’t count, and today never pulls it down'}>
                            {oneDay ? 'Active time' : 'Active a day'}
                        </Head>
                        {!oneDay && <Head sx={{ pl: '22px' }} tip={'Opened the CRM, signed in or changed something\nOut of the working days they weren’t away'}>Days used</Head>}
                        <Head>Last seen</Head>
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
                                <Use row={row} levels={levels} oneDay={oneDay} />
                            </Box>
                            <Box component="td" sx={number}>
                                {activeText(row)}
                            </Box>
                            {!oneDay && (
                                <Box component="td" sx={{ ...cell, pl: '22px' }}>
                                    <Days row={row} />
                                </Box>
                            )}
                            <Box component="td" sx={cell}>
                                {seenText(row, today)}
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
export function UsageBlocks({ rows, levels, oneDay, today, withModules, back }: UsageListProps) {
    return (
        <Box component="ul" aria-label="How much people use the CRM" sx={{ listStyle: 'none', m: 0, p: 0, fontSize: '0.8125rem' }}>
            {rows.map((row) => (
                <Box component="li" key={row.person.username} sx={{ p: '11px 14px', '&:not(:first-of-type)': { borderTop: `1px solid ${dash.line}` } }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <PersonName person={row.person} back={back} sx={{ flex: 1, fontSize: '0.875rem' }} />
                        <Use row={row} levels={levels} oneDay={oneDay} />
                    </Box>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px', mt: '4px', color: dash.ink2, ...tnum }}>
                        {row.activeSeconds > 0 && <span>{activeText(row)} {oneDay ? 'active' : 'a day'}</span>}
                        {!oneDay && row.of > 0 && <span>{row.days} of {plural(row.of, 'day')}</span>}
                        <span>{row.lastSeen === null && row.invited ? seenText(row, today) : `Seen: ${seenText(row, today)}`}</span>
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
