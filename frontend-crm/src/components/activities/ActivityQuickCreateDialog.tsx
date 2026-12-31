'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import OpenInFullIcon from '@mui/icons-material/OpenInFull';
import { FormProvider, useWatch } from 'react-hook-form';
import { FormConfigProvider } from '@/context/FormConfigContext';
import { AppToast } from '@/components/common/AppToast';
import { QuickCreateDialog, QuickCreateFrame, QuickCreateHeaderButton } from '@/components/common/QuickCreateDialog';
import { NOTE_TYPE, type Activity } from '@/types/activity.types';
import type { ActivityFormValues } from '@/validations/activity.schema';
import { ActivityFormFields, useActivityForm } from './ActivityFormFields';
import { ActivityTypeIcon, useActivityTypeLabel } from './ActivityBadges';
import { ActivityRepeatField, useActivityRepeat } from './ActivityRepeatField';
import { newActivityHref } from './activityLinks';
import { timeZoneAbbr } from './activityTime';

export interface ActivityQuickCreateDialogProps {
    open: boolean;
    onClose: () => void;
    /** Values the activity starts with (a calendar slot, the phone FAB). */
    prefill?: Partial<ActivityFormValues>;
    /** Called with the created activity (the dialog closes itself). */
    onSaved?: (activity: Activity) => void;
}

function QuickCreateContent({ prefill, onClose, onSaved }: Omit<ActivityQuickCreateDialogProps, 'open'>) {
    const router = useRouter();
    const { methods, toast, showToast, closeToast, createSubmitHandler, clock, durationOf, save } = useActivityForm({ mode: 'create', prefill });
    const { control, getValues, formState } = methods;
    const followupType = useWatch({ control, name: 'followupType' }) ?? '';
    // Recurring activities (Calendar Phase 4): Repeat for any type but Note.
    const startAt = useWatch({ control, name: 'startAt' }) ?? '';
    const repeatState = useActivityRepeat(undefined, startAt.slice(0, 10));
    const typeLabel = useActivityTypeLabel()(followupType);

    const submit = createSubmitHandler(async (values) => {
        try {
            const repeat = followupType !== NOTE_TYPE ? repeatState.repeat : null;
            const saved = await save(values, repeat ? { repeat } : undefined);
            onSaved?.(saved);
            onClose();
        } catch (err: unknown) {
            showToast(err instanceof Error ? err.message : 'Failed to save activity.', 'error');
        }
    });

    // The full form, with what is filled in so far that the query string can carry. The dialog closes first, so its
    // owner (calendar, FAB) doesn't show it again when the user comes back to that page.
    const openFullForm = () => {
        const v = getValues();
        onClose();
        router.push(
            newActivityHref({
                type: v.followupType,
                status: v.status,
                subject: v.subject,
                relatedModule: v.relatedModule,
                relatedId: v.relatedId,
                start: v.followupType === NOTE_TYPE ? undefined : v.startAt,
                end: v.followupType === NOTE_TYPE ? undefined : v.endAt,
                allDay: v.allDay,
                video: v.videoMeeting,
            })
        );
    };

    return (
        <FormProvider {...methods}>
            <FormConfigProvider module="activities">
                <QuickCreateFrame
                    module="activities"
                    icon={<ActivityTypeIcon type={followupType} sx={{ fontSize: 20 }} />}
                    title={followupType === NOTE_TYPE ? 'New Note' : `New ${typeLabel || 'Activity'}`}
                    subtitle={`Times in ${timeZoneAbbr(clock.timeZone)} (${clock.timeZone})`}
                    headerAction={
                        <QuickCreateHeaderButton title="Open the full form" onClick={openFullForm}>
                            <OpenInFullIcon sx={{ fontSize: 18 }} />
                        </QuickCreateHeaderButton>
                    }
                    onClose={onClose}
                    onSave={submit}
                    saving={formState.isSubmitting}
                    saveLabel={followupType === NOTE_TYPE ? 'Save Note' : 'Save Activity'}
                >
                    <ActivityFormFields
                        clock={clock}
                        durationOf={durationOf}
                        compact
                        repeatSlot={<ActivityRepeatField value={repeatState.repeat} onChange={repeatState.setRepeat} startDay={startAt.slice(0, 10)} />}
                    />
                </QuickCreateFrame>
                <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={closeToast} />
            </FormConfigProvider>
        </FormProvider>
    );
}

/**
 * Quick create of an activity: the form's fields in a compact dialog (same labels and options, from the Activities
 * form configuration). Full screen on phones. Opened from a calendar slot and the phone FAB.
 */
export function ActivityQuickCreateDialog({ open, onClose, prefill, onSaved }: ActivityQuickCreateDialogProps) {
    return (
        <QuickCreateDialog open={open} onClose={onClose} maxWidth="sm">
            <QuickCreateContent prefill={prefill} onClose={onClose} onSaved={onSaved} />
        </QuickCreateDialog>
    );
}
