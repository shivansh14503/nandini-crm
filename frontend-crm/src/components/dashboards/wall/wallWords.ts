import type { DashboardFilters, DashboardPeople } from '@/types/dashboard.types';
import type { PeriodDto } from '@/types/dashboardScreens.types';
import { presetLabel } from '../filters/dashboardFilters';
import { canPickPeople, peopleLabel } from '../filters/PeoplePill';
import { daysText, exactFigure, minutesText } from '../kit/numbers';

/** The few words of a wall, written the way the screens write them. */

/** Whose records. Nobody in front of a wall knows who "Me" is: the viewer goes by their name there. '' = not known yet. */
export function whoseText(filters: DashboardFilters | null, people: DashboardPeople | undefined, viewer: string): string {
    if (!filters || !people) return '';
    const { people: choice } = filters;
    if (choice.kind === 'me' || !canPickPeople(people)) return viewer;
    return choice.kind === 'team' ? `${viewer}’s team` : peopleLabel(people, choice);
}

/** The days a period has covered so far: `1–22 Dec`. Null = every date. */
export const spanText = (period: Pick<PeriodDto, 'from' | 'to'> | null, day: string): string => (period ? daysText({ from: period.from, to: period.to < day ? period.to : day }, day) : 'All time');

/** The days its figures are compared with: `1–22 Nov`. */
export const againstText = (period: Pick<PeriodDto, 'previous'> | null, day: string): string | undefined => (period?.previous ? daysText(period.previous, day) : undefined);

/** What a figure was on those days, for screen readers: `was ₹54,65,374 on 1–22 Nov`. */
export const wasText = (previous: number | null, money: boolean, against?: string): string | undefined => (previous === null ? undefined : `was ${exactFigure(previous, money)}${against ? ` on ${against}` : ''}`);

/** The period a saved dashboard is shown for, as it was picked: each of its widgets works out its own days. */
export function periodText({ period }: DashboardFilters, day: string): string {
    const { preset, from, to } = period;
    return preset === 'custom' && from && to ? daysText({ from, to }, day) : presetLabel(preset);
}

/** Business hours, to the minute: days would leave open how long a day is. */
export const exactWait = (minutes: number): string => minutesText(minutes, Infinity);
/** The same at a glance: from ten hours up the minutes are left out. */
export const shortWait = (minutes: number): string => exactWait(minutes < 600 ? minutes : Math.floor(minutes / 60) * 60);
