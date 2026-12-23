import { useMemo, useSyncExternalStore } from 'react';
import { useBusinessClock } from '@/components/activities/activityTime';

const MINUTE = 60_000;
/** Looked at four times a minute, so a new minute shows soon after it began. */
const subscribe = (changed: () => void) => {
    const timer = window.setInterval(changed, 15_000);
    return () => window.clearInterval(timer);
};

/**
 * The minute it is on the business clock, so "2h left" stays true on a page left open. The store tells the time: read in
 * the render instead, the React Compiler would keep the first answer for as long as the page is open.
 */
export function useNow(): Date {
    const clock = useBusinessClock();
    const minute = useSyncExternalStore(
        subscribe,
        () => Math.floor(clock.now().getTime() / MINUTE),
        () => 0,
    );
    return useMemo(() => new Date(minute * MINUTE), [minute]);
}
