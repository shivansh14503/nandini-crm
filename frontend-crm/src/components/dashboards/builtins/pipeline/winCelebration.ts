import { useEffect, useSyncExternalStore } from 'react';
import type { PipelineWin } from '@/types/dashboard.types';

/**
 * Which won deals are news to this user on this device (CRM-599). The moment of the newest win they were shown is
 * kept on the device, per user; a deal won after it is celebrated once, on this visit or the next. The first visit
 * celebrates nothing: every earlier win is old news.
 */

export interface Celebration {
    /** The newest win. */
    win: PipelineWin;
    /** How many wins are new, this one included. */
    count: number;
}

const storageKey = (username: string) => `crm:dashboard:last-win:${username.trim().toLowerCase()}`;

const listeners = new Set<() => void>();
let celebrating: Celebration | null = null;

function show(next: Celebration | null): void {
    celebrating = next;
    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** Notes the wins a refresh brought (newest first): the ones past the last seen moment are celebrated. */
function noteWins(username: string, wins: readonly PipelineWin[]): void {
    const key = storageKey(username);
    try {
        const seen = window.localStorage.getItem(key);
        if (!seen) {
            // The first visit only starts the clock: nothing before it is news.
            window.localStorage.setItem(key, wins[0]?.wonAt ?? new Date().toISOString());
            return;
        }
        const fresh = wins.filter((win) => win.wonAt > seen);
        if (fresh.length === 0) return;
        window.localStorage.setItem(key, fresh[0].wonAt);
        show({ win: fresh[0], count: fresh.length });
    } catch {
        // Without storage nothing can be told from old news: no celebration.
    }
}

/** Closes the celebration on screen. */
export const dismissCelebration = (): void => show(null);

/** The win to celebrate now, given the latest wins the pipeline read (undefined until it has); null when there is none. */
export function useWinCelebration(username: string | undefined, wins: readonly PipelineWin[] | undefined): Celebration | null {
    useEffect(() => {
        if (username && wins) noteWins(username, wins);
    }, [username, wins]);
    return useSyncExternalStore(
        subscribe,
        () => celebrating,
        () => null,
    );
}
