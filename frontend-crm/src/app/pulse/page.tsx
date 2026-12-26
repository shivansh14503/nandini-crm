'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { PendingPage } from '@/components/layout/PendingPage';
import { PulsePage } from '@/components/pulse/PulsePage';
import { teamPeriodOf } from '@/components/pulse/tabs';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';

const pending = <PendingPage variant="page" label="Loading Pulse..." />;

function SignedInPulse() {
    const { user, loading } = useAuth();
    useRequireAuth();
    const params = useSearchParams();

    if (loading) return pending;
    if (!user) return null;
    return <PulsePage tab={params.get('tab')} team={params.get('team')} period={teamPeriodOf(params)} />;
}

/** /pulse (CRM-685): `?tab=` opens a tab, `&team=` narrows it to a manager's people, `&period=` (`&from=&to=`) picks the days of the Team and CRM usage tabs. Every hook runs inside the Suspense boundary (useSearchParams needs one). */
export default function Page() {
    return (
        <Suspense fallback={pending}>
            <SignedInPulse />
        </Suspense>
    );
}
