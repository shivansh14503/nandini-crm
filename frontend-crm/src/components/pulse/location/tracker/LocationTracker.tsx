'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { pulseKeys, usePulseMe } from '@/hooks/queries/usePulse';
import { pulseService } from '@/services/pulse.service';
import { rememberAsked } from './asked';
import { askForPlace } from './browserLocation';
import { startLocating, type Locating, type LocationNoticeTerms } from './locating';
import { LocationNotice } from './LocationNotice';

/**
 * Records where the signed-in person is while the CRM is open (CRM-728): first it tells them, then their browser asks them,
 * and only after both a yes is anything sent. Whatever they answer, they aren't asked again in this browser (CRM-751). Mounted
 * once in the root layout.
 */
export function LocationTracker() {
    const { user } = useAuth();
    const queryClient = useQueryClient();
    const { data: me } = usePulseMe();
    const [terms, setTerms] = useState<LocationNoticeTerms | null>(null);
    const [failed, setFailed] = useState(false);
    const locating = useRef<Locating | null>(null);
    const userId = user?.id;
    const on = Boolean(me?.locating);

    useEffect(() => {
        if (userId === undefined || !on) return;
        const started = startLocating(userId, { onNotice: setTerms, onOff: () => void queryClient.invalidateQueries({ queryKey: pulseKeys.me }) });
        locating.current = started;
        return () => {
            locating.current = null;
            started.stop();
            setTerms(null);
        };
    }, [userId, on, queryClient]);

    if (!terms || userId === undefined) return null;

    const close = () => {
        rememberAsked(userId);
        setTerms(null);
        locating.current?.answered();
    };
    const goOn = async () => {
        setFailed(false);
        try {
            await pulseService.locationNoticed();
        } catch {
            setFailed(true);
            return;
        }
        close();
        // The browser's own question. An answer "for this time" only is worth a place too.
        const place = await askForPlace();
        if (place) await pulseService.place(place).catch(() => undefined);
        locating.current?.answered();
    };
    return <LocationNotice terms={terms} failed={failed} onLater={close} onContinue={goOn} />;
}
