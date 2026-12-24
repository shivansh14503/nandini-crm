/**
 * Which of the person's open tabs speaks for them (Pulse, CRM-686): the one they used last. Only that tab sends beats, so
 * two tabs never tell different stories, and the last click in any of them counts. Kept in localStorage, which every tab
 * reads; a tab that closes gives the lead up, and one that is gone without a word loses it once its beats stop.
 */

export interface Lead {
    /** The tab that speaks, or null when it closed. */
    tab: string | null;
    /** The last click, typing or scrolling in any tab. */
    inputAt: number;
    /** The last beat sent. */
    beatAt: number;
}

export const NO_LEAD: Lead = { tab: null, inputAt: 0, beatAt: 0 };

/** Beats come each minute, in a hidden tab up to two minutes apart. */
export const LEAD_LOST_MS = 130_000;

/** Whether `tab` should speak now: it has the lead, nobody has, or the one that has it went quiet. Pure. */
export const speaks = (lead: Lead, tab: string, now: number): boolean => lead.tab === null || lead.tab === tab || now - lead.beatAt > LEAD_LOST_MS;

/** One lead per person: two people can use one computer after each other. */
const keyOf = (userId: number) => `crm.pulse.lead.${userId}`;

export function readLead(userId: number): Lead {
    try {
        const stored = JSON.parse(window.localStorage.getItem(keyOf(userId)) ?? 'null') as Partial<Lead> | null;
        return stored ? { tab: typeof stored.tab === 'string' ? stored.tab : null, inputAt: Number(stored.inputAt) || 0, beatAt: Number(stored.beatAt) || 0 } : NO_LEAD;
    } catch {
        // No storage, or something else under the key: every tab speaks for itself.
        return NO_LEAD;
    }
}

export function writeLead(userId: number, lead: Lead): void {
    try {
        window.localStorage.setItem(keyOf(userId), JSON.stringify(lead));
    } catch {
        // Storage is full or refused; the tabs just don't know of each other.
    }
}
