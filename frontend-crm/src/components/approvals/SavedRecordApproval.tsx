'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppToast } from '@/components/common/AppToast';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { recordNounOf } from '@/components/settings/workflows/workflowUi';
import { useApprovalActions, useFetchRecordApproval } from '@/hooks/queries/useApprovals';
import { onAskForApproval, type SavedForApproval } from '@/utils/approvalPrompt';
import { withListOrigin } from '@/utils/listOrigin';
import { setSaveFlash } from '@/utils/saveFlash';
import { SendForApprovalDialog } from './SendForApprovalDialog';

/** Modules whose limits are on the line items: their form opens on that tab. */
const LINE_ITEM_MODULES: ReadonlySet<string> = new Set(['opportunities', 'quotations']);

/**
 * The Send for approval dialog after a save (CRM-679), once for the whole app (root layout): record forms call
 * `askForApproval` when they saved (through `useRecordReturn().afterSave`), and a record whose new values need approval
 * and weren't sent yet asks its editor to send it or change it. The record is saved either way and stays editable.
 */
export function SavedRecordApproval() {
    const router = useRouter();
    const fetchApproval = useFetchRecordApproval();
    const { submit } = useApprovalActions();
    const [asked, setAsked] = useState<(SavedForApproval & { reasons: string[] }) | null>(null);
    const [open, setOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [sent, setSent] = useState<string | null>(null);

    useEffect(
        () =>
            onAskForApproval((saved) => {
                fetchApproval(saved.module, saved.recordId).then(
                    (standing) => {
                        if (standing?.state !== 'needed' || !standing.canSubmit) return;
                        setError(null);
                        setAsked({ ...saved, reasons: standing.reasons });
                        setOpen(true);
                    },
                    // The save itself went through; the record's own banner still offers Send for approval.
                    () => undefined,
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
        if (LINE_ITEM_MODULES.has(asked.module)) setSaveFlash({ listPath: editPath, message: '', formTab: 'line_items' });
        // Once it is changed, back to where it was saved from: the list, or a dashboard.
        router.push(withListOrigin(editPath));
    };

    return (
        <>
            <SendForApprovalDialog
                open={open}
                message={`This ${noun} was saved, but it needs approval.`}
                reasons={asked?.reasons ?? []}
                sending={submit.isPending}
                error={error}
                onSend={send}
                onChange={change}
            />
            <AppToast open={Boolean(sent)} message={sent ?? ''} onClose={() => setSent(null)} />
        </>
    );
}
