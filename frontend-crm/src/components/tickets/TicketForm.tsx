'use client';

import { NO_PAST_DATES } from '@/utils/pastDates';
import React, { useMemo, useRef, useState } from 'react';
import { useResetTab } from '@/hooks/useResetTab';
import { useRouter } from 'next/navigation';
import { FormProvider, useWatch } from 'react-hook-form';
import { Box } from '@mui/material';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import HandshakeOutlinedIcon from '@mui/icons-material/HandshakeOutlined';

import { type BreadcrumbItem } from '../common/AppBreadcrumbs';
import { type FormTabDefinition } from '../common/Drawer';
import { ROUTES } from '@/config/constants';
import { setSaveFlash } from '@/utils/saveFlash';
import { ticketFormSchema } from '@/validations';
import {
    NATURE_PRIORITY_TO_TICKET_PRIORITY,
    SUPPORT_MODES,
    SUPPORT_TYPES,
    TICKET_PRIORITIES,
    TICKET_SOURCES,
    TICKET_STATUSES,
    type NatureOfCallItem,
    type TicketFormData,
    type TicketPriority,
} from '@/types/ticket.types';
import type { ExtendedOrganization } from '@/types/organization.types';
import type { Contact } from '@/types/contact.types';
import type { PartnerCompany, PartnerCompanyContact } from '@/types/partner.types';
import { ticketService } from '@/services';
import { useTicket } from '@/hooks/queries/useTickets';
import { KEEP_USER_EDITS, recordSaveGate, useRecordFormSync } from '@/components/forms/rhf';
import type { RecordAuditStamp } from '../common/Drawer/RecordAuditFooter';
import { useQueryClient } from '@tanstack/react-query';
import { useMasterData } from '@/hooks/queries';
import { resolveLookupRecord, resolveLookupRecords, useLookupSuggestions } from '@/hooks/queries/useRecordLookups';
import { resolveLookupRecordValue } from '@/components/common/lookup/RecordLookupModal';
import { organizationContactLookupFilters } from '@/components/common/lookup';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useFieldRecords } from '@/components/forms/rhf/useFieldRecords';
import { useOrgContactSuggestions } from '@/components/forms/rhf/useOrgContactSuggestions';
import { formatAddressLine } from '@/utils/address';

import {
    CommonFormLayout,
    AppToast,
    FormGrid,
    FormGridItem,
    fieldSizeSx,
    RhfTextField,
    RhfSelect,
    RhfLookup,
    RhfAssignedUserCard,
    RhfToggleGroupCard,
    RhfDateTimeField,
    RhfPhoneField,
    RhfEmailField,
    useRhfForm,
    LockedInputs,
    PICKED_CONTACT_HINT,
    usePickedContactLocks,
} from '@/components/forms';
import { FormConfigProvider } from '@/context/FormConfigContext';
import { DynamicModuleCustomFields } from '@/components/forms/DynamicModuleCustomFields';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';

type TicketTabKey = 'overview' | 'partner_company';

// ─── Single Source of Truth for Ticket Form Tabs ──────────────────────────────
export const TICKET_FORM_TABS: (FormTabDefinition & { id: TicketTabKey })[] = [
    {
        id: 'overview',
        label: 'OVERVIEW',
        icon: <ConfirmationNumberOutlinedIcon sx={{ fontSize: 18 }} />,
    },
    {
        id: 'partner_company',
        label: 'Partner Company',
        icon: <HandshakeOutlinedIcon sx={{ fontSize: 18 }} />,
    },
];

export const DEFAULT_TICKET_FORM: TicketFormData = {
    amcFlag: false,
    ticketSubject: '',
    organizationName: '',
    contact: '',
    contactNumber: '',
    ticketPriority: 'Normal',
    source: 'Call',
    supportType: 'Free',
    problemReported: '',
    resolution: '',
    reasonForEscalatedCalls: '',
    assignedTo: '',
    cloudFlag: false,
    natureOfCall: '',
    accountAddress: '',
    contactEmail: '',
    leftJob: 'No',
    ticketStatus: 'New',
    dueDate: '',
    supportMode: 'Offsite Support',
    problemObserved: '',
    rca: '',
    addDescription: '',
    partnerCompany: '',
    partnerCompanyContact: '',
};


const organizationAddress = (o: ExtendedOrganization) =>
    o.billingAddress ||
    formatAddressLine({
        street: o.billingStreet,
        city: o.billingCity,
        state: o.billingState,
        postalCode: o.billingPostalCode,
        country: o.billingCountry,
    });

const primaryEmail = (c: Contact) => (c.emailAddress.find((e) => e.isPrimary) ?? c.emailAddress[0])?.email ?? '';

export interface TicketFormProps {
    mode?: 'create' | 'edit' | 'view';
    initialData?: Partial<TicketFormData>;
    ticketId?: string;
    breadcrumbItems?: BreadcrumbItem[];
}

// Stable fallbacks while the lists load, so memoized suggestions don't recompute every render.

export default function TicketForm({ mode = 'create', initialData, ticketId, breadcrumbItems }: TicketFormProps) {
    const router = useRouter();
    const [activeTab, setActiveTab] = useResetTab<TicketTabKey>('overview');
    const [ticketNumber, setTicketNumber] = useState('');
    const showNumber = useShowRecordNumber();
    const [audit, setAudit] = useState<RecordAuditStamp>();

    const { methods, toast, showToast, closeToast, createSubmitHandler, stepwise } = useRhfForm<TicketFormData>({
        schema: ticketFormSchema,
        noPastDates: NO_PAST_DATES.ticket,
        module: 'tickets',
        defaultValues: { ...DEFAULT_TICKET_FORM, ...initialData },
        dropdownDefaults: { enabled: mode === 'create', keep: initialData },
        assigneeField: 'assignedTo',
    });

    const { reset, getValues, setValue, control, formState } = methods;
    const { isDirty, isSubmitting } = formState;
    const ticketSubject = useWatch({ control, name: 'ticketSubject' });
    const organizationName = useWatch({ control, name: 'organizationName' });

    const contactName = useWatch({ control, name: 'contact' });
    const editable = mode !== 'view';
    const queryClient = useQueryClient();

    // Organizations and contacts are asked of the server for what the fields say (CRM-153: no whole-table download).
    // The contacts the Contact field names, namesakes at the chosen organization first.
    const settledOrganizationName = useDebouncedValue((organizationName ?? '').trim(), 250);
    const { records: contacts } = useFieldRecords('contact', contactName, {
        limit: 5,
        prefer: settledOrganizationName ? { conditions: { organizationName: { op: 'contains', value: settledOrganizationName } } } : null,
    });
    // Number, email and organization taken from the picked contact are locked (as Convert Lead locks the lead's values).
    const contactLocks = usePickedContactLocks<TicketFormData>(methods.control, contacts, {
        contact: 'contact',
        number: 'contactNumber',
        email: 'contactEmail',
        organization: 'organizationName',
    });
    const { natureOfCalls } = useMasterData();
    // Organization suggestions include the same / similar legal names (the organization picker's fuzzy match).
    const { names: organizationNames } = useLookupSuggestions('organization', organizationName ?? '', { similar: true, enabled: editable });

    // Narrow contact suggestions to the chosen organization when it has any contacts on file. Contacts who left their
    // job aren't offered (the Contact Search popup's Left Job filter is locked to No).
    const { names: contactNames } = useOrgContactSuggestions(contactName, { organizationName, enabled: editable });

    const natureOfCallNames = useMemo(() => natureOfCalls.map((n) => n.name), [natureOfCalls]);
    // Partner companies and contacts are suggested by the server as the user types (RhfLookup); partner contacts are
    // narrowed to the chosen partner's people when it has any.
    const partnerCompany = useWatch({ control, name: 'partnerCompany' });

    const shownTicketNumber = showNumber('ticket') ? ticketNumber : '';
    const recordLabel = shownTicketNumber || ticketSubject || 'Ticket';
    const defaultBreadcrumbs: BreadcrumbItem[] = [
        { label: 'Support' },
        { label: 'Tickets', href: ROUTES.TICKETS },
        {
            label:
                mode === 'create'
                    ? 'Create Ticket'
                    : `${mode === 'view' ? 'View' : 'Edit'}: ${recordLabel}`,
        },
    ];

    // The saved ticket, through the query its page and drawer share (CRM-157): from a list, its row draws the form at
    // once and the record refreshes it; a refresh keeps what the user has changed.
    const ticketQuery = useTicket(ticketId, { placeholderFromList: true });
    const load = useRecordFormSync(ticketId, ticketQuery, (found, { keepEdits }) => {
        setTicketNumber(found.ticketNumber);
        setAudit({ createdAt: found.createdAt, createdBy: found.createdBy, updatedAt: found.updatedAt, updatedBy: found.updatedBy, assignedTo: found.assignedTo });
        reset({ ...DEFAULT_TICKET_FORM, ...found }, keepEdits ? KEEP_USER_EDITS : undefined);
    });

    const touch = { shouldDirty: true, shouldValidate: true } as const;
    const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

    const clearContactFields = () => {
        setValue('contact', '', { shouldDirty: true });
        setValue('contactNumber', '', touch);
        setValue('contactEmail', '', touch);
    };

    // ── Organization selection & clear ───────────────────────────────────────
    const handleOrganizationPicked = (org: ExtendedOrganization) => {
        // Always overwrite: switching organizations must replace the previous one's address.
        setValue('accountAddress', organizationAddress(org), touch);
        // A contact who belongs to a different organization no longer applies (asked of the server: the contacts of
        // that name, this organization's first).
        const currentContact = getValues('contact')?.trim();
        if (currentContact) {
            void resolveLookupRecords(queryClient, 'contact', currentContact, {
                limit: 5,
                prefer: { conditions: { organizationName: { op: 'contains', value: org.organizationName.trim() } } },
            })
                .then((found) => {
                    // The fields moved on while the answer was on its way: it no longer applies.
                    if (!sameName(getValues('contact') ?? '', currentContact) || !sameName(getValues('organizationName') ?? '', org.organizationName)) return;
                    const match = found.find((c) => sameName(c.name, currentContact));
                    if (match && match.organizationName && !sameName(match.organizationName, org.organizationName)) {
                        clearContactFields();
                    }
                })
                .catch(() => {});
        }
    };

    const handleOrganizationCleared = () => {
        setValue('accountAddress', '', touch);
        clearContactFields();
    };

    // ── Contact selection & clear ────────────────────────────────────────────
    const handleContactPicked = (contact: Contact) => {
        setValue('contactNumber', contact.mobile || '', touch);
        setValue('contactEmail', primaryEmail(contact), touch);
        if (contact.organizationName) {
            const orgName = contact.organizationName;
            setValue('organizationName', orgName, touch);
            // The organization of that exact name, for its address (asked of the server).
            void resolveLookupRecord(queryClient, 'organization', orgName)
                .catch(() => null)
                .then((found) => {
                    // The organization changed while the answer was on its way: its own pick set the address.
                    if (!sameName(getValues('organizationName') ?? '', orgName)) return;
                    const org = found && sameName(found.organizationName, orgName) ? found : undefined;
                    // No directory record for the contact's organization: don't leave a previous one's address behind.
                    setValue('accountAddress', org ? organizationAddress(org) : '', touch);
                });
        }
    };

    const handleContactCleared = () => {
        setValue('contactNumber', '', touch);
        setValue('contactEmail', '', touch);
    };

    // ── Nature of call → suggested priority ──────────────────────────────────
    // Priority set by the last nature-of-call pick. If the current priority differs from it (or from the
    // default before any pick), the user chose it explicitly and it is left alone.
    const autoPriorityRef = useRef<TicketPriority | null>(null);
    const handleNatureOfCallPicked = (item: NatureOfCallItem) => {
        const current = getValues('ticketPriority');
        // Before any pick, the form's starting priority (the admin's default, or empty).
        const untouched = current === (autoPriorityRef.current ?? methods.control._defaultValues.ticketPriority ?? DEFAULT_TICKET_FORM.ticketPriority);
        if (!untouched) return;
        const suggested = NATURE_PRIORITY_TO_TICKET_PRIORITY[item.priority];
        autoPriorityRef.current = suggested;
        setValue('ticketPriority', suggested, touch);
    };

    // ── Partner company & contact ────────────────────────────────────────────
    const handlePartnerCompanyPicked = (partner: PartnerCompany) => {
        const contactName = getValues('partnerCompanyContact')?.trim();
        if (!contactName) return;
        // The contact stays only when a partner contact of that name works at the picked partner (as before, a name
        // that is no partner contact at all is left alone).
        void resolveLookupRecordValue(queryClient, 'partnerCompanyContact', contactName, { preferPartnerCompany: partner.partnerName })
            .then((contact) => {
                if (!contact || getValues('partnerCompanyContact')?.trim() !== contactName) return;
                if (!sameName(contact.partnerCompany, partner.partnerName)) setValue('partnerCompanyContact', '', { shouldDirty: true });
            })
            .catch(() => undefined);
    };

    const handlePartnerContactPicked = (contact: PartnerCompanyContact) => {
        setValue('partnerCompany', contact.partnerCompany, touch);
    };

    const submit = createSubmitHandler(async (values) => {
        // Only the record itself is saved over, never values built from its list row.
        if (!load.complete) return;
        try {
            let saved: { id: string } | undefined;
            let message = '';
            if (mode === 'create') {
                const created = await ticketService.create(values);
                saved = created;
                message = showNumber('ticket') ? `Ticket ${created.ticketNumber} created successfully!` : 'Ticket created successfully!';
            } else if (ticketId) {
                saved = await ticketService.update(ticketId, values);
                message = 'Ticket updated successfully!';
            }
            reset(values);
            if (message) setSaveFlash({ listPath: ROUTES.TICKETS, message, severity: 'success', recordId: saved?.id ?? ticketId });
            router.push(ROUTES.TICKETS);
        } catch (err: unknown) {
            showToast(err instanceof Error ? err.message : 'Failed to save ticket.', 'error');
        }
    });

    // Every required field lives on OVERVIEW, so show it before validating to let the error focus land.
    const handleSave = () => {
        setActiveTab('overview');
        submit();
    };

    const handleDiscard = () => {
        router.push(ROUTES.TICKETS);
    };

    return (
        <FormProvider {...methods}>
            <FormConfigProvider module="tickets">
                <CommonFormLayout
                    loading={load.loading}
                    {...recordSaveGate(mode, load)}
                    isDirty={isDirty}
                    breadcrumbItems={breadcrumbItems || defaultBreadcrumbs}
                    tabs={TICKET_FORM_TABS}
                    activeTab={activeTab}
                    onTabChange={(tabId) => setActiveTab(tabId as TicketTabKey)}
                    onCancel={handleDiscard}
                    onSave={mode === 'view' ? () => router.push(ROUTES.TICKET_EDIT(ticketId!)) : handleSave}
                    submitting={isSubmitting}
                    saveLabel={mode === 'view' ? 'Edit Ticket' : mode === 'edit' ? 'Update Ticket' : 'Save Ticket'}
                    stepwise={{ ...stepwise, fieldTab: (path) => (path.startsWith('customFields.') ? undefined : 'overview') }}
                    cancelLabel={mode === 'view' ? 'Back' : 'Cancel'}
                    recordView={{
                        title: ticketSubject || shownTicketNumber || '',
                        code: shownTicketNumber || undefined,
                        editHref: ticketId ? ROUTES.TICKET_EDIT(ticketId) : undefined,
                        editLabel: 'Edit Ticket',
                        backHref: ROUTES.TICKETS,
                        audit,
                    }}
                    mode={mode}
                    toast={<AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={closeToast} />}
                >
                    <div hidden={activeTab !== 'overview'}>
                        {/* Entitlements */}
                        <Box sx={fieldSizeSx('lg')}>
                            <RhfToggleGroupCard<TicketFormData>
                                items={[
                                    { name: 'amcFlag', label: 'Active AMC', caption: 'Annual maintenance contract' },
                                    { name: 'cloudFlag', label: 'Active Cloud', caption: 'Cloud hosting subscription' },
                                ]}
                            />
                        </Box>

                        <FormGrid columns={3} sx={{ mt: 1 }}>
                            {/* ── Customer ── */}
                            <RhfTextField<TicketFormData> name="ticketSubject" label="Ticket Subject" placeholder="Short summary of the issue" />
                            <LockedInputs locked={contactLocks.organization}>
                                <RhfLookup<TicketFormData, 'organization'>
                                    name="organizationName"
                                    label="Organization Name"
                                    required
                                    hint={contactLocks.organization ? PICKED_CONTACT_HINT : undefined}
                                    options={organizationNames}
                                    lookupType="organization"
                                    onSelectRecord={handleOrganizationPicked}
                                    onClearRecord={handleOrganizationCleared}
                                    placeholder="Search or select organization..."
                                />
                            </LockedInputs>
                            <RhfLookup<TicketFormData, 'contact'>
                                name="contact"
                                label="Contact"
                                required
                                options={contactNames}
                                lookupType="contact"
                                lockedLookupFilters={organizationContactLookupFilters(organizationName)}
                                onSelectRecord={handleContactPicked}
                                onClearRecord={handleContactCleared}
                                placeholder="Search or select contact..."
                            />

                            {/* ── Contact channels ── */}
                            <LockedInputs locked={contactLocks.number}>
                                <RhfPhoneField<TicketFormData>
                                    name="contactNumber"
                                    label="Contact Number"
                                    hint={contactLocks.number ? PICKED_CONTACT_HINT : undefined}
                                    placeholder="e.g. 9876543210"
                                />
                            </LockedInputs>
                            <LockedInputs locked={contactLocks.email}>
                                <RhfEmailField<TicketFormData>
                                    name="contactEmail"
                                    label="Contact Email"
                                    hint={contactLocks.email ? PICKED_CONTACT_HINT : undefined}
                                    placeholder="e.g. name@company.com"
                                />
                            </LockedInputs>
                            <RhfSelect<TicketFormData> name="leftJob" label="Left Job" options={['No', 'Yes']} />

                            {/* ── Classification ── */}
                            <RhfLookup<TicketFormData, 'natureOfCall'>
                                name="natureOfCall"
                                label="Nature Of Call"
                                required
                                options={natureOfCallNames}
                                lookupType="natureOfCall"
                                onSelectRecord={handleNatureOfCallPicked}
                                hint="Sets a suggested priority"
                                placeholder="Search or select nature of call..."
                            />
                            <RhfSelect<TicketFormData> name="ticketPriority" label="Ticket Priority" required options={TICKET_PRIORITIES} />
                            <RhfSelect<TicketFormData> name="ticketStatus" label="Ticket Status" options={TICKET_STATUSES} />

                            {/* ── Channel ── */}
                            <RhfSelect<TicketFormData> name="source" label="Source" options={TICKET_SOURCES} />
                            <RhfSelect<TicketFormData> name="supportType" label="Support Type" options={SUPPORT_TYPES} />
                            <RhfSelect<TicketFormData> name="supportMode" label="Support Mode" required options={SUPPORT_MODES} />

                            {/* ── Scheduling & ownership ── */}
                            <RhfDateTimeField<TicketFormData> dateName="dueDate" label="Due Date" required combined />
                            <RhfAssignedUserCard<TicketFormData> name="assignedTo" label="Assigned to" required roleBadge="Primary Rep" />
                            <FormGridItem>
                                <RhfTextField<TicketFormData>
                                    name="accountAddress"
                                    label="Account Address"
                                    multiline
                                    expandable={false}
                                    minRows={2}
                                    hint="From the selected organization"
                                    placeholder="Customer site address"
                                    fieldSize="lg"
                                />
                            </FormGridItem>
                        </FormGrid>

                        {/* ── Case notes: textareas three to a row ── */}
                        <FormGrid columns={3} sx={{ mt: 3 }}>
                            <FormGridItem>
                                <RhfTextField<TicketFormData>
                                    name="problemReported"
                                    label="Problem Reported"
                                    required
                                    multiline
                                    placeholder="What the customer reported..."
                                />
                            </FormGridItem>
                            <FormGridItem>
                                <RhfTextField<TicketFormData> name="problemObserved" label="Problem Observed" multiline placeholder="What the engineer found..." />
                            </FormGridItem>
                            <FormGridItem>
                                <RhfTextField<TicketFormData> name="rca" label="RCA (Root Cause Analysis)" multiline placeholder="Underlying cause..." />
                            </FormGridItem>
                            <FormGridItem>
                                <RhfTextField<TicketFormData> name="resolution" label="Resolution" multiline placeholder="Steps taken to resolve..." />
                            </FormGridItem>
                            <FormGridItem>
                                <RhfTextField<TicketFormData>
                                    name="reasonForEscalatedCalls"
                                    label="Reason For Escalated Calls"
                                    multiline
                                    placeholder="Why this call was escalated..."
                                />
                            </FormGridItem>
                            <FormGridItem>
                                <RhfTextField<TicketFormData> name="addDescription" label="Add Description" multiline placeholder="Additional notes..." />
                            </FormGridItem>
                        </FormGrid>
                        <DynamicModuleCustomFields module="tickets" tabKey="overview" sx={{ px: 0, pb: 0, mt: 3.5 }} />
                    </div>

                    <div hidden={activeTab !== 'partner_company'}>
                        <FormGrid columns={2}>
                            <RhfLookup<TicketFormData, 'partnerCompany'>
                                name="partnerCompany"
                                label="Partner Company"
                                lookupType="partnerCompany"
                                onSelectRecord={handlePartnerCompanyPicked}
                                onClearRecord={() => setValue('partnerCompanyContact', '', { shouldDirty: true })}
                                placeholder="Search or select partner company..."
                            />
                            <RhfLookup<TicketFormData, 'partnerCompanyContact'>
                                name="partnerCompanyContact"
                                label="Partner Company Contact"
                                lookupType="partnerCompanyContact"
                                partnerCompany={partnerCompany}
                                onSelectRecord={handlePartnerContactPicked}
                                placeholder="Search or select partner contact..."
                            />
                        </FormGrid>
                        <DynamicModuleCustomFields module="tickets" tabKey="partner_company" sx={{ px: 0, pb: 0, mt: 3.5 }} />
                    </div>
                </CommonFormLayout>
            </FormConfigProvider>
        </FormProvider>
    );
}
