'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useAuth } from '@/context/AuthContext';

const loadDialog = () => import('./SessionExpiredDialog').then((m) => m.SessionExpiredDialog);

// The dialog pulls in the password input, form styles and phone helpers; none of it belongs in every page's first
// load. It is fetched the first time a session ends with unsaved edits on screen.
const SessionExpiredDialog = dynamic(loadDialog, { ssr: false });

/**
 * Always mounted in the root layout: watches AuthContext's `sessionExpired` and mounts the real dialog the first time
 * it is needed. The dialog then stays mounted (it opens and closes itself and plays its exit animation).
 *
 * Once someone is signed in, the dialog's chunk is fetched in the background (browser idle time). Fetching it only at
 * expiry would be too late: hours may have passed (a deploy can remove the old chunk) or the network may be gone, and a
 * failed chunk load would throw and take the page, with its unsaved edits, down with it.
 */
export function SessionExpiredGate() {
    const { user, sessionExpired } = useAuth();
    const [needed, setNeeded] = useState(false);
    if (!needed && sessionExpired && user) setNeeded(true);

    const signedIn = Boolean(user);
    useEffect(() => {
        if (!signedIn) return;
        const preload = () => void loadDialog().catch(() => undefined);
        if (typeof window.requestIdleCallback === 'function') {
            const id = window.requestIdleCallback(preload, { timeout: 10_000 });
            return () => window.cancelIdleCallback(id);
        }
        const id = window.setTimeout(preload, 3_000);
        return () => window.clearTimeout(id);
    }, [signedIn]);

    return needed ? <SessionExpiredDialog /> : null;
}
