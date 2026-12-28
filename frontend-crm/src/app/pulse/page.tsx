'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { PendingPage } from '@/components/layout/PendingPage';
import { PersonDayPage } from '@/components/pulse/person/PersonDayPage';
import { PulsePage } from '@/components/pulse/PulsePage';
import { neglectedDaysOf, personDaysOf, teamPeriodOf, usageLevelOf } from '@/components/pulse/tabs';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';

const pending = <PendingPage variant="page" label="Loading Pulse..." />;

function SignedInPulse() {
    const { user, loading } = useAuth();
    useRequireAuth();
    const params = useSearchParams();

    if (loading) return pending;
    if (!user) return null;
    const person = params.get('person');
    if (person) return <PersonDayPage key={person} username={person} days={personDaysOf(params)} back={params.get('back')} />;
    return <PulsePage tab={params.get('tab')} team={params.get('team')} period={teamPeriodOf(params)} level={usageLevelOf(params.get('level'))} days={neglectedDaysOf(params.get('days'))} />;
}

/**
 * /pulse (CRM-685): `?tab=` opens a tab, `&team=` narrows it to a manager's people, `&period=` (`&from=&to=`) picks the days
 * of the tabs about some days, `&level=` who CRM usage shows, `&days=` those of Neglected. `?person=<username>` (CRM-689, CRM-733) shows what one person
 * did today, on `&date=`, or over `&from=&to=`. Every hook runs inside the Suspense boundary (useSearchParams needs one).
 */
export default function Page() {
    return (
        <Suspense fallback={pending}>
            <SignedInPulse />
        </Suspense>
    );
}
