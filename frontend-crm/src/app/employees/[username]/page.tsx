'use client';

import { Suspense, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { EmployeePage } from '@/components/employee-360/page/EmployeePage';
import { PendingPage } from '@/components/layout/PendingPage';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';

const pending = <PendingPage variant="page" label="Loading employee..." />;

function SignedIn() {
    const { user, loading } = useAuth();
    useRequireAuth();
    const router = useRouter();
    const username = decodeURIComponent(useParams<{ username: string }>().username);
    const own = user?.username.toLowerCase() === username.toLowerCase();
    useEffect(() => {
        if (own) router.replace(ROUTES.MY_360);
    }, [own, router]);

    if (loading || own) return pending;
    if (!user) return null;
    return <EmployeePage key={username} username={username} />;
}

/** /employees/<username> (CRM-745): one employee's page of Employee 360; the user's own is /my-360. Every hook runs inside the Suspense boundary (useParams needs one). */
export default function Page() {
    return (
        <Suspense fallback={pending}>
            <SignedIn />
        </Suspense>
    );
}
