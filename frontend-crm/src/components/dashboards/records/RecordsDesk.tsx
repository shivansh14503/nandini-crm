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
import { ticketService } from '@/services/ticket.service';
import { COMPLETED_STATUS, TASK_TYPE, type ActivityRelatedModule } from '@/types/activity.types';
import type { RecordRowDto, RowAction } from '@/types/dashboardScreens.types';
import { withListOrigin } from '@/utils/listOrigin';
import { useSaveFlash } from '@/utils/saveFlash';
import { DeskContext, type Desk } from './desk';

// The record drawers bring every module's drawer with them: loaded when the first one is opened.
const RelatedRecordDrawer = dynamic(() => import('@/components/activities/relatedRecord').then((m) => m.RelatedRecordDrawer), { ssr: false });
const ActivityDetailDrawer = dynamic(() => import('@/components/activities/ActivityDetailDrawer').then((m) => m.ActivityDetailDrawer), { ssr: false });
const CompleteDialog = dynamic(() => import('@/components/activities/ActivityDetailDrawer').then((m) => m.CompleteDialog), { ssr: false });
const RescheduleDialog = dynamic(() => import('@/components/activities/ActivityDetailDrawer').then((m) => m.RescheduleDialog), { ssr: false });
const ActivityQuickCreateDialog = dynamic(() => import('@/components/activities/ActivityQuickCreateDialog').then((m) => m.ActivityQuickCreateDialog), { ssr: false });
const ApprovalRequestDialog = dynamic(() => import('@/components/approvals/ApprovalRequestDialog').then((m) => m.ApprovalRequestDialog), { ssr: false });

const CANT_OPEN = 'Couldn’t open this record.';
const messageOf = (error: unknown, otherwise: string) => (error instanceof Error && error.message ? error.message : otherwise);

/**
 * Does what the rows of a dashboard ask for, over the page: opens records in their own drawers, completes and moves
 * activities, plans new ones, takes and assigns tickets, decides approvals. A row says while its record is read, and at once
 * when it was dealt with; the numbers are then read again. The records behind a number are listed by the dashlet it stands on (`PinnedDesk`). What lies
 * over the page belongs to the dashboard it was opened from (`open`) and closes with it: Back leads to another one, and
 * the page keeps what is on it while a form or a record's own page is open.
 */
export function RecordsDesk({ open, children }: { open: string | null; children: ReactNode }) {
    const router = useRouter();
    const clock = useBusinessClock();
    const { user } = useAuth();
    const refresh = useRefreshDashboard();
    const updateTicket = useUpdateTicket();
    const [record, setRecord] = useState<Pick<RecordRowDto, 'module' | 'id'> | null>(null);
    const [step, setStep] = useState<{ action: RowAction; row: RecordRowDto } | null>(null);
    const [running, setRunning] = useState<ReadonlySet<string>>(new Set());
    const [settled, setSettled] = useState<ReadonlyMap<string, { word: string; at: number }>>(new Map());
    const [toast, setToast] = useState({ open: false, message: '', failed: false });
    const [over, setOver] = useState(open);
    if (over !== open) {
        setOver(open);
        setRecord(null);
        setStep(null);
    }
    useEffect(
        () => () => {
            setRecord(null);
            setStep(null);
        },
        [],
    );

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

    /** Gives a ticket to somebody, unless a colleague was faster: the list on screen can be minutes old. */
    const assign = async (row: RecordRowDto, username: string) => {
        const ticket = await ticketService.getById(row.id);
        if (!ticket) throw new Error(CANT_OPEN);
        if (ticket.assignedTo && !row.owner) {
            refresh();
            throw new Error('Somebody has it already.');
        }
        await updateTicket.mutateAsync({ id: row.id, data: { assignedTo: username } });
    };

    const act: Desk['act'] = (action, row) => {
        if (running.has(row.key)) return;
        // A task has nothing to say about how it went.
        if (action === 'done' && row.type === TASK_TYPE) void run(row, () => activityService.update(row.id, { status: COMPLETED_STATUS }), 'Done', `Done: ${row.title}`);
        else if (action === 'take') void (user && run(row, () => assign(row, user.username), 'Yours', `Yours now: ${row.title}`));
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
        show: () => undefined,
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
            {record?.module === 'approvals' ? (
                <ApprovalRequestDialog requestId={record.id} onClose={closeRecord} onDone={(message) => say(message)} />
            ) : (
                record && (
                    <OpenRecord
                        key={`${record.module}:${record.id}`}
                        module={record.module}
                        id={record.id}
                        onBusy={mark}
                        onClose={closeRecord}
                        onFail={() => {
                            setRecord(null);
                            say(CANT_OPEN, true);
                        }}
                    />
                )
            )}
            {step && (step.action === 'done' || step.action === 'move') && (
                <ActivityStep
                    key={step.row.key}
                    action={step.action}
                    row={step.row}
                    onBusy={mark}
                    onClose={closeStep}
                    onDone={(message, failed) => {
                        if (failed) say(message, true);
                        else if (step.action === 'done') settle(step.row, 'Done', `Done: ${step.row.title}`);
                        else settle(step.row, 'Moved', `Moved: ${step.row.title}`);
                    }}
                />
            )}
            {step?.action === 'plan' && <PlanStep key={step.row.key} row={step.row} onBusy={mark} onClose={closeStep} onFail={() => say(CANT_OPEN, true)} onSaved={() => settle(step.row, 'Planned', `Planned: ${step.row.title}`)} />}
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
                    void run(step.row, () => assign(step.row, picked.username), 'Assigned', `Assigned to ${picked.name}`);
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

/** A record in its own drawer, once it has been read. */
function OpenRecord({ module, id, onBusy, onClose, onFail }: { module: Exclude<RecordRowDto['module'], 'approvals'>; id: string; onBusy: (key: string, on: boolean) => void; onClose: () => void; onFail: () => void }) {
    const router = useRouter();
    const isActivity = module === 'activities';
    const activity = useActivity(isActivity ? id : undefined);
    const related = useRelatedRecord(isActivity ? undefined : module, id);
    const ready = Boolean(isActivity ? activity.data : related.record);
    const reading = isActivity ? activity.isLoading : related.loading;
    useStepLoad(`${module}:${id}`, { ready, failed: !ready && !reading }, onBusy, onFail);
    if (!ready) return null;
    if (isActivity) return <ActivityDetailDrawer activityId={id} open onClose={onClose} onEdit={(edited) => router.push(withListOrigin(ROUTES.ACTIVITY_EDIT(edited)))} />;
    return <RelatedRecordDrawer module={module} id={id} onClose={onClose} />;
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
        onDone(CANT_OPEN, true);
        onClose();
    });
    if (!data) return null;
    return action === 'done' ? <CompleteDialog activity={data} named onClose={onClose} onDone={onDone} /> : <RescheduleDialog activity={data} clock={clock} named onClose={onClose} onDone={onDone} />;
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
