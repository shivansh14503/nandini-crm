'use client';

import { useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { ROUTES } from '@/config/constants';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import { usePermissions } from '@/hooks/usePermissions';
import { askForApproval } from '@/utils/approvalPrompt';
import { getDashboardOrigin } from '@/utils/listOrigin';
import { isPermissionModule, type PermissionModule } from '@/utils/permissions';
import { setSaveFlash, type SaveFlash } from '@/utils/saveFlash';

export interface RecordReturn {
    /** The user sees the module's list, so its records open in the list's drawer; otherwise always on their page. */
    listed: boolean;
    /**
     * After a save: back to the module's list, which shows the toast and opens the saved record's drawer; when the
     * user's role hides that list (View None, CRM-492), on to the saved record's own page, which shows the toast. A form
     * opened from a dashboard's row goes back to that dashboard, which shows it. An empty `message` shows no toast. A
     * saved record that now needs approval first asks, on the form, to be sent for it (CRM-679, CRM-683).
     */
    afterSave(flash: SaveFlash): void;
    /**
     * Cancel / Discard: back to `listPath`, or the dashboard the form was opened from; when the list is hidden, to the
     * record's own page (`recordId`, an edit) or the page the user came from (a new record).
     */
    leave(listPath: string, recordId?: string | null): void;
}

/** How many steps back in the tab's history `url` is, with nothing but this page itself in between (a form adds an entry of its own while it has unsaved changes); null when it isn't, or where the browser doesn't tell. */
function stepsBackTo(url: string): number | null {
    const { navigation } = window as { navigation?: { currentEntry: { index: number } | null; entries: () => { url: string | null }[] } };
    const now = navigation?.currentEntry?.index;
    if (!navigation || now === undefined) return null;
    const before = navigation.entries().slice(0, now).map((entry) => entry.url);
    const last = before.findLastIndex((entry) => entry !== window.location.href);
    return last >= 0 && before[last] === url ? now - last : null;
}

/**
 * Where a record form of `module` goes when it is done. A user without View on the module (no list, CRM-480) never
 * lands on its hidden list or in its drawer: records of a module whose list they can't see open on their own page.
 */
export function useRecordReturn(module: PermissionModule): RecordReturn {
    const router = useRouter();
    const { canList } = usePermissions();
    const listed = canList(module);
    return useMemo(() => {
        const pageOf = (recordId: string | null | undefined) => (recordId ? recordHref(module, recordId) : null);
        const goBack = () => {
            // Opened straight in a new tab: nothing to go back to.
            if (window.history.length > 1) router.back();
            else router.push(ROUTES.DASHBOARD);
        };
        /** Back in the history where the dashboard is the page before: it then stands where it was scrolled to. */
        const toDashboard = (path: string) => {
            const steps = stepsBackTo(new URL(path, window.location.href).href);
            if (steps) window.history.go(-steps);
            else router.push(path);
        };
        const leaveSaved = (flash: SaveFlash) => {
            const dashboard = getDashboardOrigin();
            if (dashboard) {
                if (flash.message) setSaveFlash({ ...flash, listPath: ROUTES.DASHBOARD });
                toDashboard(dashboard);
                return;
            }
            const page = listed ? null : pageOf(flash.recordId);
            if (!page) {
                if (!listed) {
                    // Hidden list and no saved record to show (nothing here does that today): just go back.
                    goBack();
                    return;
                }
                if (flash.message) setSaveFlash(flash);
                router.push(flash.listPath);
                return;
            }
            if (flash.message) setSaveFlash({ ...flash, listPath: page, recordPage: true });
            router.push(page);
        };
        return {
            listed,
            afterSave(flash) {
                askForApproval(module, flash.recordId, () => leaveSaved(flash));
            },
            leave(listPath, recordId) {
                const dashboard = getDashboardOrigin();
                if (dashboard) {
                    toDashboard(dashboard);
                    return;
                }
                if (listed) {
                    router.push(listPath);
                    return;
                }
                const page = pageOf(recordId);
                if (page) router.push(page);
                else goBack();
            },
        };
    }, [listed, module, router]);
}

/**
 * Whether a "back to the list" link to `path` leads somewhere the user may see: false for a module list (`/organizations`,
 * `/organizations?…`) the user's role hides (View None, CRM-480), true for every other page.
 */
export function useListPathVisible(): (path: string) => boolean {
    const { canList } = usePermissions();
    return useCallback(
        (path: string) => {
            const segments = path.split(/[?#]/)[0].split('/').filter(Boolean);
            const listModule = segments.length === 1 ? segments[0] : undefined;
            return !isPermissionModule(listModule) || canList(listModule);
        },
        [canList],
    );
}
