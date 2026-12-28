'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { EmployeesPage } from '@/components/employee-360/list/EmployeesPage';
import { PendingPage } from '@/components/layout/PendingPage';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';

const pending = <PendingPage variant="page" label="Loading employees..." />;

function SignedIn() {
    const { user, loading } = useAuth();
    useRequireAuth();
    const team = useSearchParams().get('team');

    if (loading) return pending;
    if (!user) return null;
    return <EmployeesPage team={team} />;
}

/** /employees (CRM-746): `?team=` narrows the list to a manager and the people below them. Every hook runs inside the Suspense boundary (useSearchParams needs one). */
export default function Page() {
    return (
        <Suspense fallback={pending}>
            <SignedIn />
        </Suspense>
    );
}
