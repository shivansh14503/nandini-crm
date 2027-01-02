'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material';
import SystemUpdateAltRoundedIcon from '@mui/icons-material/SystemUpdateAltRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { useAuth } from '@/context/AuthContext';
import { ENV } from '@/config/env';
import { isPersistedQueryKey } from '@/lib/queryPersistenceRules';

/**
 * Keeps an open tab current without a manual reload (CRM-554). Mounted once in the root layout; works only while
 * someone is signed in, and only while the tab is visible.
 *
 * 1. **New version.** Every few minutes, and when the tab comes back into view, it asks this web server which build
 *    it runs (`/build-id.json`) and compares it with the build the tab loaded (NEXT_PUBLIC_CRM_BUILD_ID, next.config.ts).
 *    After a deploy it shows a small "Update available · Refresh" banner. It never reloads by itself: Refresh is the
 *    user's choice, and a form with unsaved edits still asks before the page goes (its own leave guard). Client-side
 *    navigation after a deploy already turns into a full page load (`deploymentId`, next.config.ts).
 * 2. **Configuration.** Every minute, and on coming back into view, it reads the API's config version
 *    (GET /api/config-version), which changes whenever an admin saves Form Builder or settings configuration. When it
 *    changed, the configuration queries (`PERSISTED_QUERY_KEYS`: form configs, drawer layouts, scorecards, company
 *    formats and details…) are fetched again, so a change made by someone else shows within about a minute.
 * 3. **Role.** Every minute, and on coming back into view, it re-reads what the user's role allows (CRM-706), so menus
 *    and buttons follow a change in Admin › Roles, Users or Security Groups made by someone else.
 */

const BUILD_CHECK_MS = 5 * 60 * 1000;
const CONFIG_CHECK_MS = 60 * 1000;
const ACCESS_CHECK_MS = 60 * 1000;
/** Focus and visibility events come in bursts: one check per this gap at most. */
const MIN_CHECK_GAP_MS = 10 * 1000;
const LOADED_BUILD_ID = process.env.NEXT_PUBLIC_CRM_BUILD_ID || 'dev';

/** GETs a small JSON answer without the browser's cache; null when it can't be read (offline, server restarting). */
async function readJson<T>(url: string): Promise<T | null> {
    try {
        const response = await fetch(url, { cache: 'no-store', credentials: 'same-origin' });
        return response.ok ? ((await response.json()) as T) : null;
    } catch {
        return null;
    }
}

/** Runs `check` now, every `intervalMs` and when the tab comes back into view, while `enabled` and the tab is visible. */
function useVisibleCheck(enabled: boolean, intervalMs: number, check: () => Promise<void>): void {
    const checkRef = useRef(check);
    useEffect(() => {
        checkRef.current = check;
    });
    useEffect(() => {
        if (!enabled) return;
        let lastRun = 0;
        const run = () => {
            if (document.visibilityState !== 'visible') return;
            const now = Date.now();
            if (now - lastRun < MIN_CHECK_GAP_MS) return;
            lastRun = now;
            void checkRef.current();
        };
        run();
        const timer = window.setInterval(run, intervalMs);
        document.addEventListener('visibilitychange', run);
        window.addEventListener('focus', run);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', run);
            window.removeEventListener('focus', run);
        };
    }, [enabled, intervalMs]);
}

export function AppFreshness() {
    const { user, refreshAccess } = useAuth();
    const queryClient = useQueryClient();
    const signedIn = Boolean(user);
    const [serverBuild, setServerBuild] = useState<string | null>(null);
    const [dismissedBuild, setDismissedBuild] = useState<string | null>(null);
    const configVersion = useRef<string | null>(null);

    useVisibleCheck(signedIn, BUILD_CHECK_MS, async () => {
        const answer = await readJson<{ buildId?: string }>('/build-id.json');
        if (answer?.buildId && answer.buildId !== LOADED_BUILD_ID) setServerBuild(answer.buildId);
    });

    useVisibleCheck(signedIn, CONFIG_CHECK_MS, async () => {
        const answer = await readJson<{ data?: { version?: string } }>(`${ENV.API_URL}/api/config-version`);
        const version = answer?.data?.version;
        if (!version) return;
        const previous = configVersion.current;
        configVersion.current = version;
        // The first answer is only remembered: this tab's configuration was just loaded (or is loading).
        if (previous === null || previous === version) return;
        // 'all': also the configuration queries nothing on screen observes now (e.g. company formats, read through a store).
        void queryClient.invalidateQueries({ predicate: (query) => isPersistedQueryKey(query.queryKey), refetchType: 'all' });
    });

    useVisibleCheck(signedIn, ACCESS_CHECK_MS, refreshAccess);

    if (!signedIn || !serverBuild || serverBuild === dismissedBuild) return null;
    const impersonating = Boolean(user?.impersonator);

    return (
        <Box
            role="status"
            aria-live="polite"
            sx={{
                position: 'fixed',
                left: { xs: 12, md: 16 },
                right: { xs: 12, md: 'auto' },
                // Above the "Signed in as" pill (bottom centre) when it shows.
                bottom: impersonating ? { xs: 148, sm: 76, md: 16 } : { xs: 12, sm: 16 },
                zIndex: (theme) => theme.zIndex.snackbar,
                maxWidth: { md: 440 },
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 1.25,
                px: 1.75,
                py: 1.25,
                borderRadius: '14px',
                backgroundColor: 'var(--mui-palette-background-paper)',
                border: '1px solid var(--mui-palette-primary-softBorder)',
                boxShadow: '0 10px 28px rgba(15, 23, 42, 0.18)',
            }}
        >
            <Box
                aria-hidden
                sx={{
                    width: 36,
                    height: 36,
                    flexShrink: 0,
                    borderRadius: '10px',
                    display: 'grid',
                    placeItems: 'center',
                    backgroundColor: 'var(--mui-palette-primary-soft)',
                    color: 'var(--crm-text-blue-600)',
                }}
            >
                <SystemUpdateAltRoundedIcon sx={{ fontSize: 20 }} />
            </Box>
            <Box sx={{ flex: '1 1 180px', minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--crm-slate-900)', lineHeight: 1.4 }}>
                    Update available
                </Typography>
                <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.45, overflowWrap: 'anywhere' }}>
                    A new version of the CRM is ready. Save any open form, then refresh.
                </Typography>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, ml: 'auto' }}>
                <Button
                    onClick={() => window.location.reload()}
                    sx={{
                        minHeight: 36,
                        px: 2,
                        borderRadius: '10px',
                        textTransform: 'none',
                        fontWeight: 600,
                        fontSize: '0.8rem',
                        color: '#ffffff',
                        background: 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)',
                        boxShadow: '0 4px 14px rgb(var(--crm-accent-rgb) / 0.28)',
                        '&:hover': {
                            background: 'linear-gradient(135deg, var(--crm-fill-blue-800) 0%, var(--crm-fill-blue-700) 100%)',
                        },
                        '&:focus-visible': { boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
                    }}
                >
                    Refresh
                </Button>
                <Tooltip title="Later">
                    <IconButton
                        aria-label="Hide until the next update"
                        onClick={() => setDismissedBuild(serverBuild)}
                        sx={{
                            width: 36,
                            height: 36,
                            borderRadius: '10px',
                            color: 'var(--mui-palette-text-muted)',
                            transition: 'all 0.15s ease',
                            '&:hover': {
                                color: 'var(--crm-text-blue-700)',
                                backgroundColor: 'var(--mui-palette-primary-soft)',
                            },
                        }}
                    >
                        <CloseRoundedIcon sx={{ fontSize: 18 }} />
                    </IconButton>
                </Tooltip>
            </Box>
        </Box>
    );
}
