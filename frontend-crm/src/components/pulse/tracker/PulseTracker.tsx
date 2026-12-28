'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { pulseKeys, usePulseMe } from '@/hooks/queries/usePulse';
import { startBeats, type Beats } from './beats';

/**
 * Tells the server what the signed-in person has open, once a minute and when it changes (Pulse, CRM-686), when they have
 * accepted the notice to staff (My Profile › My day). Shows nothing. Mounted once in the root layout.
 */
export function PulseTracker() {
    const { user } = useAuth();
    const pathname = usePathname();
    const queryClient = useQueryClient();
    const { data: me } = usePulseMe();
    const beats = useRef<Beats | null>(null);
    const userId = user?.id;
    const recording = Boolean(me?.recording);

    useEffect(() => {
        if (userId === undefined || !recording) return;
        const started = startBeats(userId, () => void queryClient.invalidateQueries({ queryKey: pulseKeys.me }));
        beats.current = started;
        return () => {
            beats.current = null;
            started.stop();
        };
    }, [userId, recording, queryClient]);

    useEffect(() => {
        beats.current?.moved();
    }, [pathname]);

    return null;
}
