'use client';

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { MASTER_DATA_QUERY_KEY, MASTER_DATA_STALE_MS } from '@/hooks/queries/useMasterData';
import { useCompanyFormats } from '@/hooks/queries/useCompanyFormats';
import { formConfigsQueryOptions } from '@/hooks/queries/useFormConfigs';
import { scorecardsQueryOptions } from '@/hooks/queries/useScorecards';
import { shownNumberModulesQueryOptions } from '@/hooks/queries/useDocumentSeries';
import { loadMasterData } from '@/services/masterData.service';
import { clearMasterData } from '@/services/masterData.store';
import { clearQueryCache, hasQueryCacheOwner, startQueryPersistence } from '@/lib/queryPersistence';

/**
 * Start-up data (CRM-158). The configuration every screen needs (form & dropdown configs, list scorecards, which
 * modules show record numbers, the lightweight masters behind lookups, and the company display formats) is asked for
 * at once, alongside GET /api/auth/me instead of after it: the requests carry the session cookie, so they need nothing
 * from the session check. They start before it answers only when someone signed in on this browser before (and did
 * not sign out), so the login and public booking pages send nothing; a 401 is discarded (the cache is cleared below)
 * and the session handling sends the visitor to sign in.
 *
 * First, this browser's copy of that configuration is restored (lib/queryPersistence: only the last signed-in user's,
 * only from this build), so a reload paints it at once and the prefetches skip whatever is still fresh.
 *
 * On sign-out or a session that ended, clears every client-side copy of CRM data so the next user starts clean, the
 * stored copy included (the formats' device snapshot stays: it is company data, not personal).
 */
export function CrmDataBootstrap() {
    const { user, loading } = useAuth();
    const queryClient = useQueryClient();
    const userId = user?.id;
    const [restored, setRestored] = useState(false);
    // Before the session check answers: only when a session is likely (someone signed in here before).
    const startEarly = loading && restored && hasQueryCacheOwner();
    const signedIn = !loading && userId !== undefined;

    useEffect(() => {
        let active = true;
        void startQueryPersistence(queryClient).then(() => {
            if (active) setRestored(true);
        });
        return () => {
            active = false;
        };
    }, [queryClient]);

    // Observed (not just prefetched) so invalidations and stale reloads keep utils/formats up to date.
    useCompanyFormats({ enabled: startEarly || (restored && signedIn) });

    useEffect(() => {
        if (!restored) return;
        if (!loading && userId === undefined) {
            clearQueryCache();
            queryClient.clear();
            clearMasterData();
            return;
        }
        if (!signedIn && !startEarly) return;
        void queryClient.prefetchQuery({ queryKey: MASTER_DATA_QUERY_KEY, queryFn: loadMasterData, staleTime: MASTER_DATA_STALE_MS });
        void queryClient.prefetchQuery(formConfigsQueryOptions);
        void queryClient.prefetchQuery(scorecardsQueryOptions);
        void queryClient.prefetchQuery(shownNumberModulesQueryOptions);
    }, [restored, loading, userId, signedIn, startEarly, queryClient]);

    return null;
}
