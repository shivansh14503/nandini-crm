'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Box } from '@mui/material';
import { FormProvider, useForm } from 'react-hook-form';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';

import { CommonFormLayout } from '@/components/common/CommonFormLayout';
import { AppToast } from '@/components/common/AppToast';
import type { BreadcrumbItem } from '@/components/common/AppBreadcrumbs';
import { FIELD_MAX_LENGTH, FormGrid, FormSection, RhfTextField } from '@/components/forms';
import { DuplicateNoticesProvider } from '@/components/forms/DuplicateNotices';
import { serverFieldErrorType } from '@/components/forms/FieldNotice';
import { useDuplicateFieldCheck } from '@/components/forms/rhf';
import { useDuplicateConfirm } from '@/components/forms/useDuplicateConfirm';
import { ROUTES } from '@/config/constants';
import { useOpportunity } from '@/hooks/queries/useOpportunities';
import { useOpportunityBilling, useSubOpportunity, useSubOpportunityPreview } from '@/hooks/queries/useSubOpportunities';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { ApiClientError } from '@/services/apiClient';
import { subOpportunityService } from '@/services/subOpportunity.service';
import { IN_PROCESS, type BillableParentLine, type SubOpportunity, type SubOpportunityDetails, type SubOpportunityLineInput } from '@/types/subOpportunity.types';
import { setSaveFlash } from '@/utils/saveFlash';
import { joinSerials, splitSerials } from '@/utils/tallySerial';
import { SubOpportunityLinesEditor, draftOf, isMultiSerial, type SubLineDraft } from './SubOpportunityLinesEditor';
import { SubOpportunityParentDetails } from './SubOpportunityParentDetails';

type TabKey = 'basic' | 'line_items';

/** The tabs of a sub-opportunity: the parent's details (read only) and its own lines. */
export const SUB_OPPORTUNITY_TABS: { id: TabKey; label: string; icon: React.ReactNode }[] = [
    { id: 'basic', label: 'BASIC', icon: <ArticleOutlinedIcon sx={{ fontSize: 18 }} /> },
    { id: 'line_items', label: 'Line Items', icon: <ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} /> },
];

interface InvoiceValues {
    invoiceNo: string;
    invoiceDate: string;
}

/** Each parent line's starting draft: the sub-opportunity's own lines as saved, every other line with something left. */
function startingDrafts(parentLines: readonly BillableParentLine[], saved: SubOpportunity | null | undefined, create: boolean): Record<string, SubLineDraft> {
    const drafts: Record<string, SubLineDraft> = {};
    for (const line of parentLines) {
        const mine = saved?.lineItems.find((l) => l.parentLineItemId === line.id);
        if (mine) {
            drafts[line.id] = {
                included: true,
                // A line split by amount is stored as 1 × the amount billed (CRM-614).
                share: String(mine.billBy === 'amount' ? mine.grossAmount : mine.quantity),
                serials: isMultiSerial(line) ? splitSerials(mine.tallySerialNo) : [],
                description: mine.description ?? '',
                note: mine.note ?? '',
            };
        } else if (line.left > 0) {
            drafts[line.id] = draftOf(line, create);
        }
    }
    return drafts;
}

/** The lines a save sends: the ticked ones, in the parent's order. */
function requestOf(parentLines: readonly BillableParentLine[], drafts: Readonly<Record<string, SubLineDraft>>): SubOpportunityLineInput[] {
    return parentLines.flatMap((line) => {
        const draft = drafts[line.id];
        if (!draft?.included) return [];
        const typed = Number(draft.share);
        const share = Number.isFinite(typed) ? typed : 0;
        return [
            {
                parentLineItemId: line.id,
                ...(line.billBy === 'amount' ? { amount: share } : { quantity: share }),
                ...(isMultiSerial(line) ? { tallySerialNo: joinSerials(draft.serials) } : {}),
                description: draft.description,
                note: draft.note,
            },
        ];
    });
}

const NO_LINES: SubOpportunityLineInput[] = [];
/** The fields a duplicate rule can be on (CRM-477). */
const INVOICE_DUPLICATE_FIELDS = ['invoiceNo'] as const;
const NO_PARENT_LINES: BillableParentLine[] = [];

/** The parent's lines with what is left of each (this sub-opportunity's own lines not counted): a preview with no lines. */
function usePreviewParentLines(opportunityId: string | undefined, subOpportunityId: string | undefined): BillableParentLine[] {
    const body = useMemo(() => ({ lineItems: NO_LINES, ...(subOpportunityId ? { subOpportunityId } : {}) }), [subOpportunityId]);
    return useSubOpportunityPreview(opportunityId, body).data?.parentLines ?? NO_PARENT_LINES;
}

export interface SubOpportunityEditorProps {
    mode: 'create' | 'edit';
    /** Create: the opportunity it bills. */
    opportunityId?: string;
    /** Edit: the In Process sub-opportunity. */
    subOpportunityId?: string;
}

/**
 * Create / edit a sub-opportunity (CRM-473): the parent's details are shown read only (BASIC tab), with the Invoice
 * section in its Billing Details' place where the user may fill in Invoice No and Invoice Date (CRM-656); the user picks
 * the lines this invoice covers and how much of each, a quantity or for a service an amount (Line Items tab). Totals come
 * live from the server, so they are what the save stores.
 */
export function SubOpportunityEditor({ mode, opportunityId: parentIdProp, subOpportunityId }: SubOpportunityEditorProps) {
    const router = useRouter();
    const create = mode === 'create';
    const [activeTab, setActiveTab] = useState<TabKey>('line_items');
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'warning' }>({ open: false, message: '', severity: 'error' });
    const showToast = (message: string, severity: 'success' | 'error' | 'warning' = 'error') => setToast({ open: true, message, severity });

    const subQuery = useSubOpportunity(create ? undefined : subOpportunityId);
    const saved = subQuery.data;
    const opportunityId = create ? parentIdProp : saved?.opportunityId;
    const parentQuery = useOpportunity(create ? parentIdProp : undefined);
    const billingQuery = useOpportunityBilling(create ? parentIdProp : undefined);
    const details: SubOpportunityDetails | undefined = create ? (parentQuery.data ?? undefined) : saved?.details;

    // The parent's lines (with what is left of each) come with every preview, the first one asked with no lines.
    const parentLines = usePreviewParentLines(opportunityId, create ? undefined : subOpportunityId);
    // Edits per parent line over the starting drafts (which follow the server's latest "left" figures).
    const [edits, setEdits] = useState<Record<string, Partial<SubLineDraft>>>({});
    const base = useMemo(() => (parentLines.length && (create || saved) ? startingDrafts(parentLines, saved, create) : null), [parentLines, saved, create]);
    const drafts = useMemo(() => {
        if (!base) return {};
        return Object.fromEntries(Object.entries(base).map(([id, draft]) => [id, { ...draft, ...edits[id] }]));
    }, [base, edits]);

    const request = useMemo(() => requestOf(parentLines, drafts), [parentLines, drafts]);
    const debounced = useDebouncedValue(request, 300);
    const previewQuery = useSubOpportunityPreview(opportunityId, { lineItems: debounced, ...(create ? {} : { subOpportunityId }) });
    const preview = previewQuery.data;
    const offered = parentLines.filter((line) => drafts[line.id]);
    const previewIsCurrent = Boolean(preview) && JSON.stringify(preview?.requested) === JSON.stringify(request) && !previewQuery.isFetching;

    const invoiceForm = useForm<InvoiceValues>({ defaultValues: { invoiceNo: '', invoiceDate: '' } });
    const { reset: resetInvoice } = invoiceForm;
    const savedId = saved?.id;
    const savedInvoiceNo = saved?.invoiceNo ?? '';
    const savedInvoiceDate = saved?.invoiceDate ?? '';
    useEffect(() => {
        if (savedId) resetInvoice({ invoiceNo: savedInvoiceNo, invoiceDate: savedInvoiceDate });
    }, [savedId, savedInvoiceNo, savedInvoiceDate, resetInvoice]);
    // An Invoice No is used once across opportunities and sub-opportunities (CRM-477): checked as it is typed, and a
    // save refused for it lists the bill that has it, with a View link.
    const { dialog: duplicateDialog, saveWithDuplicateConfirm } = useDuplicateConfirm();
    const { notices: duplicateNotices } = useDuplicateFieldCheck(invoiceForm, { module: 'sub-opportunities', fields: INVOICE_DUPLICATE_FIELDS, recordId: subOpportunityId });
    const own = useMemo(
        () => ({
            lineItems: preview?.lineItems,
            ...(preview
                ? {
                      lumpSumDiscount: preview.lumpSumDiscount,
                      subtotal: preview.subtotal,
                      actualBeforeTax: preview.actualBeforeTax,
                      grandTotal: preview.grandTotal,
                  }
                : {}),
        }),
        [preview],
    );

    const blocked = create
        ? billingQuery.data && !billingQuery.data.canCreate
            ? billingQuery.data.reason
            : ''
        : saved && saved.status !== IN_PROCESS
          ? `This sub-opportunity is ${saved.status}, so it can't be changed.`
          : '';
    const notFound = create ? parentQuery.data === null : saved === null;
    const loading = !notFound && (!details || (create && !billingQuery.data));
    const [submitting, setSubmitting] = useState(false);
    const isDirty = Object.keys(edits).length > 0 || invoiceForm.formState.isDirty;

    const parentHref = opportunityId ? ROUTES.OPPORTUNITY_DETAIL(opportunityId) : ROUTES.OPPORTUNITIES;
    const breadcrumbs: BreadcrumbItem[] = [
        { label: 'Sales' },
        { label: 'Opportunities', href: ROUTES.OPPORTUNITIES },
        { label: details?.opportunityCode || details?.organizationName || 'Opportunity', href: parentHref },
        { label: create ? 'Create Sub-opportunity' : `Edit ${saved?.subOpportunityCode ?? 'Sub-opportunity'}` },
    ];

    const leave = () => router.push(create ? parentHref : ROUTES.SUB_OPPORTUNITY_DETAIL(subOpportunityId!));

    const handleSave = async () => {
        if (!opportunityId || blocked) return;
        if (request.length === 0) {
            showToast('Tick at least one line for this invoice.');
            return;
        }
        if (previewIsCurrent && preview) {
            const first = Object.values(preview.lineIssues)[0] ?? preview.issueList[0];
            if (first) {
                showToast(first);
                setActiveTab('line_items');
                return;
            }
        }
        const values = invoiceForm.getValues();
        const body = { lineItems: request, invoiceNo: values.invoiceNo.trim(), invoiceDate: values.invoiceDate };
        setSubmitting(true);
        try {
            const result = await saveWithDuplicateConfirm((duplicateAck) =>
                create ? subOpportunityService.create(opportunityId, body, { duplicateAck }) : subOpportunityService.update(subOpportunityId!, body, { duplicateAck }),
            );
            // Went back from the duplicate list: nothing saved.
            if (result === undefined) return;
            setEdits({});
            invoiceForm.reset(values);
            setSaveFlash({
                listPath: ROUTES.SUB_OPPORTUNITY_DETAIL(result.id),
                message: create ? `Sub-opportunity ${result.subOpportunityCode} created as In Process.` : 'Sub-opportunity updated successfully!',
            });
            router.push(ROUTES.SUB_OPPORTUNITY_DETAIL(result.id));
        } catch (err) {
            // An Invoice No already used on another bill (CRM-477): marked under the field with the matched record.
            const invoiceError = err instanceof ApiClientError ? (err.details?.errors ?? []).find((e) => e.path?.[0] === 'invoiceNo') : undefined;
            if (invoiceError) invoiceForm.setError('invoiceNo', { type: serverFieldErrorType(err), message: invoiceError.message });
            showToast(err instanceof Error ? err.message : 'The sub-opportunity could not be saved.');
            // The Invoice No sits on the BASIC tab (CRM-656), everything else a save checks on Line Items.
            setActiveTab(invoiceError ? 'basic' : 'line_items');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <FormProvider {...invoiceForm}>
            <DuplicateNoticesProvider notices={duplicateNotices}>
                <CommonFormLayout
                    mode={mode}
                    loading={loading}
                    isDirty={isDirty}
                    onDiscard={() => setEdits({})}
                    breadcrumbItems={breadcrumbs}
                    tabs={SUB_OPPORTUNITY_TABS}
                    activeTab={activeTab}
                    onTabChange={(tab) => setActiveTab(tab as TabKey)}
                    onCancel={leave}
                    onSave={() => void handleSave()}
                    submitting={submitting}
                    saveDisabled={Boolean(blocked) || notFound}
                    saveDisabledTooltip={blocked || undefined}
                    saveLabel={create ? 'Save Sub-opportunity' : 'Update Sub-opportunity'}
                    disableContentPadding
                    banner={
                        notFound ? (
                            <Alert severity="error" sx={{ borderRadius: '10px' }}>
                                {create ? 'This opportunity no longer exists.' : 'This sub-opportunity no longer exists.'}
                            </Alert>
                        ) : blocked ? (
                            <Alert severity="warning" sx={{ borderRadius: '10px' }}>
                                {blocked}
                            </Alert>
                        ) : (
                            <Alert severity="info" sx={{ borderRadius: '10px' }}>
                                An invoice for part of {details?.opportunityCode || 'the opportunity'}: pick the lines it covers and how much of each. The
                                opportunity&apos;s details are copied as they are and can&apos;t be changed here.
                            </Alert>
                        )
                    }
                    toast={<AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />}
                >
                    <div hidden={activeTab !== 'basic'}>
                        {details && (
                            <SubOpportunityParentDetails
                                details={details}
                                own={own}
                                invoice={
                                    // In Billing Details' place on the BASIC tab (CRM-656).
                                    <FormSection label="Invoice Details">
                                        <Box>
                                            <FormGrid columns={3}>
                                                <RhfTextField<InvoiceValues>
                                                    name="invoiceNo"
                                                    label="Invoice No"
                                                    hint="Needed to mark it as Closed Won"
                                                    placeholder="e.g. INV-2026-0982"
                                                    fieldSize="sm"
                                                    maxLength={FIELD_MAX_LENGTH.shortCode}
                                                />
                                                <RhfTextField<InvoiceValues> name="invoiceDate" label="Invoice Date" hint="Billing issue date" type="date" fieldSize="sm" allowPastDates />
                                            </FormGrid>
                                        </Box>
                                    </FormSection>
                                }
                            />
                        )}
                    </div>
                    <div hidden={activeTab !== 'line_items'}>
                        <FormSection label="Line Items" icon={<ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} />}>
                            <SubOpportunityLinesEditor
                                lines={offered}
                                drafts={drafts}
                                onChange={(lineId, patch) => setEdits((prev) => ({ ...prev, [lineId]: { ...prev[lineId], ...patch } }))}
                                preview={preview}
                                lineIssues={preview?.lineIssues ?? {}}
                                issues={(preview?.issueList ?? []).filter((message) => request.length > 0 || !message.startsWith('At least one line'))}
                            />
                        </FormSection>
                    </div>
                </CommonFormLayout>
                {duplicateDialog}
            </DuplicateNoticesProvider>
        </FormProvider>
    );
}
