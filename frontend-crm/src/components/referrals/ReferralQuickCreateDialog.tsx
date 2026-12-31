'use client';

import React from 'react';
import ConnectWithoutContactOutlinedIcon from '@mui/icons-material/ConnectWithoutContactOutlined';
import { FormProvider } from 'react-hook-form';
import { FormConfigProvider } from '@/context/FormConfigContext';
import { AppToast } from '@/components/common/AppToast';
import { QuickCreateDialog, QuickCreateFrame } from '@/components/common/QuickCreateDialog';
import { useDuplicateConfirm } from '@/components/forms/useDuplicateConfirm';
import { referralService } from '@/services/referral.service';
import type { Referral } from '@/types/referral.types';
import { ReferralFormFields, applyReferralSaveError, useReferralRhfForm } from './ReferralForm';

export interface ReferralQuickCreateDialogProps {
    open: boolean;
    onClose: () => void;
    /** Called with the created referral (the dialog closes itself). */
    onSaved?: (referral: Referral) => void;
}

function QuickCreateContent({ onClose, onSaved }: Omit<ReferralQuickCreateDialogProps, 'open'>) {
    const { methods, toast, showToast, closeToast, createSubmitHandler } = useReferralRhfForm('create');
    // A save that matches a duplicate rule's warning asks "Save anyway?" (DAT-01).
    const { dialog: duplicateDialog, saveWithDuplicateConfirm } = useDuplicateConfirm();

    const submit = createSubmitHandler(async (values) => {
        try {
            // The service broadcasts the new referral, so the lists (and the picker behind the dialog) refresh.
            const saved = await saveWithDuplicateConfirm((duplicateAck) => referralService.create(values, { duplicateAck }));
            // Went back from the duplicate warning: nothing saved, the dialog stays open.
            if (saved === undefined) return;
            onSaved?.(saved);
            onClose();
        } catch (err: unknown) {
            showToast(applyReferralSaveError(err, methods), 'error');
        }
    });

    return (
        <FormProvider {...methods}>
            <FormConfigProvider module="referrals">
                <QuickCreateFrame
                    module="referrals"
                    icon={<ConnectWithoutContactOutlinedIcon sx={{ fontSize: 20 }} />}
                    title="Create Referral Contact"
                    subtitle="An Active referral is picked as soon as it is saved."
                    onClose={onClose}
                    onSave={submit}
                    saving={methods.formState.isSubmitting}
                    saveLabel="Save Referral"
                >
                    <ReferralFormFields />
                </QuickCreateFrame>
                <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={closeToast} />
                {duplicateDialog}
            </FormConfigProvider>
        </FormProvider>
    );
}

/**
 * Quick create of a referral contact from the Referral Search popup: the referral form's fields (same labels and
 * rules, from the Referrals form configuration) in a dialog. Full screen on phones.
 */
export function ReferralQuickCreateDialog({ open, onClose, onSaved }: ReferralQuickCreateDialogProps) {
    return (
        <QuickCreateDialog open={open} onClose={onClose} maxWidth="md">
            <QuickCreateContent onClose={onClose} onSaved={onSaved} />
        </QuickCreateDialog>
    );
}
