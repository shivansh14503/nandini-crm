import { HttpError } from '../../utils/httpError.js';
import { addDays, daysBetween } from '../../utils/zonedTime.js';
import { TOTALS_KEPT_DAYS, type PulseSettings } from './pulse.setting.js';
import type { PulseDays } from './pulse.types.js';

/** The days a Pulse screen can be asked for. Pure. */

/** The longest period: its numbers are counted from the records themselves. */
export const MAX_DAYS = 92;

export const daysOf = ({ from, to }: PulseDays): string[] => Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i));

/** The first day something is still kept of. */
export const firstDayKept = ({ keep }: Pick<PulseSettings, 'keep'>, today: string): string => addDays(today, -Math.max(TOTALS_KEPT_DAYS, keep.detailDays));

/** 400 for days still to come, days nothing is kept of any more, or too many of them. */
export function assertDaysKept({ from, to }: PulseDays, firstDay: string, today: string): void {
    if (from > today) throw HttpError.badRequest('These days are still to come.');
    if (from < firstDay) throw HttpError.badRequest('Nothing is kept from so long ago.');
    if (daysBetween(from, to) >= MAX_DAYS) throw HttpError.badRequest(`Pick at most ${MAX_DAYS} days.`);
}
