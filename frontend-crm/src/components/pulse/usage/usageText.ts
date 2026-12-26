import type { PulseUsageLevel, PulseUsageRow } from '@/types/pulseScreens.types';
import { momentText } from '../kit/time';
import { placeName } from '../places';

/** What the CRM usage tab says, the same in the table and in the list of a phone. */

/** The shares: backend pulse.usage.ts. */
export const LEVELS: readonly { key: PulseUsageLevel; label: string; short: string; tip: string }[] = [
    { key: 'never', label: 'Not at all', short: 'Not at all', tip: 'Didn’t open the CRM on any of these days' },
    { key: 'hardly', label: 'Hardly', short: 'Hardly', tip: 'On fewer than 1 in 4 working days' },
    { key: 'sometimes', label: 'Sometimes', short: 'Sometimes', tip: 'On fewer than 6 in 10 working days' },
    { key: 'regularly', label: 'Regularly', short: 'Regularly', tip: 'On at least 6 in 10 working days' },
];

/** What the list of people is narrowed to: how often they use the CRM, or a module they could open and didn't. */
export type UsageFilter = { level: PulseUsageLevel } | { module: string };

export const isInUsage = (filter: UsageFilter | null) => (row: PulseUsageRow) => filter === null || ('level' in filter ? row.level === filter.level : row.unused.includes(filter.module));

export const filterLabel = (filter: UsageFilter): string => ('level' in filter ? LEVELS.find(({ key }) => key === filter.level)!.label : `Didn’t open ${placeName(filter.module)}`);

/** Why it can't be told how often somebody uses the CRM; null when it can. */
export function unknownText({ level, onLeave, recorded, of }: PulseUsageRow): { text: string; tip?: string } | null {
    if (level !== null) return null;
    if (onLeave) return { text: 'On leave' };
    if (!recorded && of > 0) return { text: 'Notice not accepted', tip: 'Only sign-ins and changes are known\nbefore they accept the Pulse notice' };
    return { text: 'No full day yet' };
}

export const seenText = ({ lastSeen, invited }: PulseUsageRow, today: string): string => {
    if (lastSeen === null) return invited ? 'No password yet' : 'Never';
    return momentText(lastSeen, today);
};

/** The modules somebody opened, and those they could have. */
export function modulesTip({ modules, unused }: PulseUsageRow): string {
    const names = (keys: readonly string[]) => keys.map(placeName).join(', ');
    return [modules.length > 0 && `Used: ${names(modules)}`, unused.length > 0 && `Not opened: ${names(unused)}`].filter(Boolean).join('\n');
}
