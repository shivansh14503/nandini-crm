import { minutesText } from '@/components/dashboards/kit/numbers';
import type { PulseUsage, PulseUsageLevel, PulseUsageRow } from '@/types/pulseScreens.types';
import { momentText } from '../kit/time';
import { placeName } from '../places';

/** What the CRM usage tab says, the same in the table and in the list of a phone. */

export interface UsageLevel {
    key: PulseUsageLevel;
    label: string;
    /** In the list, and on a small screen. */
    short: string;
    /** How long somebody at it is active. */
    range: string;
    tip: string;
}

/** The levels, the most first; how long somebody at each is active is a setting. */
export function levelsOver({ period: { from, to }, today, limits }: Pick<PulseUsage, 'period' | 'today' | 'limits'>): readonly UsageLevel[] {
    const [high, medium] = [minutesText(limits.highMinutes), minutesText(limits.mediumMinutes)];
    const isToday = from === today;
    const when = isToday ? 'today so far' : from === to ? 'that day' : 'on an average working day';
    return [
        { key: 'high', label: 'High use', short: 'High', range: `${high} or more`, tip: `Active for ${high} or more ${when}` },
        { key: 'medium', label: 'Medium use', short: 'Medium', range: `${medium} to ${high}`, tip: `Active for ${medium} to ${high} ${when}` },
        { key: 'low', label: 'Low use', short: 'Low', range: `Under ${medium}`, tip: `Used the CRM, but active for less than ${medium} ${when}` },
        { key: 'inactive', label: isToday ? 'Not in it yet' : 'Inactive', short: isToday ? 'Not yet' : 'Inactive', range: 'Not opened', tip: `Didn’t open the CRM ${from === to ? when : 'on any of these days'}` },
    ];
}

/** What the list of people is narrowed to: how much they use the CRM, or a module they could open and didn't. */
export type UsageFilter = { level: PulseUsageLevel } | { module: string };

export const isInUsage = (filter: UsageFilter | null) => (row: PulseUsageRow) => filter === null || ('level' in filter ? row.level === filter.level : row.unused.includes(filter.module));

export const filterLabel = (filter: UsageFilter, levels: readonly UsageLevel[]): string => ('level' in filter ? levels.find(({ key }) => key === filter.level)!.label : `Didn’t open ${placeName(filter.module)}`);

/** Why it can't be told how much somebody uses the CRM; null when it can. */
export function unknownText({ level, onLeave }: PulseUsageRow, oneDay: boolean): string | null {
    if (level !== null) return null;
    if (onLeave) return 'On leave';
    return oneDay ? 'Day off' : 'No full day yet';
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
