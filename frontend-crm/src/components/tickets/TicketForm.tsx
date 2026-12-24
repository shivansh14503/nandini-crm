'use client';

import { NO_PAST_DATES } from '@/utils/pastDates';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FormProvider, useWatch } from 'react-hook-form';
import { Box } from '@mui/material';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';

import { type BreadcrumbItem } from '../common/AppBreadcrumbs';
import { type FormTabDefinition } from '../common/Drawer';
import { ROUTES } from '@/config/constants';
import { PdfActionsButton } from '@/components/pdf/PdfActionsButton';
import { useRecordReturn } from '@/hooks/useRecordReturn';
import { ticketAutoAssignFormSchema, ticketFormSchema } from '@/validations';
import { useAuth } from '@/context/AuthContext';
import { useAutoAssignmentStatus } from '@/hooks/queries/useAutoAssignment';
import {
    NATURE_PRIORITY_TO_TICKET_PRIORITY,
    SUPPORT_MODES,
    SUPPORT_TYPES,
    TICKET_PRIORITIES,
    TICKET_SOURCES,
    TICKET_STATUSES,
    type NatureOfCallItem,
    type TicketFormData,
} from '@/types/ticket.types';
import type { ExtendedOrganization } from '@/types/organization.types';
import type { Contact } from '@/types/contact.types';
import type { HelpdeskTeamOption } from '@/types/helpdeskTeam.types';
import { TicketTeamField } from './TicketTeamField';
import { personName } from '@/components/common/AssignmentExplanation';
import { ticketService } from '@/services';
import { useTicket } from '@/hooks/queries/useTickets';
import { KEEP_USER_EDITS, recordSaveGate, useRecordFormSync } from '@/components/forms/rhf';
import type { RecordAuditStamp } from '../common/Drawer/RecordAuditFooter';
import { useQueryClient } from '@tanstack/react-query';
import { useMasterData } from '@/hooks/queries';
import { resolveLookupRecord, resolveLookupRecords, useLookupSuggestions } from '@/hooks/queries/useRecordLookups';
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
    usePickerAutofill,
} from '@/components/forms';
import { FormConfigProvider } from '@/context/FormConfigContext';
import { DynamicModuleCustomFields } from '@/components/forms/DynamicModuleCustomFields';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';

// ─── Single Source of Truth for Ticket Form Tabs ──────────────────────────────
export const TICKET_FORM_TABS: (FormTabDefinition & { id: 'overview' })[] = [
    {
        id: 'overview',
        label: 'OVERVIEW',
        icon: <ConfirmationNumberOutlinedIcon sx={{ fontSize: 18 }} />,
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
    team: '',
    teamId: null,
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
};


const organizationAddress = (o: ExtendedOrganization) =>
    o.billingAddress ||
    formatAddressLine({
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
    const recordReturn = useRecordReturn('tickets');
    const [ticketNumber, setTicketNumber] = useState('');
    const showNumber = useShowRecordNumber();
    const [audit, setAudit] = useState<RecordAuditStamp>();

    // Ticket auto-assignment (AUT-02): while it is on, a new ticket may leave Assigned to blank and the rules pick the
    // person, the helpdesk team, or both.
    const autoAssign = (useAutoAssignmentStatus(mode === 'create').data?.tickets.enabled ?? false) && mode === 'create';
    const { methods, toast, showToast, closeToast, createSubmitHandler, stepwise } = useRhfForm<TicketFormData>({
        schema: autoAssign ? ticketAutoAssignFormSchema : ticketFormSchema,
        noPastDates: NO_PAST_DATES.ticket,
        module: 'tickets',
        defaultValues: { ...DEFAULT_TICKET_FORM, ...initialData },
        dropdownDefaults: { enabled: mode === 'create', keep: initialData },
        // With auto-assignment on, Assigned to starts blank instead of the signed-in user.
        assigneeField: autoAssign ? undefined : 'assignedTo',
        // A ticket waiting in a helpdesk team's queue, or left to the rules, needs nobody assigned yet.
        relaxedFields: (values) => (values.teamId || autoAssign ? ['assignedTo'] : []),
    });

    const { reset, getValues, setValue, control, formState } = methods;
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
    const ticketSubject = useWatch({ control, name: 'ticketSubject' });
    const organizationName = useWatch({ control, name: 'organizationName' });

    const contactName = useWatch({ control, name: 'contact' });
    const teamId = useWatch({ control, name: 'teamId' });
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

    const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

    // What the organization, contact and Nature Of Call pickers fill in goes again when the pick does (cleared, typed
    // over, or another record picked), wherever the user hasn't changed it (CRM-568). On a saved ticket, the address,
    // number and email count as filled in by its organization and contact.
    const autofill = usePickerAutofill<TicketFormData>(methods, {
        loadedFills: { organizationName: ['accountAddress'], contact: ['contactNumber', 'contactEmail'] },
    });

    // The contact goes with the organization it belongs to; what it filled in goes with it.
    const clearContact = () => setValue('contact', '', { shouldDirty: true });

    // ── Organization selection & clear ───────────────────────────────────────
    const handleOrganizationPicked = (org: ExtendedOrganization) => {
        // Switching organizations replaces the previous one's address.
        autofill.pick('organizationName', { accountAddress: organizationAddress(org) });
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
                    if (match && match.organizationName && !sameName(match.organizationName, org.organizationName)) clearContact();
                })
                .catch(() => {});
        }
    };

    // Clearing the organization clears its contact too (the address and contact details go with them).
    const handleOrganizationCleared = clearContact;

    // ── Contact selection ─────────────────────────────────────────────────────
    // The contact brings its number, email and organization (with that organization's address).
    const handleContactPicked = (contact: Contact) => {
        const orgName = contact.organizationName;
        const picked = autofill.pick('contact', { contactNumber: contact.mobile, contactEmail: primaryEmail(contact), organizationName: orgName });
        if (!orgName) return;
        // The organization of that exact name, for its address (asked of the server).
        void resolveLookupRecord(queryClient, 'organization', orgName)
            .catch(() => null)
            .then((found) => {
                // The contact or the organization changed while the answer was on its way: it no longer applies.
                if (!picked.current || !sameName(getValues('organizationName') ?? '', orgName)) return;
                const org = found && sameName(found.organizationName, orgName) ? found : undefined;
                // A previous organization's address already went with it (usePickerAutofill).
                if (org) picked.fill({ accountAddress: organizationAddress(org) });
            });
    };

    // ── Nature of call → suggested priority ──────────────────────────────────
    // The picked nature of call suggests a priority while the priority is still the form's starting one (the admin's
    // default, or the saved ticket's); clearing or replacing it puts that priority back. A priority the user chose stays.
    const handleNatureOfCallPicked = (item: NatureOfCallItem) => {
        const starting = methods.control._defaultValues.ticketPriority ?? DEFAULT_TICKET_FORM.ticketPriority;
        const untouched = getValues('ticketPriority') === starting || autofill.filledBy('ticketPriority') === 'natureOfCall';
        autofill.pick('natureOfCall', untouched ? { ticketPriority: NATURE_PRIORITY_TO_TICKET_PRIORITY[item.priority] } : {}, { restore: true });
    };

    // ── Helpdesk team ────────────────────────────────────────────────────────
    // A new ticket sent to a team waits in its queue, unless the user already named who takes it.
    const assigneePickedRef = useRef(false);
    const handleTeamPicked = (team: HelpdeskTeamOption | null) => {
        if (team && mode === 'create' && !assigneePickedRef.current) setValue('assignedTo', '', { shouldValidate: true });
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
                if (autoAssign && !values.assignedTo?.trim() && !values.teamId) {
                    if (created.assignedTo) message += ` Auto-assigned to ${personName(created.assignedTo)}${created.team ? ` in ${created.team}` : ''}.`;
                    else if (created.team) message += ` Waiting in the queue of ${created.team}.`;
                }
            } else if (ticketId) {
                saved = await ticketService.update(ticketId, values);
                message = 'Ticket updated successfully!';
            }
            reset(values);
            recordReturn.afterSave({ listPath: ROUTES.TICKETS, message, severity: 'success', recordId: saved?.id ?? ticketId });
        } catch (err: unknown) {
            showToast(err instanceof Error ? err.message : 'Failed to save ticket.', 'error');
        }
    });

    const handleDiscard = () => recordReturn.leave(ROUTES.TICKETS, ticketId);

    return (
        <FormProvider {...methods}>
            <FormConfigProvider module="tickets">
                <CommonFormLayout
                    loading={load.loading}
                    {...recordSaveGate(mode, load)}
                    isDirty={isDirty}
                    breadcrumbItems={breadcrumbItems || defaultBreadcrumbs}
                    tabs={TICKET_FORM_TABS}
                    activeTab="overview"
                    onCancel={handleDiscard}
                    onSave={mode === 'view' ? () => router.push(ROUTES.TICKET_EDIT(ticketId!)) : submit}
                    submitting={isSubmitting}
                    saveLabel={mode === 'view' ? 'Edit Ticket' : mode === 'edit' ? 'Update Ticket' : 'Save Ticket'}
                    stepwise={stepwise}
                    cancelLabel={mode === 'view' ? 'Back' : 'Cancel'}
                    headerExtra={mode === 'view' && ticketId ? <PdfActionsButton module="TICKET" recordId={ticketId} /> : undefined}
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
                    <>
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
                            <RhfSelect<TicketFormData> name="leftJob" alwaysSet label="Left Job" options={['No', 'Yes']} />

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
                            <RhfSelect<TicketFormData> name="ticketStatus" alwaysSet label="Ticket Status" options={TICKET_STATUSES} />

                            {/* ── Channel ── */}
                            <RhfSelect<TicketFormData> name="source" alwaysSet label="Source" options={TICKET_SOURCES} />
                            <RhfSelect<TicketFormData> name="supportType" alwaysSet label="Support Type" options={SUPPORT_TYPES} />
                            <RhfSelect<TicketFormData> name="supportMode" label="Support Mode" required options={SUPPORT_MODES} />

                            {/* ── Scheduling & ownership ── */}
                            <RhfDateTimeField<TicketFormData> dateName="dueDate" label="Due Date" required combined />
                            <TicketTeamField onTeamChange={handleTeamPicked} />
                            <RhfAssignedUserCard<TicketFormData>
                                name="assignedTo"
                                label="Assigned to"
                                required={!teamId && !autoAssign}
                                roleBadge="Primary Rep"
                                clearable={Boolean(teamId) || autoAssign}
                                emptyText={teamId ? 'Waiting in the team’s queue' : autoAssign ? 'The auto-assignment rules pick the owner' : undefined}
                                hint={autoAssign && !teamId ? 'Leave blank and the auto-assignment rules pick the owner.' : undefined}
                                onValueChange={() => {
                                    assigneePickedRef.current = true;
                                }}
                            />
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
                        <DynamicModuleCustomFields module="tickets" tabKey="overview" sx={{ px: 0, pb: 0 }} />
                    </>
                </CommonFormLayout>
            </FormConfigProvider>
        </FormProvider>
    );
}
