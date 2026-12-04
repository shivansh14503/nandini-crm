'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { onImportFinished, useTrackedImports, type TrackedImport } from '@/services/importTracker';
import { AppToast } from '../AppToast';

// The cards and the expanded window (progress panel, stepper, error-rows download) load only while a background
// import exists; the always-mounted part below is just the tracker subscription and the snackbar.
const BackgroundImportsPanel = dynamic(() => import('./BackgroundImportsPanel').then((m) => m.BackgroundImportsPanel), {
    ssr: false,
});

type ImportToast = { key: string; message: string; severity: 'success' | 'warning' | 'error' | 'info' };

const singular = (plural: string, n: number) => (n === 1 ? plural.replace(/ies$/, 'y').replace(/s$/, '') : plural).toLowerCase();

/** The snackbar text for a finished import. */
function toastFor(item: TrackedImport): ImportToast {
    const notImported = item.failedCount + item.skipped.length;
    const duplicates = item.duplicatesSkipped;
    const created = `${item.created} ${singular(item.plural, item.created)}`;
    if (item.phase === 'completed') {
        const duplicatesNote = duplicates ? `, ${duplicates} skipped as possible duplicate${duplicates === 1 ? '' : 's'}` : '';
        if (notImported) {
            return {
                key: item.importId,
                severity: item.created ? 'warning' : 'error',
                message: `Import finished: ${created} imported, ${notImported} not imported${duplicatesNote}.`,
            };
        }
        return duplicates
            ? { key: item.importId, severity: 'warning', message: `Import finished: ${created} imported${duplicatesNote}.` }
            : { key: item.importId, severity: 'success', message: `Import complete: ${created} imported.` };
    }
    if (item.phase === 'cancelled') {
        return { key: item.importId, severity: 'info', message: item.created ? `Import cancelled: ${created} imported before it stopped.` : 'Import cancelled.' };
    }
    return { key: item.importId, severity: item.phase === 'failed' ? 'error' : 'warning', message: item.error ?? `Import of ${item.plural.toLowerCase()} stopped.` };
}

/**
 * Imports that kept running after their wizard closed ("Run in background"): a card in the bottom corner with live
 * progress, Cancel, and the final summary (with the error-rows download). Mounted once in the root layout; the cards
 * and window themselves are in `BackgroundImportsPanel`, loaded on demand.
 */
export function BackgroundImports() {
    const all = useTrackedImports().filter((item) => item.background);
    const items = all.filter((item) => !item.expanded);
    const expanded = all.find((item) => item.expanded) ?? null;
    // Every finished import (wizard open or not) is announced by a snackbar.
    const [toast, setToast] = useState<ImportToast | null>(null);
    const [toastOpen, setToastOpen] = useState(false);
    useEffect(
        () =>
            onImportFinished((item) => {
                setToast(toastFor(item));
                setToastOpen(true);
            }),
        []
    );

    return (
        <>
            {toast && (
                <AppToast
                    key={toast.key}
                    open={toastOpen}
                    message={toast.message}
                    severity={toast.severity}
                    autoHideDuration={6000}
                    onClose={() => setToastOpen(false)}
                />
            )}
            {all.length > 0 && <BackgroundImportsPanel items={items} expanded={expanded} />}
        </>
    );
}
