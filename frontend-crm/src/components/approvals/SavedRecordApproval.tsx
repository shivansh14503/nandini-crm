'use client';

import React, { useEffect, useState } from 'react';
import { Box, Modal } from '@mui/material';
import { usePathname, useRouter } from 'next/navigation';
import { AppToast } from '@/components/common/AppToast';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { recordNounOf } from '@/components/settings/workflows/workflowUi';
import { useApprovalActions, useFetchRecordApproval } from '@/hooks/queries/useApprovals';
import { onAskForApproval, type SavedForApproval } from '@/utils/approvalPrompt';
import { withListOrigin } from '@/utils/listOrigin';
import { setSaveFlash } from '@/utils/saveFlash';
import { SendForApprovalDialog } from './SendForApprovalDialog';

/**
 * The Send for approval dialog after a save (CRM-679), once for the whole app (root layout): record forms call
 * `askForApproval` when they saved (through `useRecordReturn().afterSave`) and before they leave their screen. A record
 * whose new values need approval and weren't sent yet asks its editor, over that form, to send it or change it (CRM-683).
 * The record is saved either way and stays editable.
 */
export function SavedRecordApproval() {
    const router = useRouter();
    const pathname = usePathname();
    const fetchApproval = useFetchRecordApproval();
    const { submit } = useApprovalActions();
    const [asked, setAsked] = useState<(SavedForApproval & { reasons: string[]; pathname: string }) | null>(null);
    const [open, setOpen] = useState(false);
    /** Between the save and its answer: nothing on the form can be clicked, so it can't be saved twice. */
    const [checking, setChecking] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [sent, setSent] = useState<string | null>(null);

    useEffect(
        () =>
            onAskForApproval((saved) => {
                setChecking(true);
                fetchApproval(saved.module, saved.recordId).then(
                    (standing) => {
                        setChecking(false);
                        if (standing?.state !== 'needed' || !standing.canSubmit) {
                            saved.leave();
                            return;
                        }
                        setError(null);
                        setAsked({ ...saved, reasons: standing.reasons, pathname: window.location.pathname });
                        setOpen(true);
                    },
                    // The save itself went through; the record's own banner still offers Send for approval.
                    () => {
                        setChecking(false);
                        saved.leave();
                    },
                );
            }),
        [fetchApproval],
    );

    const noun = asked ? recordNounOf(asked.module) : 'record';

    const send = () => {
        if (!asked) return;
        setError(null);
        submit.mutate(
            { module: asked.module, entityId: asked.recordId },
            {
                onSuccess: () => {
                    setOpen(false);
                    setSent(`The ${noun} was sent for approval.`);
                    asked.leave();
                },
                onError: (err) => setError(errorMessage(err, 'Could not send it for approval.')),
            },
        );
    };

    const change = () => {
        setOpen(false);
        const page = asked && recordHref(asked.module, asked.recordId);
        if (!page) return;
        const editPath = `${page}/edit`;
        // The form that saved it is still there. A new record's form would save a second one, so its edit form takes over.
        if (asked.pathname === editPath) return;
        if (asked.module === 'quotations') setSaveFlash({ listPath: editPath, message: '', formTab: 'line_items' });
        router.replace(withListOrigin(editPath));
    };

    return (
        <>
            <Modal open={checking} slotProps={{ backdrop: { invisible: true } }}>
                <Box tabIndex={-1} aria-label="Checking whether it needs approval" sx={{ outline: 'none' }} />
            </Modal>
            <SendForApprovalDialog
                open={open && asked?.pathname === pathname}
                message={`This ${noun} was saved, but it needs approval.`}
                // Only an opportunity is measured against the discount policy, and its own form asks for it.
                need={{ reasons: asked?.reasons ?? [], discounts: [] }}
                sending={submit.isPending}
                error={error}
                onSend={send}
                onChange={change}
            />
            <AppToast open={Boolean(sent)} message={sent ?? ''} onClose={() => setSent(null)} />
        </>
    );
}
