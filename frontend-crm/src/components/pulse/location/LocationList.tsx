'use client';

import MyLocationIcon from '@mui/icons-material/MyLocation';
import { Box } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { dash, ellipsis, focusRing, HOVER, plainButton, stillSx, tint, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import type { LocationRow, LocationScreen } from '@/types/pulseLocation.types';
import { RowButton } from '../kit/RowButton';
import { canAnswer, isAsking, isFresh, placeText, statusText } from './locationText';

export interface LocationListProps {
    screen: LocationScreen;
    /** The viewer: nobody pings themselves. */
    self: string;
    /** The person a ping is being sent to. */
    sending: string | null;
    onPick: (username: string) => void;
    onPing: (username: string) => void;
}

/** Everybody the viewer may locate, and when they were last seen where; a press shows their day on the map. */
export function LocationList({ screen, self, sending, onPick, onPing }: LocationListProps) {
    return (
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {screen.people.map((row) => (
                <Row key={row.person.username} row={row} screen={screen} mine={row.person.username === self} sending={sending === row.person.username} onPick={onPick} onPing={onPing} />
            ))}
        </Box>
    );
}

function Row({ row, screen, mine, sending, onPick, onPing }: { row: LocationRow; screen: LocationScreen; mine: boolean; sending: boolean } & Pick<LocationListProps, 'onPick' | 'onPing'>) {
    const { person, place } = row;
    const asking = sending || isAsking(row, screen);
    const off = !screen.openNow ? 'Locations are recorded in business hours only' : !canAnswer(row) ? statusText(row, screen) : undefined;
    return (
        <Box component="li" sx={rowSx}>
            <Box component="button" type="button" onClick={() => onPick(person.username)} aria-label={`Where ${person.name} was today`} sx={{ ...plainButton, ...pickSx }}>
                <UserAvatar name={person.name} photoUrl={person.photoUrl} size={32} sx={place && isFresh(row, screen) ? undefined : { filter: 'grayscale(.85)', opacity: 0.75 }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Box sx={{ ...type.body, fontWeight: 600, fontSize: '0.8125rem', ...ellipsis }}>{person.name}</Box>
                    <Box sx={{ ...type.small, color: dash.ink2, ...tnum, overflowWrap: 'anywhere' }}>{place ? placeText(place, screen.today) : 'No place yet'}</Box>
                    <Box sx={{ ...type.small, overflowWrap: 'anywhere' }}>{sending ? 'Asking…' : statusText(row, screen)}</Box>
                </Box>
            </Box>
            {!mine && (
                <RowButton Icon={MyLocationIcon} label={`Ping ${person.name} for their location`} tip={off ?? 'Ask where they are now'} disabled={asking || off !== undefined} onClick={() => onPing(person.username)}>
                    {asking ? 'Asking' : 'Ping'}
                </RowButton>
            )}
        </Box>
    );
}

const rowSx: Sx = {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    pr: '12px',
    transition: `background-color ${HOVER}`,
    '& + &': { borderTop: `1px solid ${dash.line}` },
    '&:hover': { backgroundColor: tint(dash.accent, 5) },
    ...stillSx,
};
const pickSx: Sx = { flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '10px', p: '9px 4px 9px 14px', borderRadius: '6px', ...focusRing };
