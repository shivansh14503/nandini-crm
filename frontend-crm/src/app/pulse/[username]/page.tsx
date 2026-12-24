'use client';

import { Suspense } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { PendingPage } from '@/components/layout/PendingPage';
import { PersonDayPage } from '@/components/pulse/person/PersonDayPage';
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
    return <PersonDayPage key={username} username={username} date={params.get('date')} back={params.get('back')} />;
}

/** /pulse/<username> (CRM-689): one person's day; `?date=` another day than today. */
export default function Page() {
    return (
        <Suspense fallback={pending}>
            <SignedInPersonDay />
        </Suspense>
    );
}
