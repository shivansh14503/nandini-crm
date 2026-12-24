'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { PendingPage } from '@/components/layout/PendingPage';
import { PulsePage } from '@/components/pulse/PulsePage';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';

const pending = <PendingPage variant="page" label="Loading Pulse..." />;

function SignedInPulse() {
    const { user, loading } = useAuth();
    useRequireAuth();
    const tab = useSearchParams().get('tab');

    if (loading) return pending;
    if (!user) return null;
    return <PulsePage tab={tab} />;
}

/** /pulse (CRM-685): `?tab=` opens a tab. Every hook runs inside the Suspense boundary (useSearchParams needs one). */
export default function Page() {
    return (
        <Suspense fallback={pending}>
            <SignedInPulse />
        </Suspense>
    );
}
