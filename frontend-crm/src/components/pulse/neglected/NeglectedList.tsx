import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { dash, ellipsis, HOVER, stillSx, tint, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import { daysApart, exactMoney, plural } from '@/components/dashboards/kit/numbers';
import type { PulseNeglectedOwner, PulseNeglectedRow } from '@/types/pulseScreens.types';
import { fmtMoneyCompact, fmtShortDay } from '@/utils/formats';
import { ModuleDot } from '../kit/Bars';
import { WarnChip } from '../kit/marks';
import { PersonName } from '../kit/PersonName';
import { RecordName } from '../kit/RecordName';
import { RemindButton } from '../now/RemindButton';
import { placeName } from '../places';

export interface NeglectedListProps {
    rows: readonly PulseNeglectedRow[];
    today: string;
    /** The query of this screen, for the way back from a person's day. */
    back: string;
    /** The viewer, who isn't reminded. */
    self: string;
    /** The record being reminded of. */
    sending: string | null;
    onRemind: (username: string, record: { module: string; id: string }) => void;
}

const LIST_LABEL = 'Records nothing has happened on';
const rowKey = ({ record, since }: PulseNeglectedRow, i: number) => record.id ?? `hidden${since}${i}`;

function Owner({ person, back }: { person: PulseNeglectedOwner; back: string }) {
    if (person.active) return <PersonName person={person} back={back} sx={{ fontWeight: 500, color: dash.ink2 }} />;
    return (
        <Box component="span" data-tip="They no longer use the CRM" sx={{ color: dash.muted, ...ellipsis }}>
            {person.name} (left)
        </Box>
    );
}

/** Whose it is: the first of them, and how many more. */
function Owners({ owners, back, photo = false }: { owners: PulseNeglectedRow['owners']; back: string; photo?: boolean }) {
    const [first, ...others] = owners;
    if (!first) return <WarnChip dashed>Nobody’s</WarnChip>;
    return (
        <Box data-tip={owners.map(({ name }) => name).join('\n')} sx={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            {photo && <UserAvatar name={first.name} photoUrl={first.photoUrl} size={22} />}
            <Owner person={first} back={back} />
            {others.length > 0 && <Box component="span">+{others.length}</Box>}
        </Box>
    );
}

const Amount = ({ amount }: { amount: number | null }) => (amount === null ? <>–</> : <span data-tip={exactMoney(amount)}>{fmtMoneyCompact(amount)}</span>);

const sinceText = ({ since }: PulseNeglectedRow, today: string) => plural(daysApart(since, today), 'day');
const followUpText = ({ missed }: PulseNeglectedRow) => (missed === null ? 'None planned' : `Missed ${fmtShortDay(missed)}`);

function Remind({ row: { record, owners, remindedAt }, self, sending, onRemind }: { row: PulseNeglectedRow } & Pick<NeglectedListProps, 'self' | 'sending' | 'onRemind'>) {
    const { module, id, name } = record;
    const person = owners.find((owner) => owner.active && owner.username !== self);
    if (!id || !person) return null;
    return <RemindButton name={`${person.name} of ${name ?? placeName(module)}`} remindedAt={remindedAt} sending={sending === id} onRemind={() => onRemind(person.username, { module, id })} />;
}

const cell: Sx = { height: 42, p: '0 10px', borderTop: `1px solid ${dash.line}`, textAlign: 'left', whiteSpace: 'nowrap', color: dash.ink2, ...tnum };
const Head = ({ children, sx, tip }: { children?: ReactNode; sx?: Sx; tip?: string }) => (
    <Box component="th" scope="col" data-tip={tip} sx={{ p: '0 10px', height: 32, textAlign: 'left', fontWeight: 'inherit', whiteSpace: 'nowrap', ...sx }}>
        {children}
    </Box>
);

/** All of them in one table: neglected longest first. */
export function NeglectedTable({ rows, today, back, ...remind }: NeglectedListProps) {
    const worth = rows.some(({ amount }) => amount !== null);
    return (
        <Box sx={{ position: 'relative', overflowX: 'auto' }}>
            <Box component="table" aria-label={LIST_LABEL} sx={{ width: '100%', minWidth: 820, borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.8125rem' }}>
                <Box component="thead" sx={{ ...type.small, color: dash.ink2 }}>
                    <tr>
                        <Head sx={{ pl: '16px' }}>Record</Head>
                        <Head>Stage</Head>
                        {worth && <Head sx={{ textAlign: 'right' }}>Value</Head>}
                        <Head>Owner</Head>
                        <Head tip={'Days since the last change, activity, email or quotation\nOr since the follow-up that was missed, when that is later'}>Untouched for</Head>
                        <Head tip={'Missed: the last follow-up’s day went by and nothing came after it\nNone planned: no next step was ever set'}>Follow-up</Head>
                        <Head sx={{ pr: '16px' }}>
                            <Box component="span" sx={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}>
                                Reminder
                            </Box>
                        </Head>
                    </tr>
                </Box>
                <tbody>
                    {rows.map((row, i) => (
                        <Box component="tr" key={rowKey(row, i)} sx={{ transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: tint(dash.accent, 5) }, ...stillSx }}>
                            <Box component="td" sx={{ ...cell, pl: '16px', width: '34%', maxWidth: 0, minWidth: 180 }}>
                                <Box data-tip={row.record.name ? `${row.record.name}\n${placeName(row.record.module)}` : 'You can’t open this record'} sx={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
                                    <ModuleDot module={row.record.module} />
                                    <RecordName record={row.record} />
                                </Box>
                            </Box>
                            <Box component="td" sx={{ ...cell, maxWidth: 170, ...ellipsis }}>
                                {row.stage ?? '–'}
                            </Box>
                            {worth && (
                                <Box component="td" sx={{ ...cell, textAlign: 'right' }}>
                                    <Amount amount={row.amount} />
                                </Box>
                            )}
                            <Box component="td" sx={{ ...cell, width: '20%', maxWidth: 0, minWidth: 140 }}>
                                <Owners owners={row.owners} back={back} photo />
                            </Box>
                            <Box component="td" sx={cell}>
                                <Box component="span" sx={{ fontWeight: 600, color: dash.ink }}>
                                    {sinceText(row, today)}
                                </Box>{' '}
                                · {fmtShortDay(row.since)}
                            </Box>
                            <Box component="td" sx={{ ...cell, ...(row.missed === null ? { color: dash.muted } : {}) }}>
                                {followUpText(row)}
                            </Box>
                            <Box component="td" sx={{ ...cell, pr: '16px', textAlign: 'right' }}>
                                <Remind row={row} {...remind} />
                            </Box>
                        </Box>
                    ))}
                </tbody>
            </Box>
        </Box>
    );
}

/** The same on a phone: a block each. */
export function NeglectedBlocks({ rows, today, back, ...remind }: NeglectedListProps) {
    return (
        <Box component="ul" aria-label={LIST_LABEL} sx={{ listStyle: 'none', m: 0, p: 0, fontSize: '0.8125rem' }}>
            {rows.map((row, i) => (
                <Box component="li" key={rowKey(row, i)} sx={{ display: 'flex', alignItems: 'center', gap: '10px', p: '11px 14px', '&:not(:first-of-type)': { borderTop: `1px solid ${dash.line}` } }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.875rem' }}>
                            <ModuleDot module={row.record.module} />
                            <RecordName record={row.record} />
                        </Box>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px', mt: '4px', color: dash.ink2, ...tnum }}>
                            <Box component="span" sx={{ fontWeight: 600, color: dash.ink }}>
                                {sinceText(row, today)}
                            </Box>
                            <span>{followUpText(row)}</span>
                            {row.stage && <span>{row.stage}</span>}
                            {row.amount !== null && <Amount amount={row.amount} />}
                            <Owners owners={row.owners} back={back} />
                        </Box>
                    </Box>
                    <Remind row={row} {...remind} />
                </Box>
            ))}
        </Box>
    );
}
