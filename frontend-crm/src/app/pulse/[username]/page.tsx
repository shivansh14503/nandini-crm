'use client';

import { Suspense } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { PendingPage } from '@/components/layout/PendingPage';
import { PersonDayPage } from '@/components/pulse/person/PersonDayPage';
import { personDaysOf } from '@/components/pulse/tabs';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';

const pending = <PendingPage variant="page" label="Loading Pulse..." />;

function SignedInPersonDay() {
    const { user, loading } = useAuth();
    useRequireAuth();
    const username = decodeURIComponent(useParams<{ username: string }>().username);
    const params = useSearchParams();

    if (loading) return pending;
    if (!user) return null;
    return <PersonDayPage key={username} username={username} days={personDaysOf(params)} back={params.get('back')} />;
}

/** /pulse/<username> (CRM-689): what one person did today, on `?date=`, or over `?from=&to=`. */
export default function Page() {
    return (
        <Suspense fallback={pending}>
            <SignedInPersonDay />
        </Suspense>
    );
}
