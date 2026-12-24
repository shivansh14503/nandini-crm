import type { Period, ScreenInput } from '@/types/dashboard.types';
import type { ReportModule } from '@/types/report.types';

/**
 * What a list without rows says while its dashlet looks at less than there is: at the records of a time of its own, or only
 * at those that meet its conditions. "No ticket is open" would be an all-clear for tickets it left out. Pure.
 */

/** A period inside a sentence, by what it is called: `tomorrow`, `the next 7 days`, `1–12 Jan`. */
export const inSentence = ({ preset }: Pick<Period, 'preset'>, name: string): string => (preset === 'custom' ? name : `${preset.endsWith('_days') ? 'the ' : ''}${name.toLowerCase()}`);

/** What else narrows a list: outside of it others of its records may meet the conditions. */
export interface Looked {
    /** The days its rows are of, where they go by no date of the records themselves: those of a figure, or of a plan. */
    days?: Period;
    /** Somebody pressed one part of it. */
    part?: boolean;
}

/** `asked`: what the dashlet asks for. `modules`: those of the records in the list. `nameOf`: what a period is called. Null = nothing narrows the list. */
export function nothingOf(asked: Pick<ScreenInput, 'records'> | null, modules: readonly ReportModule[], nameOf: (period: Period) => string, { days, part = false }: Looked = {}): string | null {
    const asks = modules.flatMap((module) => asked?.records?.[module] ?? []);
    const within = asks.map((ask) => ask.within?.period).find(isTime);
    const tested = asks.some(({ conditions }) => conditions?.conditions.length);
    if (!within && !tested) return null;
    const time = within ?? (isTime(days) ? days : undefined);
    return ['Nothing', part && 'here', time && `for ${inSentence(time, nameOf(time))}`, tested && 'meets its conditions'].filter(Boolean).join(' ');
}

const isTime = (period: Period | undefined): period is Period => period !== undefined && period.preset !== 'all';
