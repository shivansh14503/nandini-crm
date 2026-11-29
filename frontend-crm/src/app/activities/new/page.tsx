'use client';

import { Suspense, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { useFreshOnReturn } from '@/hooks/useFreshOnReturn';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import ActivityForm from '@/components/activities/ActivityForm';
import { useRelatedRecord } from '@/components/activities/relatedRecord';
import { ACTIVITY_STATUSES, isActivityRelatedModule, isVideoProvider } from '@/types/activity.types';
import type { ActivityFormValues } from '@/validations/activity.schema';
import { isDay, isWallClock } from '@/utils/zonedTime';

/**
 * `/activities/new?type&status&subject&relatedModule&relatedId&start&end&allDay&video`: a new activity prefilled from
 * the query string (start / end are business-timezone wall clocks, or days when allDay=1; video = meet | teams | zoom). The related record is loaded
 * first so its label, organization and contact come with it.
 */
function NewActivityContent() {
    const searchParams = useSearchParams();
    const { user, loading } = useAuth();
    // Next keeps this page alive (cacheComponents) and keeps its state when only the query string changes: the form
    // starts over on every return and for every query string, so a new slot or record is never shown with old values.
    const viewKey = useFreshOnReturn();
    const query = searchParams?.toString() ?? '';

    const type = searchParams?.get('type') ?? '';
    const statusParam = searchParams?.get('status') ?? '';
    const status = ACTIVITY_STATUSES.find((s) => s.toLowerCase() === statusParam.toLowerCase()) ?? '';
    const subject = (searchParams?.get('subject') ?? '').trim();
    const moduleParam = searchParams?.get('relatedModule') ?? '';
    const relatedModule = isActivityRelatedModule(moduleParam) ? moduleParam : '';
    const relatedId = relatedModule ? (searchParams?.get('relatedId') ?? '') : '';
    const allDay = ['1', 'true'].includes(searchParams?.get('allDay') ?? '');
    const start = searchParams?.get('start') ?? '';
    const end = searchParams?.get('end') ?? '';
    const videoParam = (searchParams?.get('video') ?? '').toLowerCase();
    const video = isVideoProvider(videoParam) ? videoParam : '';
    const related = useRelatedRecord(relatedModule, relatedId || undefined);

    const initialData = useMemo<Partial<ActivityFormValues>>(() => {
        const valid = (value: string) => (allDay ? isDay(value.slice(0, 10)) : isWallClock(value));
        const target = related.target;
        return {
            ...(type ? { followupType: type } : {}),
            ...(status ? { status } : {}),
            ...(subject ? { subject } : {}),
            ...(allDay ? { allDay: true } : {}),
            ...(video ? { videoMeeting: video } : {}),
            ...(valid(start) ? { startAt: allDay ? start.slice(0, 10) : start } : {}),
            ...(valid(end) ? { endAt: allDay ? end.slice(0, 10) : end } : {}),
            ...(relatedModule && relatedId
                ? {
                      relatedModule,
                      relatedId,
                      relatedTo: target?.label ?? '',
                      organizationName: target?.organizationName ?? '',
                      organizationId: target?.organizationId ?? '',
                      contact: target?.contact ?? '',
                      contactId: target?.contactId ?? '',
                  }
                : {}),
        };
    }, [type, status, subject, allDay, start, end, video, relatedModule, relatedId, related.target]);

    useRequireAuth();

    if (loading || related.loading) return <PendingPage variant="form" label="Loading..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <Navbar />
            <Container maxWidth="xl" sx={{ pt: 2.5, pb: 1 }}>
                <ActivityForm key={`${viewKey}:${query}`} mode="create" initialData={initialData} />
            </Container>
        </Box>
    );
}

export default function NewActivityPage() {
    return (
        <Suspense fallback={<PendingPage variant="form" label="Loading..." />}>
            <NewActivityContent />
        </Suspense>
    );
}
