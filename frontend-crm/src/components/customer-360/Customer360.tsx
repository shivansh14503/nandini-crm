'use client';

import { useState } from 'react';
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
import { NumberTiles } from './NumberTiles';
import { PendingCard } from './PendingCard';
import { PeopleCard } from './PeopleCard';
import { PlanVisit } from './PlanVisit';
import { SerialsCard } from './SerialsCard';
import { TimelineCard } from './TimelineCard';

const GAP = '14px';
/** Side by side from tablets up; on a phone one after the other, and what to act on before what happened (`order`). */
const columnsSx = { display: { xs: 'flex', md: 'grid' }, flexDirection: 'column', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', alignItems: { md: 'start' }, gap: GAP } as const;

/** Scrolled to from a reason: clear of the menu bar. */
const spotSx = { scrollMarginTop: '90px' } as const;
const SPOTS = { pending: 'customer-pending', contracts: 'customer-contracts', timeline: 'customer-timeline', people: 'customer-people' } as const;
/** The card that says more about a reason. Without it, for who doesn't open its records, it is what is pending. */
const SPOT_OF: Readonly<Record<HealthReasonKind, string>> = { ended: SPOTS.contracts, ending: SPOTS.contracts, tickets: SPOTS.pending, quiet: SPOTS.timeline, main: SPOTS.people, quote: SPOTS.pending };

/**
 * Customer 360 (epic CRM-716), the first tab of an organization's page: how the customer is doing and what they are worth, what is pending on both
 * sides, everything that happened, and their contracts, serials and people. The server leaves out what the role doesn't open.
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
    const { health, numbers, contracts, serials, people, day: today, partial, can } = data;
    const beside = Boolean(contracts || serials?.length || people);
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
                    <Box sx={beside ? columnsSx : undefined}>
                        <Box id={SPOTS.timeline} sx={{ ...spotSx, minWidth: 0, order: { xs: 3, md: 0 } }}>
                            <TimelineCard organizationId={organizationId} />
                        </Box>
                        {beside && (
                            <Box sx={{ display: { xs: 'contents', md: 'flex' }, flexDirection: 'column', gap: GAP, minWidth: 0, '& > *': { minWidth: 0 } }}>
                                {contracts && (
                                    <Box id={SPOTS.contracts} sx={{ ...spotSx, order: { xs: 1, md: 0 } }}>
                                        <ContractsCard contracts={contracts} today={today} />
                                    </Box>
                                )}
                                {serials && serials.length > 0 && (
                                    <Box sx={{ order: { xs: 4, md: 0 } }}>
                                        <SerialsCard serials={serials} today={today} />
                                    </Box>
                                )}
                                {people && (
                                    <Box id={SPOTS.people} sx={{ ...spotSx, order: { xs: 2, md: 0 } }}>
                                        <PeopleCard organizationId={organizationId} people={people} today={today} canAdd={can.addContact} onEmail={write} />
                                    </Box>
                                )}
                            </Box>
                        )}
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
