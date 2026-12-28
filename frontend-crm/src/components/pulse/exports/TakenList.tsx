import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { dash, ellipsis, HOVER, stillSx, tint, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import { plural } from '@/components/dashboards/kit/numbers';
import type { PulseTaken } from '@/types/pulseScreens.types';
import { fmtCount } from '@/utils/formats';
import { PersonName } from '../kit/PersonName';
import { RecordName } from '../kit/RecordName';
import { momentText } from '../kit/time';
import { placeName } from '../places';
import { TAKEN_KINDS, thingTitle } from './takenText';

export interface TakenListProps {
    rows: readonly PulseTaken[];
    today: string;
    /** The query of this screen, for the way back from a person's day. */
    back: string;
}

const LIST_LABEL = 'What was taken out of the CRM';

export function TakenIcon({ kind }: { kind: PulseTaken['kind'] }) {
    const { Icon } = TAKEN_KINDS.find(({ key }) => key === kind)!;
    return <Icon aria-hidden sx={{ fontSize: 17, flexShrink: 0, color: dash.ink2 }} />;
}

/** Who took it; somebody who left has no day to open. */
function Who({ row: { person, signedInAs }, back }: { row: PulseTaken; back: string }) {
    return (
        <Box data-tip={signedInAs ? `${person.name}\nSigned in as ${signedInAs}` : undefined} sx={{ display: 'flex', alignItems: 'baseline', gap: '5px', minWidth: 0 }}>
            {person.active ? (
                <PersonName person={person} back={back} />
            ) : (
                <Box component="span" data-tip="They no longer use the CRM" sx={{ color: dash.muted, ...ellipsis }}>
                    {person.name} (left)
                </Box>
            )}
            {signedInAs && <Box component="span" sx={{ ...type.small, ...ellipsis }}>as {signedInAs}</Box>}
        </Box>
    );
}

/** The record it was of, or how long a file was. */
function Of({ row: { record, rows } }: { row: PulseTaken }) {
    if (record) return record.name ? <RecordName record={record} /> : <span data-tip="You can’t open this record">A record of {placeName(record.module)}</span>;
    return <>{rows === null ? '–' : plural(rows, 'row')}</>;
}

const cell: Sx = { height: 42, p: '0 10px', borderTop: `1px solid ${dash.line}`, textAlign: 'left', whiteSpace: 'nowrap', color: dash.ink2, ...tnum };
const Head = ({ children, sx, tip }: { children: ReactNode; sx?: Sx; tip?: string }) => (
    <Box component="th" scope="col" data-tip={tip} sx={{ p: '0 10px', height: 32, textAlign: 'left', fontWeight: 'inherit', whiteSpace: 'nowrap', ...sx }}>
        {children}
    </Box>
);

/** All of it in one table, the newest first. */
export const TakenTable = ({ rows, today, back }: TakenListProps) => (
    <Box sx={{ position: 'relative', overflowX: 'auto' }}>
        <Box component="table" aria-label={LIST_LABEL} sx={{ width: '100%', minWidth: 720, borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.8125rem' }}>
            <Box component="thead" sx={{ ...type.small, color: dash.ink2 }}>
                <tr>
                    <Head sx={{ pl: '16px' }}>Person</Head>
                    <Head>What</Head>
                    <Head tip="The record it was of, or how many rows an exported file had">Details</Head>
                    <Head sx={{ pr: '16px', textAlign: 'right' }}>When</Head>
                </tr>
            </Box>
            <tbody>
                {rows.map((row) => (
                    <Box component="tr" key={row.id} sx={{ transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: tint(dash.accent, 5) }, ...stillSx }}>
                        <Box component="td" sx={{ ...cell, pl: '16px', width: '28%', maxWidth: 0, minWidth: 170 }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
                                <UserAvatar name={row.person.name} photoUrl={row.person.photoUrl} size={24} />
                                <Who row={row} back={back} />
                            </Box>
                        </Box>
                        <Box component="td" sx={{ ...cell, width: '34%', maxWidth: 0, minWidth: 180 }}>
                            <Box data-tip={thingTitle(row)} sx={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                                <TakenIcon kind={row.kind} />
                                <Box component="span" sx={{ color: dash.ink, ...ellipsis }}>
                                    {thingTitle(row)}
                                </Box>
                            </Box>
                        </Box>
                        <Box component="td" sx={{ ...cell, maxWidth: 0, minWidth: 150 }}>
                            <Box data-tip={row.record?.name ?? undefined} sx={{ display: 'flex', minWidth: 0 }}>
                                <Of row={row} />
                            </Box>
                        </Box>
                        <Box component="td" sx={{ ...cell, pr: '16px', textAlign: 'right', width: '1%' }}>
                            {momentText(row.at, today)}
                        </Box>
                    </Box>
                ))}
            </tbody>
        </Box>
    </Box>
);

/** The same on a phone: a block each. */
export const TakenBlocks = ({ rows, today, back }: TakenListProps) => (
    <Box component="ul" aria-label={LIST_LABEL} sx={{ listStyle: 'none', m: 0, p: 0, fontSize: '0.8125rem' }}>
        {rows.map((row) => (
            <Box component="li" key={row.id} sx={{ display: 'flex', gap: '10px', p: '11px 14px', '&:not(:first-of-type)': { borderTop: `1px solid ${dash.line}` } }}>
                <TakenIcon kind={row.kind} />
                <Box sx={{ flex: 1, minWidth: 0, color: dash.ink2, ...tnum }}>
                    <Box sx={{ fontSize: '0.875rem', color: dash.ink, overflowWrap: 'anywhere' }}>{thingTitle(row)}</Box>
                    <Box sx={{ display: 'flex', mt: '2px', minWidth: 0 }}>
                        <Of row={row} />
                    </Box>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px', mt: '4px' }}>
                        <Who row={row} back={back} />
                        <span>{momentText(row.at, today)}</span>
                    </Box>
                </Box>
            </Box>
        ))}
    </Box>
);

/** `3 exports with 900 rows, 2 PDFs`: what somebody took, in words. */
export const takenWords = (counts: Record<PulseTaken['kind'], number>, rows: number): string =>
    TAKEN_KINDS.filter(({ key }) => counts[key] > 0)
        .map(({ key, one, many }) => `${fmtCount(counts[key])} ${counts[key] === 1 ? one : many}${key === 'export' ? ` with ${plural(rows, 'row')}` : ''}`)
        .join(', ');
