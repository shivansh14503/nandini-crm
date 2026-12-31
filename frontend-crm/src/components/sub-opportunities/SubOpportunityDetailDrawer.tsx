'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';

import { ROUTES } from '@/config/constants';
import { AppToast } from '@/components/common/AppToast';
import { EntityDetailDrawer } from '@/components/common/Drawer';
import { useLayoutDrawerProps } from '@/components/common/Drawer/layout';
import { OPPORTUNITY_FORM_TABS } from '@/components/opportunities/opportunityFormTabs';
import { ViewOpportunityButton } from '@/components/opportunities/ViewOpportunityButton';
import { useSubOpportunity } from '@/hooks/queries/useSubOpportunities';
import { usePermissions } from '@/hooks/usePermissions';
import { IN_PROCESS, type SubOpportunity, type SubOpportunityListRow } from '@/types/subOpportunity.types';
import { subOpportunityLayoutRecord } from './subOpportunityLayoutRecord';
import { withDashboardOrigin, withListOrigin } from '@/utils/listOrigin';
import { SubOpportunityActions } from './SubOpportunityActions';
import { subOpportunityOwner } from './subOpportunityUi';

export interface SubOpportunityDetailDrawerProps {
    /** The row that was clicked (list row or the parent's Billing card row); the full record loads by its id. */
    subOpportunity: SubOpportunityListRow | null;
    open: boolean;
    onClose: () => void;
    /** After its own Delete (it closes itself). */
    onDeleted?: (id: string) => void;
}

/**
 * A sub-opportunity's drawer (CRM-478), opened from the Sub-opportunities list and the parent's Billing card. It is
 * drawn from its own **Sub-opportunities drawer layout** (Form Builder › Opportunities › Drawer Layout › Sub-opportunities,
 * CRM-622): the parent's details read only (no Commission or Documentation, CRM-617), its own number, Status, Invoice
 * No / Date, lines and totals. No Changes tab (CRM-620), no print (CRM-618), no Cancel (CRM-624). The footer has Delete
 * and Mark as Closed Won (as on its page) and View Opportunity.
 */
export function SubOpportunityDetailDrawer({ subOpportunity, open, onClose, onDeleted }: SubOpportunityDetailDrawerProps) {
    const router = useRouter();
    const { can, canRecord } = usePermissions();
    const { data: fresh, isError, refetch } = useSubOpportunity(open && subOpportunity?.id ? subOpportunity.id : undefined);
    const sub: SubOpportunity | SubOpportunityListRow | null = fresh ?? subOpportunity;
    const record = useMemo(() => (sub ? subOpportunityLayoutRecord(sub) : null), [sub]);
    const view = useLayoutDrawerProps('sub-opportunities', record, OPPORTUNITY_FORM_TABS, { failed: fresh === null || (isError && !fresh), retry: () => void refetch() });

    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' | 'warning' }>({ open: false, message: '', severity: 'success' });
    const notify = (message: string, severity: 'success' | 'error' | 'info' | 'warning' = 'error') => setToast({ open: true, message, severity });

    const toastBar = <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />;
    // Closed by its own Delete: the message still shows.
    if (!sub) return toastBar;

    const roleEdits = canRecord('sub-opportunities', 'edit', subOpportunityOwner(sub));
    const editable = sub.status === IN_PROCESS && roleEdits;
    const leaveDeleted = () => {
        onClose();
        onDeleted?.(sub.id);
    };
    const edit = () => router.push(withDashboardOrigin(ROUTES.SUB_OPPORTUNITY_EDIT(sub.id)));

    return (
        <>
            <EntityDetailDrawer
                open={open}
                module="opportunities"
                onClose={onClose}
                title={view.title || sub.subOpportunityCode}
                subtitle={view.subtitle}
                avatarIcon={view.avatarIcon}
                avatarBg={view.avatarBg}
                badges={view.badges}
                headerActions={{
                    ...(editable ? { onEdit: edit } : {}),
                    onView: () => router.push(withListOrigin(ROUTES.SUB_OPPORTUNITY_DETAIL(sub.id))),
                }}
                formTabs={view.formTabs}
                tabContents={view.tabContents}
                // Closed Won On and by whom are in its Billing Details, not repeated in the footer.
                recordAudit={{ ...sub, closedWonAt: null }}
                recordEditable={roleEdits}
                // Its own changes are on its record page; the record lets automation admins run a workflow on it (CRM-640).
                auditEntity={{ type: 'sub-opportunities', id: sub.id }}
                includeChangesTab={false}
                footerActions={
                    <>
                        {fresh && <SubOpportunityActions record={fresh} notify={notify} onDeleted={leaveDeleted} />}
                        {/* A role may hold Sub-opportunities without Opportunities (CRM-639). */}
                        <ViewOpportunityButton opportunityId={can('opportunities', 'view') ? sub.opportunityId : null} />
                    </>
                }
                primaryAction={editable ? { label: 'Edit Sub-opportunity', onClick: edit, icon: <EditOutlinedIcon sx={{ fontSize: 16 }} /> } : undefined}
            />
            {toastBar}
        </>
    );
}
