'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import { Box, Button, useMediaQuery, useTheme } from '@mui/material';
import { AppToast } from '@/components/common/AppToast';
import { UserAvatar } from '@/components/common/UserAvatar';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, staleSx, surface, tnum, type } from '@/components/dashboards/kit/dash';
import { plural } from '@/components/dashboards/kit/numbers';
import { FilterChip } from '@/components/dashboards/kit/FilterChip';
import { EmptyNote, FailNote, GhostCard } from '@/components/dashboards/kit/States';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useAuth } from '@/context/AuthContext';
import { usePulseNeglected, useRemindPerson } from '@/hooks/queries/usePulse';
import type { PulseMe } from '@/types/pulse.types';
import type { PulseNeglected, PulseNeglectedKind } from '@/types/pulseScreens.types';
import { fmtCount } from '@/utils/formats';
import { ModuleDot } from '../kit/Bars';
import { FilterTiles, type FilterTile } from '../kit/FilterTiles';
import { StateMark } from '../kit/marks';
import { PickBars } from '../kit/PickBars';
import { TeamPill, type PersonChoice } from '../kit/pills';
import { PulseCard } from '../kit/PulseCard';
import { useBackInView } from '../kit/useBackInView';
import { PulseFrame } from '../PulseFrame';
import { PulseOff } from '../PulseOff';
import { pulseHref, pulseQuery, type NeglectedDays, type PulseTab } from '../tabs';
import { DaysPill } from './DaysPill';
import { NeglectedBlocks, NeglectedTable } from './NeglectedList';

export interface NeglectedTabProps {
    tabs: readonly PulseTab[];
    me: PulseMe;
    team: string | null;
    days: NeglectedDays;
}

const KINDS: readonly Omit<FilterTile<PulseNeglectedKind>, 'count'>[] = [
    { key: 'leads', label: 'Leads', short: 'Leads', tip: 'Open leads nothing has happened on', mark: <ModuleDot module="leads" /> },
    { key: 'opportunities', label: 'Opportunities', short: 'Opps', tip: 'Open opportunities nothing has happened on', mark: <ModuleDot module="opportunities" /> },
    { key: 'missed', label: 'Follow-up missed', short: 'Missed', tip: 'Their last follow-up went by and nothing came after it', mark: <StateMark mark="attention" /> },
    { key: 'unplanned', label: 'Nothing planned', short: 'No plan', tip: 'No follow-up or activity was ever planned next', mark: <StateMark mark="offline" /> },
];

/** Who has the most stands first; the others are a press away. */
const FIRST_OWNERS = 12;

/** Pulse › Neglected (CRM-715): the open leads and opportunities nothing has happened on for days, and whose they are. */
export function NeglectedTab({ tabs, me, team, days }: NeglectedTabProps) {
    const router = useRouter();
    const { user } = useAuth();
    const phone = useMediaQuery(useTheme().breakpoints.down('md'));
    const [kind, setKind] = useState<PulseNeglectedKind | null>(null);
    const [owner, setOwner] = useState<PersonChoice | null>(null);
    const { data, isError, error, isPlaceholderData: stale, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = usePulseNeglected({ team, days, kind, owner: owner?.username ?? null }, me.enabled);
    const remind = useRemindPerson();
    const { list, bringBack } = useBackInView<HTMLDivElement>();

    if (!me.enabled) {
        return (
            <PulseFrame tabs={tabs} open="neglected">
                <PulseOff me={me} />
            </PulseFrame>
        );
    }
    const place = { days: String(days) };
    const first = data?.pages[0];
    const rows = data?.pages.flatMap((page) => page.records) ?? [];
    const List = phone ? NeglectedBlocks : NeglectedTable;
    const onTeam = (next: string | null) => {
        setOwner(null);
        router.replace(pulseHref('neglected', next, place), { scroll: false });
    };
    const onOwner = (person: PersonChoice | null) => {
        setOwner(person);
        if (person) bringBack();
    };
    return (
        <PulseFrame
            tabs={tabs}
            open="neglected"
            team={team}
            actions={
                first && (
                    <>
                        <TeamPill teams={first.teams} value={team} onChange={onTeam} />
                        <DaysPill value={days} onChange={(next) => router.replace(pulseHref('neglected', team, { days: String(next) }), { scroll: false })} />
                    </>
                )
            }
        >
            {isError && <FailNote onRetry={() => void refetch()}>{errorMessage(error, 'Couldn’t read which records are neglected.')}</FailNote>}
            {first && !isError && (
                <>
                    <Box sx={{ ...surface, overflow: 'hidden', ...staleSx(stale) }}>
                        <FilterTiles tiles={KINDS.map((tile) => ({ ...tile, count: first.counts[tile.key] }))} value={kind} onChange={setKind} />
                    </Box>
                    <Box ref={list} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: { xs: '12px', md: '14px' }, scrollMarginTop: '90px' }}>
                        <PulseCard
                            title="Untouched records"
                            hint="Nothing was changed, planned, emailed or quoted on these. The longest untouched come first."
                            stale={stale}
                            aside={
                                <>
                                    {kind && <FilterChip label={KINDS.find(({ key }) => key === kind)?.label ?? ''} onClear={() => setKind(null)} />}
                                    {owner && <FilterChip label={owner.name} onClear={() => setOwner(null)} />}
                                    {first.total > 0 && <Box sx={{ ...type.small, color: dash.ink2, ...tnum }}>{plural(first.total, 'record')}</Box>}
                                </>
                            }
                            sx={{ flex: '999 1 760px', maxWidth: '100%' }}
                        >
                            {rows.length > 0 ? (
                                <List
                                    rows={rows}
                                    today={first.today}
                                    back={pulseQuery('neglected', team, place)}
                                    self={user?.username ?? ''}
                                    sending={remind.isPending ? (remind.variables.record?.id ?? null) : null}
                                    onRemind={(username, record) => remind.mutate({ username, record })}
                                />
                            ) : (
                                <EmptyNote Icon={TaskAltIcon} title={kind || owner ? 'None of these.' : `Something has happened on every open lead and opportunity in the last ${days} days.`} />
                            )}
                            {hasNextPage && (
                                <Box sx={{ display: 'flex', justifyContent: 'center', borderTop: `1px solid ${dash.line}`, p: '10px' }}>
                                    <Button variant="outlined" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()} sx={{ ...secondaryButtonSx, minHeight: 40 }}>
                                        {isFetchingNextPage ? 'Loading…' : 'Show more'}
                                    </Button>
                                </Box>
                            )}
                        </PulseCard>
                        {first.owners.length > 0 && <ByPerson owners={first.owners} stale={stale} value={owner?.username ?? null} onChange={onOwner} />}
                    </Box>
                </>
            )}
            {!data && !isError && (
                <>
                    <GhostCard height={92} />
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '14px' }}>
                        <GhostCard rows={9} sx={{ flex: '999 1 760px' }} />
                        <GhostCard rows={9} sx={{ flex: '1 1 280px' }} />
                    </Box>
                </>
            )}
            <AppToast open={remind.isError} severity="error" message={errorMessage(remind.error, 'Couldn’t send the reminder.')} onClose={remind.reset} />
        </PulseFrame>
    );
}

interface ByPersonProps {
    owners: PulseNeglected['owners'];
    stale: boolean;
    value: string | null;
    onChange: (person: PersonChoice | null) => void;
}

function ByPerson({ owners, stale, value, onChange }: ByPersonProps) {
    const [all, setAll] = useState(false);
    const shown = all ? owners : owners.slice(0, FIRST_OWNERS);
    const most = owners[0].count;
    return (
        <PulseCard title="By person" hint="How many each person has. Press a name to see only those." stale={stale} sx={{ flex: '1 1 280px', maxWidth: '100%' }}>
            <PickBars
                value={value}
                onChange={(key) => onChange(owners.find(({ username }) => username === key) ?? null)}
                rows={shown.map(({ username, name, photoUrl, active, count }) => ({
                    key: username,
                    mark: <UserAvatar name={name} photoUrl={photoUrl} size={20} />,
                    label: active ? name : `${name} (left)`,
                    figure: <Box component="span" sx={{ fontWeight: 600 }}>{fmtCount(count)}</Box>,
                    share: count / most,
                    tip: `Show ${active ? 'theirs' : 'what they left behind'}`,
                }))}
            />
            {shown.length < owners.length && (
                <Box sx={{ display: 'flex', justifyContent: 'center', borderTop: `1px solid ${dash.line}`, pb: '4px' }}>
                    <MoreButton onClick={() => setAll(true)}>Show all {owners.length}</MoreButton>
                </Box>
            )}
        </PulseCard>
    );
}
