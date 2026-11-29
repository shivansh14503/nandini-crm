'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import type { ImportEntityType } from './types';

export interface DataImportModalProps {
    open: boolean;
    entity: ImportEntityType;
    onClose: () => void;
    /**
     * Called once the import has finished while the wizard is open, with the number of created records. The app-wide
     * import snackbar (`BackgroundImports`) already announces every finished import.
     */
    onImported?: (count: number) => void;
}

// The wizard (file parsing with papaparse, column mapping, preview) is fetched the first time a list's Import button
// opens it, not with the list page.
const DataImportWizard = dynamic(() => import('./DataImportWizard').then((m) => m.DataImportWizard), { ssr: false });

/** Mounts a fresh wizard each time it opens so no state carries over between imports. */
export function DataImportModal(props: DataImportModalProps) {
    return props.open ? <DataImportWizard {...props} /> : null;
}
