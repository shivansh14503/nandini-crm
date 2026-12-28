'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import { Alert, Box, Button } from '@mui/material';
import { AppToast } from '@/components/common/AppToast';
import { dash, staleSx, surface, type, type Sx } from '@/components/dashboards/kit/dash';
import { EmptyNote, FailNote, GhostCard } from '@/components/dashboards/kit/States';
import { errorMessage, primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { NOW_REFRESH_MS, usePingPerson, usePulseLocations, usePulsePlaces } from '@/hooks/queries/usePulse';
import type { PulseMe } from '@/types/pulse.types';
import type { LocationRow, LocationScreen } from '@/types/pulseLocation.types';
import { DatePill } from '../kit/DatePill';
import { LivePill, TeamPill } from '../kit/pills';
import { PulseCard } from '../kit/PulseCard';
import { RowButton } from '../kit/RowButton';
import { clockOf, momentText } from '../kit/time';
import { PulseFrame } from '../PulseFrame';
import { pulseHref, type PulseTab } from '../tabs';
import { LocationList } from './LocationList';
import { LocationMap, type MapPerson } from './LocationMap';
import { isFresh } from './locationText';
import { NoHttpsNote } from './NoHttpsNote';
import { PersonPlaces } from './PersonPlaces';

export interface LocationTabProps {
    tabs: readonly PulseTab[];
    me: PulseMe;
    team: string | null;
}

/** Pulse › Location (CRM-728): where people are, or were last, on a map; a ping asks where somebody is now. */
export function LocationTab({ tabs, me, team }: LocationTabProps) {
    const router = useRouter();
    const { data, isError, error, isFetching, isPlaceholderData, refetch } = usePulseLocations(team, true);
    const refresh = () => void refetch();
    return (
        <PulseFrame
            tabs={tabs}
            open="location"
            team={team}
            actions={
                data?.on && (
                    <>
                        <LivePill asOf={data.asOf} failed={isError} reading={isFetching} everySeconds={NOW_REFRESH_MS / 1000} onRefresh={refresh} />
                        <TeamPill teams={data.teams} value={team} onChange={(next) => router.replace(pulseHref('location', next), { scroll: false })} />
                    </>
                )
            }
        >
            {isError && <FailNote onRetry={refresh}>{data ? `Couldn’t refresh. This is from ${clockOf(data.asOf)}.` : errorMessage(error, 'Couldn’t read where people are.')}</FailNote>}
            {!window.isSecureContext && <NoHttpsNote />}
            {data && !data.on && (
                <Box sx={{ ...surface, display: 'flex', minHeight: 320 }}>
                    <EmptyNote Icon={PlaceOutlinedIcon} title="Locations aren’t recorded. Once they are, this shows where people are while the CRM is open.">
                        {me.manages && (
                            <Button component={Link} href={ROUTES.PULSE_SETTINGS} variant="contained" sx={primaryButtonSx}>
                                Open settings
                            </Button>
                        )}
                    </EmptyNote>
                </Box>
            )}
            {data?.on && !data.openNow && (
                <Alert severity="info" sx={{ borderRadius: '12px', fontSize: '0.82rem', alignItems: 'center' }}>
                    Locations are recorded in business hours only, so these are the last known places{data.opensAt ? `. Business hours begin again ${momentText(data.opensAt, data.today)}.` : '.'}
                </Alert>
            )}
            {data?.on && <Everyone key={team} screen={data} team={team} stale={isPlaceholderData} />}
            {!data && !isError && <Loading />}
        </PulseFrame>
    );
}

function Everyone({ screen, team, stale }: { screen: LocationScreen; team: string | null; stale: boolean }) {
    const { user } = useAuth();
    const ping = usePingPerson();
    const [picked, setPicked] = useState<string | null>(null);
    const row = screen.people.find(({ person }) => person.username === picked);
    const people = useMemo(
        () => screen.people.flatMap((one): MapPerson[] => (one.place ? [{ ...one.person, place: one.place, old: !isFresh(one, screen) }] : [])),
        [screen],
    );
    return (
        <>
            {row ? (
                <OnePerson key={row.person.username} row={row} onBack={() => setPicked(null)} />
            ) : (
                <Box sx={{ ...splitSx, ...staleSx(stale) }}>
                    <Box sx={mapCardSx}>
                        <LocationMap people={people} trail={null} view={team ?? ''} onPick={setPicked} sx={{ height: '100%' }} />
                    </Box>
                    <PulseCard title={screen.people.length === 1 ? '1 person' : `${screen.people.length} people`} hint="Where each person was last. Press a name to see their day, or Ping to ask where they are now." sx={listCardSx}>
                        {screen.people.length > 0 ? (
                            <LocationList screen={screen} self={user?.username ?? ''} sending={ping.isPending ? ping.variables : null} onPick={setPicked} onPing={ping.mutate} />
                        ) : (
                            <Box sx={{ ...type.label, color: dash.muted, p: '22px 16px', textAlign: 'center' }}>Nobody reports to this manager.</Box>
                        )}
                    </PulseCard>
                </Box>
            )}
            <AppToast open={ping.isError} severity="error" message={errorMessage(ping.error, 'Couldn’t ping them.')} onClose={ping.reset} />
        </>
    );
}

const NO_PEOPLE: readonly MapPerson[] = [];
const nobody = () => undefined;

function OnePerson({ row, onBack }: { row: LocationRow; onBack: () => void }) {
    const { person, place } = row;
    const [date, setDate] = useState<string | null>(null);
    const { data, isError, error, isPlaceholderData, refetch } = usePulsePlaces(person.username, date, place?.at ?? null);
    return (
        <Box sx={splitSx}>
            <Box sx={mapCardSx}>
                <LocationMap people={NO_PEOPLE} trail={data?.places ?? []} view={data?.day ?? ''} onPick={nobody} sx={{ height: '100%' }} />
            </Box>
            <PulseCard
                title={person.name}
                hint="Each place that was recorded on this day, the newest first."
                stale={isPlaceholderData}
                aside={
                    <RowButton Icon={ArrowBackIcon} label="Back to everybody" onClick={onBack}>
                        Everybody
                    </RowButton>
                }
                sx={listCardSx}
            >
                {data && (
                    <Box sx={{ p: '10px 16px', borderBottom: `1px solid ${dash.line}` }}>
                        <DatePill single days={{ from: data.day, to: data.day }} today={data.today} min={data.firstDay} onChange={({ from }) => setDate(from === data.today ? null : from)} />
                    </Box>
                )}
                {isError && <FailNote onRetry={() => void refetch()}>{errorMessage(error, 'Couldn’t read this day.')}</FailNote>}
                {data && <PersonPlaces places={data.places} />}
            </PulseCard>
        </Box>
    );
}

const Loading = () => (
    <Box sx={splitSx}>
        <GhostCard height="100%" sx={mapCardSx} />
        <GhostCard rows={8} sx={listCardSx} />
    </Box>
);

const splitSx: Sx = { display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) 340px', lg: 'minmax(0, 1fr) 380px' }, gap: { xs: '12px', md: '14px' }, alignItems: 'start' };
/** The map stays in view while a long list scrolls beside it. */
const mapCardSx: Sx = { ...surface, overflow: 'hidden', height: { xs: '46vh', md: 'calc(100vh - 210px)' }, minHeight: { xs: 280, md: 420 } };
const listCardSx: Sx = { maxHeight: { md: 'calc(100vh - 210px)' }, minHeight: { md: 420 }, '& > :first-of-type': { flexShrink: 0 }, '& > :last-child': { overflowY: 'auto' } };
