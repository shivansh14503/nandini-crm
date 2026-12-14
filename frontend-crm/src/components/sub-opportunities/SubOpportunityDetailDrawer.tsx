'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';

import { ROUTES } from '@/config/constants';
import { AppToast } from '@/components/common/AppToast';
import { EntityDetailDrawer } from '@/components/common/Drawer';
import { useLayoutDrawerProps } from '@/components/common/Drawer/layout';
import type { DrawerBadgeItem } from '@/components/common/Drawer/types';
import { PdfActionsButton } from '@/components/pdf/PdfActionsButton';
import { OPPORTUNITY_FORM_TABS } from '@/components/opportunities/OpportunityForm';
import { ViewOpportunityButton } from '@/components/opportunities/ViewOpportunityButton';
import { useSubOpportunity } from '@/hooks/queries/useSubOpportunities';
import { usePermissions } from '@/hooks/usePermissions';
import type { SubOpportunity, SubOpportunityListRow, SubOpportunityStatus } from '@/types/subOpportunity.types';
import { fmtDayOrRaw } from '@/utils/formats';
import { withListOrigin } from '@/utils/listOrigin';
import { SubOpportunityActions } from './SubOpportunityActions';

/** The status badge's colors (fixed statuses, not an admin dropdown). */
const STATUS_BADGE: Record<SubOpportunityStatus, string> = {
    Draft: 'var(--mui-palette-warning-main)',
    Invoiced: 'var(--mui-palette-success-main)',
    Cancelled: 'var(--crm-slate-500)',
};

const statusBadge = (status: SubOpportunityStatus): DrawerBadgeItem => {
    const color = STATUS_BADGE[status] ?? 'var(--crm-slate-500)';
    return {
        label: status,
        color,
        backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`,
        borderColor: `color-mix(in srgb, ${color} 30%, transparent)`,
    };
};

/**
 * The record the Opportunities drawer layout reads: the parent's details (live while Draft, as they were at Mark as
 * Invoiced once Invoiced) with the sub-opportunity's own Invoice No / Date, Product Category, lines and totals in
 * their place. A list row (no details or lines yet) gives what it has; the lines show as loading until the record is in.
 */
function layoutRecordOf(sub: SubOpportunity | SubOpportunityListRow): Record<string, unknown> {
    const own = {
        id: sub.id,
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
    return { opportunityCode: row.opportunityCode, opportunityName: row.opportunityName, organizationName: row.organizationName, organizationId: row.organizationId, ...own };
}

export interface SubOpportunityDetailDrawerProps {
    /** The row that was clicked (list row or the parent's Billing card row); the full record loads by its id. */
    subOpportunity: SubOpportunityListRow | null;
    open: boolean;
    onClose: () => void;
}

/**
 * A sub-opportunity's drawer (CRM-478), opened from the Sub-opportunities list and the parent's Billing card. It is
 * drawn from the **Opportunities drawer layout** (Form Builder › Opportunities › Drawer Layout), as its record page
 * shows the opportunity form and it prints with the opportunity PDF templates: the parent's details read only, its own
 * Invoice No / Date, lines and totals. The header adds its number and Status; the footer has Mark as Invoiced,
 * Cancel Invoice and Delete (as on its page) and View Opportunity.
 */
export function SubOpportunityDetailDrawer({ subOpportunity, open, onClose }: SubOpportunityDetailDrawerProps) {
    const router = useRouter();
    const { canRecord } = usePermissions();
    const { data: fresh, isError, refetch } = useSubOpportunity(open && subOpportunity?.id ? subOpportunity.id : undefined);
    const sub: SubOpportunity | SubOpportunityListRow | null = fresh ?? subOpportunity;
    const record = useMemo(() => (sub ? layoutRecordOf(sub) : null), [sub]);
    const view = useLayoutDrawerProps('opportunities', record, OPPORTUNITY_FORM_TABS, { failed: fresh === null || (isError && !fresh), retry: () => void refetch() });

    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' | 'warning' }>({ open: false, message: '', severity: 'success' });
    const notify = (message: string, severity: 'success' | 'error' | 'info' | 'warning' = 'error') => setToast({ open: true, message, severity });

    if (!sub) return null;

    const editable = sub.status === 'Draft' && canRecord('opportunities', 'edit', { assignedTo: sub.assignedTo, createdBy: sub.createdBy });
    const edit = () => router.push(ROUTES.SUB_OPPORTUNITY_EDIT(sub.id));
    const badges: DrawerBadgeItem[] = [
        { label: sub.subOpportunityCode, isMonospace: true, tooltip: `Bills part of ${sub.opportunityCode}` },
        statusBadge(sub.status),
        ...(sub.invoiceNo ? [{ label: `Invoice ${sub.invoiceNo}${sub.invoiceDate ? ` · ${fmtDayOrRaw(sub.invoiceDate)}` : ''}` }] : []),
        ...view.badges,
    ];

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
                badges={badges}
                headerActions={{
                    ...(editable ? { onEdit: edit } : {}),
                    onView: () => router.push(withListOrigin(ROUTES.SUB_OPPORTUNITY_DETAIL(sub.id))),
                    custom: <PdfActionsButton module="OPPORTUNITY" recordKind="SUB_OPPORTUNITY" recordId={sub.id} variant="icon" />,
                }}
                formTabs={view.formTabs}
                tabContents={view.tabContents}
                auditEntity={{ type: 'sub-opportunities', id: sub.id }}
                recordAudit={sub}
                includeChangesTab={true}
                footerActions={
                    <>
                        {fresh && <SubOpportunityActions record={fresh} notify={notify} onDeleted={onClose} />}
                        <ViewOpportunityButton opportunityId={sub.opportunityId} />
                    </>
                }
                primaryAction={editable ? { label: 'Edit Sub-opportunity', onClick: edit, icon: <EditOutlinedIcon sx={{ fontSize: 16 }} /> } : undefined}
            />
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </>
    );
}
