'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { FormProvider, useFormContext, useWatch, type Path, type UseFormReturn } from 'react-hook-form';
import ConnectWithoutContactOutlinedIcon from '@mui/icons-material/ConnectWithoutContactOutlined';
import ContactPhoneOutlinedIcon from '@mui/icons-material/ContactPhoneOutlined';

import { ApiClientError } from '@/services/apiClient';
import { type BreadcrumbItem } from '../common/AppBreadcrumbs';
import { AppToast } from '../common/AppToast';
import { useRecordReturn } from '@/hooks/useRecordReturn';
import { type FormTabDefinition } from '../common/Drawer';
import type { RecordAuditStamp } from '../common/Drawer/RecordAuditFooter';
import { CommonFormLayout } from '../common/CommonFormLayout';
import { ROUTES } from '@/config/constants';
import { referralService } from '@/services';
import { useReferral } from '@/hooks/queries/useReferrals';
import { referralFormSchema } from '@/validations';
import { FIELD_MAX_LENGTH } from '@/config/fieldLimits';
import { CONTACT_DEPARTMENTS, CONTACT_DESIGNATIONS } from '@/types/contact.types';
import { REFERRAL_STATUSES, type ReferralFormData } from '@/types/referral.types';
import {
    FormGrid,
    RhfEmailList,
    RhfLookup,
    RhfPhoneField,
    RhfSelect,
    RhfTextField,
    FormSection,
    useRhfForm,
} from '@/components/forms';
import { KEEP_USER_EDITS, recordSaveGate, useDuplicateFieldCheck, useRecordFormSync } from '@/components/forms/rhf';
import { useDuplicateConfirm } from '@/components/forms/useDuplicateConfirm';
import { FormConfigProvider } from '@/context/FormConfigContext';
import { DynamicModuleCustomFields } from '@/components/forms/DynamicModuleCustomFields';
import { serverFieldErrorType } from '@/components/forms/FieldNotice';
import { DuplicateNoticesProvider } from '@/components/forms/DuplicateNotices';

// ─── Single Source of Truth for Referral Form Tabs ─────────────────────────────
export const REFERRAL_FORM_TABS: FormTabDefinition[] = [
    {
        id: 'overview',
        label: 'Overview',
        icon: <ConnectWithoutContactOutlinedIcon sx={{ fontSize: 18, color: 'var(--crm-text-blue-600)' }} />,
    },
];

export interface ReferralFormProps {
    mode?: 'create' | 'edit' | 'view';
    initialData?: Partial<ReferralFormData>;
    referralId?: string;
    breadcrumbItems?: BreadcrumbItem[];
}

export const REFERRAL_DEFAULT_FORM: ReferralFormData = {
    name: '',
    companyName: '',
    mobile: '',
    officePhone: '',
    emailAddress: [
        {
            id: 'email-1',
            email: '',
            isPrimary: true,
            isOptedOut: false,
            isInvalidBounce: false,
        },
    ],
    assignedTo: '',
    designation: '',
    department: '',
    status: 'Active',
};

const STATUS_OPTIONS = [...REFERRAL_STATUSES];

/** The referral form's fields a duplicate rule can be on. */
const REFERRAL_DUPLICATE_FIELDS = ['name', 'mobile', 'emailAddress'] as const;

/**
 * The referral form's fields, in one section (the full form and the Referral Search popup's quick create). Both check
 * the duplicate rules as the user types (`useDuplicateFieldCheck`), like every record form.
 */
export function ReferralFormFields({ referralId, readOnly = false }: { referralId?: string; readOnly?: boolean } = {}) {
    const methods = useFormContext<ReferralFormData>();
    const { notices, listNotices } = useDuplicateFieldCheck(methods, { module: 'referrals', fields: REFERRAL_DUPLICATE_FIELDS, recordId: referralId, enabled: !readOnly });
    return (
        <DuplicateNoticesProvider notices={notices}>
            <FormSection icon={<ContactPhoneOutlinedIcon sx={{ fontSize: 18 }} />} label="Referral Details">
                <FormGrid columns={3}>
                    <RhfTextField<ReferralFormData> name="name" label="Name" required personName placeholder="e.g. Rajesh Kumar" notice={notices.name} />
                    <RhfPhoneField<ReferralFormData> name="mobile" label="Mobile" required hint="Primary mobile" placeholder="e.g. 9876543210" notice={notices.mobile} />
                    <RhfPhoneField<ReferralFormData> name="officePhone" label="Office Phone" placeholder="e.g. 0112345678" />
                    {/* Plain text, not an organization picker. */}
                    <RhfTextField<ReferralFormData>
                        name="companyName"
                        label="Company Name"
                        uppercase
                        maxLength={FIELD_MAX_LENGTH.organizationName}
                        placeholder="e.g. KHANNA & ASSOCIATES"
                    />
                    <RhfSelect<ReferralFormData>
                        name="status"
                        label="Status"
                        required
                        hint="Only Active referrals can be picked as Referred By"
                        options={STATUS_OPTIONS}
                        placeholder="Select Status"
                    />
                    {/* Required by default; the form builder can relax it. */}
                    <RhfEmailList name="emailAddress" emailNotices={listNotices.emailAddress} />
                    <RhfSelect<ReferralFormData> name="designation" label="Designation" options={CONTACT_DESIGNATIONS} placeholder="Select Designation" />
                    <RhfSelect<ReferralFormData> name="department" label="Department" options={CONTACT_DEPARTMENTS} placeholder="Select Department" />
                    <RhfLookup<ReferralFormData> name="assignedTo" label="Assigned to" lookupType="user" required placeholder="Select assigned sales rep" />
                </FormGrid>
            </FormSection>
            <DynamicModuleCustomFields module="referrals" tabKey="overview" sx={{ px: 0, pb: 0 }} />
        </DuplicateNoticesProvider>
    );
}

/** The form hook both referral forms use: same schema, defaults (dropdown defaults, the user as assignee) and rules. */
export function useReferralRhfForm(mode: 'create' | 'edit' | 'view', initialData?: Partial<ReferralFormData>) {
    return useRhfForm<ReferralFormData>({
        schema: referralFormSchema,
        module: 'referrals',
        defaultValues: { ...REFERRAL_DEFAULT_FORM, ...initialData },
        dropdownDefaults: { enabled: mode === 'create', keep: initialData },
        assigneeField: 'assignedTo',
    });
}

/** Puts a 400 / 409 response's field errors on the form; returns the message to show. */
export function applyReferralSaveError(err: unknown, methods: UseFormReturn<ReferralFormData>): string {
    let message = err instanceof Error ? err.message : 'Failed to save referral.';
    if (err instanceof ApiClientError) {
        // 400 / 409 responses name the offending fields (e.g. a mobile already used by another referral).
        const fieldErrors = (err.details?.errors ?? []).filter((e) => e.path?.[0]);
        fieldErrors.forEach((fieldErr) => {
            methods.setError(fieldErr.path.join('.') as Path<ReferralFormData>, { type: serverFieldErrorType(err), message: fieldErr.message });
        });
        if (fieldErrors.length > 0) message = fieldErrors[0].message || message;
    }
    return message;
}

export default function ReferralForm({ mode = 'create', initialData, referralId, breadcrumbItems }: ReferralFormProps) {
    const router = useRouter();
    const recordReturn = useRecordReturn('referrals');

    const { methods, toast, showToast, closeToast, createSubmitHandler, stepwise } = useReferralRhfForm(mode, initialData);
    const { reset, control, formState } = methods;
    const { isDirty, isSubmitting } = formState;
    const referralName = useWatch({ control, name: 'name' });
    // A save that matches a duplicate rule's warning asks "Save anyway?" (DAT-01).
    const { dialog: duplicateDialog, saveWithDuplicateConfirm } = useDuplicateConfirm();
    const [audit, setAudit] = useState<RecordAuditStamp>();

    const verb = mode === 'view' ? 'View' : 'Edit';
    const defaultBreadcrumbs: BreadcrumbItem[] = [
        { label: 'All' },
        { label: 'Referrals', href: ROUTES.REFERRALS },
        { label: mode !== 'create' ? (referralName ? `${verb}: ${referralName}` : `${verb} Referral`) : 'Create Referral' },
    ];

    // The saved referral, through the query its page and drawer share (CRM-157): from a list, its row draws the form
    // at once and the record refreshes it; a refresh keeps what the user has changed.
    const referralQuery = useReferral(referralId, { placeholderFromList: true });
    const load = useRecordFormSync(referralId, referralQuery, (found, { keepEdits }) => {
        reset({ ...REFERRAL_DEFAULT_FORM, ...found }, keepEdits ? KEEP_USER_EDITS : undefined);
        setAudit({ createdAt: found.createdAt, createdBy: found.createdBy, updatedAt: found.updatedAt, updatedBy: found.updatedBy, assignedTo: found.assignedTo });
    });

    const handleSave = createSubmitHandler(async (values) => {
        // Only the record itself is saved over, never values built from its list row.
        if (!load.complete) return;
        try {
            const outcome = await saveWithDuplicateConfirm(async (duplicateAck) => {
                const updated = referralId ? await referralService.update(referralId, values, { duplicateAck }) : null;
                return { updated: Boolean(updated), saved: updated ?? (await referralService.create(values, { duplicateAck })) };
            });
            // Went back from the duplicate warning: nothing saved, the form stays as it is.
            if (!outcome) return;
            const { updated, saved } = outcome;
            reset(values);
            recordReturn.afterSave({
                listPath: ROUTES.REFERRALS,
                message: `Referral "${values.name}" ${updated ? 'updated' : 'created'} successfully!`,
                severity: 'success',
                recordId: saved?.id,
            });
        } catch (err: unknown) {
            showToast(applyReferralSaveError(err, methods), 'error');
        }
    });

    return (
        <FormProvider {...methods}>
            <FormConfigProvider module="referrals">
                <CommonFormLayout
                    loading={load.loading}
                    isDirty={isDirty}
                    {...recordSaveGate(mode, load)}
                    breadcrumbItems={breadcrumbItems || defaultBreadcrumbs}
                    tabs={REFERRAL_FORM_TABS}
                    activeTab="overview"
                    onCancel={() => recordReturn.leave(ROUTES.REFERRALS, referralId)}
                    onSave={mode === 'view' ? () => router.push(ROUTES.REFERRAL_EDIT(referralId!)) : handleSave}
                    submitting={isSubmitting}
                    saveLabel={mode === 'view' ? 'Edit Referral' : mode === 'edit' ? 'Update Referral' : 'Save Referral'}
                    stepwise={stepwise}
                    cancelLabel={mode === 'view' ? 'Back' : 'Cancel'}
                    recordView={{
                        title: referralName || '',
                        editHref: referralId ? ROUTES.REFERRAL_EDIT(referralId) : undefined,
                        editLabel: 'Edit Referral',
                        backHref: ROUTES.REFERRALS,
                        audit,
                    }}
                    mode={mode}
                    toast={<AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={closeToast} />}
                >
                    <ReferralFormFields referralId={referralId} readOnly={mode === 'view'} />
                </CommonFormLayout>
                {duplicateDialog}
            </FormConfigProvider>
        </FormProvider>
    );
}
