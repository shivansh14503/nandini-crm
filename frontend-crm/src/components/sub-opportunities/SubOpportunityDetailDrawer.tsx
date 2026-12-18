'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';

import { ROUTES } from '@/config/constants';
import { AppToast } from '@/components/common/AppToast';
import { EntityDetailDrawer } from '@/components/common/Drawer';
import { useLayoutDrawerProps } from '@/components/common/Drawer/layout';
import { OPPORTUNITY_FORM_TABS } from '@/components/opportunities/OpportunityForm';
import { ViewOpportunityButton } from '@/components/opportunities/ViewOpportunityButton';
import { useSubOpportunity } from '@/hooks/queries/useSubOpportunities';
import { usePermissions } from '@/hooks/usePermissions';
import { IN_PROCESS, type SubOpportunity, type SubOpportunityListRow } from '@/types/subOpportunity.types';
import { withListOrigin } from '@/utils/listOrigin';
import { SubOpportunityActions } from './SubOpportunityActions';

/**
 * The record the Sub-opportunities drawer layout reads: the parent's details (live while In Process, as they were at
 * Mark as Closed Won once Closed Won) with the sub-opportunity's own number, Status, Invoice No / Date, Product
 * Category, lines and totals in their place. A list row (no details or lines yet) gives what it has; the lines show as
 * loading until the record is in.
 */
function layoutRecordOf(sub: SubOpportunity | SubOpportunityListRow): Record<string, unknown> {
    const own = {
        id: sub.id,
        subOpportunityCode: sub.subOpportunityCode,
        opportunityCode: sub.opportunityCode,
        status: sub.status,
        cancellationReason: sub.cancellationReason,
        invoiceNo: sub.invoiceNo,
        invoiceDate: sub.invoiceDate,
        productCategory: sub.productCategory,
        assignedTo: sub.assignedTo,
        lumpSumDiscount: sub.lumpSumDiscount,
        totalAmount: sub.totalAmount,
        totalDiscount: sub.totalDiscount,
        subtotal: sub.subtotal,
        actualBeforeTax: sub.actualBeforeTax,
        gstType: sub.gstType,
        totalTax: sub.totalTax,
        roundOff: sub.roundOff,
        roundOffAmount: sub.roundOffAmount,
        grandTotal: sub.grandTotal,
        createdAt: sub.createdAt,
        createdBy: sub.createdBy,
        updatedAt: sub.updatedAt,
        updatedBy: sub.updatedBy,
    };
    if ('lineItems' in sub && sub.details) return { ...sub.details, ...own, lineItems: sub.lineItems };
    const row = sub as SubOpportunityListRow;
    return { organizationName: row.organizationName, organizationId: row.organizationId, ...own };
}

export interface SubOpportunityDetailDrawerProps {
    /** The row that was clicked (list row or the parent's Billing card row); the full record loads by its id. */
    subOpportunity: SubOpportunityListRow | null;
    open: boolean;
    onClose: () => void;
}

/**
 * A sub-opportunity's drawer (CRM-478), opened from the Sub-opportunities list and the parent's Billing card. It is
 * drawn from its own **Sub-opportunities drawer layout** (Form Builder › Opportunities › Drawer Layout › Sub-opportunities,
 * CRM-622): the parent's details read only (no Commission or Documentation, CRM-617), its own number, Status, Invoice
 * No / Date, lines and totals. No Changes tab (CRM-620) and no print (CRM-618). The footer has Cancel and Mark as
 * Closed Won (as on its page) and View Opportunity.
 */
export function SubOpportunityDetailDrawer({ subOpportunity, open, onClose }: SubOpportunityDetailDrawerProps) {
    const router = useRouter();
    const { canRecord } = usePermissions();
    const { data: fresh, isError, refetch } = useSubOpportunity(open && subOpportunity?.id ? subOpportunity.id : undefined);
    const sub: SubOpportunity | SubOpportunityListRow | null = fresh ?? subOpportunity;
    const record = useMemo(() => (sub ? layoutRecordOf(sub) : null), [sub]);
    const view = useLayoutDrawerProps('sub-opportunities', record, OPPORTUNITY_FORM_TABS, { failed: fresh === null || (isError && !fresh), retry: () => void refetch() });

    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' | 'warning' }>({ open: false, message: '', severity: 'success' });
    const notify = (message: string, severity: 'success' | 'error' | 'info' | 'warning' = 'error') => setToast({ open: true, message, severity });

    if (!sub) return null;

    const editable = sub.status === IN_PROCESS && canRecord('opportunities', 'edit', { assignedTo: sub.assignedTo, createdBy: sub.createdBy });
    const edit = () => router.push(ROUTES.SUB_OPPORTUNITY_EDIT(sub.id));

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
                recordAudit={sub}
                includeChangesTab={false}
                footerActions={
                    <>
                        {fresh && <SubOpportunityActions record={fresh} notify={notify} />}
                        <ViewOpportunityButton opportunityId={sub.opportunityId} />
                    </>
                }
                primaryAction={editable ? { label: 'Edit Sub-opportunity', onClick: edit, icon: <EditOutlinedIcon sx={{ fontSize: 16 }} /> } : undefined}
            />
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </>
    );
}
