'use client';

import React, { useMemo, useState } from 'react';
import { BULK_ACTION_FORMS, isBulkActionId, orderedBulkActions, type BulkActionId } from '@/config/bulkActions.config';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import type { CrmModuleKey } from '@/types/formConfig.types';
import type { DataTableBulkActionItem } from '../DataTable/types';
import { useAuth } from '@/context/AuthContext';
import { hasAdminArea } from '@/utils/adminRoles';
import { isWorkflowModule } from '@/types/workflow.types';
import { lazyOnOpen } from '../lazyOnOpen';

// The two dialogs (every field's input for Bulk update, the workflow run and its result) are fetched when the menu
// item is first picked, not with every list: see lazyOnOpen.
const BulkUpdateDialog = lazyOnOpen(() => import('./BulkUpdateDialog').then((m) => m.BulkUpdateDialog));
const RunWorkflowDialog = lazyOnOpen(() => import('@/components/settings/workflows/RunWorkflowDialog').then((m) => m.RunWorkflowDialog));

export interface ListBulkActionsOptions {
    /** The list's form (Form Builder module); undefined: a list without a form (Documents, Sub-opportunities) keeps its own items, in its order. */
    form: CrmModuleKey | undefined;
    /** The items the list built (Delete Selected, Mark as Active…, and items of its own such as Download). */
    items: readonly DataTableBulkActionItem[];
    selectedIds: readonly string[];
    /** What the role allows on the module. */
    canEdit: boolean;
    canDelete: boolean;
    /** The role's Bulk action right on the module (Admin › Roles, CRM-490): without it the list has no Bulk action menu. */
    canBulk: boolean;
}

/**
 * The list's Bulk action menu as the admin set it (Form Builder › Bulk Actions, CRM-468): Bulk update (CRM-467) and
 * Run workflow (CRM-637, Automation admins) added where the form offers them, actions the admin switched off or the role can't use left out, the rest in the admin's
 * order; no menu at all when the role has no Bulk action right on the module (CRM-490); the list's own items outside the catalog (e.g. Download Selected Files) stay, after them. Returns the Bulk
 * update dialog to render beside the list.
 */
export function useListBulkActions({ form, items, selectedIds, canEdit, canDelete, canBulk }: ListBulkActionsOptions): { items: DataTableBulkActionItem[]; dialog: React.ReactNode } {
    const configs = useFormConfigs();
    const { user } = useAuth();
    const canRunWorkflows = hasAdminArea(user, 'automation');
    const [open, setOpen] = useState(false);
    const [running, setRunning] = useState(false);
    const [ids, setIds] = useState<string[]>([]);
    // A new dialog (blank fields, no run) each time it opens.
    const [opening, setOpening] = useState(0);

    const result = useMemo(() => {
        if (!canBulk) return [];
        if (!form || !BULK_ACTION_FORMS.includes(form)) return items.filter((item) => item.id !== 'delete' || canDelete);
        const byId = new Map<BulkActionId, DataTableBulkActionItem>();
        const others: DataTableBulkActionItem[] = [];
        for (const item of items) {
            if (isBulkActionId(item.id)) byId.set(item.id, item);
            else others.push(item);
        }
        const out: DataTableBulkActionItem[] = [];
        for (const action of orderedBulkActions(form, configs)) {
            const allowed = action.permission === 'automation' ? canRunWorkflows : action.permission === 'edit' ? canEdit : canDelete;
            if (!action.shown || !allowed) continue;
            if (action.id === 'runWorkflow') {
                out.push({
                    id: 'runWorkflow',
                    label: action.label,
                    onClick: () => {
                        setIds([...selectedIds]);
                        setOpening((n) => n + 1);
                        setRunning(true);
                    },
                });
                continue;
            }
            if (action.id === 'update') {
                out.push({
                    id: 'update',
                    label: action.label,
                    onClick: () => {
                        setIds([...selectedIds]);
                        setOpening((n) => n + 1);
                        setOpen(true);
                    },
                });
                continue;
            }
            const item = byId.get(action.id);
            if (item) out.push(item);
        }
        return [...out, ...others];
    }, [form, items, configs, canEdit, canDelete, canBulk, canRunWorkflows, selectedIds]);

    const dialog =
        form && BULK_ACTION_FORMS.includes(form) ? (
            <>
                {form !== 'development-projects' && <BulkUpdateDialog key={opening} open={open} module={form} ids={ids} onClose={() => setOpen(false)} />}
                {running && isWorkflowModule(form) && <RunWorkflowDialog key={`run${opening}`} open module={form} ids={ids} onClose={() => setRunning(false)} />}
            </>
        ) : null;
    return { items: result, dialog };
}
