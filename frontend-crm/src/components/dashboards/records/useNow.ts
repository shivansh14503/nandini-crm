import { useSyncExternalStore } from 'react';
import { useBusinessClock } from '@/components/activities/activityTime';

const subscribe = (changed: () => void) => {
    const timer = window.setInterval(changed, 15_000);
    return () => window.clearInterval(timer);
};
const minute = () => Math.floor(Date.now() / 60_000);

/** The moment on the business clock, moving on every minute, so "2h left" stays true on a page left open. */
export function useNow(): Date {
    useSyncExternalStore(subscribe, minute, () => 0);
    return useBusinessClock().now();
}
