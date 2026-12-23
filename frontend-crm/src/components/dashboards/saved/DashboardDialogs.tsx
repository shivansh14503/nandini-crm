'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import type { DashboardDto } from '@/types/dashboard.types';
import { useDesk } from '../records/desk';
import { DeleteDialog, ResetDialog } from './dialogs/ConfirmDialogs';
import { DetailsDialog } from './dialogs/DetailsDialog';
import { saidName } from './dialogs/DetailsFields';
import { MakeDialog } from './dialogs/MakeDialog';

// The schedule form is the Reports page's own; neither it nor the goals table is needed to name a dashboard.
const ScheduleDialog = dynamic(() => import('@/components/reports/schedules/ScheduleDialog').then((m) => m.ScheduleDialog), { ssr: false });
const SetGoalsDialog = dynamic(() => import('./SetGoalsDialog').then((m) => m.SetGoalsDialog), { ssr: false });

/** What the menus ask for: `copy` a dashboard, or `mine` to make one that can't be changed the viewer's own first. */
export type DashboardAsk = 'new' | 'copy' | 'mine' | 'details' | 'schedule' | 'reset' | 'delete' | 'goals';

export interface DashboardDialogsProps {
    ask: DashboardAsk;
    /** The open saved dashboard; null over a fixed screen. */
    dashboard: DashboardDto | null;
    onClose: () => void;
    /** A dashboard was made: open it, ready to be arranged when it is empty or was copied for that. */
    onMade: (id: string, arrange: boolean) => void;
    onDeleted: () => void;
}

/** The dialog behind each entry of the page's menus. Each says in one line at the top of the page what it did. */
export function DashboardDialogs({ ask, dashboard, onClose, onMade, onDeleted }: DashboardDialogsProps) {
    const desk = useDesk();
    // What the dialog was opened for, also while the page reads its dashboards again behind it.
    const [opened] = useState(dashboard);

    if (ask === 'goals') return <SetGoalsDialog onClose={onClose} />;
    if (ask === 'new') return <MakeDialog kind="new" source={null} onClose={onClose} onMade={onMade} />;
    if (!opened) return null;
    switch (ask) {
        case 'copy':
        case 'mine':
            return <MakeDialog kind={ask} source={opened} onClose={onClose} onMade={onMade} />;
        case 'details':
            return <DetailsDialog dashboard={opened} onClose={onClose} />;
        case 'schedule':
            return (
                <ScheduleDialog
                    schedule={null}
                    preset={{ targetKind: 'dashboard', reportSource: null, targetId: opened.id, name: opened.name }}
                    onSaved={(saved) => desk.say(`Scheduled: ${saidName(saved.name)}`)}
                    onClose={onClose}
                />
            );
        case 'reset':
            return <ResetDialog dashboard={opened} onClose={onClose} />;
        case 'delete':
            return <DeleteDialog dashboard={opened} onClose={onClose} onDeleted={onDeleted} />;
    }
}
