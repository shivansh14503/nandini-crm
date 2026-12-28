'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { CustomerHealthPage } from '@/components/customer-360/health/CustomerHealthPage';
import { healthFilterOf } from '@/components/customer-360/health/filter';
import { PendingPage } from '@/components/layout/PendingPage';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';

const pending = <PendingPage variant="page" label="Loading customer health..." />;

function SignedIn() {
    const { user, loading } = useAuth();
    useRequireAuth();
    const params = useSearchParams();

    if (loading) return pending;
    if (!user) return null;
    return <CustomerHealthPage filter={healthFilterOf(params)} />;
}

/** /organizations/health (CRM-718): `?level=attention|risk|watch|good|new`, `&why=` a kind of reason and `&owner=` narrow the list. Every hook runs inside the Suspense boundary (useSearchParams needs one). */
export default function Page() {
    return (
        <Suspense fallback={pending}>
            <SignedIn />
        </Suspense>
    );
}
