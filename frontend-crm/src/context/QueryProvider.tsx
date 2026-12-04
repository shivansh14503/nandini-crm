'use client';

import React, { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { subscribeCrmUpdates } from '@/services/crmSync';
import { applyCrmUpdate } from '@/hooks/queries/crmSyncInvalidation';
import { ApiClientError } from '@/services/apiClient';

/**
 * One retry for a failed query, but never after a 401: the session has ended (or never existed, e.g. a start-up
 * request sent alongside the session check, CRM-158), and asking again only repeats the answer. Nor after a 404
 * RECORD_MERGED (DAT-02): the record was merged away, and the page opens the surviving one instead.
 */
const retryUnlessSignedOut = (failureCount: number, error: unknown) =>
    failureCount < 1 &&
    !(error instanceof ApiClientError && (error.status === 401 || (error.status === 404 && error.details?.code === 'RECORD_MERGED')));

export function QueryProvider({ children }: { children: React.ReactNode }) {
    const [queryClient] = useState(
        () =>
            new QueryClient({
                defaultOptions: {
                    queries: {
                        staleTime: 60 * 1000,
                        gcTime: 5 * 60 * 1000,
                        refetchOnWindowFocus: false,
                        retry: retryUnlessSignedOut,
                    },
                },
            })
    );

    // Bridge: every notifyCrmUpdate (this tab or another) refreshes what that write changed: the module's lists and
    // the written record, never every query (applyCrmUpdate, CRM-157).
    useEffect(() => subscribeCrmUpdates((detail) => applyCrmUpdate(queryClient, detail)), [queryClient]);

    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
