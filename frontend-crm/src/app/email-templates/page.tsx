'use client';

import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { PendingPage } from '@/components/layout/PendingPage';
import { AppPageLayout } from '@/components/layout/AppPageLayout';
import { EmailTemplatesView } from '@/components/customer-emails/EmailTemplatesView';

/** /email-templates: customer email templates (COM-01), the user's own and the shared ones. */
export default function EmailTemplatesPage() {
    const { user, loading } = useAuth();
    useRequireAuth();

    if (loading) return <PendingPage variant="list" label="Loading email templates..." />;
    if (!user) return null;

    return (
        <AppPageLayout breadcrumbItems={[{ label: 'Email Templates' }]}>
            <EmailTemplatesView />
        </AppPageLayout>
    );
}
