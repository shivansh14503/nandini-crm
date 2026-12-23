'use client';

import { useState } from 'react';
import { Box } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import type { RenewalsScreenDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { Card, MoreButton, Segmented } from '../../kit/Card';
import { dash, ellipsis, HOVER, hueMark, MORPH, plainButton, stillSx, tint, tnum, type } from '../../kit/dash';
import { Figure } from '../../kit/Figure';
import { exactMoney } from '../../kit/numbers';
import { useStoredPick } from '../../kit/useStoredPick';
import { useDesk } from '../../records/desk';
import { OwnerMark } from '../../records/RecordRows';
import { contractsBehind, countText, unbilledBehind, worthOf, type PeopleKey, type PeopleList, type PersonWorth } from './renewalParts';

export interface RenewalPeoplePanelProps {
    data: Pick<RenewalsScreenDto, 'contracts' | 'day'>;
    /** Whose what is, per list (`peopleLists`); at least one. */
    lists: readonly PeopleList[];
    stale: boolean;
    /** People listed before "Show all"; six are as tall as the chart beside them. */
    limit?: number;
}

const LISTS: Readonly<Record<PeopleKey, { label: string; tip: string }>> = {
    contracts: { label: 'Contracts', tip: 'Contracts\nEnded in the last 90 days, or ending in the next 90' },
    unbilled: { label: 'Not billed', tip: 'Not billed\nWhat is left to bill of the deals each person has' },
};

/** Whose the money is that can slip, so one knows whom to ask. A press lists that person's records. */
export function RenewalPeoplePanel({ data, lists, stale, limit = 6 }: RenewalPeoplePanelProps) {
    const desk = useDesk();
    const [key, setKey] = useStoredPick(
        'renewals-people',
        lists.map((list) => list.key),
    );
    const [all, setAll] = useState(false);
    const rows = lists.find((list) => list.key === key)?.rows ?? [];
    const alone = lists.length === 1;
    // One hidden row is worth its place more than a button that says so.
    const shown = all || rows.length <= limit + 1 ? rows : rows.slice(0, limit);
    // Contracts without a Contract Value can only be counted.
    const money = rows.some(({ amount }) => amount > 0);
    const weigh = (row: PersonWorth) => (money ? row.amount : row.count);
    const max = Math.max(...rows.map(weigh));
    const open = ({ person }: PersonWorth) => {
        const records = key === 'unbilled' || !data.contracts ? unbilledBehind() : contractsBehind(data.contracts.windows, null, data.day);
        desk.show({ ...records, where: [{ field: 'owner', value: person?.username ?? '', label: person?.name ?? 'Unassigned' }] });
    };
    return (
        <Card
            title={alone ? `${LISTS[key].label} by person` : 'By person'}
            aside={!alone && <Segmented label="By person" items={lists.map((list) => ({ key: list.key, ...LISTS[list.key] }))} value={key} onChange={setKey} />}
            stale={stale}
        >
            <Box component="ul" sx={{ m: 0, mx: '-10px', p: 0, listStyle: 'none' }}>
                {shown.map((row) => (
                    <PersonRow key={row.person?.username ?? ''} row={row} of={key} share={weigh(row) / max} money={money} onPick={() => open(row)} />
                ))}
            </Box>
            {rows.length > shown.length && (
                <MoreButton onClick={() => setAll(true)} sx={{ ml: '-10px' }}>
                    Show all {fmtCount(rows.length)}
                </MoreButton>
            )}
        </Card>
    );
}

/** A person, what theirs comes to and how many they are, over a slim bar that compares them. */
function PersonRow({ row, of, share, money, onPick }: { row: PersonWorth; of: PeopleKey; share: number; money: boolean; onPick: () => void }) {
    const { person, count } = row;
    const { amount } = worthOf(row);
    const name = person?.name ?? 'Unassigned';
    const counted = countText(of, count);
    return (
        <li>
            <Box
                component="button"
                type="button"
                onClick={onPick}
                aria-label={`${name}: ${money ? `${amount === null ? 'no value' : exactMoney(amount)}, ` : ''}${counted}`}
                data-tip={[...(money ? [amount === null ? '—' : exactMoney(amount)] : []), counted, name].join('\n')}
                sx={{
                    ...plainButton,
                    position: 'relative',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    width: '100%',
                    height: 44,
                    px: '10px',
                    pb: '6px',
                    borderRadius: '10px',
                    ...type.body,
                    transition: `background-color ${HOVER}`,
                    '&:hover': { backgroundColor: tint(dash.accent, 6) },
                    '&:hover .bar': { opacity: 1 },
                }}
            >
                <Box aria-hidden sx={{ position: 'absolute', left: 10, right: 10, bottom: 5, height: 3, borderRadius: '2px', backgroundColor: dash.track, overflow: 'hidden' }}>
                    <Box
                        className="bar"
                        sx={{ height: '100%', borderRadius: '2px', backgroundColor: hueMark(money ? 'money' : 'accent'), opacity: 0.8, transition: `width ${MORPH}, opacity ${HOVER}`, ...stillSx }}
                        style={{ width: `${Math.max(1.5, 100 * share)}%` }}
                    />
                </Box>
                {person ? <UserAvatar name={person.name} photoUrl={person.photoUrl} size={22} /> : <OwnerMark person={null} size={22} />}
                <Box component="span" sx={{ flex: 1, ...ellipsis, ...(person ? {} : { color: dash.muted }) }}>
                    {name}
                </Box>
                {money && (amount === null ? '—' : <Figure value={amount} money sx={{ fontWeight: 500 }} />)}
                <Box component="span" sx={{ minWidth: 22, textAlign: 'right', fontSize: '0.8125rem', ...tnum, ...(money ? { color: dash.muted } : { fontWeight: 500 }) }}>
                    {fmtCount(count)}
                </Box>
            </Box>
        </li>
    );
}
