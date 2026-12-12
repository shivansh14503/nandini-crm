import { MAX_TARGET_MINUTES } from '@/types/sla.types';

/** "4 business hours", "1 business hour 30 minutes", "45 business minutes". */
export function durationText(minutes: number | null): string {
    if (minutes === null) return '';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    const hours = h ? `${h} business hour${h === 1 ? '' : 's'}` : '';
    if (!m) return hours;
    return hours ? `${hours} ${m} min` : `${m} business minute${m === 1 ? '' : 's'}`;
}

/** A target as the editor holds it: hours and minutes as typed. */
export interface DurationDraft {
    hours: string;
    minutes: string;
}

export const emptyDuration: DurationDraft = { hours: '', minutes: '' };

export function durationDraftOf(minutes: number | null): DurationDraft {
    if (minutes === null) return emptyDuration;
    return { hours: String(Math.floor(minutes / 60)), minutes: minutes % 60 ? String(minutes % 60) : '' };
}

/** Typed hours and minutes → minutes, null for "no target", or undefined when it isn't a valid time. */
export function minutesOfDraft(draft: DurationDraft): number | null | undefined {
    if (!draft.hours.trim() && !draft.minutes.trim()) return null;
    const h = draft.hours.trim() ? Number(draft.hours) : 0;
    const m = draft.minutes.trim() ? Number(draft.minutes) : 0;
    if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || m < 0 || m > 59) return undefined;
    const total = h * 60 + m;
    return total >= 1 && total <= MAX_TARGET_MINUTES ? total : undefined;
}
