'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { relatedRecordEditHref } from '@/components/activities/activityLinks';
import { useBusinessClock } from '@/components/activities/activityTime';
import { useRelatedRecord } from '@/components/activities/relatedRecord';
import { AppToast } from '@/components/common/AppToast';
import { UserLookupModal } from '@/components/common/lookup/UserLookupModal';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { useActivity } from '@/hooks/queries/useActivities';
import { useRefreshDashboard } from '@/hooks/queries/useDashboardScreens';
import { useUpdateTicket } from '@/hooks/queries/useTickets';
import { activityService } from '@/services/activity.service';
import { COMPLETED_STATUS, TASK_TYPE, type ActivityRelatedModule } from '@/types/activity.types';
import type { DashboardFilters } from '@/types/dashboard.types';
import type { RecordRowDto, RowAction } from '@/types/dashboardScreens.types';
import { withListOrigin } from '@/utils/listOrigin';
import { useSaveFlash } from '@/utils/saveFlash';
import { DeskContext, type Desk, type RecordsAsk } from './desk';
import { RecordsPanel } from './RecordsPanel';

// The record drawers bring every module's drawer with them: loaded when the first one is opened.
const RelatedRecordDrawer = dynamic(() => import('@/components/activities/relatedRecord').then((m) => m.RelatedRecordDrawer), { ssr: false });
const ActivityDetailDrawer = dynamic(() => import('@/components/activities/ActivityDetailDrawer').then((m) => m.ActivityDetailDrawer), { ssr: false });
const CompleteDialog = dynamic(() => import('@/components/activities/ActivityDetailDrawer').then((m) => m.CompleteDialog), { ssr: false });
const RescheduleDialog = dynamic(() => import('@/components/activities/ActivityDetailDrawer').then((m) => m.RescheduleDialog), { ssr: false });
const ActivityQuickCreateDialog = dynamic(() => import('@/components/activities/ActivityQuickCreateDialog').then((m) => m.ActivityQuickCreateDialog), { ssr: false });
const ApprovalRequestDialog = dynamic(() => import('@/components/approvals/ApprovalRequestDialog').then((m) => m.ApprovalRequestDialog), { ssr: false });

const messageOf = (error: unknown, otherwise: string) => (error instanceof Error && error.message ? error.message : otherwise);

/**
 * Does what the rows and marks of a dashboard ask for, over the page: opens records in their own drawers, lists the
 * records behind a number, completes and moves activities, plans new ones, takes and assigns tickets, decides approvals.
 * A row that was dealt with says so at once; the numbers are then read again.
 */
export function RecordsDesk({ filters, today, children }: { filters: DashboardFilters; today: string; children: ReactNode }) {
    const router = useRouter();
    const clock = useBusinessClock();
    const { user } = useAuth();
    const refresh = useRefreshDashboard();
    const updateTicket = useUpdateTicket();
    const [record, setRecord] = useState<Pick<RecordRowDto, 'module' | 'id'> | null>(null);
    const [step, setStep] = useState<{ action: RowAction; row: RecordRowDto } | null>(null);
    const [panel, setPanel] = useState<{ ask: RecordsAsk; n: number } | null>(null);
    const [running, setRunning] = useState<ReadonlySet<string>>(new Set());
    const [settled, setSettled] = useState<ReadonlyMap<string, { word: string; at: number }>>(new Map());
    const [toast, setToast] = useState({ open: false, message: '', failed: false });

    const say = (message: string, failed = false) => setToast({ open: true, message, failed });
    // A form opened from a row comes back here once it is saved (hooks/useRecordReturn).
    useSaveFlash(ROUTES.DASHBOARD, (flash) => {
        say(flash.message, flash.severity === 'error');
        refresh();
    });

    const settle = (row: RecordRowDto, word: string, message: string) => {
        setSettled((before) => new Map(before).set(row.key, { word, at: clock.now().getTime() }));
        say(message);
        refresh();
    };
    const mark = (key: string, on: boolean) =>
        setRunning((before) => {
            const after = new Set(before);
            if (on) after.add(key);
            else after.delete(key);
            return after;
        });
    const run = async (row: RecordRowDto, work: () => Promise<unknown>, word: string, message: string) => {
        mark(row.key, true);
        try {
            await work();
            settle(row, word, message);
        } catch (error) {
            say(messageOf(error, 'That didn’t work. Try again.'), true);
        } finally {
            mark(row.key, false);
        }
    };

    const act: Desk['act'] = (action, row) => {
        if (running.has(row.key)) return;
        // A task has nothing to say about how it went.
        if (action === 'done' && row.type === TASK_TYPE) void run(row, () => activityService.update(row.id, { status: COMPLETED_STATUS }), 'Done', `Done: ${row.title}`);
        else if (action === 'take') void (user && run(row, () => updateTicket.mutateAsync({ id: row.id, data: { assignedTo: user.username } }), 'Yours', `Yours now: ${row.title}`));
        else if (action === 'followup') router.push(withListOrigin(relatedRecordEditHref(row.module as ActivityRelatedModule, row.id)));
        else setStep({ action, row });
    };
    const desk: Desk = {
        open: ({ module, id }) => setRecord({ module, id }),
        act,
        busy: (key) => running.has(key),
        settled: (key, asOf) => {
            const done = settled.get(key);
            return done && Date.parse(asOf) <= done.at ? done.word : null;
        },
        // A new number is a new panel, with its own chips.
        show: (ask) => setPanel((before) => ({ ask, n: (before?.n ?? 0) + 1 })),
        say,
    };

    const closeRecord = () => {
        setRecord(null);
        // It may have been changed in its drawer.
        refresh();
    };
    const closeStep = () => setStep(null);

    return (
        <DeskContext value={desk}>
            {children}
            {panel && <RecordsPanel key={panel.n} ask={panel.ask} filters={filters} today={today} onClose={() => setPanel(null)} />}
            {record?.module === 'activities' ? (
                <ActivityDetailDrawer activityId={record.id} open onClose={closeRecord} onEdit={(id) => router.push(withListOrigin(ROUTES.ACTIVITY_EDIT(id)))} />
            ) : record?.module === 'approvals' ? (
                <ApprovalRequestDialog requestId={record.id} onClose={closeRecord} onDone={(message) => say(message)} />
            ) : (
                record && <RelatedRecordDrawer module={record.module} id={record.id} onClose={closeRecord} />
            )}
            {step && (step.action === 'done' || step.action === 'move') && (
                <ActivityStep key={step.row.key} action={step.action} row={step.row} onBusy={mark} onClose={closeStep} onDone={(message, failed) => (failed ? say(message, true) : settle(step.row, step.action === 'done' ? 'Done' : 'Moved', message))} />
            )}
            {step?.action === 'plan' && <PlanStep key={step.row.key} row={step.row} onBusy={mark} onClose={closeStep} onFail={() => say('Couldn’t open this record.', true)} onSaved={() => settle(step.row, 'Planned', `Planned: ${step.row.title}`)} />}
            {step?.action === 'review' && (
                <ApprovalRequestDialog
                    requestId={step.row.id}
                    onClose={closeStep}
                    onDone={(message) => {
                        settle(step.row, 'Decided', message);
                        closeStep();
                    }}
                />
            )}
            <UserLookupModal
                open={step?.action === 'assign'}
                onClose={closeStep}
                onSelect={(picked) => {
                    if (!step) return;
                    closeStep();
                    void run(step.row, () => updateTicket.mutateAsync({ id: step.row.id, data: { assignedTo: picked.username } }), 'Assigned', `Assigned to ${picked.name}`);
                }}
            />
            <AppToast open={toast.open} message={toast.message} severity={toast.failed ? 'error' : 'success'} onClose={() => setToast((before) => ({ ...before, open: false }))} />
        </DeskContext>
    );
}

/** Says once when what a step needs has been read, or couldn't be, and marks the row while it is. */
function useStepLoad(key: string, { ready, failed }: { ready: boolean; failed: boolean }, onBusy: (key: string, on: boolean) => void, onFail: () => void) {
    const on = useRef({ onBusy, onFail });
    useEffect(() => {
        on.current = { onBusy, onFail };
    });
    useEffect(() => {
        if (ready) return;
        if (failed) {
            on.current.onFail();
            return;
        }
        on.current.onBusy(key, true);
        return () => on.current.onBusy(key, false);
    }, [key, ready, failed]);
}

/** The drawer's own "Mark complete" and "Reschedule" dialogs, once the activity has been read. */
function ActivityStep({
    action,
    row,
    onBusy,
    onClose,
    onDone,
}: {
    action: 'done' | 'move';
    row: RecordRowDto;
    onBusy: (key: string, on: boolean) => void;
    onClose: () => void;
    onDone: (message: string, failed?: boolean) => void;
}) {
    const clock = useBusinessClock();
    const { data, isError } = useActivity(row.id);
    useStepLoad(row.key, { ready: Boolean(data), failed: isError }, onBusy, () => {
        onDone('Couldn’t open this activity.', true);
        onClose();
    });
    if (!data) return null;
    return action === 'done' ? <CompleteDialog activity={data} onClose={onClose} onDone={onDone} /> : <RescheduleDialog activity={data} clock={clock} onClose={onClose} onDone={onDone} />;
}

/** A new activity about the row's record, which is read first so that its organization and contact come along. */
function PlanStep({ row, onBusy, onClose, onFail, onSaved }: { row: RecordRowDto; onBusy: (key: string, on: boolean) => void; onClose: () => void; onFail: () => void; onSaved: () => void }) {
    const relatedModule = row.module as ActivityRelatedModule;
    const { target, loading } = useRelatedRecord(relatedModule, row.id);
    useStepLoad(row.key, { ready: Boolean(target), failed: !loading && !target }, onBusy, () => {
        onFail();
        onClose();
    });
    if (!target) return null;
    return (
        <ActivityQuickCreateDialog
            open
            onClose={onClose}
            onSaved={onSaved}
            prefill={{
                relatedModule,
                relatedId: row.id,
                relatedTo: target.label,
                organizationName: target.organizationName ?? '',
                organizationId: target.organizationId ?? '',
                contact: target.contact ?? '',
                contactId: target.contactId ?? '',
            }}
        />
    );
}
