'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { FormProvider, useWatch, type Path } from 'react-hook-form';
import { ApiClientError } from '@/services/apiClient';

// Icons
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import ContactPhoneOutlinedIcon from '@mui/icons-material/ContactPhoneOutlined';
import BusinessOutlinedIcon from '@mui/icons-material/BusinessOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';

import { type BreadcrumbItem } from '../common/AppBreadcrumbs';
import { AppToast } from '../common/AppToast';
import { useRecordReturn } from '@/hooks/useRecordReturn';
import { type FormTabDefinition } from '../common/Drawer';
import type { RecordAuditStamp } from '../common/Drawer/RecordAuditFooter';
import { ROUTES } from '@/config/constants';
import { PdfActionsButton } from '@/components/pdf/PdfActionsButton';
import type { ContactFormData } from '@/types/contact.types';
import { contactService } from '@/services';
import { useContact } from '@/hooks/queries/useContacts';
import { KEEP_USER_EDITS, recordSaveGate, useRecordFormSync } from '@/components/forms/rhf';
import { contactFormSchema } from '../../validations';

import { CommonFormLayout } from '../common/CommonFormLayout';

// Reusable Production-grade Form Primitives
import { FormSection, useDuplicateConfirm, useDuplicateFieldCheck, useRhfForm } from '@/components/forms';

// Modular Contact Form Sections
import {
    ContactBasicInfoSection,
    ContactPhonesEmailsSection,
    ContactAssignmentSection,
    ContactPreferencesSection,
} from './sections';
import { FormConfigProvider } from '@/context/FormConfigContext';
import { DynamicModuleCustomFields } from '@/components/forms/DynamicModuleCustomFields';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { serverFieldErrorType } from '@/components/forms/FieldNotice';
import { DuplicateNoticesProvider } from '@/components/forms/DuplicateNotices';

// ─── Single Source of Truth for Contact Form Tabs ──────────────────────────────
export const CONTACT_FORM_TABS: FormTabDefinition[] = [
    {
        id: 'overview',
        label: 'Overview',
        icon: <PersonOutlinedIcon sx={{ fontSize: 18, color: 'var(--crm-text-blue-600)' }} />,
    },
];

export interface ContactFormProps {
    mode?: 'create' | 'edit' | 'view';
    initialData?: Partial<ContactFormData>;
    contactId?: string;
    breadcrumbItems?: BreadcrumbItem[];
}

/** The contact form's fields a duplicate rule can be on. */
const CONTACT_DUPLICATE_FIELDS = ['name', 'mobile', 'officePhone', 'emailAddress'] as const;

const DEFAULT_FORM: ContactFormData = {
    name: '',
    organizationName: '',
    mobile: '',
    officePhone: '',
    phone3: '',
    phone4: '',
    phone5: '',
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
    isPrimaryContact: false,
    designation: '',
    department: '',
    leftJob: 'No',
    communicationType: ['Call', 'Email'],
    doNotCall: false,
    addDescription: '',
};

export default function ContactForm({
    mode = 'create',
    initialData,
    contactId,
    breadcrumbItems,
}: ContactFormProps) {
    const router = useRouter();
    const recordReturn = useRecordReturn('contacts');

    const { methods, toast, showToast, closeToast, createSubmitHandler, stepwise } = useRhfForm<ContactFormData>({
        schema: contactFormSchema,
        module: 'contacts',
        defaultValues: { ...DEFAULT_FORM, ...initialData },
        dropdownDefaults: { enabled: mode === 'create', keep: initialData },
        assigneeField: 'assignedTo',
    });
    const { reset, control, formState } = methods;
    const { isDirty, isSubmitting } = formState;
    const contactName = useWatch({ control, name: 'name' });
    const [audit, setAudit] = useState<RecordAuditStamp>();
    const [recordCode, setRecordCode] = useState('');
    const showNumber = useShowRecordNumber();

    // Every contact field a duplicate rule can be on, checked as it is typed (Block marks the field, Warn / Allow are notes).
    const { notices: duplicateNotices, listNotices } = useDuplicateFieldCheck(methods, {
        module: 'contacts',
        fields: CONTACT_DUPLICATE_FIELDS,
        recordId: contactId,
        enabled: mode !== 'view',
    });
    const { dialog: duplicateDialog, saveWithDuplicateConfirm } = useDuplicateConfirm();

    const defaultBreadcrumbs: BreadcrumbItem[] = [
        { label: 'Sales' },
        { label: 'Contacts', href: ROUTES.CONTACTS },
        { label: mode !== 'create' ? (contactName ? `${mode === 'view' ? 'View' : 'Edit'}: ${contactName}` : `${mode === 'view' ? 'View' : 'Edit'} Contact`) : 'Create Contact' },
    ];

    // The saved contact, through the query its page and drawer share (CRM-157): from a list, its row draws the form at
    // once and the record refreshes it; a refresh keeps what the user has changed.
    const contactQuery = useContact(contactId, { placeholderFromList: true });
    const load = useRecordFormSync(contactId, contactQuery, (found, { keepEdits }) => {
        reset({ ...DEFAULT_FORM, ...found }, keepEdits ? KEEP_USER_EDITS : undefined);
        setRecordCode(found.contactCode ?? '');
        setAudit({ createdAt: found.createdAt, createdBy: found.createdBy, updatedAt: found.updatedAt, updatedBy: found.updatedBy, assignedTo: found.assignedTo });
    });

    const handleSave = createSubmitHandler(async (values) => {
        // Only the record itself is saved over, never values built from its list row.
        if (!load.complete) return;
        try {
            // With an id this is an edit: update (API mode reports a missing record as an error instead of
            // silently creating a duplicate). Only the mock store returns null for an unknown id. A save that matches a
            // duplicate rule's warning asks "Save anyway?" first (DAT-01).
            const outcome = await saveWithDuplicateConfirm(async (duplicateAck) => {
                const updated = contactId ? await contactService.update(contactId, values, { duplicateAck }) : null;
                return { updated: Boolean(updated), saved: updated ?? (await contactService.create(values, { duplicateAck })) };
            });
            // Went back from the duplicate warning: nothing saved, the form stays as it is.
            if (!outcome) return;
            const { updated, saved } = outcome;
            reset(values);
            recordReturn.afterSave({
                listPath: ROUTES.CONTACTS,
                message: `Contact "${values.name}" ${updated ? 'updated' : 'created'} successfully!`,
                severity: 'success',
                recordId: saved?.id,
            });
        } catch (err: unknown) {
            let message = err instanceof Error ? err.message : 'Failed to save contact.';
            if (err instanceof ApiClientError) {
                // 400 / 409 responses name the offending fields (e.g. an email that can't receive mail): mark them inline.
                const fieldErrors = (err.details?.errors ?? []).filter((e) => e.path?.[0]);
                fieldErrors.forEach((fieldErr) => {
                    methods.setError(fieldErr.path.join('.') as Path<ContactFormData>, { type: serverFieldErrorType(err), message: fieldErr.message });
                });
                if (fieldErrors.length > 0) message = fieldErrors[0].message || message;
            }
            showToast(message, 'error');
        }
    });

    const handleDiscard = () => recordReturn.leave(ROUTES.CONTACTS, contactId);

    return (
        <FormProvider {...methods}>
            <DuplicateNoticesProvider notices={duplicateNotices}>
                <FormConfigProvider module="contacts">
                    <CommonFormLayout
                        loading={load.loading}
                        isDirty={isDirty}
                        {...recordSaveGate(mode, load)}
                        breadcrumbItems={breadcrumbItems || defaultBreadcrumbs}
                        tabs={CONTACT_FORM_TABS}
                        activeTab="overview"
                        onCancel={handleDiscard}
                        onSave={mode === 'view' ? () => router.push(ROUTES.CONTACT_EDIT(contactId!)) : handleSave}
                        submitting={isSubmitting}
                        saveLabel={mode === 'view' ? 'Edit Contact' : mode === 'edit' ? 'Update Contact' : 'Save Contact'}
                        stepwise={stepwise}
                        cancelLabel={mode === 'view' ? 'Back' : 'Cancel'}
                        headerExtra={mode === 'view' && contactId ? <PdfActionsButton module="CONTACT" recordId={contactId} /> : undefined}
                        recordView={{
                            title: contactName || '',
                            code: showNumber('contact') ? recordCode : undefined,
                            editHref: contactId ? ROUTES.CONTACT_EDIT(contactId) : undefined,
                            editLabel: 'Edit Contact',
                            backHref: ROUTES.CONTACTS,
                            audit,
                        }}
                        mode={mode}
                        toast={<AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={closeToast} />}
                    >
                        <FormSection icon={<ContactPhoneOutlinedIcon sx={{ fontSize: 18 }} />} label="Contact Details & Association">
                            <ContactBasicInfoSection notices={duplicateNotices} />
                        </FormSection>

                        <FormSection icon={<ContactPhoneOutlinedIcon sx={{ fontSize: 18 }} />} label="Alternate Communication Channels">
                            <ContactPhonesEmailsSection emailNotices={listNotices.emailAddress} />
                        </FormSection>

                        <FormSection icon={<BusinessOutlinedIcon sx={{ fontSize: 18 }} />} label="Internal Assignment & Department Role">
                            <ContactAssignmentSection />
                        </FormSection>

                        <FormSection icon={<TuneOutlinedIcon sx={{ fontSize: 18 }} />} label="Notes">
                            <ContactPreferencesSection />
                        </FormSection>
                        <DynamicModuleCustomFields module="contacts" tabKey="overview" sx={{ px: 0, pb: 0 }} />
                    </CommonFormLayout>
                    {duplicateDialog}
                </FormConfigProvider>
            </DuplicateNoticesProvider>
        </FormProvider>
    );
}
