'use client';

import { NO_PAST_DATES } from '@/utils/pastDates';
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useResetTab } from '@/hooks/useResetTab';
import { followUpEditIssues } from '../forms/FollowUpDecision';
import { CLOSED_LOST_STAGE, CLOSED_STAGES, takesResponse, useOpportunityResponseConfig, type OpportunityResponseConfig } from '@/utils/opportunityResponseRules';
import { useRouter } from 'next/navigation';
import { FormProvider, useWatch, type Path } from 'react-hook-form';
import { ApiClientError } from '@/services/apiClient';
import { serverFieldErrorType } from '@/components/forms/FieldNotice';
import { CreateDevProjectButton } from '@/components/development-projects/CreateDevProjectButton';
import { OpportunityQuoteButton } from './OpportunityQuoteAction';
import { PARENT_LOCKED_MESSAGE, ParentLockedNotice } from './ParentLockedNotice';
import { usePermissions } from '@/hooks/usePermissions';
import { CreateSubOpportunityButton, OpportunityBillingSection } from '@/components/sub-opportunities/OpportunityBilling';

// Icons
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';

import { type BreadcrumbItem } from '../common/AppBreadcrumbs';
import { AppToast } from '../common/AppToast';
import { useSaveFlash } from '@/utils/saveFlash';
import { useRecordReturn } from '@/hooks/useRecordReturn';
import { SendForApprovalDialog } from '@/components/approvals/SendForApprovalDialog';
import { useFollowUpActivitiesOn, withFollowUpActivityFlash } from '@/utils/followUpActivities';
import { CommonFormLayout } from '../common/CommonFormLayout';
import { type FormTabDefinition } from '../common/Drawer';
import { KEEP_USER_EDITS, keepEditedLists, recordSaveGate, useRecordFormSync, useRhfForm } from '../forms/rhf';
import { LineItemsPending } from '../forms/LineItemsPending';
import { removedCategoriesMessage } from '../forms/rhf/lineItemCategories';
import { useOpportunity } from '@/hooks/queries/useOpportunities';
import { ROUTES } from '@/config/constants';
import { PdfActionsButton } from '@/components/pdf/PdfActionsButton';
import { opportunityFormSchema } from '../../validations';
import type { ApprovalNeed } from '@/types/approval.types';
import type { OpportunityFormData } from '@/types/opportunity.types';
import { opportunityService } from '../../services/opportunity.service';
import type { RecordAuditStamp } from '../common/Drawer/RecordAuditFooter';
import { activityOnlyTypeIssues } from '@/utils/followupTypes';

// Modular Opportunity Form Sections
import {
    OpportunityBasicSection,
    OpportunityLineItemsSection,
} from './sections';
import { FormConfigProvider } from '@/context/FormConfigContext';
import { DynamicModuleCustomFields } from '@/components/forms/DynamicModuleCustomFields';
import { lineItemSerials, TallySerialNosSection } from '@/components/common/TallySerialNosSection';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { NOT_REQUIRED_ON_CREATE } from '@/utils/formConfig';

export type OpportunityTabKey = 'basic' | 'line_items';

// ─── Single Source of Truth for Opportunity Form Tabs ─────────────────────────
export const OPPORTUNITY_FORM_TABS: (FormTabDefinition & { id: OpportunityTabKey })[] = [
    {
        id: 'basic',
        label: 'BASIC',
        icon: <ArticleOutlinedIcon sx={{ fontSize: 18 }} />,
    },
    {
        id: 'line_items',
        label: 'Line Items',
        icon: <ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} />,
    },
];

export interface OpportunityFormProps {
    mode?: 'create' | 'edit' | 'view';
    initialData?: Partial<OpportunityFormData>;
    opportunityId?: string;
    breadcrumbItems?: BreadcrumbItem[];
}

/**
 * A new opportunity's starting values. Text, lookups and line items start empty; dropdowns start on the admin's
 * default option (Form Builder › Dropdowns), which `useRhfForm` applies over the values coded here.
 */
const DEFAULT_OPPORTUNITY_FORM: OpportunityFormData = {
    productCategory: ['Biz Analyst'],
    contact: '',
    organizationName: '',
    contactNumber: '',
    contactEmail: '',
    referredBy: '',
    referredById: '',
    partnerCompany: '',
    type: 'New Business',
    salesStage: 'Qualification',
    advanceAmount: '',
    leadSource: 'Website Enquiry',
    // Empty until picked: nobody is credited with the lead on the user's behalf.
    leadGivenBy: '',
    nextFollowupDate: '',
    nextFollowupTime: '',
    followupType: 'Call',
    customerResponse: '',
    remarks: '',
    description: '',
    assignedTo: '',

    // Billing Details
    invoiceNo: '',
    invoiceDate: '',

    // Commission Details
    commission: 'No',
    commissionAmount: '',
    commissionType: '',
    accountName: '',
    accountNo: '',
    bankName: '',
    ifscCode: '',
    panNumber: '',

    // Documentation
    addDocument: 'No',
    documentNo: '',
    documentDate: '',
    documentFile: null,

    // Line Items: the editor always shows one empty line (saved only once something is entered on it).
    lineItems: [],
    lumpSumDiscount: 0,
    roundOff: true,
    totalAmount: 0,
    totalDiscount: 0,
    subtotal: 0,
    actualBeforeTax: 0,
    totalTax: 0,
    gstType: null,
    roundOffAmount: 0,
    grandTotal: 0,
};

const sameText = (a?: string, b?: string) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

/**
 * Drops the saved organization / contact ids once their names change on an edit, so the server links the
 * record to the newly picked (or typed) organization and contact by name instead of keeping the old ones.
 */
function withFreshLinks<T extends Partial<OpportunityFormData>>(values: T, saved: { organizationName?: string; contact?: string }): T {
    const organizationChanged = !sameText(values.organizationName, saved.organizationName);
    const contactChanged = organizationChanged || !sameText(values.contact, saved.contact);
    return {
        ...values,
        organizationId: organizationChanged ? '' : values.organizationId,
        contactId: contactChanged ? '' : values.contactId,
    };
}

function omitKeys<T extends object>(values: T, keys: (keyof T)[]): Partial<T> {
    return Object.fromEntries(Object.entries(values).filter(([key]) => !keys.includes(key as keyof T))) as Partial<T>;
}

/** What a details-only edit leaves out: the stored response, remarks and next follow-up stay (the server keeps them too). */
const FOLLOW_UP_KEYS: (keyof OpportunityFormData)[] = ['customerResponse', 'remarks', 'nextFollowupDate', 'nextFollowupTime'];

export default function OpportunityForm({
    mode = 'create',
    initialData,
    opportunityId,
    breadcrumbItems,
}: OpportunityFormProps) {
    const router = useRouter();
    const recordReturn = useRecordReturn('opportunities');
    const [activeTab, setActiveTab] = useResetTab<OpportunityTabKey>('basic');
    const [audit, setAudit] = useState<RecordAuditStamp>();
    const [recordCode, setRecordCode] = useState('');
    const showNumber = useShowRecordNumber();

    // True while the "keep or reschedule the follow-up" popup awaits an answer (see OpportunityBasicSection).
    const followUpDecisionPending = useRef(false);
    const setFollowUpPending = useCallback((pending: boolean) => {
        followUpDecisionPending.current = pending;
    }, []);
    // The saved Followup Type: a stored Task / Note (Activities-only) stays, but an edit can't change to one.
    const savedFollowupType = useRef('');
    // The saved Sales Stage: changing it on an edit needs a Customer Response (CRM-608).
    const [savedStage, setSavedStage] = useState('');
    const savedStageRef = useRef(savedStage);
    useEffect(() => {
        savedStageRef.current = savedStage;
    }, [savedStage]);
    // Sales Stage → Customer Response → follow-up (utils/opportunityResponseRules): read at validation time.
    const responseRules = useOpportunityResponseConfig();
    const followUpActivities = useFollowUpActivitiesOn();
    const responseRulesRef = useRef(responseRules);
    useEffect(() => {
        responseRulesRef.current = responseRules;
    }, [responseRules]);
    /**
     * What the save does with the follow-up (CRM-608, the lead flow): none for a closed deal, none after a "no follow-up"
     * response. An edit records one only with a Customer Response; it is needed when the Sales Stage changes (to an open
     * stage) or Remarks are typed, otherwise the edit changes details only.
     */
    const followUpKind = (values: OpportunityFormData, rules: OpportunityResponseConfig) => {
        const closed = CLOSED_STAGES.has(values.salesStage ?? '');
        const response = values.customerResponse?.trim() ?? '';
        const stageChanged = mode === 'edit' && !sameText(values.salesStage, savedStageRef.current);
        const remarks = Boolean(values.remarks?.trim());
        return { closed, response, stageChanged, remarks, noFollowUp: closed || (mode === 'edit' && rules.noFollowUp(response)) };
    };
    /** Why this edit needs a Customer Response, or '' when it may change details only. */
    const responseNeeded = ({ closed, stageChanged, remarks }: ReturnType<typeof followUpKind>) =>
        closed
            ? ''
            : stageChanged
              ? CLOSED_STAGES.has(savedStageRef.current)
                  ? 'Pick a Customer Response to reopen the deal.'
                  : 'Pick a Customer Response for the new Sales Stage.'
              : remarks
                ? 'Pick a Customer Response to record these remarks.'
                : '';
    const { methods, toast, showToast, closeToast, createSubmitHandler, stepwise } =
        useRhfForm<OpportunityFormData>({
            schema: opportunityFormSchema,
            noPastDates: NO_PAST_DATES.opportunity,
            extraRules: (values) => {
                const kind = followUpKind(values, responseRulesRef.current);
                const { response, noFollowUp } = kind;
                const needed = responseNeeded(kind);
                const stage = values.salesStage ?? '';
                const misfit =
                    mode === 'edit' && takesResponse(stage) && response && !responseRulesRef.current.allows(response, stage)
                        ? [{ path: 'customerResponse', message: `Pick a Customer Response for Sales Stage ${stage}.` }]
                        : [];
                return [
                    ...misfit,
                    ...(mode === 'edit'
                        ? followUpEditIssues(values, followUpDecisionPending.current, { requireResponse: Boolean(needed), skipFollowUp: noFollowUp, responseMessage: needed })
                        : []),
                    ...activityOnlyTypeIssues(values.followupType, mode === 'edit' ? savedFollowupType.current : undefined),
                ];
            },
            relaxedFields: (values) => {
                const { closed, response, stageChanged, remarks, noFollowUp } = followUpKind(values, responseRulesRef.current);
                // A new opportunity's form has no Customer Response (no follow-up to report on yet). Document / commission
                // details hidden by the Field Rules are never required (validateConfiguredFields).
                if (mode === 'create') return [...(NOT_REQUIRED_ON_CREATE.opportunities ?? []), ...(closed ? ['nextFollowupDate', 'nextFollowupTime'] : [])];
                // A details-only edit sends no follow-up fields, so Form Builder's Required doesn't apply to them; closing
                // the deal takes Remarks without a response.
                if (closed) return ['customerResponse', 'nextFollowupDate', 'nextFollowupTime', ...(stageChanged ? [] : ['remarks'])];
                if (!response && !remarks) return FOLLOW_UP_KEYS;
                return noFollowUp ? ['nextFollowupDate', 'nextFollowupTime'] : [];
            },
            module: 'opportunities',
            defaultValues: { ...DEFAULT_OPPORTUNITY_FORM, ...initialData },
            dropdownDefaults: { enabled: mode === 'create', keep: initialData },
            assigneeField: 'assignedTo',
        });

    const { reset, control, formState } = methods;
    const { isDirty, isSubmitting } = formState;
    const orgName = useWatch({ control, name: 'organizationName' });
    const watchedLines = useWatch({ control, name: 'lineItems' });

    const defaultBreadcrumbs: BreadcrumbItem[] = [
        { label: 'Sales' },
        { label: 'Opportunities', href: ROUTES.OPPORTUNITIES },
        {
            label:
                mode !== 'create'
                    ? orgName
                        ? `${mode === 'view' ? 'View' : 'Edit'}: ${orgName}`
                        : `${mode === 'view' ? 'View' : 'Edit'} Opportunity`
                    : 'Create Opportunity',
        },
    ];

    // The saved opportunity, through the query its page and drawer share (CRM-157): from a list, its row draws the form
    // at once and the record refreshes it; a refresh keeps what the user has changed. List rows carry no line items
    // (CRM-159): the Line items tab and Save wait for the record itself (`load.complete`).
    const opportunityQuery = useOpportunity(opportunityId, { placeholderFromList: true });
    const load = useRecordFormSync(opportunityId, opportunityQuery, (found, { keepEdits }) => {
        // A follow-up is recorded with a fresh response and remarks; left empty, the edit changes details only.
        const values: OpportunityFormData = mode === 'edit' ? { ...found, customerResponse: '', remarks: '' } : found;
        // A refresh keeps the user's line items whole (with their totals), never mixed line by line with the record's.
        if (keepEdits) reset(keepEditedLists(values, methods), KEEP_USER_EDITS);
        else reset(values);
        savedFollowupType.current = found.followupType ?? '';
        setSavedStage(found.salesStage ?? '');
        setRecordCode(found.opportunityCode ?? '');
        setAudit({
            createdAt: found.createdAt,
            createdBy: found.createdBy,
            updatedAt: found.updatedAt,
            updatedBy: found.updatedBy,
            closedWonAt: found.closedWonAt,
            assignedTo: found.assignedTo,
        });
    });
    // It has a sub-opportunity and the role may not edit it any more (CRM-694): its page has no Edit, the edit form no save.
    const locked = usePermissions().parentLocked(opportunityQuery.data);
    const opportunitySerials = useMemo(() => (load.complete ? lineItemSerials(watchedLines) : undefined), [load.complete, watchedLines]);

    // A lead conversion lands on the new opportunity's detail page with its message (see ConvertLeadForm).
    // Also a sub-opportunity deleted from its page lands here (CRM-473).
    useSaveFlash(opportunityId ? ROUTES.OPPORTUNITY_DETAIL(opportunityId) : '', (flash) => showToast(flash.message, flash.severity));

    // ── Submit Logic with Validation ──────────────────────────────────────────
    /** A deal closed as won that needs approval: why. Nothing is saved until the user sends it or changes it (CRM-682). */
    const [closingHold, setClosingHold] = useState<ApprovalNeed | null>(null);
    const sendForApproval = useRef(false);
    const handleSave = createSubmitHandler(async (values) => {
        // Once per click: a later plain save asks again.
        const approval = sendForApproval.current ? { sendForApproval: true } : {};
        sendForApproval.current = false;
        // Only the record itself is saved over, never values built from its lean list row (no line items).
        if (!load.complete) return;
        try {
            let saved: { id: string; salesStage?: string; productCategory?: string[]; removedProductCategories?: string[] } | undefined;
            let message = '';
            if (mode === 'create') {
                const { closed } = followUpKind(values, responseRules);
                saved = await opportunityService.create({ ...values, ...(closed ? { nextFollowupDate: '', nextFollowupTime: '' } : {}), ...approval });
                // The save created the opportunity's follow-up activity (P2-4) when it has a next follow-up.
                message = withFollowUpActivityFlash('Opportunity created successfully! Added to your sales pipeline.', followUpActivities, !closed && Boolean(values.nextFollowupDate));
            } else if (mode === 'edit' && opportunityId) {
                // Details only (no response; a closed deal staying closed): the stored response, remarks and follow-up
                // stay. Closing sends no follow-up, and a response only when the deal is lost (none sent: its last one
                // stays); that and remarks may be added later too. A "no follow-up" response sends no next follow-up.
                const { closed, response, stageChanged, remarks, noFollowUp } = followUpKind(values, responseRules);
                const recorded = Boolean(response) && !closed;
                const lostOn = values.salesStage === CLOSED_LOST_STAGE ? response : '';
                const payload: Partial<OpportunityFormData> =
                    closed && (stageChanged || lostOn || remarks)
                        ? { ...(stageChanged || remarks ? values : omitKeys(values, ['remarks'])), customerResponse: lostOn, nextFollowupDate: '', nextFollowupTime: '' }
                        : !recorded
                          ? omitKeys(values, FOLLOW_UP_KEYS)
                          : noFollowUp
                            ? { ...values, nextFollowupDate: '', nextFollowupTime: '' }
                            : values;
                saved = await opportunityService.update(opportunityId, { ...withFreshLinks(payload, formState.defaultValues ?? {}), ...approval });
                message = withFollowUpActivityFlash(
                    recorded ? 'Follow-up recorded.' : 'Opportunity details updated successfully!',
                    followUpActivities,
                    recorded && !noFollowUp && Boolean(values.nextFollowupDate)
                );
            }

            if (approval.sendForApproval && saved?.salesStage !== values.salesStage) message = `${message} It was sent for approval.`;

            // A selected Product Category without a line was dropped by the save (CRM-191): the form and the message follow.
            const removed = saved?.removedProductCategories ?? [];
            reset(removed.length && saved?.productCategory ? { ...values, productCategory: saved.productCategory } : values);
            recordReturn.afterSave({
                listPath: ROUTES.OPPORTUNITIES,
                message: message && removed.length ? `${message} ${removedCategoriesMessage(removed)}` : message,
                severity: removed.length ? 'warning' : 'success',
                recordId: saved?.id ?? opportunityId,
            });
        } catch (err: unknown) {
            let message = err instanceof Error ? err.message : 'An error occurred while saving the opportunity.';
            // 400 responses that name a line item's field (e.g. a Tally Serial No required at Closed Won, CRM-391): shown
            // under that field, on the Line Items tab.
            if (err instanceof ApiClientError) {
                if (err.details?.code === 'APPROVAL_REQUIRED' && err.details.approval) {
                    setClosingHold(err.details.approval);
                    return;
                }
                const lineErrors = (err.details?.errors ?? []).filter((e) => e.path?.[0] === 'lineItems' && e.path.length >= 3);
                lineErrors.forEach((fieldErr) => {
                    methods.setError(fieldErr.path.join('.') as Path<OpportunityFormData>, { type: serverFieldErrorType(err), message: fieldErr.message });
                });
                if (lineErrors.length > 0) {
                    message = lineErrors[0].message || message;
                    setActiveTab('line_items');
                }
                // A refused Invoice No (e.g. the deal is billed in parts) is marked under the field.
                const invoiceError = (err.details?.errors ?? []).find((e) => e.path?.[0] === 'invoiceNo');
                if (invoiceError && lineErrors.length === 0) {
                    methods.setError('invoiceNo' as Path<OpportunityFormData>, { type: serverFieldErrorType(err), message: invoiceError.message });
                    message = invoiceError.message || message;
                    setActiveTab('basic');
                }
            }
            showToast(message, 'error');
        }
    });

    const sendClosing = () => {
        sendForApproval.current = true;
        // Closed first: a save refused for another reason shows on the form.
        void Promise.resolve(handleSave()).finally(() => {
            sendForApproval.current = false;
            setClosingHold(null);
        });
    };

    const handleDiscard = () => recordReturn.leave(ROUTES.OPPORTUNITIES, opportunityId);

    return (
        <FormProvider {...methods}>
            <FormConfigProvider module="opportunities">
                <CommonFormLayout
                    loading={load.loading}
                    isDirty={isDirty}
                    {...(mode === 'edit' && locked ? { saveDisabled: true, saveDisabledTooltip: PARENT_LOCKED_MESSAGE } : recordSaveGate(mode, load))}
                    banner={locked ? <ParentLockedNotice /> : undefined}
                    breadcrumbItems={breadcrumbItems || defaultBreadcrumbs}
                    tabs={OPPORTUNITY_FORM_TABS}
                    activeTab={activeTab}
                    onTabChange={(tabId) => setActiveTab(tabId as OpportunityTabKey)}
                    onCancel={handleDiscard}
                    onSave={mode === 'view' ? () => router.push(ROUTES.OPPORTUNITY_EDIT(opportunityId!)) : handleSave}
                    submitting={isSubmitting}
                    saveLabel={mode === 'view' ? 'Edit Opportunity' : mode === 'edit' ? 'Update Opportunity' : 'Save Opportunity'}
                    stepwise={{ ...stepwise, fieldTab: (path) => (path.startsWith('lineItems') ? 'line_items' : undefined) }}
                    cancelLabel={mode === 'view' ? 'Back' : 'Cancel'}
                    headerExtra={mode === 'view' && opportunityId ? <PdfActionsButton module="OPPORTUNITY" recordId={opportunityId} /> : undefined}
                    recordView={{
                        title: orgName || '',
                        code: showNumber('opportunity') ? recordCode : undefined,
                        editHref: opportunityId && !locked ? ROUTES.OPPORTUNITY_EDIT(opportunityId) : undefined,
                        editLabel: 'Edit Opportunity',
                        backHref: ROUTES.OPPORTUNITIES,
                        audit,
                        actions: (
                            <>
                                {/* Create Quote / View Quote, as on the drawer (CRM-378). */}
                                <OpportunityQuoteButton
                                    opportunityId={opportunityId}
                                    salesStage={opportunityQuery.data?.salesStage}
                                    notify={(message) => showToast(message, 'error')}
                                />
                                <CreateDevProjectButton opportunityId={opportunityId} salesStage={opportunityQuery.data?.salesStage} />
                                <CreateSubOpportunityButton opportunity={opportunityQuery.data} />
                            </>
                        ),
                    }}
                    mode={mode}
                    disableContentPadding
                    toast={
                        <>
                            <AppToast
                                open={toast.open}
                                message={toast.message}
                                severity={toast.severity}
                                onClose={closeToast}
                            />
                            {closingHold && (
                                <SendForApprovalDialog
                                    open
                                    message="This opportunity needs approval before it can be Closed Won. It isn't saved yet."
                                    need={closingHold}
                                    sending={isSubmitting}
                                    error={null}
                                    onSend={sendClosing}
                                    onChange={() => {
                                        setClosingHold(null);
                                        setActiveTab('line_items');
                                    }}
                                />
                            )}
                        </>
                    }
                >
                    <div hidden={activeTab !== 'basic'}>
                        <OpportunityBasicSection notify={showToast} onDecisionPendingChange={setFollowUpPending} savedStage={savedStage} lastResponse={opportunityQuery.data?.customerResponse} />
                        <DynamicModuleCustomFields module="opportunities" tabKey="basic" />
                        {/* Every Tally serial on the deal's line items, read only (CRM-446). */}
                        {mode === 'view' && <TallySerialNosSection serials={opportunitySerials} />}
                    </div>

                    <div hidden={activeTab !== 'line_items'}>
                        {load.complete ? <OpportunityLineItemsSection /> : <LineItemsPending load={load} />}
                        {/* Billing in parts: invoiced / left, and its sub-opportunities (CRM-473). */}
                        {mode === 'view' && opportunityQuery.data && <OpportunityBillingSection opportunity={opportunityQuery.data} />}
                        <DynamicModuleCustomFields module="opportunities" tabKey="line_items" />
                    </div>
                </CommonFormLayout>
            </FormConfigProvider>
        </FormProvider>
    );
}
