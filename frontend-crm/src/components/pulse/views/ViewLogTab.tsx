'use client';

import { useMemo, useState } from 'react';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { Box, Button } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { dash, ellipsis, surface, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import { daysText } from '@/components/dashboards/kit/numbers';
import { EmptyNote, FailNote, GhostRows } from '@/components/dashboards/kit/States';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { usePulseViews } from '@/hooks/queries/usePulse';
import type { PulseViewEntry } from '@/types/pulse.types';
import { fmtCount } from '@/utils/formats';
import { useBusinessToday } from '@/utils/userAvailability';
import { PersonPill } from '../kit/pills';
import { momentText } from '../kit/time';
import { PulseFrame } from '../PulseFrame';
import type { PulseTab } from '../tabs';

/** Pulse › View log (CRM-711): who looked at whose activity, who pinged whom for their location, and who took it out as a file. */
export function ViewLogTab({ tabs }: { tabs: readonly PulseTab[] }) {
    const { users } = useMasterData();
    const [viewer, setViewer] = useState<string | null>(null);
    const [person, setPerson] = useState<string | null>(null);
    const { data, isPending, isError, error, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = usePulseViews({ viewer, person });
    const people = useMemo(() => users.map(({ username, name }) => ({ username, name: name || username })).sort((a, b) => a.name.localeCompare(b.name)), [users]);
    const entries = data?.pages.flatMap((page) => page.items) ?? [];
    const today = useBusinessToday();
    return (
        <PulseFrame
            tabs={tabs}
            open="views"
            actions={
                <>
                    <PersonPill label="Who looked" people={people} value={viewer} onChange={setViewer} />
                    <PersonPill label="Whose activity" people={people} value={person} onChange={setPerson} />
                </>
            }
        >
            {isError && <FailNote onRetry={() => void refetch()}>{errorMessage(error, 'Couldn’t read the view log.')}</FailNote>}
            <Box component="section" aria-label="View log" sx={{ ...surface, overflow: 'hidden' }}>
                {isPending ? (
                    <GhostRows rows={8} height={52} sx={{ px: '16px', py: '8px' }} />
                ) : entries.length === 0 ? (
                    !isError && <EmptyNote Icon={VisibilityOutlinedIcon} title={viewer || person ? 'Nobody looked at this.' : 'Nobody has looked at anybody’s activity yet.'} />
                ) : (
                    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                        {entries.map((entry) => (
                            <Entry key={entry.id} entry={entry} today={today} />
                        ))}
                    </Box>
                )}
            </Box>
            {hasNextPage && (
                <Button variant="outlined" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()} sx={{ ...secondaryButtonSx, alignSelf: 'center', minHeight: 40 }}>
                    {isFetchingNextPage ? 'Loading…' : 'Show more'}
                </Button>
            )}
        </PulseFrame>
    );
}

const peopleText = (count: number) => `${fmtCount(count)} ${count === 1 ? 'person' : 'people'}`;

/** What was looked at, and the days and numbers that go with it. */
function wordsOf({ screen, person, team, people, rows, from, to }: PulseViewEntry, today: string): { what: string; details: string } {
    const days = from && to ? daysText({ from, to }, today) : null;
    const details = [days, people === null ? null : peopleText(people), rows === null ? null : `${fmtCount(rows)} ${rows === 1 ? 'row' : 'rows'}`];
    const name = person?.name ?? 'somebody';
    const of = team ? ` of ${team.name}’s team` : '';
    const what = { day: `${name}’s day`, overview: `Overview${of}`, now: `Right now${of}`, team: `Team numbers${of}`, usage: `CRM usage${of}`, exports: `Exports and prints${of}`, 'signed-in-as': `Who signed in as whom${of}`, neglected: `Neglected records${of}`, location: `Location${of}`, places: `Where ${name} was`, ping: `Pinged ${name} for their location`, export: 'Exported the team numbers' }[screen];
    return { what, details: details.filter(Boolean).join(' · ') };
}

function Entry({ entry, today }: { entry: PulseViewEntry; today: string }) {
    const { viewer, impersonatedBy, at, ipAddress } = entry;
    const { what, details } = wordsOf(entry, today);
    return (
        <Box component="li" sx={rowSx}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                <UserAvatar name={viewer.name} photoUrl={viewer.photoUrl} size={30} />
                <Box sx={{ minWidth: 0 }}>
                    <Box sx={{ ...type.body, fontWeight: 600, ...ellipsis }}>{viewer.name}</Box>
                    {impersonatedBy && <Box sx={{ ...type.small, ...ellipsis }}>signed in by {impersonatedBy.name}</Box>}
                </Box>
            </Box>
            <Box sx={{ gridArea: 'what', minWidth: 0 }}>
                <Box sx={{ ...type.body, overflowWrap: 'anywhere' }}>{what}</Box>
                {details && <Box sx={type.small}>{details}</Box>}
            </Box>
            <Box sx={{ ...type.label, ...tnum, textAlign: 'right', whiteSpace: 'nowrap' }}>
                <Box component="time" dateTime={at}>
                    {momentText(at, today)}
                </Box>
                {ipAddress && <Box sx={{ ...type.small, display: { xs: 'none', sm: 'block' } }}>{ipAddress}</Box>}
            </Box>
        </Box>
    );
}

const rowSx: Sx = {
    display: 'grid',
    alignItems: 'center',
    gridTemplateColumns: { xs: 'minmax(0, 1fr) auto', md: 'minmax(0, 260px) minmax(0, 1fr) auto' },
    gridTemplateAreas: { xs: '"who when" "what what"', md: '"who what when"' },
    '& > :first-of-type': { gridArea: 'who' },
    '& > :last-of-type': { gridArea: 'when' },
    gap: { xs: '6px 12px', md: '16px' },
    px: { xs: '14px', md: '18px' },
    py: '10px',
    '& + &': { borderTop: `1px solid ${dash.line}` },
};
