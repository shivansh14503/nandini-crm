'use client';

import React from 'react';
import type { BuiltInWidgetKey, MyDayKey } from '@/types/dashboard.types';
import { AttentionBody } from './AttentionWidget';
import { BillingBody } from './BillingWidget';
import { GoalsBody } from './goals/GoalsWidget';
import { MyDayWidgetAction, MyDayWidgetBody } from './MyDayWidget';
import { PipelineAction, PipelineBody } from './pipeline/PipelineWidget';
import { RecentlyOpenedBody } from './RecentlyOpenedWidget';
import { RenewalsAction, RenewalsBody } from './RenewalsWidget';
import { SignedInAction, SignedInBody } from './SignedInWidget';
import { SystemHealthAction, SystemHealthBody } from './SystemHealthWidget';
import { TeamBoardBody } from './TeamBoardWidget';

/**
 * How each built-in widget of the library draws itself (CRM-594; team, admin and Recently opened widgets, CRM-598; Pipeline, CRM-599;
 * monthly goals, CRM-606; Needs attention, Won and billed and Contract renewals, CRM-670). The server lists the widgets (backend
 * dashboard.builtins.ts: name, description, who may use them); this maps each key to its component. A new widget is
 * added in those two places and every dashboard can use it.
 */

export interface BuiltInRenderer {
    /** What the card shows. */
    Body: React.ComponentType;
    /** A button for the card's header (the page behind the widget); none without one. */
    Action?: React.ComponentType;
}

const myDay = (sectionKey: MyDayKey): BuiltInRenderer => ({
    Body: () => <MyDayWidgetBody sectionKey={sectionKey} />,
    Action: () => <MyDayWidgetAction sectionKey={sectionKey} />,
});

export const BUILT_IN_RENDERERS: Partial<Record<BuiltInWidgetKey, BuiltInRenderer>> = {
    'today-schedule': myDay('today-schedule'),
    'overdue-work': myDay('overdue-work'),
    'approvals-waiting': myDay('approvals-waiting'),
    'my-tickets': myDay('my-tickets'),
    'my-renewals': myDay('my-renewals'),
    'needs-attention': { Body: AttentionBody },
    'recently-opened': { Body: RecentlyOpenedBody },
    'sales-pipeline': { Body: PipelineBody, Action: PipelineAction },
    'won-and-billed': { Body: BillingBody, Action: PipelineAction },
    'contract-renewals': { Body: RenewalsBody, Action: RenewalsAction },
    'monthly-goals': { Body: GoalsBody },
    'team-leaderboard': { Body: () => <TeamBoardBody board="leaderboard" /> },
    'team-workload': { Body: () => <TeamBoardBody board="workload" /> },
    'system-health': { Body: SystemHealthBody, Action: SystemHealthAction },
    'signed-in-now': { Body: SignedInBody, Action: SignedInAction },
};
