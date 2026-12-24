import type { DashboardFilters, DashboardPeople } from '@/types/dashboard.types';
import type { PeriodDto } from '@/types/dashboardScreens.types';
import { canPickPeople, peopleLabel } from '../filters/PeoplePill';
import { daysText, exactFigure } from '../kit/numbers';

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
