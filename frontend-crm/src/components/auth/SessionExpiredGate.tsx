'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import { useAuth } from '@/context/AuthContext';

// The dialog pulls in the password input, form styles and phone helpers; none of it belongs in every page's first
// load. It is fetched the first time a session ends with unsaved edits on screen.
const SessionExpiredDialog = dynamic(() => import('./SessionExpiredDialog').then((m) => m.SessionExpiredDialog), {
    ssr: false,
});

/**
 * Always mounted in the root layout: watches AuthContext's `sessionExpired` and mounts the real dialog the first time
 * it is needed. The dialog then stays mounted (it opens and closes itself and plays its exit animation).
 */
export function SessionExpiredGate() {
    const { user, sessionExpired } = useAuth();
    const [needed, setNeeded] = useState(false);
    if (!needed && sessionExpired && user) setNeeded(true);
    return needed ? <SessionExpiredDialog /> : null;
}
