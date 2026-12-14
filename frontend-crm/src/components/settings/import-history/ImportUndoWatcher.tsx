'use client';

import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { IMPORT_HISTORY_KEY, importRunKey, useImportRun } from '@/hooks/queries/useImportHistory';
import { notifyCrmUpdate } from '@/services/crmSync';
import { isImportUndoSettled, type ImportRunDetailsDto } from '@/types/importHistory.types';
import { undoTouchedEndpoints } from './importHistoryUi';

export interface ImportUndoWatcherProps {
    importId: string;
    /** Through the importer's own route (CRM-475) instead of Admin › Data's. */
    own?: boolean;
    /** The undo ended (`undone`, `partly_undone` or `undo_failed`). Called once, after the screens were refreshed. */
    onSettled: (run: ImportRunDetailsDto) => void;
}

/**
 * Follows an "Undo this import" running in the background (DAT-04 PR D): polls GET /api/admin/imports/:id (the importer's own: /api/import/runs/:id) (every
 * 1.5 s while the undo runs, `useImportRun`) and, when it ends, refreshes the lists of every module it touched
 * (`notifyCrmUpdate`) and the import history, then tells the caller. Renders nothing; the caller keeps it mounted at
 * page level (above any dialog) while the undo runs, so closing the undo dialog doesn't lose the refresh.
 *
 * Only data read after it mounted counts: a run undone partly before (and being undone again) must not settle at once
 * on its old status.
 */
export function ImportUndoWatcher({ importId, own = false, onSettled }: ImportUndoWatcherProps) {
    const queryClient = useQueryClient();
    const run = useImportRun(importId, own);
    const mountedAt = useRef(0);
    const settled = useRef(false);
    const onSettledRef = useRef(onSettled);

    useEffect(() => {
        onSettledRef.current = onSettled;
    }, [onSettled]);

    useEffect(() => {
        mountedAt.current = Date.now();
        // Read it again now: the cached copy may predate the undo.
        void queryClient.invalidateQueries({ queryKey: importRunKey(importId, own) });
    }, [importId, own, queryClient]);

    const data = run.data;
    const updatedAt = run.dataUpdatedAt;
    useEffect(() => {
        const fresh = mountedAt.current > 0 && updatedAt > mountedAt.current;
        if (settled.current || !data || !fresh || !isImportUndoSettled(data.undoStatus)) return;
        settled.current = true;
        for (const endpoint of undoTouchedEndpoints(data.entity)) notifyCrmUpdate(endpoint);
        void queryClient.invalidateQueries({ queryKey: IMPORT_HISTORY_KEY });
        onSettledRef.current(data);
    }, [data, updatedAt, queryClient]);

    return null;
}
