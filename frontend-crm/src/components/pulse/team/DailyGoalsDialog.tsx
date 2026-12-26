'use client';

import { GoalsDialog } from '@/components/dashboards/saved/dialogs/GoalsDialog';
import { usePulseGoals, useSavePulseGoals } from '@/hooks/queries/usePulse';
import { GOAL_COUNTS } from '../kit/goals';

/** The daily goals (CRM-713) of the people the viewer sets them for: they stand from today on. */
export function DailyGoalsDialog({ onSaved, onClose }: { onSaved: (goals: number) => void; onClose: () => void }) {
    const targets = usePulseGoals();
    const save = useSavePulseGoals();
    return (
        <GoalsDialog
            title="Daily goals"
            since={{ text: 'from today', tip: 'A goal stands on every working day until you change it. An empty box is no goal.\nNobody has goals on a day of leave. Earlier days keep the goals they had.' }}
            counted={GOAL_COUNTS}
            targets={targets}
            saving={save.isPending}
            onSave={save.mutateAsync}
            onSaved={onSaved}
            onClose={onClose}
        />
    );
}
