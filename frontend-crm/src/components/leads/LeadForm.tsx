'use client';

import { NO_PAST_DATES } from '@/utils/pastDates';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useResetTab } from '@/hooks/useResetTab';
import { followUpEditIssues, followUpSlotIssues, type FollowUpDecision } from '../forms/FollowUpDecision';
import { useLeadRatingConfig } from '@/utils/leadRating';
import { useFollowUpActivitiesOn, withFollowUpActivityFlash } from '@/utils/followUpActivities';
import { useRouter } from 'next/navigation';
import { FormProvider, useWatch, type Path } from 'react-hook-form';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';

import { type BreadcrumbItem } from '../common/AppBreadcrumbs';
import { AppToast } from '../common/AppToast';
import { useRecordReturn } from '@/hooks/useRecordReturn';
import { CommonFormLayout } from '../common/CommonFormLayout';
import { type FormTabDefinition } from '../common/Drawer';
import { KEEP_USER_EDITS, recordSaveGate, useRecordFormSync, useRhfForm, useDuplicateFieldCheck } from '../forms/rhf';
import { useDuplicateConfirm } from '../forms/useDuplicateConfirm';
import { ROUTES } from '@/config/constants';
import { PdfActionsButton } from '@/components/pdf/PdfActionsButton';
import { leadAutoAssignFormSchema, leadFormSchema } from '../../validations';
import { useAutoAssignmentStatus } from '@/hooks/queries/useAutoAssignment';
import { useAuth } from '@/context/AuthContext';
import { personName } from '@/components/common/AssignmentExplanation';
import { LEAD_IN_PROCESS_STATUS, LEAD_NEW_STATUS, type LeadFormData } from '@/types/lead.types';
import { ApiClientError, leadService } from '@/services';
import { useLead } from '@/hooks/queries/useLeads';
import { LeadConvertButton } from './LeadConvertAction';
import type { RecordAuditStamp } from '../common/Drawer/RecordAuditFooter';
import { normalizeAddressFields } from '@/utils/addressForm';
import { activityOnlyTypeIssues } from '@/utils/followupTypes';

// Modular Lead Form Sections
import {
    LeadOverviewSection,
    LeadAddressSection,
} from './sections';
import { FormConfigProvider } from '@/context/FormConfigContext';
import { DynamicModuleCustomFields } from '@/components/forms/DynamicModuleCustomFields';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { isConfiguredFieldRequired, NOT_REQUIRED_ON_CREATE } from '@/utils/formConfig';
import { getFormConfigs } from '@/services/masterData.store';
import { serverFieldErrorType } from '@/components/forms/FieldNotice';
import { DuplicateNoticesProvider } from '@/components/forms/DuplicateNotices';

export type LeadTabKey = 'overview' | 'address';

// ─── Single Source of Truth for Lead Form Tabs ────────────────────────────────
export const LEAD_FORM_TABS: (FormTabDefinition & { id: LeadTabKey })[] = [
    {
        id: 'overview',
        label: 'Overview',
        icon: <ArticleOutlinedIcon sx={{ fontSize: 18 }} />,
    },
    {
        id: 'address',
        label: 'Address Information',
        icon: <PlaceOutlinedIcon sx={{ fontSize: 18 }} />,
    },
];

export interface LeadFormProps {
    mode?: 'create' | 'edit' | 'view';
    initialData?: Partial<LeadFormData>;
    leadId?: string;
    breadcrumbItems?: BreadcrumbItem[];
}

function omitKeys<T extends object>(values: T, keys: (keyof T)[]): Partial<T> {
    return Object.fromEntries(Object.entries(values).filter(([key]) => !keys.includes(key as keyof T))) as Partial<T>;
}

const DEFAULT_FORM: LeadFormData = {
    name: '',
    mobile: '',
    emailAddress: [
        {
            id: 'eml-1',
            email: '',
            isPrimary: true,
            isOptedOut: false,
        },
    ],
    mailingName: '',
    tradeName: '',
    designation: '',
    leadSource: 'Website Enquiry',
    productCategory: ['Biz Analyst'],
    followupType: 'Call',
    customerResponse: '',
    remarks: '',
    registrationType: '',
    gstNumber: '',
    turnover: '',
    assignedTo: '',

    otherPhone: '',
    organizationName: '',
    department: 'Executive Management',
    leadType: '',
    status: 'New',
    nextFollowupDate: '',
    nextFollowupTime: '',
    description: '',
    noOfEmployee: '',
    referredBy: '',
    referredById: '',
    partnerCompany: '',

    primaryAddress: '',
    primaryCity: '',
    primaryState: '',
    primaryPostalCode: '',
    primaryCountry: 'IN',

    otherAddress: '',
    otherCity: '',
    otherState: '',
    otherPostalCode: '',
    otherCountry: 'IN',
    copyAddressFromLeft: false,
};

/** Country/state pairs normalised to the ISO address master when a saved lead is loaded. */
/** The lead form's fields a duplicate rule can be on (Organization Name has its own check, shared with organizations). */
const LEAD_DUPLICATE_FIELDS = ['name', 'mobile', 'otherPhone', 'emailAddress', 'gstNumber'] as const;

const LEAD_ADDRESS_PAIRS = [
    ['primaryCountry', 'primaryState'],
    ['otherCountry', 'otherState'],
] as const;

export default function LeadForm({
    mode = 'create',
    initialData,
    leadId,
    breadcrumbItems,
}: LeadFormProps) {
    const router = useRouter();
    const recordReturn = useRecordReturn('leads');
    const [activeTab, setActiveTab] = useResetTab<LeadTabKey>('overview');
    const [audit, setAudit] = useState<RecordAuditStamp>();
    const [recordCode, setRecordCode] = useState('');
    const showNumber = useShowRecordNumber();

    // True while the "keep or reschedule the follow-up" popup awaits an answer (see LeadOverviewSection).
    const followUpDecisionPending = useRef(false);
    const setFollowUpPending = useCallback((pending: boolean) => {
        followUpDecisionPending.current = pending;
    }, []);
    // The keep / new answer the save sends with a recorded follow-up (the server checks it again).
    const [followUpDecision, setFollowUpDecision] = useState<FollowUpDecision | null>(null);

    // Rating rules (closing statuses) and the saved lead's status / Rating; read when the form validates.
    const ratingConfig = useLeadRatingConfig();
    const followUpActivities = useFollowUpActivitiesOn();
    const ratingConfigRef = useRef(ratingConfig);
    useEffect(() => {
        ratingConfigRef.current = ratingConfig;
    }, [ratingConfig]);
    const [saved, setSaved] = useState<{ status: string; rating: string; followupType: string }>({ status: '', rating: '', followupType: '' });
    const savedRef = useRef(saved);
    useEffect(() => {
        savedRef.current = saved;
    }, [saved]);
    /** What a lead edit does with these values (docs/lead-rating-rules.md §3). */
    const editKind = (values: LeadFormData) => {
        const closing = ratingConfigRef.current.closingStatuses;
        const isClosing = closing.has(values.status ?? '');
        const wasClosed = closing.has(savedRef.current.status);
        const response = Boolean(values.customerResponse?.trim());
        // Remarks belong to a recorded follow-up: typed, they need a Customer Response (CRM-540).
        const remarks = Boolean(values.remarks?.trim());
        return { isClosing, wasClosed, response, remarks };
    };

    // Whether Form Builder asks for Next Followup Date (read at validation time, as the configuration's own rules are).
    const followUpRequired = (values: LeadFormData) => isConfiguredFieldRequired(getFormConfigs(), 'leads', 'nextFollowupDate', values);

    // Lead auto-assignment (AUT-02): while it is on, a new lead may leave Assigned To blank and the rules pick the owner.
    const autoAssign = (useAutoAssignmentStatus(mode === 'create').data?.leads.enabled ?? false) && mode === 'create';
    const { methods, toast, showToast, closeToast, createSubmitHandler, stepwise } = useRhfForm<LeadFormData>({
        schema: autoAssign ? leadAutoAssignFormSchema : leadFormSchema,
        noPastDates: NO_PAST_DATES.followup,
        // A new lead's first follow-up and every rescheduled one must be later than now when Save is clicked. With Next
        // Followup Date made optional or hidden in Form Builder (CRM-604) it may stay empty.
        extraRules:
            mode === 'edit'
                ? (values) => {
                      const { isClosing, wasClosed, remarks } = editKind(values);
                      return [
                          ...followUpEditIssues(values, followUpDecisionPending.current, {
                              // Every edit records a follow-up (CRM-540), except a closed lead staying closed with no Remarks.
                              requireResponse: !(isClosing && wasClosed) || remarks,
                              skipFollowUp: isClosing,
                              followUpOptional: !followUpRequired(values),
                              responseMessage:
                                  isClosing && !wasClosed
                                      ? 'Pick a Customer Response to close the lead.'
                                      : wasClosed && !isClosing
                                        ? 'Pick a Customer Response to reopen the lead.'
                                        : isClosing
                                          ? 'Pick a Customer Response to record these remarks.'
                                          : 'Customer Response is required.',
                          }),
                          // Task / Note are Activities-only; a lead that already stores one keeps it.
                          ...activityOnlyTypeIssues(values.followupType, savedRef.current.followupType),
                      ];
                  }
                : mode === 'create'
                  ? (values) => [...followUpSlotIssues(values, !followUpRequired(values)), ...activityOnlyTypeIssues(values.followupType)]
                  : undefined,
        // Closing a lead schedules no follow-up; a closed lead staying closed may change its details with no response.
        relaxedFields:
            mode === 'edit'
                ? (values) => {
                      const { isClosing, wasClosed, response, remarks } = editKind(values);
                      if (!isClosing) return [];
                      return wasClosed && !response && !remarks
                          ? ['nextFollowupDate', 'nextFollowupTime', 'remarks', 'customerResponse']
                          : ['nextFollowupDate', 'nextFollowupTime'];
                  }
                : mode === 'create'
                  ? // Not on a new lead's form (no follow-up to report on yet); with auto-assignment, Assigned To may stay blank.
                    () => [...(NOT_REQUIRED_ON_CREATE.leads ?? []), ...(autoAssign ? ['assignedTo'] : [])]
                  : undefined,
        module: 'leads',
        defaultValues: { ...DEFAULT_FORM, ...initialData },
        dropdownDefaults: { enabled: mode === 'create', keep: initialData },
        // With auto-assignment on, Assigned To starts blank instead of the signed-in user.
        assigneeField: autoAssign ? undefined : 'assignedTo',
    });
    // Every lead field a duplicate rule can be on, checked as it is typed (Block marks the field, Warn / Allow are notes).
    const duplicateNotices = useDuplicateFieldCheck(methods, { module: 'leads', fields: LEAD_DUPLICATE_FIELDS, recordId: leadId, enabled: mode !== 'view' });
    // A save that matches a duplicate rule's warning asks "Save anyway?" (DAT-01).
    const { dialog: duplicateDialog, saveWithDuplicateConfirm } = useDuplicateConfirm();
    const { reset, control, formState } = methods;
    const { user } = useAuth();
    // The status can arrive after the form opened with the signed-in user filled in: take that default out once.
    const clearedAssignee = useRef(false);
    useEffect(() => {
        if (!autoAssign || clearedAssignee.current) return;
        clearedAssignee.current = true;
        if (initialData?.assignedTo || methods.getFieldState('assignedTo').isDirty) return;
        if (user?.username && methods.getValues('assignedTo') === user.username) methods.resetField('assignedTo', { defaultValue: '' });
    }, [autoAssign, initialData?.assignedTo, methods, user?.username]);
    const { isDirty, isSubmitting } = formState;
    const leadName = useWatch({ control, name: 'name' });

    const defaultBreadcrumbs: BreadcrumbItem[] = [
        { label: 'Sales' },
        { label: 'Leads', href: ROUTES.LEADS },
        { label: mode !== 'create' ? (leadName ? `${mode === 'view' ? 'View' : 'Edit'}: ${leadName}` : `${mode === 'view' ? 'View' : 'Edit'} Lead`) : 'Create Lead' },
    ];

    // The saved lead, through the query its page and drawer share (CRM-157): from a list, its row draws the form at
    // once and the record refreshes it; a refresh keeps what the user has changed.
    const leadQuery = useLead(leadId, { placeholderFromList: true });
    const load = useRecordFormSync(leadId, leadQuery, (found, { keepEdits }) => {
        const loaded = normalizeAddressFields(found, LEAD_ADDRESS_PAIRS);
        // A follow-up is recorded with a fresh response and remarks; left empty, the edit changes details only.
        // Editing a lead still in New moves it to In Process (the server does the same for edits that send no status).
        const status = mode === 'edit' && (loaded.status ?? '').trim() === LEAD_NEW_STATUS ? LEAD_IN_PROCESS_STATUS : loaded.status;
        reset(mode === 'edit' ? { ...loaded, status, customerResponse: '', remarks: '' } : loaded, keepEdits ? KEEP_USER_EDITS : undefined);
        setSaved({ status: found.status ?? '', rating: found.rating ?? '', followupType: found.followupType ?? '' });
        setRecordCode(found.leadCode ?? '');
        setAudit({ createdAt: found.createdAt, createdBy: found.createdBy, updatedAt: found.updatedAt, updatedBy: found.updatedBy, assignedTo: found.assignedTo });
    });

    const handleSave = createSubmitHandler(async (values) => {
        // Only the record itself is saved over, never values built from its list row.
        if (!load.complete) return;
        try {
            const editing = mode === 'edit' && Boolean(leadId);
            const isClosing = ratingConfig.closingStatuses.has(values.status ?? '');
            const response = Boolean(values.customerResponse?.trim());
            // No response (only a closed lead staying closed): the stored response, remarks and follow-up stay. Customer
            // Response is still sent, empty, so the server knows the edit came from the form (CRM-540).
            const payload: Partial<LeadFormData> & { followUpDecision?: FollowUpDecision } = !editing
                ? values
                : !response
                  ? omitKeys(values, ['remarks', 'nextFollowupDate', 'nextFollowupTime'])
                  : isClosing
                    ? values
                    : { ...values, followUpDecision: followUpDecision ?? undefined };
            const result = await saveWithDuplicateConfirm((duplicateAck) =>
                editing ? leadService.update(leadId!, payload, { duplicateAck }) : leadService.create(values, { duplicateAck })
            );
            // Went back from the duplicate warning: nothing saved, the form stays as it is.
            if (result === undefined) return;
            reset(values);
            const rated = result?.rating ? ` Rating: ${result.rating}.` : '';
            const autoAssigned = !editing && autoAssign && !values.assignedTo?.trim() && Boolean(result?.assignedTo);
            // The save created / moved the lead's follow-up activity (P2-4) when it set a next follow-up on an open lead.
            const nextFollowUp = !isClosing && (!editing || response) && Boolean(values.nextFollowupDate);
            recordReturn.afterSave({
                listPath: ROUTES.LEADS,
                message: withFollowUpActivityFlash(
                    editing
                        ? response
                            ? `Follow-up recorded.${rated}`
                            : 'Lead details updated successfully!'
                        : `Lead created successfully! Added to your sales pipeline.${rated}${autoAssigned ? ` Auto-assigned to ${personName(result?.assignedTo)}.` : ''}`,
                    followUpActivities,
                    nextFollowUp
                ),
                severity: 'success',
                recordId: result?.id ?? leadId,
            });
        } catch (err: unknown) {
            let message = err instanceof Error ? err.message : 'An error occurred while saving the lead.';
            if (err instanceof ApiClientError) {
                // 409 / 400 responses name the offending fields (e.g. a GST Number another lead uses): mark them inline.
                const fieldErrors = (err.details?.errors ?? []).filter((e) => e.path?.[0]);
                fieldErrors.forEach((fieldErr) => {
                    methods.setError(fieldErr.path.join('.') as Path<LeadFormData>, { type: serverFieldErrorType(err), message: fieldErr.message });
                });
                if (fieldErrors.length > 0) {
                    message = fieldErrors[0].message || message;
                    // Address fields live on their own tab; everything else is on Overview.
                    setActiveTab(/^(primary|other)/.test(String(fieldErrors[0].path[0])) ? 'address' : 'overview');
                }
            }
            showToast(message, 'error');
        }
    });

    const handleDiscard = () => recordReturn.leave(ROUTES.LEADS, leadId);

    return (
        <FormProvider {...methods}>
            <DuplicateNoticesProvider notices={duplicateNotices.notices}>
                <FormConfigProvider module="leads">
                    <CommonFormLayout
                        loading={load.loading}
                        isDirty={isDirty}
                        {...recordSaveGate(mode, load)}
                        breadcrumbItems={breadcrumbItems || defaultBreadcrumbs}
                        tabs={LEAD_FORM_TABS}
                        activeTab={activeTab}
                        onTabChange={(tabId) => setActiveTab(tabId as LeadTabKey)}
                        onCancel={handleDiscard}
                        onSave={mode === 'view' ? () => router.push(ROUTES.LEAD_EDIT(leadId!)) : handleSave}
                        submitting={isSubmitting}
                        saveLabel={mode === 'view' ? 'Edit Lead' : mode === 'edit' ? 'Update Lead' : 'Save Lead'}
                        stepwise={{ ...stepwise, fieldTab: (path) => (/^(primary|other)/.test(path) ? 'address' : undefined) }}
                        cancelLabel={mode === 'view' ? 'Back' : 'Cancel'}
                        headerExtra={mode === 'view' && leadId ? <PdfActionsButton module="LEAD" recordId={leadId} /> : undefined}
                        recordView={{
                            title: leadName || '',
                            code: showNumber('lead') ? recordCode : undefined,
                            editHref: leadId ? ROUTES.LEAD_EDIT(leadId) : undefined,
                            editLabel: 'Edit Lead',
                            backHref: ROUTES.LEADS,
                            audit,
                            // Convert Lead / Lead Converted, as on the drawer (CRM-438).
                            actions: <LeadConvertButton lead={leadQuery.data} notify={showToast} />,
                        }}
                        mode={mode}
                        disableContentPadding
                        toast={<AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={closeToast} />}
                    >
                        {/* Keep both panels mounted so validation state of hidden tab is preserved */}
                        <div hidden={activeTab !== 'overview'}>
                            <LeadOverviewSection
                                notify={showToast}
                                onDecisionPendingChange={setFollowUpPending}
                                onDecisionChange={setFollowUpDecision}
                                savedStatus={saved.status}
                                savedRating={saved.rating}
                                duplicateNotices={duplicateNotices}
                                autoAssign={autoAssign}
                            />
                            <DynamicModuleCustomFields module="leads" tabKey="overview" />
                        </div>
                        <div hidden={activeTab !== 'address'}>
                            <LeadAddressSection />
                            <DynamicModuleCustomFields module="leads" tabKey="address" />
                        </div>
                    </CommonFormLayout>
                    {duplicateDialog}
                </FormConfigProvider>
            </DuplicateNoticesProvider>
        </FormProvider>
    );
}
