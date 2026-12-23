'use client';

import { Suspense, useEffect, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import { usePermissions } from '@/hooks/usePermissions';
import type { PermissionModule } from '@/utils/permissions';

/** `/<module>?record=<id>` opens that record's drawer on the module's list (backend notificationHref, CRM-681). */
export const RECORD_LINK_PARAM = 'record';

/**
 * How long the parameter stays in the address after it opened the drawer. Showing a list can mount it more than once and
 * only the last one stays on screen (see `useSaveFlash`), so a throwaway instance must leave it for the next one.
 */
const SETTLE_MS = 500;

interface RecordDrawerLinkProps {
    module: PermissionModule;
    /** Opens the record in the list's drawer. */
    open: (recordId: string) => void;
}

function RecordDrawerLinkReader({ module, open }: RecordDrawerLinkProps) {
    const params = useSearchParams();
    const pathname = usePathname();
    const router = useRouter();
    const { canList } = usePermissions();
    const listed = canList(module);
    const recordId = params.get(RECORD_LINK_PARAM);
    const openRef = useRef(open);
    useEffect(() => {
        openRef.current = open;
    });

    useEffect(() => {
        if (!recordId) return;
        if (!listed) {
            // The role hides this list (CRM-480): its records open on their own page.
            const page = recordHref(module, recordId);
            if (page) router.replace(page);
            return;
        }
        openRef.current(recordId);
        const timer = window.setTimeout(() => {
            const rest = new URLSearchParams(window.location.search);
            rest.delete(RECORD_LINK_PARAM);
            const query = rest.toString();
            router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
        }, SETTLE_MS);
        return () => window.clearTimeout(timer);
    }, [recordId, listed, module, pathname, router]);

    return null;
}

/** Opens a list's drawer on the record named in the address, e.g. from a notification; also while the list is on screen. */
export function RecordDrawerLink(props: RecordDrawerLinkProps) {
    return (
        <Suspense fallback={null}>
            <RecordDrawerLinkReader {...props} />
        </Suspense>
    );
}
