import { pulseService } from '@/services/pulse.service';
import type { LocationCheck } from '@/types/pulseLocation.types';
import { isPublicPage } from '../../tracker/publicPages';
import { wasAsked } from './asked';
import { mayAsk } from './asking';
import { currentSignal, onAnswerChange, readPlace } from './browserLocation';

/**
 * Tells the server where this device is when it is wanted (CRM-728): it is time again, or somebody pinged. The server says
 * when; the open web app asks it every few seconds. A browser gives its location to a tab in front only. None of this
 * makes the browser put a question to the person: that happens once, when they go on from the message (LocationTracker).
 */

/** In front, ready to answer a ping; otherwise the server only hears that the CRM is open. */
const READY_MS = 15_000;
const WAITING_MS = 60_000;
/** Just signed in, and still on the sign-in page: the question belongs to the page that opens next. */
const SIGNING_IN_MS = 1_000;
/** Tabs in the background leave it to one of them. */
const OTHER_TAB_MS = 50_000;

/** One per person: two people can use one computer after each other. */
const CHECKED_KEY = 'crm.location.checked.';

const read = (key: string): string | null => {
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
};
const write = (key: string, value: string): void => {
    try {
        window.localStorage.setItem(key, value);
    } catch {
        // No storage: every tab speaks for itself.
    }
};

export type LocationNoticeTerms = Pick<LocationCheck, 'everyMinutes' | 'keepDays'>;

export interface LocatingEvents {
    /** The person is to read that their location is recorded, before the browser asks them; null = no longer. */
    onNotice: (terms: LocationNoticeTerms | null) => void;
    /** The server says that nothing is recorded any more. */
    onOff: () => void;
}

export interface Locating {
    /** The person just answered the message: checks at once. */
    answered: () => void;
    stop: () => void;
}

export function startLocating(userId: number, { onNotice, onOff }: LocatingEvents): Locating {
    let timer: number | undefined;
    let stopped = false;
    let running = false;
    /** Asked for while a check was under way: that one may have begun before what changed. */
    let onceMore = false;
    /** They changed their answer in the browser while this page is open, and haven't answered the message since. */
    let changed = false;

    /** One check; how long until the next. */
    const check = async (): Promise<number> => {
        const inFront = document.visibilityState === 'visible';
        if (isPublicPage(window.location.pathname)) return SIGNING_IN_MS;
        if (!inFront && Date.now() - Number(read(CHECKED_KEY + userId)) < OTHER_TAB_MS) return WAITING_MS;
        write(CHECKED_KEY + userId, String(Date.now()));
        const signal = await currentSignal();
        const { on, noticed, wanted, everyMinutes, keepDays } = await pulseService.locationCheck(signal, inFront);
        if (stopped) return WAITING_MS;
        if (!on) {
            onNotice(null);
            onOff();
            return WAITING_MS;
        }
        onNotice(mayAsk({ signal, noticed, asked: wasAsked(userId), allowed: changed }) ? { everyMinutes, keepDays } : null);
        if (wanted) {
            const place = await readPlace();
            if (place && !stopped) await pulseService.place(place);
        }
        return inFront && signal === 'granted' ? READY_MS : WAITING_MS;
    };

    const run = async () => {
        window.clearTimeout(timer);
        if (stopped) return;
        if (running) {
            onceMore = true;
            return;
        }
        running = true;
        // Offline or the server restarts: the next check goes on from there.
        const next = await check().catch(() => WAITING_MS);
        running = false;
        if (stopped) return;
        timer = window.setTimeout(() => void run(), onceMore ? 0 : next);
        onceMore = false;
    };
    const again = () => void run();

    again();
    document.addEventListener('visibilitychange', again);
    const offAnswer = onAnswerChange(() => {
        changed = true;
        again();
    });
    return {
        answered: () => {
            changed = false;
            again();
        },
        stop: () => {
            stopped = true;
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', again);
            offAnswer();
        },
    };
}
