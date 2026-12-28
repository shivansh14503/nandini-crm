'use client';

import { useGoalTargets, useSaveGoalTargets } from '@/hooks/queries/useDashboards';
import type { GoalMetricKey } from '@/types/dashboard.types';
import { monthTitle, plural } from '../kit/numbers';
import { useDesk } from '../records/desk';
import { GoalsDialog } from './dialogs/GoalsDialog';

const COUNTED: Readonly<Record<GoalMetricKey, string>> = {
    won: 'Grand Total of the opportunities won in the month, by Assigned To',
    leads: 'Leads created in the month, by Assigned To',
    activities: 'Activities of the month that were completed, by Assigned To',
};

/** The monthly goals: they stand from this month on. */
export function SetGoalsDialog({ onClose }: { onClose: () => void }) {
    const desk = useDesk();
    const targets = useGoalTargets(true);
    const save = useSaveGoalTargets();
    const month = targets.data && monthTitle(targets.data.month.from);
    return (
        <GoalsDialog
            title="Monthly goals"
            since={month ? { text: `from ${month.split(' ')[0]}`, tip: `From ${month} on\nA goal stands every month until you change it. An empty box is no goal.\nEarlier months keep the goals they had.` } : undefined}
            counted={COUNTED}
            targets={targets}
            saving={save.isPending}
            onSave={save.mutateAsync}
            onSaved={(goals) => desk.say(`Saved ${plural(goals, 'goal')}`)}
            onClose={onClose}
        />
    );
}
