'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import { useResetTab } from '@/hooks/useResetTab';
import { useRouter } from 'next/navigation';
import { FormProvider, useWatch, type FieldErrors, type Path } from 'react-hook-form';
import { Box } from '@mui/material';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import HandshakeOutlinedIcon from '@mui/icons-material/HandshakeOutlined';
import AccountBalanceOutlinedIcon from '@mui/icons-material/AccountBalanceOutlined';

import { type BreadcrumbItem } from '../common/AppBreadcrumbs';
import { AppToast } from '../common/AppToast';
import { setSaveFlash } from '@/utils/saveFlash';
import { CommonFormLayout } from '../common/CommonFormLayout';
import { type FormTabDefinition } from '../common/Drawer';
import {
    FIELD_MAX_LENGTH,
    FormGrid,
    RhfAddressSection,
    RhfEmailList,
    RhfLookup,
    RhfPhoneField,
    RhfSelect,
    RhfTextField,
    RhfUppercaseField,
    FormSection,
    useRhfForm,
    useTaxIdDuplicateCheck,
    useDuplicateConfirm,
} from '@/components/forms';
import { ROUTES } from '@/config/constants';
import { ApiClientError, partnerCompanyService } from '@/services';
import { usePartnerCompany } from '@/hooks/queries/usePartnerCompanies';
import { KEEP_USER_EDITS, recordSaveGate, useRecordFormSync } from '@/components/forms/rhf';
import { NATURE_OF_PARTNER_OPTIONS, type PartnerCompanyFormData } from '@/types/partner.types';
import { normalizeAddressFields } from '@/utils/address';
import { focusFormField } from '@/utils/formFocus';
import { getFirstErrorMessage, partnerCompanyFormSchema } from '@/validations';
import { FormConfigProvider } from '@/context/FormConfigContext';
import { DynamicModuleCustomFields } from '@/components/forms/DynamicModuleCustomFields';

export type PartnerCompanyTabKey = 'company_info' | 'address' | 'statutory';

// ─── Single Source of Truth for Partner Company Form Tabs ─────────────────────
export const PARTNER_COMPANY_FORM_TABS: (FormTabDefinition & { id: PartnerCompanyTabKey })[] = [
    { id: 'company_info', label: 'Company Information', icon: <ArticleOutlinedIcon sx={{ fontSize: 18 }} /> },
    { id: 'address', label: 'Address Information', icon: <PlaceOutlinedIcon sx={{ fontSize: 18 }} /> },
    { id: 'statutory', label: 'Statutory', icon: <ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} /> },
];

const STATUTORY_FIELDS = new Set(['gstNumber', 'panNumber', 'cinNo', 'msmeRegnNumber', 'tanNumber']);

/** Tab that renders a field, so validation can take the user to it. */
function tabForField(field: string): PartnerCompanyTabKey {
    if (/^(billing|shipping|copyAddress)/.test(field)) return 'address';
    if (STATUTORY_FIELDS.has(field)) return 'statutory';
    return 'company_info';
}

const DEFAULT_FORM: PartnerCompanyFormData = {
    partnerName: '',
    natureOfPartner: '',
    officePhone: '',
    website: '',
    emailAddress: [{ id: 'eml-1', email: '', isPrimary: true, isOptedOut: false, isInvalidBounce: false }],
    addDescription: '',
    description: '',
    assignedTo: '',
    principalCompany: '',

    bankName: '',
    branch: '',
    accountNo: '',
    ifscCode: '',

    billingAddress: '',
    billingStreet: '',
    billingCity: '',
    billingState: '',
    billingPostalCode: '',
    billingCountry: 'IN',

    shippingAddress: '',
    shippingStreet: '',
    shippingCity: '',
    shippingState: '',
    shippingPostalCode: '',
    shippingCountry: 'IN',
    copyAddressFromBilling: false,

    gstNumber: '',
    panNumber: '',
    cinNo: '',
    msmeRegnNumber: '',
    tanNumber: '',
};

/** Country/state pairs normalised to the ISO address master when a saved partner company is loaded. */
const ADDRESS_PAIRS = [
    ['billingCountry', 'billingState'],
    ['shippingCountry', 'shippingState'],
] as const;

/** Keeps only the form's own keys (the API record also carries id, audit fields and aliases). */
function toFormValues(record: Partial<PartnerCompanyFormData>): PartnerCompanyFormData {
    const values = { ...DEFAULT_FORM };
    for (const key of Object.keys(DEFAULT_FORM) as (keyof PartnerCompanyFormData)[]) {
        const value = record[key];
        if (value !== undefined && value !== null) (values as Record<string, unknown>)[key] = value;
    }
    if (values.emailAddress.length === 0) values.emailAddress = DEFAULT_FORM.emailAddress;
    return normalizeAddressFields(values, ADDRESS_PAIRS);
}

const panelSx = { p: { xs: 2.5, md: 3.5 } } as const;

export interface PartnerCompanyFormProps {
    mode?: 'create' | 'edit' | 'view';
    initialData?: Partial<PartnerCompanyFormData>;
    partnerCompanyId?: string;
    breadcrumbItems?: BreadcrumbItem[];
}

export default function PartnerCompanyForm({
    mode = 'create',
    initialData,
    partnerCompanyId,
    breadcrumbItems,
}: PartnerCompanyFormProps) {
    const router = useRouter();
    const [activeTab, setActiveTab] = useResetTab<PartnerCompanyTabKey>('company_info');
    const pendingFocusField = useRef<string | null>(null);

    const initialValues = useMemo<PartnerCompanyFormData>(
        () => toFormValues({ ...DEFAULT_FORM, ...initialData }),
        // Computed once per mount: later changes must not reset what the user typed.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        []
    );

    const { methods, toast, showToast, closeToast, stepwise } = useRhfForm<PartnerCompanyFormData>({
        schema: partnerCompanyFormSchema,
        module: 'partner-companies',
        defaultValues: initialValues,
        dropdownDefaults: { enabled: mode === 'create', keep: initialData },
        assigneeField: 'assignedTo',
    });
    // GSTIN / PAN another partner company already uses are shown as soon as they're fully typed.
    const { notices: taxIdNotices } = useTaxIdDuplicateCheck(methods, { owner: 'partnerCompany', excludeId: partnerCompanyId, enabled: mode !== 'view' });
    // A save that matches a duplicate rule's warning asks "Save anyway?" (DAT-01).
    const { dialog: duplicateDialog, saveWithDuplicateConfirm } = useDuplicateConfirm();
    const { reset, control, formState, handleSubmit, setError } = methods;
    const { isDirty, isSubmitting } = formState;
    const watchedValues = useWatch({ control }) as PartnerCompanyFormData;
    const partnerName = watchedValues.partnerName ?? '';


    const defaultBreadcrumbs: BreadcrumbItem[] = [
        { label: 'All' },
        { label: 'Partner Companies', href: ROUTES.PARTNER_COMPANIES },
        {
            label:
                mode === 'create'
                    ? 'Create Partner Company'
                    : partnerName
                      ? `${mode === 'view' ? 'View' : 'Edit'}: ${partnerName}`
                      : `${mode === 'view' ? 'View' : 'Edit'} Partner Company`,
        },
    ];

    // The saved partner company, through the query its page and drawer share (CRM-157): from a list, its row draws
    // the form at once and the record refreshes it; a refresh keeps what the user has changed. The reset values also
    // become what "Discard & Leave" resets to.
    const partnerCompanyQuery = usePartnerCompany(partnerCompanyId, { placeholderFromList: true });
    const load = useRecordFormSync(partnerCompanyId, partnerCompanyQuery, (found, { keepEdits }) => {
        reset(toFormValues(found), keepEdits ? KEEP_USER_EDITS : undefined);
    });

    // After a validation-driven tab switch, focus the field once the new tab is visible.
    useEffect(() => {
        const field = pendingFocusField.current;
        if (!field) return;
        pendingFocusField.current = null;
        const frame = requestAnimationFrame(() => {
            if (!focusFormField(field)) methods.setFocus(field as Path<PartnerCompanyFormData>);
        });
        return () => cancelAnimationFrame(frame);
    }, [activeTab, methods]);

    /** Switches to the tab that renders `field` (if needed) and focuses it. */
    const revealField = (field: string) => {
        const target = tabForField(field);
        if (target !== activeTab) {
            pendingFocusField.current = field;
            setActiveTab(target);
        } else if (!focusFormField(field)) {
            methods.setFocus(field as Path<PartnerCompanyFormData>);
        }
    };

    const handleInvalid = (errors: FieldErrors<PartnerCompanyFormData>) => {
        showToast(getFirstErrorMessage(errors) ?? 'Please correct the highlighted fields.', 'error');
        const firstField = Object.keys(errors)[0];
        if (firstField) revealField(firstField);
    };

    const handleValid = async (values: PartnerCompanyFormData) => {
        // Only the record itself is saved over, never values built from its list row.
        if (!load.complete) return;
        try {
            const editing = mode === 'edit' && Boolean(partnerCompanyId);
            const saved = await saveWithDuplicateConfirm((duplicateAck) =>
                editing ? partnerCompanyService.update(partnerCompanyId!, values, { duplicateAck }) : partnerCompanyService.create(values, { duplicateAck })
            );
            // Went back from the duplicate warning: nothing saved, the form stays as it is.
            if (saved === undefined) return;
            reset(values);
            setSaveFlash({
                listPath: ROUTES.PARTNER_COMPANIES,
                message: `Partner company "${values.partnerName}" ${editing ? 'updated' : 'created'} successfully!`,
                severity: 'success',
                recordId: saved?.id ?? partnerCompanyId,
            });
            router.push(ROUTES.PARTNER_COMPANIES);
        } catch (err: unknown) {
            let message = err instanceof Error ? err.message : 'Failed to save partner company.';
            if (err instanceof ApiClientError) {
                // 409 / 400 responses name the offending fields: mark them inline and take the user to the first one.
                const fieldErrors = (err.details?.errors ?? []).filter((e) => e.path?.[0]);
                // Nested paths (e.g. ['customFields', 'region']) join into the RHF name of that input.
                fieldErrors.forEach((fieldErr) => {
                    setError(fieldErr.path.join('.') as Path<PartnerCompanyFormData>, { type: 'server', message: fieldErr.message });
                });
                if (fieldErrors.length > 0) {
                    message = fieldErrors[0].message || message;
                    revealField(fieldErrors[0].path.join('.'));
                }
            }
            showToast(message, 'error');
        }
    };

    // Built at click time: the handlers touch refs (pending focus), which must not be read during render.
    const handleSave = () => handleSubmit(handleValid, handleInvalid)();

    // While dirty, CommonFormLayout asks "Keep Editing" / "Discard & Leave" before this runs.
    const handleCancel = () => router.push(ROUTES.PARTNER_COMPANIES);

    return (
        <FormProvider {...methods}>
            <FormConfigProvider module="partner-companies">
                <CommonFormLayout
                    loading={load.loading}
                    {...recordSaveGate(mode, load)}
                    isDirty={isDirty}
                    onDiscard={() => setActiveTab('company_info')}
                    breadcrumbItems={breadcrumbItems || defaultBreadcrumbs}
                    tabs={PARTNER_COMPANY_FORM_TABS}
                    activeTab={activeTab}
                    onTabChange={(tabId) => setActiveTab(tabId as PartnerCompanyTabKey)}
                    onCancel={handleCancel}
                    onSave={mode === 'view' ? () => router.push(ROUTES.PARTNER_COMPANY_EDIT(partnerCompanyId!)) : handleSave}
                    submitting={isSubmitting}
                    saveLabel={mode === 'view' ? 'Edit Partner Company' : mode === 'edit' ? 'Update Partner Company' : 'Save Partner Company'}
                    stepwise={{ ...stepwise, fieldTab: tabForField }}
                    cancelLabel={mode === 'view' ? 'Back' : 'Cancel'}
                    recordView={{
                        title: partnerName,
                        subtitle: [watchedValues.natureOfPartner, watchedValues.billingCity].filter(Boolean).join(' • '),
                        avatarIcon: <HandshakeOutlinedIcon sx={{ fontSize: 28 }} />,
                        editHref: partnerCompanyId ? ROUTES.PARTNER_COMPANY_EDIT(partnerCompanyId) : undefined,
                        editLabel: 'Edit Partner Company',
                        backHref: ROUTES.PARTNER_COMPANIES,
                    }}
                    mode={mode}
                    disableContentPadding
                    toast={<AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={closeToast} />}
                >
                    {/* All panels stay mounted so hidden tabs keep their field state and can be focused after a switch. */}
                    <Box hidden={activeTab !== 'company_info'} sx={panelSx}>
                        <FormSection icon={<HandshakeOutlinedIcon sx={{ fontSize: 18 }} />} label="Company Details">
                            <FormGrid columns={3}>
                                <RhfTextField<PartnerCompanyFormData>
                                    name="partnerName"
                                    label="Partner Name"
                                    required
                                    placeholder="e.g. Computer Care"
                                    maxLength={FIELD_MAX_LENGTH.organizationName}
                                />
                                <RhfSelect<PartnerCompanyFormData>
                                    name="natureOfPartner"
                                    label="Nature of Partner"
                                    required
                                    options={[...NATURE_OF_PARTNER_OPTIONS]}
                                    placeholder="Select Nature of Partner"
                                />
                                <RhfPhoneField<PartnerCompanyFormData> name="officePhone" label="Office Phone" required placeholder="e.g. 9876543210" />
                                <RhfTextField<PartnerCompanyFormData> name="website" label="Website" placeholder="https://" maxLength={200} />
                                <RhfLookup<PartnerCompanyFormData>
                                    name="assignedTo"
                                    label="Assigned to"
                                    lookupType="user"
                                    placeholder="Select assigned user"
                                />
                                <RhfLookup<PartnerCompanyFormData>
                                    name="principalCompany"
                                    label="Principal Company"
                                    lookupType="organization"
                                    placeholder="Search or select principal company..."
                                />
                                <RhfEmailList name="emailAddress" label="Email Address" required />
                            </FormGrid>
                            <FormGrid columns={2}>
                                <RhfTextField<PartnerCompanyFormData>
                                    name="addDescription"
                                    label="Add Description"
                                    multiline
                                    placeholder="Short note about this partner..."
                                />
                                <RhfTextField<PartnerCompanyFormData>
                                    name="description"
                                    label="Description"
                                    multiline
                                    placeholder="Partnership scope, products covered, terms..."
                                />
                            </FormGrid>
                        </FormSection>

                        <FormSection icon={<AccountBalanceOutlinedIcon sx={{ fontSize: 18 }} />} label="BANK DETAILS">
                            <FormGrid columns={4}>
                                <RhfTextField<PartnerCompanyFormData> name="bankName" label="Bank Name" placeholder="e.g. HDFC Bank, SBI" maxLength={FIELD_MAX_LENGTH.personName} />
                                <RhfTextField<PartnerCompanyFormData> name="branch" label="Branch" placeholder="e.g. Connaught Place, New Delhi" maxLength={150} />
                                <RhfTextField<PartnerCompanyFormData>
                                    name="accountNo"
                                    label="Account No"
                                    placeholder="e.g. 50200012345678"
                                    numericOnly
                                    maxLength={FIELD_MAX_LENGTH.bankAccount}
                                />
                                <RhfUppercaseField<PartnerCompanyFormData>
                                    name="ifscCode"
                                    label="IFSC Code"
                                    placeholder="e.g. HDFC0001234"
                                    maxLength={FIELD_MAX_LENGTH.ifsc}
                                />
                            </FormGrid>
                        </FormSection>
                        <DynamicModuleCustomFields module="partner-companies" tabKey="company_info" sx={{ px: 0, pb: 0 }} />
                    </Box>

                    <Box hidden={activeTab !== 'address'} sx={panelSx}>
                        <RhfAddressSection<PartnerCompanyFormData>
                            billingTitle="Billing Address"
                            shippingTitle="Shipping Address"
                            copyLabel="Copy address from left"
                            required
                        />
                        <DynamicModuleCustomFields module="partner-companies" tabKey="address" sx={{ px: 0, pb: 0 }} />
                    </Box>

                    <Box hidden={activeTab !== 'statutory'} sx={panelSx}>
                        <FormSection icon={<ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} />} label="Statutory & Tax Identification">
                            <FormGrid columns={3}>
                                <RhfUppercaseField<PartnerCompanyFormData>
                                    name="gstNumber"
                                    label="GST Number"
                                    placeholder="e.g. 06AFZFS3757G1Z9"
                                    maxLength={FIELD_MAX_LENGTH.gstin}
                                    notice={taxIdNotices.gstNumber}
                                />
                                <RhfUppercaseField<PartnerCompanyFormData>
                                    name="panNumber"
                                    label="PAN Number"
                                    placeholder="e.g. ABCDE1234F"
                                    maxLength={FIELD_MAX_LENGTH.pan}
                                    notice={taxIdNotices.panNumber}
                                />
                                <RhfUppercaseField<PartnerCompanyFormData> name="cinNo" label="CIN No" placeholder="e.g. U74999DL2020PTC123456" maxLength={FIELD_MAX_LENGTH.cin} />
                                <RhfUppercaseField<PartnerCompanyFormData>
                                    name="msmeRegnNumber"
                                    label="MSME Regn. Number"
                                    placeholder="e.g. UDYAM-DL-01-0012345"
                                    maxLength={FIELD_MAX_LENGTH.msme}
                                />
                                <RhfUppercaseField<PartnerCompanyFormData> name="tanNumber" label="TAN Number" placeholder="e.g. DELM12345E" maxLength={FIELD_MAX_LENGTH.tan} />
                            </FormGrid>
                        </FormSection>
                        <DynamicModuleCustomFields module="partner-companies" tabKey="statutory" sx={{ px: 0, pb: 0 }} />
                    </Box>
                </CommonFormLayout>
                {duplicateDialog}
            </FormConfigProvider>
        </FormProvider>
    );
}
