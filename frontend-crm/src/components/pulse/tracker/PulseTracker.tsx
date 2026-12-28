'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { pulseKeys, usePulseMe } from '@/hooks/queries/usePulse';
import { isPublic, startBeats, type Beats } from './beats';

const PulseNoticeDialog = dynamic(() => import('../PulseNoticeDialog').then((m) => m.PulseNoticeDialog), { ssr: false });

/**
 * Tells the server what the signed-in person has open, once a minute and when it changes (Pulse, CRM-686), and asks them
 * to accept the notice to staff before anything is told (CRM-687), but not the first time they are signed in (CRM-720).
 * Mounted once in the root layout.
 */
export function PulseTracker() {
    const { user } = useAuth();
    const pathname = usePathname();
    const queryClient = useQueryClient();
    const { data: me } = usePulseMe();
    const [later, setLater] = useState(false);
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

    if (!user || !me?.notice?.ask || later || !pathname || isPublic(pathname)) return null;
    return <PulseNoticeDialog text={me.notice.text} onLater={() => setLater(true)} />;
}
