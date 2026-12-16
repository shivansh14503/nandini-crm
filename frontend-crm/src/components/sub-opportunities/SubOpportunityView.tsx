'use client';

import React, { useState } from 'react';
import { Alert, Box } from '@mui/material';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';

import { CommonRecordDetailView } from '@/components/common/CommonRecordDetailView';
import { AppToast } from '@/components/common/AppToast';
import { AuditTrailTimeline } from '@/components/common/Drawer';
import { FormGrid, ReadOnlyField, SectionCard } from '@/components/forms';
import { CrmLineItemsReadOnly } from '@/components/forms/rhf/CrmLineItemsReadOnly';
import { PdfActionsButton } from '@/components/pdf/PdfActionsButton';
import { ViewOpportunityButton } from '@/components/opportunities/ViewOpportunityButton';
import { ROUTES } from '@/config/constants';
import { useSubOpportunity } from '@/hooks/queries/useSubOpportunities';
import { usePermissions } from '@/hooks/usePermissions';
import { fmtDayOrRaw, fmtInstant } from '@/utils/formats';
import { useSaveFlash } from '@/utils/saveFlash';
import { SUB_OPPORTUNITY_TABS } from './SubOpportunityEditor';
import { SubOpportunityActions } from './SubOpportunityActions';
import { SubOpportunityParentDetails } from './SubOpportunityParentDetails';
import { SubOpportunityStatusChip } from './subOpportunityUi';
import { RecordEditableProvider } from '@/components/common/RecordEditAccess';

const TABS = [...SUB_OPPORTUNITY_TABS, { id: 'changes', label: 'Changes', icon: <HistoryOutlinedIcon sx={{ fontSize: 18 }} /> }];

const STATUS_COLORS = { Draft: 'var(--mui-palette-warning-main)', Invoiced: 'var(--mui-palette-success-main)', Cancelled: 'var(--crm-slate-500)' } as const;

/**
 * A sub-opportunity's record page (CRM-473): the parent's details read only (BASIC), its invoice and lines (Line
 * Items), its revision trail (Changes), with View Opportunity, Edit (Draft), Mark as Invoiced, Cancel and Delete.
 */
export function SubOpportunityView({ subOpportunityId }: { subOpportunityId: string }) {
    const { data: record, isLoading } = useSubOpportunity(subOpportunityId);
    const { canRecord } = usePermissions();
    const [activeTab, setActiveTab] = useState('line_items');
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' | 'warning' }>({ open: false, message: '', severity: 'success' });
    const notify = (message: string, severity: 'success' | 'error' | 'info' | 'warning' = 'error') => setToast({ open: true, message, severity });
    useSaveFlash(ROUTES.SUB_OPPORTUNITY_DETAIL(subOpportunityId), (flash) => notify(flash.message, flash.severity));

    const editable = record?.status === 'Draft' && canRecord('opportunities', 'edit', record);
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
            statusColor={record ? STATUS_COLORS[record.status] : undefined}
            editHref={editable ? ROUTES.SUB_OPPORTUNITY_EDIT(subOpportunityId) : undefined}
            editLabel="Edit Sub-opportunity"
            backHref={ROUTES.SUB_OPPORTUNITIES}
            backAtStart
            actions={
                record ? (
                    <>
                        {/* Same order as the other record pages (CRM-555): Delete / Cancel Invoice, Mark as Invoiced,
                            Print / PDF, View Opportunity, then Edit last as the one primary button; Back to List on the left (CRM-561). */}
                        <SubOpportunityActions record={record} notify={notify} />
                        {/* Printed only by someone who may edit it (CRM-489). */}
                        <RecordEditableProvider editable={canRecord('opportunities', 'edit', record)}>
                            <PdfActionsButton module="OPPORTUNITY" recordKind="SUB_OPPORTUNITY" recordId={record.id} />
                        </RecordEditableProvider>
                        <ViewOpportunityButton opportunityId={record.opportunityId} />
                    </>
                ) : undefined
            }
            audit={record ? { createdAt: record.createdAt, createdBy: record.createdBy, updatedAt: record.updatedAt, updatedBy: record.updatedBy, assignedTo: record.assignedTo } : undefined}
            tabs={TABS}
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
                                    invoiceNo: record.invoiceNo,
                                    invoiceDate: record.invoiceDate,
                                    productCategory: record.productCategory,
                                    lineItems: record.lineItems,
                                    lumpSumDiscount: record.lumpSumDiscount,
                                    subtotal: record.subtotal,
                                    actualBeforeTax: record.actualBeforeTax,
                                    grandTotal: record.grandTotal,
                                }}
                            />
                        )}
                    </div>
                    <div hidden={activeTab !== 'line_items'}>
                        <SectionCard label="Invoice" icon={<ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} />}>
                            <FormGrid columns={3}>
                                <ReadOnlyField label="Status" value={<SubOpportunityStatusChip status={record.status} />} />
                                <ReadOnlyField label="Invoice No" value={record.invoiceNo || '—'} copyable={Boolean(record.invoiceNo)} />
                                <ReadOnlyField label="Invoice Date" value={record.invoiceDate ? fmtDayOrRaw(record.invoiceDate) : '—'} />
                                {record.invoicedAt && <ReadOnlyField label="Invoiced" value={`${fmtInstant(record.invoicedAt)} by ${record.invoicedBy}`} />}
                                {record.cancelledAt && <ReadOnlyField label="Cancelled" value={`${fmtInstant(record.cancelledAt)} by ${record.cancelledBy}`} />}
                            </FormGrid>
                            {record.cancellationReason && (
                                <Box sx={{ mt: 2 }}>
                                    <ReadOnlyField label="Cancellation Reason" value={record.cancellationReason} />
                                </Box>
                            )}
                        </SectionCard>
                        <SectionCard label="Line Items" contentSx={{ p: 0 }}>
                            <CrmLineItemsReadOnly value={record} gstType={record.gstType} />
                        </SectionCard>
                    </div>
                    <div hidden={activeTab !== 'changes'}>
                        <Box sx={{ p: { xs: 2, md: 3 } }}>{activeTab === 'changes' && <AuditTrailTimeline entityType="sub-opportunities" entityId={record.id} />}</Box>
                    </div>
                </>
            )}
        </CommonRecordDetailView>
    );
}
