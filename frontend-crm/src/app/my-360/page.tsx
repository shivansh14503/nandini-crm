'use client';

import { EmployeePage } from '@/components/employee-360/page/EmployeePage';
import { PendingPage } from '@/components/layout/PendingPage';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';

/** /my-360 (CRM-745): the user's own page of Employee 360. */
export default function Page() {
    const { user, loading } = useAuth();
    useRequireAuth();

    if (loading) return <PendingPage variant="page" label="Loading your 360..." />;
    if (!user) return null;
    return <EmployeePage username={null} />;
}
