'use client';

import { NO_PAST_DATES } from '@/utils/pastDates';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { leadDetailQuery } from '@/hooks/queries/useLeads';
import { usePermissions } from '@/hooks/usePermissions';
import { FormProvider, useWatch, type Path } from 'react-hook-form';
import { Box } from '@mui/material';

// Icons
import PersonOutlineOutlinedIcon from '@mui/icons-material/PersonOutlineOutlined';
import BusinessOutlinedIcon from '@mui/icons-material/BusinessOutlined';
import MonetizationOnOutlinedIcon from '@mui/icons-material/MonetizationOnOutlined';
import PublishedWithChangesIcon from '@mui/icons-material/PublishedWithChanges';

import { type BreadcrumbItem } from '../common/AppBreadcrumbs';
import { AppToast } from '../common/AppToast';
import { askForApproval } from '@/utils/approvalPrompt';
import { setSaveFlash } from '@/utils/saveFlash';
import { useRecordReturn } from '@/hooks/useRecordReturn';
import { CommonFormLayout } from '../common/CommonFormLayout';
import { BreadcrumbsSkeleton, FormCardSkeleton } from '../common/skeletons';
import { RhfCheckbox, FormSection, useDuplicateConfirm, useRhfForm } from '@/components/forms';
import { ROUTES } from '@/config/constants';
import type { Lead } from '@/types/lead.types';
import {
    buildConvertLeadDefaults,
    convertLead,
    leadPrefilledFields,
} from '@/services';
import {
    CONVERT_FIELD_NAMES,
    convertLeadFormSchema,
    type ConvertLeadFormValues,
} from '@/validations';
import { getFormConfigs } from '@/services/masterData.store';
import { convertRequiredIssues, type ConvertHiddenLinks } from '@/utils/convertLeadFields';
import {
    ConvertContactSection,
    ConvertOpportunitySection,
    ConvertOrganizationSection,
} from './convert';
import { LeadPrefilledProvider } from './convert/LeadLocked';
import {
    ConversionPreviewProvider,
    sameText,
    useConversionPreview,
    type ContactPicker,
    type ConversionPreviewContextValue,
} from './convert/ConversionPreviewContext';
import type { DuplicateMatch } from '@/types/duplicates.types';
import { lockedInputSx } from '@/components/forms/LockedInputs';

export interface ConvertLeadFormProps {
    leadId: string;
    breadcrumbItems?: BreadcrumbItem[];
}

const CONVERT_TABS = [
    {
        id: 'convert',
        label: 'Convert Lead',
        icon: <PublishedWithChangesIcon sx={{ fontSize: 18, color: 'var(--crm-logo-green-text)' }} />,
    },
];

/** Same company-logo green "Convert Lead" look as the action in the lead's side drawer. */
const convertButtonSx = {
    color: 'var(--crm-logo-green-text)',
    background: 'var(--crm-logo-green-soft)',
    border: '1px solid var(--crm-logo-green-border)',
    boxShadow: 'none',
    '&:hover': {
        background: 'var(--crm-logo-green-soft-hover)',
        borderColor: 'var(--crm-logo-green-border-hover)',
        boxShadow: 'none',
    },
} as const;

/**
 * Editable inputs get a darker outline and the locked ones (values from the lead, see LeadLocked) a soft fill, so the
 * two are easy to tell apart. Hover, focus and error outlines are left to the fields' own styles.
 */
const inputStatesSx = {
    '& .MuiOutlinedInput-root:not(.Mui-disabled):not(:has(input[readonly])):not(.Mui-focused):not(.Mui-error):not(:hover) .MuiOutlinedInput-notchedOutline': {
        borderColor: 'var(--crm-slate-500)',
    },
    // Locked: disabled (from the lead) or read-only (Mailing Name follows Organization Name).
    ...lockedInputSx,
} as const;

const EMPTY_DEFAULTS: ConvertLeadFormValues = {
    existingOrganizationId: '',
    organizationName: '',
    mailingName: '',
    natureOfBusiness: '',
    typeOfEntity: '',
    customerType: '',
    natureOfPartner: '',
    leadSource: '',
    memberOf: '',
    organizationDescription: '',

    existingContactId: '',
    contactName: '',
    contactMobile: '',
    contactPhone3: '',
    contactEmails: [{ id: 'eml-1', email: '', isPrimary: true, isOptedOut: false }],
    isPrimaryContact: true,
    designation: '',
    department: '',
    communicationType: ['Call', 'Email'],
    doNotCall: false,
    contactDescription: '',

    createOpportunity: true,
    productCategory: ['Biz Analyst'],
    referredBy: '',
    referredById: '',
    opportunityPartnerCompany: '',
    type: 'New Business',
    nextFollowupDate: '',
    nextFollowupTime: '',
    followupType: 'Call',
    opportunityDescription: '',
    opportunityLeadSource: 'Website Enquiry',
    extraFields: { contacts: {}, organizations: {}, opportunities: {} },
};

/** Organization fields whose errors clear once the server links an organization the user can't open (name excluded). */
const ORGANIZATION_ERROR_FIELDS = [
    ...Object.values(CONVERT_FIELD_NAMES.organizations).filter((name) => name !== 'organizationName'),
    'extraFields.organizations',
] as Path<ConvertLeadFormValues>[];

export function ConvertLeadForm({ leadId, breadcrumbItems }: ConvertLeadFormProps) {
    const router = useRouter();
    const leadReturn = useRecordReturn('leads');
    const { can } = usePermissions();
    const queryClient = useQueryClient();
    const [lead, setLead] = useState<Lead | null>(null);
    const [loading, setLoading] = useState(true);
    // Records the server will link that the user can't open (from the preview below): their required fields aren't
    // checked, as the save takes them as they are. A ref, since the resolver reads it at validation time.
    const hiddenLinksRef = useRef<ConvertHiddenLinks>({});

    const { methods, toast, showToast, closeToast, createSubmitHandler, stepwise } =
        useRhfForm<ConvertLeadFormValues>({
            schema: convertLeadFormSchema,
            noPastDates: NO_PAST_DATES.followup,
            defaultValues: EMPTY_DEFAULTS,
            // Fields an admin made required on the contact / organization / opportunity forms are required here too
            // (those shown on Convert Lead). An existing contact or organization is linked as-is, so only a new one
            // must meet its form's rules.
            extraRules: (values) => convertRequiredIssues(getFormConfigs(), values, hiddenLinksRef.current),
        });

    const { reset, formState, control, setValue, clearErrors } = methods;

    // What Convert will link (the server's preview, DAT-01), shared with the contact and organization sections.
    const organizationName = useWatch({ control, name: 'organizationName' });
    const contactMobile = useWatch({ control, name: 'contactMobile' });
    const existingContactId = useWatch({ control, name: 'existingContactId' });
    const previewState = useConversionPreview({
        leadId,
        organizationName,
        // A selected contact is linked as picked: only a typed mobile needs the preview.
        contactMobile: existingContactId ? undefined : contactMobile,
        enabled: !loading,
    });
    // A hidden organization / contact the preview says Convert links for the current name / mobile.
    const answer = previewState.answer;
    const organizationLinkedHidden = Boolean(
        answer && sameText(answer.request.organizationName, organizationName) && answer.preview.organization && !answer.preview.organization.visible
    );
    const contactLinkedHidden = Boolean(
        answer &&
            !existingContactId &&
            (answer.request.contactMobile ?? '') === (contactMobile ?? '').trim() &&
            answer.preview.contact &&
            !answer.preview.contact.visible
    );
    useEffect(() => {
        hiddenLinksRef.current = { organizationLinked: organizationLinkedHidden, contactLinked: contactLinkedHidden };
        // Errors already shown on the organization's fields no longer apply: the save links it as it is.
        if (organizationLinkedHidden) clearErrors(ORGANIZATION_ERROR_FIELDS);
    }, [organizationLinkedHidden, contactLinkedHidden, clearErrors]);

    // The contact section's picker (registered once it mounts), for the duplicate warning's "Use this one".
    const [contactPicker, setContactPicker] = useState<ContactPicker | null>(null);
    const registerContactPicker = useCallback((picker: ContactPicker | null) => setContactPicker(() => picker), []);
    const previewContext = useMemo<ConversionPreviewContextValue>(
        () => ({ ...previewState, leadId, registerContactPicker }),
        [previewState, leadId, registerContactPicker]
    );

    // The conversion may warn about the organization, then the contact: each asks "Save anyway?" or "Use this one".
    const { dialog: duplicateDialog, saveWithDuplicateConfirm } = useDuplicateConfirm();
    const pickDuplicate = useCallback(
        (match: DuplicateMatch) => {
            if (!match.id) return;
            if (match.module === 'contacts') contactPicker?.(match.id, match.name ?? '');
            // The legal name links through the preview (an exact legal name always links).
            else if (match.module === 'organizations' && match.name) setValue('organizationName', match.name, { shouldDirty: true, shouldValidate: true });
        },
        [setValue, contactPicker]
    );

    // Values the lead supplied show read-only (see LeadLocked).
    const prefilled = useMemo(() => (lead ? leadPrefilledFields(lead) : new Set<string>()), [lead]);
    const { isDirty, isSubmitting } = formState;

    useEffect(() => {
        let active = true;
        queryClient
            .fetchQuery(leadDetailQuery(leadId))
            .then((found) => {
                if (!active) return;
                if (!found) {
                    showToast('Lead record not found.', 'error');
                } else {
                    setLead(found);
                    reset(buildConvertLeadDefaults(found));
                }
            })
            .catch((err) => {
                if (active) {
                    showToast(err instanceof Error ? err.message : 'Failed to load lead details.', 'error');
                }
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => {
            active = false;
        };
    }, [leadId, reset, showToast, queryClient]);

    const defaultBreadcrumbs: BreadcrumbItem[] = [
        { label: 'Sales' },
        { label: 'Leads', href: ROUTES.LEADS },
        { label: lead?.name ? `Convert: ${lead.name}` : 'Convert Lead' },
    ];

    const handleSave = createSubmitHandler(async (values) => {
        try {
            const result = await saveWithDuplicateConfirm((duplicateAck) => convertLead(leadId, values, { duplicateAck }), {
                // No automatic resubmit: the user sees what was linked and presses Convert again.
                onPick: pickDuplicate,
                canPick: (match) => match.module === 'contacts' || match.module === 'organizations',
            });
            // Went back from (or picked a record in) the duplicate warning: nothing converted yet.
            if (!result) return;
            // A linked record the user can't open comes back with its id only: it isn't named.
            const orgNote =
                result.organization.visible === false
                    ? 'Linked an existing organization you can’t open.'
                    : result.organizationCreated
                      ? `Created organization "${result.organization.organizationName}".`
                      : `Linked existing organization "${result.organization.organizationName}".`;
            const contactNote =
                result.contact.visible === false
                    ? 'Linked an existing contact you can’t open.'
                    : result.contactCreated
                      ? `Created contact "${result.contact.name}".`
                      : `Linked existing contact "${result.contact.name}".`;
            const opportunityNote = result.opportunity ? '' : ' No opportunity was created.';

            const message = `Lead converted successfully! ${orgNote} ${contactNote}${opportunityNote}`;
            reset(values);
            // A role that may create opportunities but not open them (CRM-480) stays on the leads page.
            if (result.opportunity && can('opportunities', 'view')) {
                // Straight to the new opportunity's detail page, which shows the message.
                const detailPath = ROUTES.OPPORTUNITY_DETAIL(result.opportunity.id);
                setSaveFlash({ listPath: detailPath, message, severity: 'success' });
                askForApproval('opportunities', result.opportunity.id);
                router.push(detailPath);
            } else {
                leadReturn.afterSave({ listPath: ROUTES.LEADS, message, severity: 'success', recordId: leadId });
            }
        } catch (err: unknown) {
            showToast(err instanceof Error ? err.message : 'Failed to convert lead.', 'error');
        }
    });

    const handleDiscard = () => leadReturn.leave(ROUTES.LEADS, leadId);

    if (loading) {
        return (
            <Box role="status" aria-label="Loading lead data">
                <BreadcrumbsSkeleton />
                <FormCardSkeleton />
            </Box>
        );
    }

    return (
        <FormProvider {...methods}>
            <ConversionPreviewProvider value={previewContext}>
                <LeadPrefilledProvider fields={prefilled}>
                    <CommonFormLayout
                        isDirty={isDirty}
                        breadcrumbItems={breadcrumbItems || defaultBreadcrumbs}
                        tabs={CONVERT_TABS}
                        activeTab="convert"
                        onCancel={handleDiscard}
                        onSave={handleSave}
                        submitting={isSubmitting}
                        saveLabel="Convert Lead"
                        saveIcon={<PublishedWithChangesIcon sx={{ fontSize: 18 }} />}
                        saveSx={convertButtonSx}
                        stepwise={stepwise}
                        cancelLabel="Cancel"
                        toast={
                            <AppToast
                                open={toast.open}
                                message={toast.message}
                                severity={toast.severity}
                                onClose={closeToast}
                            />
                        }
                    >
                        <Box sx={inputStatesSx}>
                            <FormSection icon={<PersonOutlineOutlinedIcon />} label="1. Create Contact OR Select Contact">
                                <ConvertContactSection />
                            </FormSection>

                            <FormSection icon={<BusinessOutlinedIcon />} label="2. Create Organization OR Select Organization">
                                <ConvertOrganizationSection />
                            </FormSection>

                            <FormSection
                                icon={<MonetizationOnOutlinedIcon />}
                                label="3. Create Opportunity"
                                action={
                                    /* Off when the deal already has an opportunity: the lead converts without creating another. */
                                    <Box sx={{ display: 'flex', alignItems: 'center', '& .MuiFormControlLabel-root': { mb: 0 } }}>
                                        <RhfCheckbox<ConvertLeadFormValues> name="createOpportunity" label="Create a new opportunity" />
                                    </Box>
                                }
                            >
                                <ConvertOpportunitySection />
                            </FormSection>
                        </Box>
                    </CommonFormLayout>
                    {duplicateDialog}
                </LeadPrefilledProvider>
            </ConversionPreviewProvider>
        </FormProvider>
    );
}

export default ConvertLeadForm;
