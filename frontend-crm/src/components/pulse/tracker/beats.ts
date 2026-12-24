import { lastUserInput, subscribeUserInput } from '@/lib/user-activity/userActivity';
import { pulseService } from '@/services/pulse.service';
import { subscribeOpenRecords, topRecord } from './openRecords';
import { NO_LEAD, readLead, speaks, writeLead } from './tabLead';

/** The beats of the open web app (Pulse, CRM-686): what the person has open and when they last clicked, typed or scrolled. */

/** A beat this often, and one soon after the page, the record or being active changes (backend pulse.spans.ts). */
const BEAT_MS = 60_000;
/** A page that is only passed through on the way to another isn't told. */
const SETTLE_MS = 1_500;
/** Back after this long without a click: told at once, so the idle time ends when it did. */
const BACK_AFTER_MS = 60_000;
/** While the person works the shared "last used" is written at most this often. */
const SHARE_MS = 5_000;

/** Pages anybody can open without signing in: not the CRM. */
const PUBLIC_PAGES = ['/login', '/forgot-password', '/set-password', '/book/', '/web-forms/'];
export const isPublic = (path: string) => PUBLIC_PAGES.some((page) => path === page || path.startsWith(page));

export interface Beats {
    /** The page may have changed. */
    moved: () => void;
    stop: () => void;
}

/** Sends beats until it is stopped; `onRefused` when the server says that nothing is recorded any more. */
export function startBeats(userId: number, onRefused: () => void): Beats {
    // Not crypto.randomUUID: a browser has it only over HTTPS.
    const tab = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    let soon: number | undefined;
    let stopped = false;

    const beat = async () => {
        window.clearTimeout(soon);
        soon = undefined;
        const now = Date.now();
        const lead = readLead(userId);
        if (stopped || isPublic(window.location.pathname) || !speaks(lead, tab, now)) return;
        const inputAt = Math.max(lead.inputAt, lastUserInput(now));
        writeLead(userId, { tab, inputAt, beatAt: now });
        try {
            const { recording } = await pulseService.beat({ page: window.location.pathname, record: topRecord(), idleSeconds: Math.max(0, Math.round((now - inputAt) / 1000)) });
            if (!recording && !stopped) onRefused();
        } catch {
            // Offline or the server restarts: the next beat goes on from there.
        }
    };
    const beatSoon = () => {
        window.clearTimeout(soon);
        soon = window.setTimeout(() => void beat(), SETTLE_MS);
    };

    const onInput = (at: number) => {
        const lead = readLead(userId);
        const takesOver = lead.tab !== tab;
        if (!takesOver && at - lead.inputAt < SHARE_MS) return;
        writeLead(userId, { ...lead, tab, inputAt: at });
        if (takesOver || at - lead.inputAt > BACK_AFTER_MS) beatSoon();
    };
    const onLeave = () => {
        const lead = readLead(userId);
        if (lead.tab === tab) writeLead(userId, { ...NO_LEAD, inputAt: lead.inputAt });
    };

    let place = '';
    const onPlace = () => {
        const record = topRecord();
        const next = `${window.location.pathname} ${record ? `${record.module}/${record.id}` : ''}`;
        if (next === place) return;
        place = next;
        beatSoon();
    };

    onPlace();
    const timer = window.setInterval(() => void beat(), BEAT_MS);
    const offInput = subscribeUserInput(onInput);
    const offRecords = subscribeOpenRecords(onPlace);
    window.addEventListener('pagehide', onLeave);
    return {
        moved: onPlace,
        stop: () => {
            stopped = true;
            window.clearTimeout(soon);
            window.clearInterval(timer);
            offInput();
            offRecords();
            window.removeEventListener('pagehide', onLeave);
            onLeave();
        },
    };
}
