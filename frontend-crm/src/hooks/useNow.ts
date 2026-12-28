import { useMemo, useSyncExternalStore } from 'react';
import { useBusinessClock } from '@/components/activities/activityTime';
import { instantToZonedWallClock } from '@/utils/zonedTime';

const MINUTE = 60_000;
/** Looked at four times a minute, so a new minute shows soon after it began. */
const LOOK_EVERY = 15_000;

const listeners = new Set<() => void>();
/** For a component that doesn't follow the clock. */
const standStill = () => () => {};
let timer = 0;
/** A tab in the background isn't told, and looks again as soon as it is back. */
const tell = () => {
    if (!document.hidden) listeners.forEach((changed) => changed());
};

/** One timer for everything that shows a time. */
function subscribe(changed: () => void) {
    if (listeners.size === 0) {
        timer = window.setInterval(tell, LOOK_EVERY);
        document.addEventListener('visibilitychange', tell);
    }
    listeners.add(changed);
    return () => {
        listeners.delete(changed);
        if (listeners.size > 0) return;
        window.clearInterval(timer);
        document.removeEventListener('visibilitychange', tell);
    };
}

/**
 * The minute it is on the business clock, so that "2h left", "5 min ago" and Overdue stay true on a page left open. For what
 * a component draws, never read `clock.now()` in the render: the clock object stays the same all along, so the React
 * Compiler keeps the first answer for as long as the page is open (the day: `useBusinessToday`).
 *
 * The component is drawn again every minute, so a table's cells call it, not the page around them. `follow: false` is for a
 * page that needs the time in one of its uses only: it stands still at 0 in the others.
 */
export function useNow(follow = true): Date {
    const clock = useBusinessClock();
    const minute = useSyncExternalStore(
        follow ? subscribe : standStill,
        () => (follow ? Math.floor(clock.now().getTime() / MINUTE) : 0),
        () => 0,
    );
    return useMemo(() => new Date(minute * MINUTE), [minute]);
}

/** `useNow` as a business wall clock (`YYYY-MM-DDTHH:mm`): what the earliest time to pick, or a stored wall clock, goes by. */
export function useBusinessNow(): string {
    const { timeZone } = useBusinessClock();
    return instantToZonedWallClock(useNow(), timeZone);
}
