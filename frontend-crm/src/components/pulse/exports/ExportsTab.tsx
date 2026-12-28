'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import FileDownloadOffOutlinedIcon from '@mui/icons-material/FileDownloadOffOutlined';
import { Box, Button, useMediaQuery, useTheme } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, staleSx, surface, tnum, type } from '@/components/dashboards/kit/dash';
import { FilterChip } from '@/components/dashboards/kit/FilterChip';
import { plural } from '@/components/dashboards/kit/numbers';
import { EmptyNote, FailNote, GhostCard } from '@/components/dashboards/kit/States';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { usePulseExports } from '@/hooks/queries/usePulse';
import type { PulseMe } from '@/types/pulse.types';
import type { PulseExports, PulseTakenKind, PulseTakenThing } from '@/types/pulseScreens.types';
import { fmtCount } from '@/utils/formats';
import { FilterTiles } from '../kit/FilterTiles';
import { PickBars } from '../kit/PickBars';
import { TeamPill, type PersonChoice } from '../kit/pills';
import { PulseCard } from '../kit/PulseCard';
import { useBackInView } from '../kit/useBackInView';
import { PulseFrame } from '../PulseFrame';
import { PulseOff } from '../PulseOff';
import { pulseHref, pulseQuery, type PulseTab, type TeamPeriodPick } from '../tabs';
import { PeriodPill } from '../team/PeriodPill';
import { TakenBlocks, TakenIcon, TakenTable, takenWords } from './TakenList';
import { TAKEN_KINDS, thingTitle } from './takenText';

export interface ExportsTabProps {
    tabs: readonly PulseTab[];
    me: PulseMe;
    team: string | null;
    period: TeamPeriodPick;
}

/** Who took the most stands first; the others are a press away. */
const FIRST_PEOPLE = 10;

/** Pulse › Exports and prints (CRM-731): who took what out of the CRM, as a file, as a PDF or on paper. */
export function ExportsTab({ tabs, me, team, period }: ExportsTabProps) {
    const router = useRouter();
    const phone = useMediaQuery(useTheme().breakpoints.down('md'));
    const [kind, setKind] = useState<PulseTakenKind | null>(null);
    const [person, setPerson] = useState<PersonChoice | null>(null);
    const [thing, setThing] = useState<PulseTakenThing | null>(null);
    const { data, isError, error, isPlaceholderData: stale, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = usePulseExports({ team, ...period, kind, person: person?.username ?? null, thing }, me.enabled);
    const { list, bringBack } = useBackInView<HTMLDivElement>();

    if (!me.enabled) {
        return (
            <PulseFrame tabs={tabs} open="exports">
                <PulseOff me={me} />
            </PulseFrame>
        );
    }
    const first = data?.pages[0];
    const rows = data?.pages.flatMap((page) => page.taken) ?? [];
    const List = phone ? TakenBlocks : TakenTable;
    const narrowed = kind !== null || person !== null || thing !== null;
    const onKind = (next: PulseTakenKind | null) => {
        setKind(next);
        // A PDF template is no print: nothing would be left.
        if (next !== null && thing?.kind !== next) setThing(null);
    };
    const onPerson = (next: PersonChoice | null) => {
        setPerson(next);
        if (next) bringBack();
    };
    const onThing = (next: PulseTakenThing | null) => {
        setThing(next);
        if (next) bringBack();
    };
    return (
        <PulseFrame
            tabs={tabs}
            open="exports"
            team={team}
            actions={
                first && (
                    <>
                        <TeamPill
                            teams={first.teams}
                            value={team}
                            onChange={(next) => {
                                setPerson(null);
                                router.replace(pulseHref('exports', next, period), { scroll: false });
                            }}
                        />
                        <PeriodPill value={period} today={first.today} onChange={(next) => router.replace(pulseHref('exports', team, next), { scroll: false })} />
                    </>
                )
            }
        >
            {isError && <FailNote onRetry={() => void refetch()}>{errorMessage(error, 'Couldn’t read what was exported and printed.')}</FailNote>}
            {first && !isError && (
                <>
                    <Box sx={{ ...surface, overflow: 'hidden', ...staleSx(stale) }}>
                        <FilterTiles tiles={TAKEN_KINDS.map(({ key, label, tip }) => ({ key, label, short: label, tip, mark: <TakenIcon kind={key} />, count: first.counts[key] }))} value={kind} onChange={onKind} />
                    </Box>
                    <Box ref={list} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: { xs: '12px', md: '14px' }, scrollMarginTop: '90px' }}>
                        <PulseCard
                            title="What was taken out"
                            hint="The newest first. Attached files that people open in Documents or in emails aren’t counted."
                            stale={stale}
                            aside={
                                <>
                                    {kind && <FilterChip label={TAKEN_KINDS.find(({ key }) => key === kind)!.label} onClear={() => onKind(null)} />}
                                    {person && <FilterChip label={person.name} onClear={() => setPerson(null)} />}
                                    {thing && <FilterChip label={thingTitle(thing)} onClear={() => setThing(null)} />}
                                    {first.total > 0 && <Box sx={{ ...type.small, color: dash.ink2, ...tnum }}>{plural(first.total, 'time')}</Box>}
                                </>
                            }
                            sx={{ flex: '999 1 720px', maxWidth: '100%' }}
                        >
                            {rows.length > 0 ? <List rows={rows} today={first.today} back={pulseQuery('exports', team, period)} /> : <EmptyNote Icon={FileDownloadOffOutlinedIcon} title={narrowed ? 'None of these.' : 'Nothing was exported, made into a PDF or printed on these days.'} />}
                            {hasNextPage && (
                                <Box sx={{ display: 'flex', justifyContent: 'center', borderTop: `1px solid ${dash.line}`, p: '10px' }}>
                                    <Button variant="outlined" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()} sx={{ ...secondaryButtonSx, minHeight: 40 }}>
                                        {isFetchingNextPage ? 'Loading…' : 'Show more'}
                                    </Button>
                                </Box>
                            )}
                        </PulseCard>
                        {(first.people.length > 0 || first.things.length > 0) && (
                            <Box sx={{ flex: '1 1 300px', minWidth: 0, maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: { xs: '12px', md: '14px' } }}>
                                {first.people.length > 0 && <ByPerson people={first.people} stale={stale} value={person?.username ?? null} onChange={onPerson} />}
                                {first.things.length > 0 && <MostTaken things={first.things} stale={stale} value={thing} onChange={onThing} />}
                            </Box>
                        )}
                    </Box>
                </>
            )}
            {!data && !isError && (
                <>
                    <GhostCard height={92} />
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '14px' }}>
                        <GhostCard rows={9} sx={{ flex: '999 1 720px' }} />
                        <GhostCard rows={9} sx={{ flex: '1 1 300px' }} />
                    </Box>
                </>
            )}
        </PulseFrame>
    );
}

const Count = ({ children }: { children: number }) => (
    <Box component="span" sx={{ fontWeight: 600, color: dash.ink }}>
        {fmtCount(children)}
    </Box>
);

function ByPerson({ people, stale, value, onChange }: { people: PulseExports['people']; stale: boolean; value: string | null; onChange: (person: PersonChoice | null) => void }) {
    const [all, setAll] = useState(false);
    const shown = all ? people : people.slice(0, FIRST_PEOPLE);
    const timesOf = (one: PulseExports['people'][number]) => one.export + one.pdf + one.print;
    const most = timesOf(people[0]);
    return (
        <PulseCard title="By person" hint="How often each person took something out. Press a name to see only theirs." stale={stale}>
            <PickBars
                value={value}
                onChange={(key) => onChange(people.find(({ username }) => username === key) ?? null)}
                rows={shown.map((one) => ({
                    key: one.username,
                    mark: <UserAvatar name={one.name} photoUrl={one.photoUrl} size={20} />,
                    label: one.active ? one.name : `${one.name} (left)`,
                    figure: <Count>{timesOf(one)}</Count>,
                    share: timesOf(one) / most,
                    tip: takenWords(one, one.rows),
                }))}
            />
            {shown.length < people.length && (
                <Box sx={{ display: 'flex', justifyContent: 'center', borderTop: `1px solid ${dash.line}`, pb: '4px' }}>
                    <MoreButton onClick={() => setAll(true)}>Show all {people.length}</MoreButton>
                </Box>
            )}
        </PulseCard>
    );
}

const keyOf = ({ kind, module, name }: PulseTakenThing) => JSON.stringify([kind, module, name]);

function MostTaken({ things, stale, value, onChange }: { things: PulseExports['things']; stale: boolean; value: PulseTakenThing | null; onChange: (thing: PulseTakenThing | null) => void }) {
    return (
        <PulseCard title="Taken out most" hint="The lists, reports, PDFs and pages that leave the CRM most often. Press one to see who took it." stale={stale}>
            <PickBars
                value={value && keyOf(value)}
                onChange={(key) => {
                    const thing = things.find((one) => keyOf(one) === key);
                    onChange(thing ? { kind: thing.kind, module: thing.module, name: thing.name } : null);
                }}
                rows={things.map((one) => ({
                    key: keyOf(one),
                    mark: <TakenIcon kind={one.kind} />,
                    label: thingTitle(one),
                    figure: <Count>{one.count}</Count>,
                    share: one.count / things[0].count,
                    tip: `${thingTitle(one)}\n${plural(one.count, 'time')}, by ${plural(one.people, 'person', 'people')}`,
                }))}
            />
        </PulseCard>
    );
}
