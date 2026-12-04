'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AppToast } from '@/components/common/AppToast';
import { isRecordMerged } from '@/services/recordMerge.service';
import type { MergeModule } from '@/types/recordMerge.types';

/**
 * A lead, contact or organization that was merged away (DAT-02) answers its GET /:id with 404 RECORD_MERGED naming
 * the surviving record. Old links, bookmarks and recent views then open the survivor: the record pages
 * `router.replace` to the survivor's same page, and the list drawers swap the drawer's id.
 *
 * The notice ("LD-0012 was merged into LD-0007") is the returned toast, rendered by the caller. A record page is
 * replaced by the survivor's page (a new page instance), so for those the notice is carried over in memory to the
 * instance that shows `recordId` = the survivor (pass `recordId`).
 */

interface Notice {
    module: MergeModule;
    id: string;
    message: string;
    at: number;
}

/** Kept in memory only: a client-side navigation keeps the JS runtime, and a reload must not show it again. */
let pending: Notice | null = null;
/** A notice nobody picked up within this window is dropped. */
const MAX_AGE_MS = 15_000;
/** How long the new page must stay mounted before its notice counts as shown (a throwaway first mount must not swallow it). */
const SETTLE_MS = 500;

function noticeText(fromCode: string | undefined, code: string | undefined): string {
    if (fromCode && code) return `${fromCode} was merged into ${code}.`;
    if (code) return `This record was merged into ${code}.`;
    return 'This record was merged into another one; it is open instead.';
}

export interface MergedRecordRedirectOptions {
    /** The record page's own id: picks up the notice left by the page it replaced. */
    recordId?: string;
}

/**
 * Follows a merged-away record to its survivor: on a 404 RECORD_MERGED `error` (once per error) it calls
 * `onRedirect(survivorId)` and shows the notice. Returns the toast to render.
 */
export function useMergedRecordRedirect(
    module: MergeModule,
    error: unknown,
    onRedirect: (survivorId: string) => void,
    options: MergedRecordRedirectOptions = {}
): React.ReactNode {
    const { recordId } = options;
    const [message, setMessage] = useState<string | null>(null);
    const handled = useRef<unknown>(null);
    const onRedirectRef = useRef(onRedirect);
    useEffect(() => {
        onRedirectRef.current = onRedirect;
    });

    useEffect(() => {
        if (!isRecordMerged(error) || handled.current === error) return;
        handled.current = error;
        const merged = error.details.merged;
        const text = noticeText(merged.fromCode, merged.code);
        // A page is replaced by the survivor's page: leave the notice for it. A drawer keeps this instance: show it here.
        if (recordId) pending = { module, id: merged.id, message: text, at: Date.now() };
        // Showing the redirect notice when the load answers "merged".
        // eslint-disable-next-line react-hooks/set-state-in-effect
        else setMessage(text);
        onRedirectRef.current(merged.id);
    }, [error, module, recordId]);

    // The survivor's page picks up the notice the replaced page left for it.
    useEffect(() => {
        if (!recordId || !pending || pending.module !== module || pending.id !== recordId) return;
        if (Date.now() - pending.at > MAX_AGE_MS) {
            pending = null;
            return;
        }
        const notice = pending;
        // Picking up the hand-off from the page this one replaced.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setMessage(notice.message);
        const timer = window.setTimeout(() => {
            if (pending === notice) pending = null;
        }, SETTLE_MS);
        return () => window.clearTimeout(timer);
    }, [module, recordId]);

    return <AppToast open={Boolean(message)} message={message ?? ''} severity="info" autoHideDuration={6000} onClose={() => setMessage(null)} />;
}
