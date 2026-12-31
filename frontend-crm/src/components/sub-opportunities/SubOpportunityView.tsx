'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert } from '@mui/material';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';

import { CommonRecordDetailView } from '@/components/common/CommonRecordDetailView';
import { AppToast } from '@/components/common/AppToast';
import { FormGrid } from '@/components/forms/FormGrid';
import { ReadOnlyField } from '@/components/forms/ReadOnlyField';
import { SectionCard } from '@/components/forms/SectionCard';
import { CrmLineItemsReadOnly } from '@/components/forms/rhf/CrmLineItemsReadOnly';
import { ViewOpportunityButton } from '@/components/opportunities/ViewOpportunityButton';
import { ROUTES } from '@/config/constants';
import { useSubOpportunity } from '@/hooks/queries/useSubOpportunities';
import { usePermissions } from '@/hooks/usePermissions';
import { useListPathVisible } from '@/hooks/useRecordReturn';
import { fmtDayOrRaw, fmtInstant } from '@/utils/formats';
import { setSaveFlash, useSaveFlash } from '@/utils/saveFlash';
import { SUB_OPPORTUNITY_TABS } from './SubOpportunityEditor';
import { SubOpportunityActions } from './SubOpportunityActions';
import { SubOpportunityParentDetails } from './SubOpportunityParentDetails';
import { SUB_OPPORTUNITY_STATUS_COLORS, subOpportunityOwner } from './subOpportunityUi';
import { IN_PROCESS } from '@/types/subOpportunity.types';

/**
 * A sub-opportunity's record page (CRM-473): the parent's details read only with its own Billing Details section (Invoice No /
 * Date and the Closed Won stamp) in Billing Details' place (BASIC, CRM-656, as on the create / edit form; Status in the
 * header chip) and its lines (Line Items), with Delete (CRM-693), Mark as Closed Won, View Opportunity and Edit (In
 * Process). No Changes tab (CRM-620), no print (CRM-618) and no Cancel (CRM-624).
 */
export function SubOpportunityView({ subOpportunityId }: { subOpportunityId: string }) {
    const { data: record, isLoading } = useSubOpportunity(subOpportunityId);
    const router = useRouter();
    const { can, canRecord } = usePermissions();
    const [activeTab, setActiveTab] = useState('line_items');
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' | 'warning' }>({ open: false, message: '', severity: 'success' });
    const notify = (message: string, severity: 'success' | 'error' | 'info' | 'warning' = 'error') => setToast({ open: true, message, severity });
    useSaveFlash(ROUTES.SUB_OPPORTUNITY_DETAIL(subOpportunityId), (flash) => notify(flash.message, flash.severity));

    // Deleted from here: to the list (or, for a role without it, the opportunity it billed), which shows the message.
    const listVisible = useListPathVisible();
    const leaveDeleted = () => {
        if (!record) return;
        const to = listVisible(ROUTES.SUB_OPPORTUNITIES) ? ROUTES.SUB_OPPORTUNITIES : ROUTES.OPPORTUNITY_DETAIL(record.opportunityId);
        setSaveFlash({ listPath: to, message: `${record.subOpportunityCode} deleted.` });
        router.push(to);
    };

    const editable = record?.status === IN_PROCESS && canRecord('sub-opportunities', 'edit', record && subOpportunityOwner(record));
    const breadcrumbs = [
        { label: 'Sales' },
        { label: 'Sub-opportunities', href: ROUTES.SUB_OPPORTUNITIES },
        { label: record ? `View: ${record.subOpportunityCode}` : 'View Sub-opportunity' },
    ];

    return (
        <CommonRecordDetailView
            breadcrumbItems={breadcrumbs}
            loading={isLoading}
            title={record?.details?.organizationName || record?.subOpportunityCode || 'Sub-opportunity'}
            code={record?.subOpportunityCode}
            subtitle={record ? `Bills part of ${record.opportunityCode}` : undefined}
            avatarIcon={<ReceiptLongOutlinedIcon />}
            statusLabel={record?.status}
            statusColor={record ? SUB_OPPORTUNITY_STATUS_COLORS[record.status] : undefined}
            editHref={editable ? ROUTES.SUB_OPPORTUNITY_EDIT(subOpportunityId) : undefined}
            editLabel="Edit Sub-opportunity"
            backHref={ROUTES.SUB_OPPORTUNITIES}
            actions={
                record ? (
                    <>
                        {/* Same order as the other record pages (CRM-555): Delete, Mark as Closed Won, View Opportunity,
                            then Edit last as the one primary button; Back to List on the left (CRM-561). */}
                        <SubOpportunityActions record={record} notify={notify} onDeleted={leaveDeleted} />
                        <ViewOpportunityButton opportunityId={can('opportunities', 'view') ? record.opportunityId : null} />
                    </>
                ) : undefined
            }
            audit={record ? { createdAt: record.createdAt, createdBy: record.createdBy, updatedAt: record.updatedAt, updatedBy: record.updatedBy, assignedTo: record.assignedTo } : undefined}
            tabs={SUB_OPPORTUNITY_TABS}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            banner={
                record === null ? (
                    <Alert severity="error" sx={{ borderRadius: '10px' }}>
                        This sub-opportunity no longer exists.
                    </Alert>
                ) : undefined
            }
            toast={<AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />}
            padContent={false}
        >
            {record && (
                <>
                    <div hidden={activeTab !== 'basic'}>
                        {record.details && (
                            <SubOpportunityParentDetails
                                details={record.details}
                                own={{
                                    productCategory: record.productCategory,
                                    lineItems: record.lineItems,
                                    lumpSumDiscount: record.lumpSumDiscount,
                                    subtotal: record.subtotal,
                                    actualBeforeTax: record.actualBeforeTax,
                                    grandTotal: record.grandTotal,
                                }}
                                invoice={
                                    // Labels always show, with a dash until the invoice is filled in (CRM-623).
                                    <SectionCard label="Billing Details">
                                        <FormGrid columns={3}>
                                            <ReadOnlyField label="Invoice No" value={record.invoiceNo?.trim()} copyable />
                                            <ReadOnlyField label="Invoice Date" value={record.invoiceDate ? fmtDayOrRaw(record.invoiceDate) : ''} />
                                            {record.closedWonAt && <ReadOnlyField label="Closed Won" value={`${fmtInstant(record.closedWonAt)} by ${record.closedWonBy}`} />}
                                        </FormGrid>
                                    </SectionCard>
                                }
                            />
                        )}
                    </div>
                    <div hidden={activeTab !== 'line_items'}>
                        <SectionCard label="Line Items" contentSx={{ p: 0 }}>
                            <CrmLineItemsReadOnly value={record} gstType={record.gstType} />
                        </SectionCard>
                    </div>
                </>
            )}
        </CommonRecordDetailView>
    );
}
