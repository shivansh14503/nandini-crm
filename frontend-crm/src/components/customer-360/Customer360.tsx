'use client';

import { useState, type ReactNode } from 'react';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { Box } from '@mui/material';
import { AppToast } from '@/components/common/AppToast';
import { useReducedMotion } from '@/components/common/motion/motionPreference';
import { type } from '@/components/dashboards/kit/dash';
import { failureText } from '@/components/dashboards/kit/failureText';
import { EmptyNote, FailNote, GhostCard } from '@/components/dashboards/kit/States';
import { TipLayer } from '@/components/dashboards/kit/TipLayer';
import { useCustomer360, useRemindForCustomer } from '@/hooks/queries/useCustomer360';
import { ApiClientError } from '@/services/apiClient';
import type { HealthReasonKind } from '@/types/customer360.types';
import { ContractsCard } from './ContractsCard';
import { useEmailDesk } from './EmailDesk';
import { NotBoughtCard } from './NotBoughtCard';
import { NumberTiles } from './NumberTiles';
import { PendingCard } from './PendingCard';
import { PeopleCard } from './PeopleCard';
import { PlanVisit } from './PlanVisit';
import { SerialsCard } from './SerialsCard';
import { TimelineCard } from './TimelineCard';
import { YearsCard } from './YearsCard';

const GAP = '14px';
/** Side by side from tablets up: the timeline takes four of the six columns, a card below it three. On a phone one after the other. */
const columnsSx = { display: { xs: 'flex', md: 'grid' }, flexDirection: 'column', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: GAP } as const;

/** Scrolled to from a reason: clear of the menu bar. */
const spotSx = { scrollMarginTop: '90px' } as const;

type CardKey = 'contracts' | 'people' | 'serials' | 'years' | 'notBought';
/** Where each stands on a phone: what to act on before the timeline, what is good to know after it. */
const PHONE_ORDER: Readonly<Record<CardKey | 'timeline', number>> = { contracts: 1, people: 2, timeline: 3, serials: 4, years: 5, notBought: 6 };
const BESIDE: readonly CardKey[] = ['contracts', 'serials', 'people', 'years', 'notBought'];
/** Two cards close the page side by side: the first of these the viewer's role opens both of. */
const PAIRS: readonly (readonly CardKey[])[] = [
    ['years', 'notBought'],
    ['people', 'notBought'],
    ['people', 'serials'],
];

/** Which of the cards stand beside the timeline, and which two below it. */
function placesOf(there: (card: CardKey) => boolean): { beside: readonly CardKey[]; below: readonly CardKey[] } {
    const cards = BESIDE.filter(there);
    // Three cards or fewer are about as long as the timeline.
    const below = cards.length > 3 ? (PAIRS.find((pair) => pair.every(there)) ?? []) : [];
    return { beside: cards.filter((card) => !below.includes(card)), below };
}

const SPOTS = { pending: 'customer-pending', contracts: 'customer-contracts', timeline: 'customer-timeline', people: 'customer-people' } as const;
/** The card that says more about a reason. Without it, for who doesn't open its records, it is what is pending. */
const SPOT_OF: Readonly<Record<HealthReasonKind, string>> = { ended: SPOTS.contracts, ending: SPOTS.contracts, tickets: SPOTS.pending, quiet: SPOTS.timeline, main: SPOTS.people, quote: SPOTS.pending };

/**
 * Customer 360 (epic CRM-716), the first tab of an organization's page: how the customer is doing and what they are worth, what
 * is pending on both sides, everything that happened, their contracts, serials and people, how the years went and what they
 * could buy next. The server leaves out what the role doesn't open.
 */
export function Customer360({ organizationId }: { organizationId: string }) {
    const { data, error, refetch } = useCustomer360(organizationId);
    const remind = useRemindForCustomer(organizationId);
    const { write, desk } = useEmailDesk();
    const [visitOf, setVisitOf] = useState<string | null>(null);
    const [failure, setFailure] = useState<string | null>(null);
    const still = useReducedMotion();
    const goTo = (kind: HealthReasonKind) => (document.getElementById(SPOT_OF[kind]) ?? document.getElementById(SPOTS.pending))?.scrollIntoView({ behavior: still ? 'auto' : 'smooth' });

    if (!data) {
        // The page above can't be opened either: nothing to try again.
        if (error instanceof ApiClientError && (error.status === 403 || error.status === 404)) return <EmptyNote Icon={LockOutlinedIcon} title={error.message} />;
        if (error) return <FailNote onRetry={() => void refetch()}>{failureText(error, 'Couldn’t read this customer’s 360.')}</FailNote>;
        return (
            <Box aria-busy sx={{ display: 'flex', flexDirection: 'column', gap: GAP }}>
                <GhostCard height={96} />
                <GhostCard rows={4} />
                <GhostCard rows={6} />
            </Box>
        );
    }
    const { health, numbers, contracts, serials, people, years, notBought, day: today, partial, can } = data;
    const cards: Readonly<Record<CardKey, ReactNode>> = {
        contracts: contracts && <ContractsCard contracts={contracts} today={today} />,
        serials: serials && serials.length > 0 && <SerialsCard serials={serials} today={today} />,
        people: people && <PeopleCard organizationId={organizationId} people={people} today={today} canAdd={can.addContact} onEmail={write} />,
        years: years && <YearsCard years={years} />,
        notBought: notBought && <NotBoughtCard organizationId={organizationId} notBought={notBought} canAdd={can.addDeal} />,
    };
    const { beside, below } = placesOf((card) => Boolean(cards[card]));
    const place = (card: CardKey) => (
        <Box key={card} id={card === 'contracts' || card === 'people' ? SPOTS[card] : undefined} sx={{ ...spotSx, display: 'grid', minWidth: 0, gridTemplateColumns: 'minmax(0, 1fr)', gridColumn: 'span 3', order: { xs: PHONE_ORDER[card], md: 0 } }}>
            {cards[card]}
        </Box>
    );
    return (
        <>
            <TipLayer>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: GAP }}>
                    {error && <FailNote onRetry={() => void refetch()}>Couldn’t refresh. These are the numbers from before.</FailNote>}
                    <NumberTiles numbers={numbers} today={today} health={health} onReason={goTo} />
                    <Box id={SPOTS.pending} sx={spotSx}>
                        <PendingCard
                            organizationId={organizationId}
                            data={data}
                            sending={remind.isPending ? remind.variables.id : null}
                            onRemind={(record) => remind.mutate(record, { onError: (why) => setFailure(failureText(why, 'Couldn’t send the reminder. Try again.')) })}
                            onPlanVisit={setVisitOf}
                            onEmail={write}
                        />
                    </Box>
                    <Box sx={columnsSx}>
                        <Box id={SPOTS.timeline} sx={{ ...spotSx, minWidth: 0, alignSelf: { md: 'start' }, gridColumn: beside.length ? 'span 4' : '1 / -1', order: { xs: PHONE_ORDER.timeline, md: 0 } }}>
                            <TimelineCard organizationId={organizationId} />
                        </Box>
                        {beside.length > 0 && <Box sx={{ display: { xs: 'contents', md: 'flex' }, flexDirection: 'column', alignSelf: 'start', gridColumn: 'span 2', gap: GAP, minWidth: 0 }}>{beside.map(place)}</Box>}
                        {below.map(place)}
                    </Box>
                    {partial && <Box sx={{ ...type.small, px: '4px' }}>Numbers and lists hold the records your role opens.</Box>}
                </Box>
            </TipLayer>
            {desk}
            {visitOf && (
                <PlanVisit
                    contractId={visitOf}
                    onClose={() => setVisitOf(null)}
                    onFail={() => {
                        setVisitOf(null);
                        setFailure('Couldn’t open this contract.');
                    }}
                />
            )}
            <AppToast open={failure !== null} message={failure ?? ''} severity="error" onClose={() => setFailure(null)} />
        </>
    );
}
