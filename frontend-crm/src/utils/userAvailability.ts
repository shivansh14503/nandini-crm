'use client';

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { formatDayLabel, useBusinessClock } from '@/components/activities/activityTime';
import type { CrmUser } from '@/types/user.types';
import { isOutOfOfficeOn } from './notificationPreferences';
import { addDays, zonedDayOf, zonedStartOfDay } from './zonedTime';

/**
 * Whether a colleague is away: out of office (their own dates, My Profile › Notifications) or on leave (the admin's
 * switch, Admin › Users). Pickers label away users; they don't hide them, and bell notifications keep arriving.
 */

/** A label for a user who is away today, and its tooltip. */
export interface UserAwayStatus {
    label: string;
    title: string;
}

/** `2026-12-05` → `5 Dec`, or `5 Dec 2026` when `day` isn't in `today`'s year. */
export function shortDayLabel(day: string, today: string): string {
    return formatDayLabel(day, { weekday: false, withYear: day.slice(0, 4) !== today.slice(0, 4) });
}

/** `1 Dec – 5 Dec 2026`, or `28 Dec 2026 – 3 Jan 2027` across a year end; one day reads `5 Dec 2026`. */
export function formatDayRange(from: string, to: string): string {
    const last = formatDayLabel(to, { weekday: false, withYear: true });
    if (from === to) return last;
    return `${formatDayLabel(from, { weekday: false, withYear: from.slice(0, 4) !== to.slice(0, 4) })} – ${last}`;
}

/**
 * "Out of office until 5 Dec" (its message, or "Out of office", as the tooltip) when today is in the user's range,
 * else "On leave" when an admin marked them so, else null. Out of office comes first: it carries the return date.
 */
export function userAwayStatus(user: Pick<CrmUser, 'onLeave' | 'outOfOffice'> | null | undefined, today: string): UserAwayStatus | null {
    if (!user) return null;
    const ooo = user.outOfOffice;
    if (ooo && isOutOfOfficeOn(ooo, today)) {
        return { label: `Out of office until ${shortDayLabel(ooo.to, today)}`, title: ooo.message?.trim() || 'Out of office' };
    }
    if (user.onLeave) return { label: 'On leave', title: 'Marked as on leave by an admin.' };
    return null;
}

/**
 * Today (`YYYY-MM-DD`) on the business-timezone calendar, from the server-synced business clock. It is looked at again
 * just after the next business midnight and when the tab becomes visible, so a page left open overnight moves to the new
 * day by itself. The day is read as a store's value, never in the render: the clock object stays the same all along (its
 * meta query has `staleTime: Infinity`), so the React Compiler would keep the day the page was opened on.
 */
export function useBusinessToday(): string {
    const clock = useBusinessClock();
    const subscribe = useCallback(
        (changed: () => void) => {
            let timer = 0;
            const waitForMidnight = () => {
                const now = clock.now();
                const midnight = zonedStartOfDay(addDays(zonedDayOf(now, clock.timeZone), 1), clock.timeZone);
                // A second past midnight, so the new day has started on the business clock when the timer fires.
                timer = window.setTimeout(() => {
                    changed();
                    waitForMidnight();
                }, midnight.getTime() - now.getTime() + 1000);
            };
            waitForMidnight();
            document.addEventListener('visibilitychange', changed);
            return () => {
                window.clearTimeout(timer);
                document.removeEventListener('visibilitychange', changed);
            };
        },
        [clock]
    );
    const today = () => zonedDayOf(clock.now(), clock.timeZone);
    return useSyncExternalStore(subscribe, today, today);
}

/**
 * Runs `onNewDay` when the business day changes on a page left open (or shown again on a later day): to ask the server
 * again for what it counts by the day, or to move a date the form filled in with today.
 */
export function useNewBusinessDay(onNewDay: (today: string, before: string) => void): void {
    const today = useBusinessToday();
    const known = useRef(today);
    const latest = useRef(onNewDay);
    useEffect(() => {
        latest.current = onNewDay;
    });
    useEffect(() => {
        const before = known.current;
        if (before === today) return;
        known.current = today;
        latest.current(today, before);
    }, [today]);
}
