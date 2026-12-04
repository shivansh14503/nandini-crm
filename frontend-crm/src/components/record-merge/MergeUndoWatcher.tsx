'use client';

import { useEffect, useRef } from 'react';
import { useAfterMergeChange, useRecordMergeRun } from '@/hooks/queries/useRecordMerge';

export interface MergeUndoWatcherProps {
    mergeId: string;
    /** The background undo ended: `undone`, or `undo_failed`. Called once, after the screens were refreshed. */
    onSettled: (status: 'undone' | 'undo_failed') => void;
}

/**
 * Follows an undo running in the background (DAT-02 PR 3) after its Undo merge dialog was closed: polls
 * GET /api/record-merge/:id and, when the undo ends, refreshes the merged module, every module whose rows moved back,
 * the duplicate finder and the merge history (`useAfterMergeChange`), then tells the caller. Renders nothing; the
 * caller keeps it mounted (above any tab or module switch) while the undo runs.
 */
export function MergeUndoWatcher({ mergeId, onSettled }: MergeUndoWatcherProps) {
    const run = useRecordMergeRun(mergeId);
    const afterChange = useAfterMergeChange();
    const settled = useRef(false);
    const status = run.data?.status;

    useEffect(() => {
        if (settled.current || !run.data || (status !== 'undone' && status !== 'undo_failed')) return;
        settled.current = true;
        afterChange(run.data.module, [run.data.survivorId, run.data.loserId], run.data.counts);
        onSettled(status);
    }, [status, run.data, afterChange, onSettled]);

    return null;
}
