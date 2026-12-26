import type { PulseGoalKey, PulseGoals } from '@/types/pulseScreens.types';

/** Daily goals in words. */

export const GOAL_LABELS: Readonly<Record<PulseGoalKey, string>> = { calls: 'Calls', meetings: 'Meetings', followUps: 'Follow-ups' };

/** What each goal counts. */
export const GOAL_COUNTS: Readonly<Record<PulseGoalKey, string>> = {
    calls: 'Calls that took place on the day',
    meetings: 'Meetings and visits that took place on the day',
    followUps: 'Follow-ups made on leads and opportunities',
};

/** A line for each goal: `Calls 6 of 10`. */
export const goalLines = (goals: PulseGoals): string => goals.goals.map(({ key, target, done }) => `${GOAL_LABELS[key]} ${done} of ${target}`).join('\n');
