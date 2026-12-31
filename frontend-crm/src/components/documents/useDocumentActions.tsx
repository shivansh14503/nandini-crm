'use client';

import React, { useCallback, useState } from 'react';
import { usePermissions } from '@/hooks/usePermissions';
import { documentService } from '@/services/document.service';
import type { Document } from '@/types/document.types';
import type { OwnedRecord } from '@/utils/permissions';
import type { DocumentFormDialogProps } from './DocumentFormDialog';
import { documentTitle } from './documentDisplay';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// The New / Edit document form (lookup, file upload, duplicate check) is fetched when it is first opened, not with
// the list, the drawer and the document's page: see lazyOnOpen. It is mounted only while open, so `open` is always on.
const DocumentFormDialog = lazyOnOpen<DocumentFormDialogProps & { open: boolean }>(() => import('./DocumentFormDialog').then((m) => m.DocumentFormDialog));

/** Whose a document is for Group / Own rights: its opportunity's owner and creator, not whoever added it. */
export const documentOwner = (d: Pick<Document, 'assignedTo' | 'opportunityCreatedBy'>): OwnedRecord => ({ assignedTo: d.assignedTo, createdBy: d.opportunityCreatedBy });

export interface DocumentActions {
    canEdit: (document: Document) => boolean;
    canDelete: (document: Document) => boolean;
    openNew: () => void;
    openEdit: (document: Document) => void;
    /** Asks first; true once it is deleted. */
    remove: (document: Document) => Promise<boolean>;
    /** Render it once beside the view. */
    dialog: React.ReactNode;
}

/** New, Edit and Delete of documents (CRM-693), the same on the list, the drawer and the document's page. */
export function useDocumentActions(notify: (message: string, severity: 'success' | 'error') => void): DocumentActions {
    const { canRecord, parentLocked } = usePermissions();
    /** The document in the dialog: null adds one, undefined shows no dialog. */
    const [editing, setEditing] = useState<Document | null | undefined>(undefined);

    const remove = useCallback(
        async (d: Document) => {
            if (!window.confirm(`Delete "${documentTitle(d)}"? It is removed from ${d.opportunityCode} and Add Document turns No there.`)) return false;
            try {
                await documentService.delete(d.id);
                notify('Document deleted successfully.', 'success');
                return true;
            } catch (err) {
                notify(err instanceof Error && err.message ? err.message : 'Failed to delete the document.', 'error');
                return false;
            }
        },
        [notify],
    );

    return {
        canEdit: (d) => !parentLocked(d) && canRecord('documents', 'edit', documentOwner(d)),
        canDelete: (d) => !parentLocked(d) && canRecord('documents', 'delete', documentOwner(d)),
        openNew: useCallback(() => setEditing(null), []),
        openEdit: useCallback((d: Document) => setEditing(d), []),
        remove,
        dialog:
            editing === undefined ? null : (
                <DocumentFormDialog
                    open
                    document={editing}
                    onClose={() => setEditing(undefined)}
                    onSaved={(_saved, message) => {
                        setEditing(undefined);
                        notify(message, 'success');
                    }}
                />
            ),
    };
}
