'use client';

import { businessNow } from '@/utils/businessClock';
import { NO_PAST_DATES } from '@/utils/pastDates';
import { useBusinessToday, useNewBusinessDay } from '@/utils/userAvailability';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { organizationContactLookupFilters } from '@/components/common/lookup';
import { useRouter } from 'next/navigation';
import { FormProvider, useWatch, type FieldPath } from 'react-hook-form';
import HistoryEduOutlinedIcon from '@mui/icons-material/HistoryEduOutlined';
import EventRepeatOutlinedIcon from '@mui/icons-material/EventRepeatOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';

import { type BreadcrumbItem } from '../common/AppBreadcrumbs';
import { type FormTabDefinition } from '../common/Drawer';
import type { RecordAuditStamp } from '../common/Drawer/RecordAuditFooter';
import { ROUTES } from '@/config/constants';
import { PdfActionsButton } from '@/components/pdf/PdfActionsButton';
import { useRecordReturn } from '@/hooks/useRecordReturn';
import { opportunityLabel } from '@/utils/opportunityLabel';
import { contractFormSchema } from '@/validations';
import {
    CONTRACT_PERIODS,
    CONTRACT_STATUSES,
    CONTRACT_TYPES,
    contractPeriodMonths,
    type ContractFormData,
} from '@/types/contract.types';
import type { ExtendedOrganization } from '@/types/organization.types';
import type { Contact } from '@/types/contact.types';
import type { Opportunity } from '@/types/opportunity.types';
import { useContractTitleProducts } from '@/hooks/queries/useProducts';
import { useFieldChecks } from '@/hooks/useFieldChecks';
import { contactService, contractService, opportunityService } from '@/services';
import { useContract } from '@/hooks/queries/useContracts';
import { KEEP_USER_EDITS, recordSaveGate, usePickerAutofill, useRecordFormSync, type PickerFill } from '@/components/forms/rhf';
import { useQueryClient } from '@tanstack/react-query';
import { resolveLookupRecords, useLookupSuggestions } from '@/hooks/queries/useRecordLookups';
import { useOrgContactSuggestions } from '@/components/forms/rhf/useOrgContactSuggestions';
import {
    CommonFormLayout,
    AppToast,
    FIELD_MAX_LENGTH,
    FormGrid,
    FormGridItem,
    FormSection,
    RhfTallySerialField,
    RhfTextField,
    RhfSelect,
    RhfLookup,
    RhfAmountField,
    RhfDateTimeField,
    RhfMultiAutocomplete,
    useRhfForm,
} from '@/components/forms';
import { FormConfigProvider } from '@/context/FormConfigContext';
import { DynamicModuleCustomFields } from '@/components/forms/DynamicModuleCustomFields';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { autoFilledTerm, contractEndDate, newContractTerm, renewalReminderFor, type AutoFilledTerm } from './contractDates';
import { contractFillFromOpportunity, contractTitleOptions, productsOfContractTitle, type OpportunityFilledField } from './contractFromOpportunity';
import { useRenewalDaysBefore } from '@/utils/contractRenewal';

// ─── Single Source of Truth for Contract Form Tabs ────────────────────────────
export const CONTRACT_FORM_TABS: (FormTabDefinition & { id: 'overview' })[] = [
    {
        id: 'overview',
        label: 'OVERVIEW',
        icon: <HistoryEduOutlinedIcon sx={{ fontSize: 18 }} />,
    },
];

/** A blank contract. New records also get today's term (see `newContractTerm`), worked out when the form opens. */
export const DEFAULT_CONTRACT_FORM: ContractFormData = {
    contractTitle: '',
    status: 'Not Started',
    contractValue: '',
    assignedTo: '',
    organizationName: '',
    organizationId: '',
    contact: '',
    contactId: '',
    opportunity: '',
    opportunityId: '',
    tallySerialNo: '',
    startDate: '',
    endDate: '',
    contractPeriod: '',
    renewalReminderDate: '',
    contractType: [],
    allocatedVisits: '',
    invoiceNo: '',
    invoiceDate: '',
    billAmount: '',
    description: '',
};

/** A contract is made from a Closed Won opportunity only (CRM-461): its picker and suggestions offer no other. */
const CONTRACT_OPPORTUNITY_FILTERS = { salesStage: 'Closed Won' };

/** The record id each lookup's name is linked to: typing another name unlinks it (usePickerAutofill). */
const LINKED_ID_FIELDS: Partial<Record<FieldPath<ContractFormData>, FieldPath<ContractFormData>>> = {
    organizationName: 'organizationId',
    contact: 'contactId',
    opportunity: 'opportunityId',
};

/** Every field the contract takes from its opportunity's full record. */
const OPPORTUNITY_FILLED_FIELDS: readonly OpportunityFilledField[] = ['tallySerialNo', 'invoiceNo', 'invoiceDate'];

interface OrganizationRef {
    id?: string;
    name: string;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Resolve order: records of this organization (name contains, as the opportunity picker's filter) first. */
const preferOrganization = (org: OrganizationRef) =>
    org.name.trim() ? { conditions: { organizationName: { op: 'contains' as const, value: org.name.trim() } } } : null;

/** Whether a contact / opportunity is on file under `org`: by id when both have one, else by name. */
const inOrganization = (record: { organizationId?: string; organizationName: string }, org: OrganizationRef) =>
    record.organizationId && org.id ? record.organizationId === org.id : sameName(record.organizationName, org.name);

/** True when every record the field could mean sits under another organization (records without one never do). */
const allOutside = (records: { organizationId?: string; organizationName: string }[], org: OrganizationRef) =>
    records.length > 0 && records.every((r) => Boolean(r.organizationName) && !inOrganization(r, org));

export interface ContractFormProps {
    mode?: 'create' | 'edit' | 'view';
    contractId?: string;
    initialData?: Partial<ContractFormData>;
}

export default function ContractForm({ mode = 'create', contractId, initialData }: ContractFormProps) {
    const router = useRouter();
    const recordReturn = useRecordReturn('contracts');
    const [contractNumber, setContractNumber] = useState('');
    const showNumber = useShowRecordNumber();
    const [audit, setAudit] = useState<RecordAuditStamp>();

    // A new contract starts today and runs a year.
    const today = useBusinessToday();
    const startValues = useMemo<ContractFormData>(
        () => ({ ...DEFAULT_CONTRACT_FORM, ...(mode === 'create' ? newContractTerm(`${today}T00:00`) : {}), ...initialData }),
        [mode, today, initialData]
    );
    // End Date / Reminder values the form filled in: each follows later changes only while it still holds that value.
    const [startTerm] = useState(() => autoFilledTerm(startValues));
    const filledTerm = useRef<AutoFilledTerm>(startTerm);

    // Tally Serial No's checks (Form Builder › Validations, CRM-449): hint, typing limit, numeric keyboard.
    const tallySerialRules = useFieldChecks('contracts', 'tallySerialNo');
    // Renewal Rules (CRM-463): the reminder is the admin's days before the End Date, worked out, not typed.
    const reminderDays = useRenewalDaysBefore();
    const { methods, toast, showToast, closeToast, createSubmitHandler, stepwise } = useRhfForm<ContractFormData>({
        schema: contractFormSchema,
        noPastDates: NO_PAST_DATES.contract,
        module: 'contracts',
        defaultValues: startValues,
        dropdownDefaults: { enabled: mode === 'create', keep: initialData },
        assigneeField: 'assignedTo',
    });

    const { reset, getValues, setValue, getFieldState, trigger, control, formState } = methods;
    const { isDirty, isSubmitting } = formState;
    const contractTitle = useWatch({ control, name: 'contractTitle' });
    const organizationName = useWatch({ control, name: 'organizationName' });
    const organizationId = useWatch({ control, name: 'organizationId' });

    const contactName = useWatch({ control, name: 'contact' });
    const queryClient = useQueryClient();
    const editable = mode !== 'view';

    // Suggestions come from the server for what the fields say (CRM-153: no whole-table download). Organization
    // suggestions include the same / similar legal names (the organization picker's fuzzy match).
    const { names: organizationNames } = useLookupSuggestions('organization', organizationName ?? '', { similar: true, enabled: editable });

    // Contact suggestions narrow to the chosen organization's contacts when it has any (by its id when linked, else
    // its exact name). Contacts who left their job aren't offered (the Contact Search popup's Left Job filter is locked to No).
    const { names: contactNames } = useOrgContactSuggestions(contactName, { organizationId, organizationName, enabled: editable });
    // Opportunity suggestions and picker open on the chosen organization's opportunities.
    const opportunityFilters = useMemo(() => (organizationName?.trim() ? { organizationName } : undefined), [organizationName]);
    // Once a contact person is chosen (linked, not half typed), the picker and its suggestions offer only that contact's
    // opportunities, and the picker opens on their top N (CRM-563). Closed Won stays fixed either way.
    const contactId = useWatch({ control, name: 'contactId' });
    const opportunityLockedFilters = useMemo(
        () => (contactId && contactName?.trim() ? { ...CONTRACT_OPPORTUNITY_FILTERS, contact: contactName.trim() } : CONTRACT_OPPORTUNITY_FILTERS),
        [contactId, contactName]
    );

    const shownContractNumber = showNumber('contract') ? contractNumber : '';
    const defaultBreadcrumbs: BreadcrumbItem[] = [
        { label: 'Support' },
        { label: 'Contracts', href: ROUTES.CONTRACTS },
        {
            label: mode === 'create' ? 'Create Contract' : `${mode === 'view' ? 'View' : 'Edit'}: ${contractTitle || shownContractNumber || 'Contract'}`,
        },
    ];

    // The saved contract, through the query its page and drawer share (CRM-157): from a list, its row draws the form
    // at once and the record refreshes it; a refresh keeps what the user has changed.
    const contractQuery = useContract(contractId, { placeholderFromList: true });
    const load = useRecordFormSync(contractId, contractQuery, (found, { keepEdits }) => {
        const values = { ...DEFAULT_CONTRACT_FORM, ...found };
        setContractNumber(found.contractNumber);
        setAudit({ createdAt: found.createdAt, createdBy: found.createdBy, updatedAt: found.updatedAt, updatedBy: found.updatedBy, assignedTo: found.assignedTo });
        reset(values, keepEdits ? KEEP_USER_EDITS : undefined);
        // From the values now on the form (the user's own dates stay through a refresh).
        filledTerm.current = autoFilledTerm(keepEdits ? getValues() : values);
    });

    // What the organization, contact and opportunity pickers fill in goes again when the pick does (cleared, typed over,
    // or another record picked), wherever the user hasn't changed it (CRM-567, CRM-568). Typing another name into a
    // lookup also unlinks its record, so the API resolves the new name instead of keeping the old link.
    const autofill = usePickerAutofill<ContractFormData>(methods, { linkedIds: LINKED_ID_FIELDS });

    // ── Values taken from the opportunity ───────────────────────────────────
    // Tally Serial No (CRM-461) and the opportunity's own Invoice No / Invoice Date (CRM-464, one field since CRM-470). Each is filled
    // while blank or still holding what the opportunity filled in before, so a value the user typed is never overwritten.
    /** The opportunity picked (or the saved contract's), in full (its line items), and its pick: a new Contract Title picks its serial again. */
    const pickedOpportunity = useRef<{ record: Opportunity; fill: PickerFill<FieldPath<ContractFormData>> } | null>(null);

    const touch = { shouldDirty: true, shouldValidate: true } as const;
    const dirty = { shouldDirty: true } as const;

    // Contract Title: the Contract Titles saved on the Product Catalog's Active products with Contract Create = Yes
    // (CRM-458, CRM-466), each once. A title saved before that no product carries now stays offered.
    const titleProducts = useContractTitleProducts(editable);
    const titleOptions = useMemo(() => contractTitleOptions(titleProducts.data ?? [], contractTitle), [titleProducts.data, contractTitle]);

    // ── Term: Start Date / Period → End Date → Renewal Reminder ─────────────
    // The reminder always follows the End Date (CRM-463); the API works out the same value when the contract is saved.
    const followEndDate = (endDate: string) => {
        const reminder = renewalReminderFor(endDate, businessNow(), reminderDays);
        if (reminder === getValues('renewalReminderDate')) return;
        setValue('renewalReminderDate', reminder, touch);
        filledTerm.current.renewalReminderDate = reminder;
    };

    // A new contract's reminder uses the admin's days once the configuration has loaded (the form opens with 15).
    useEffect(() => {
        if (mode !== 'create') return;
        const reminder = renewalReminderFor(getValues('endDate') ?? '', businessNow(), reminderDays);
        if (reminder !== getValues('renewalReminderDate')) {
            setValue('renewalReminderDate', reminder);
            filledTerm.current.renewalReminderDate = reminder;
        }
    }, [mode, reminderDays, getValues, setValue]);

    // A new contract left open past midnight: the form moved its untouched Start Date to the new day (useRhfForm), and
    // the End Date and reminder it had filled in go along.
    useNewBusinessDay((day, before) => {
        if (mode !== 'create' || getValues('startDate') !== day || autoFilledTerm({ ...getValues(), startDate: before }).endDate === null) return;
        const endDate = contractEndDate(day, getValues('contractPeriod'));
        const reminder = renewalReminderFor(endDate, businessNow(), reminderDays);
        setValue('endDate', endDate);
        setValue('renewalReminderDate', reminder);
        filledTerm.current = { endDate, renewalReminderDate: reminder };
    });

    const fillEndDate = (endDate: string) => {
        setValue('endDate', endDate, touch);
        filledTerm.current.endDate = endDate;
        followEndDate(endDate);
    };

    const handleStartDateChange = (startDate: string) => {
        if (startDate && getValues('endDate') === filledTerm.current.endDate) {
            fillEndDate(contractEndDate(startDate, getValues('contractPeriod')));
        } else if (getFieldState('endDate').error) {
            // "End Date cannot be before the Start Date" may no longer hold.
            void trigger('endDate');
        }
    };

    // Picking a period with a length (1 Year, 13 Months…) always sets the End Date from the Start Date.
    const handlePeriodChange = (period: string) => {
        const startDate = getValues('startDate');
        if (startDate && contractPeriodMonths(period) !== null) fillEndDate(contractEndDate(startDate, period));
    };

    // ── Organization / contact / opportunity links ──────────────────────────
    const clearContact = () => {
        setValue('contact', '', dirty);
        setValue('contactId', '', dirty);
    };

    // Emptying the opportunity takes back the serial and invoice it filled in (usePickerAutofill).
    const clearOpportunity = () => {
        setValue('opportunity', '', dirty);
        setValue('opportunityId', '', dirty);
    };

    /**
     * Every contact the field could mean: the linked one, else the contacts of that name (asked of the server, at most
     * five, those of `org` first, so one on file under `org` is always among them).
     */
    const currentContacts = (id: string, name: string, org: OrganizationRef): Promise<Contact[]> => {
        if (id) return contactService.rows([id]);
        return name ? resolveLookupRecords(queryClient, 'contact', name, { limit: 5, prefer: preferOrganization(org) }) : Promise.resolve([]);
    };

    /** The same for the opportunity: the linked one, else those labelled so (`opportunityLabel`, matched on the server). */
    const currentOpportunities = (id: string, label: string, org: OrganizationRef): Promise<Opportunity[]> => {
        if (id) return opportunityService.rows([id]);
        return label ? resolveLookupRecords(queryClient, 'opportunity', label, { limit: 5, prefer: preferOrganization(org) }) : Promise.resolve([]);
    };

    /**
     * After the organization changed: a contact or opportunity on file under another organization no longer applies.
     * The records are asked of the server; when the answer arrives each field is cleared only if it (and the
     * organization) still hold what was asked about.
     */
    const dropRecordsOutside = (org: OrganizationRef) => {
        const contactId = getValues('contactId') ?? '';
        const contact = getValues('contact')?.trim() ?? '';
        const opportunityId = getValues('opportunityId') ?? '';
        const opportunity = getValues('opportunity')?.trim() ?? '';
        const unchanged = () => sameName(getValues('organizationName') ?? '', org.name);
        void currentContacts(contactId, contact, org)
            .then((records) => {
                if (!unchanged() || (getValues('contactId') ?? '') !== contactId || !sameName(getValues('contact') ?? '', contact)) return;
                if (allOutside(records, org)) clearContact();
            })
            .catch(() => {});
        void currentOpportunities(opportunityId, opportunity, org)
            .then((records) => {
                if (!unchanged() || (getValues('opportunityId') ?? '') !== opportunityId || !sameName(getValues('opportunity') ?? '', opportunity)) return;
                if (allOutside(records, org)) clearOpportunity();
            })
            .catch(() => {});
    };

    const handleOrganizationPicked = (org: ExtendedOrganization) => {
        setValue('organizationId', org.id, dirty);
        dropRecordsOutside({ id: org.id, name: org.organizationName });
    };

    const handleOrganizationCleared = () => {
        clearContact();
        clearOpportunity();
    };

    /**
     * After the contact person changed: an opportunity of another contact no longer applies (the Opportunity picker
     * offers only the contact's opportunities, CRM-563). Cleared only if the fields still hold what was asked about.
     */
    const dropOpportunityOfOtherContact = (contact: string) => {
        const opportunityId = getValues('opportunityId') ?? '';
        const opportunity = getValues('opportunity')?.trim() ?? '';
        if (!opportunityId && !opportunity) return;
        const org = { id: getValues('organizationId') || undefined, name: getValues('organizationName') ?? '' };
        void currentOpportunities(opportunityId, opportunity, org)
            .then((records) => {
                if ((getValues('opportunityId') ?? '') !== opportunityId || !sameName(getValues('opportunity') ?? '', opportunity)) return;
                if (!sameName(getValues('contact') ?? '', contact)) return;
                if (records.length && records.every((o) => !sameName(o.contact ?? '', contact))) clearOpportunity();
            })
            .catch(() => {});
    };

    // The contact brings its organization (taken back when the contact goes, if it filled one in).
    const handleContactPicked = (contact: Contact) => {
        setValue('contactId', contact.id, dirty);
        dropOpportunityOfOtherContact(contact.name);
        autofill.pick('contact', contact.organizationName ? { organizationName: contact.organizationName, organizationId: contact.organizationId } : {});
        if (contact.organizationName) dropRecordsOutside({ id: contact.organizationId, name: contact.organizationName });
    };

    // ── Values taken from the opportunity ───────────────────────────────────

    /** Fills `fields` from the opportunity, for the products of the Contract Title, while blank or still the opportunity's. */
    const fillFromOpportunity = (opportunity: Opportunity, fields: readonly OpportunityFilledField[], into: PickerFill<FieldPath<ContractFormData>>) => {
        const fill = contractFillFromOpportunity(opportunity, productsOfContractTitle(titleProducts.data ?? [], getValues('contractTitle') ?? ''));
        into.fill(Object.fromEntries(fields.map((field) => [field, fill[field]])), { onlyIfEmpty: true });
    };

    // The serial is the line item's whose product is the Contract Title, so a new title may pick another line's.
    const handleContractTitleChange = () => {
        const picked = pickedOpportunity.current;
        if (picked?.fill.current) fillFromOpportunity(picked.record, ['tallySerialNo'], picked.fill);
    };

    // The opportunity brings its organization, contact, Tally serial number and bill details.
    const handleOpportunityPicked = (opportunity: Opportunity) => {
        setValue('opportunity', opportunityLabel(opportunity), touch);
        setValue('opportunityId', opportunity.id, dirty);
        const picked = autofill.pick('opportunity', {
            ...(opportunity.contact ? { contact: opportunity.contact, contactId: opportunity.contactId } : {}),
            ...(opportunity.organizationName ? { organizationName: opportunity.organizationName, organizationId: opportunity.organizationId } : {}),
        });
        if (opportunity.organizationName) dropRecordsOutside({ id: opportunity.organizationId, name: opportunity.organizationName });
        // A picker row has no line items or invoice: those come from the full record, applied only while this
        // opportunity is still the one picked.
        pickedOpportunity.current = null;
        void opportunityService
            .getById(opportunity.id)
            .then((full) => {
                if (!full) throw new Error('Opportunity not found');
                if (!picked.current) return;
                pickedOpportunity.current = { record: full, fill: picked };
                fillFromOpportunity(full, OPPORTUNITY_FILLED_FIELDS, picked);
            })
            .catch(() => {
                // The row's own serial (the lookup sends the first line's as `tallySerialNo`) is better than none.
                if (picked.current) fillFromOpportunity(opportunity, ['tallySerialNo'], picked);
            });
    };

    // A saved contract's opportunity: the serial and invoice still equal to what it gives count as filled in by it, so
    // clearing or replacing the opportunity takes them back there too, and a new Contract Title picks its serial again.
    const savedOpportunityId = mode === 'edit' && load.complete ? (contractQuery.data?.opportunityId ?? '') : '';
    const titleProductList = titleProducts.data;
    useEffect(() => {
        if (!savedOpportunityId || !titleProductList) return;
        let cancelled = false;
        void opportunityService
            .getById(savedOpportunityId)
            .then((full) => {
                if (cancelled || !full || getValues('opportunityId') !== savedOpportunityId) return;
                const fill = contractFillFromOpportunity(full, productsOfContractTitle(titleProductList, getValues('contractTitle') ?? ''));
                const adopted = autofill.adopt('opportunity', fill);
                if (adopted) pickedOpportunity.current = { record: full, fill: adopted };
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [savedOpportunityId, titleProductList, autofill, getValues]);

    const submit = createSubmitHandler(async (values) => {
        // Only the record itself is saved over, never values built from its list row.
        if (!load.complete) return;
        try {
            let saved: { id: string } | undefined;
            let message = '';
            if (mode === 'create') {
                const created = await contractService.create(values);
                saved = created;
                message = showNumber('contract') ? `Contract ${created.contractNumber} created successfully!` : 'Contract created successfully!';
            } else if (contractId) {
                saved = await contractService.update(contractId, values);
                message = 'Contract updated successfully!';
            }
            reset(values);
            recordReturn.afterSave({ listPath: ROUTES.CONTRACTS, message, severity: 'success', recordId: saved?.id ?? contractId });
        } catch (err: unknown) {
            showToast(err instanceof Error ? err.message : 'Failed to save contract.', 'error');
        }
    });

    const handleDiscard = () => recordReturn.leave(ROUTES.CONTRACTS, contractId);

    return (
        <FormProvider {...methods}>
            <FormConfigProvider module="contracts">
                <CommonFormLayout
                    loading={load.loading}
                    {...recordSaveGate(mode, load)}
                    isDirty={isDirty}
                    breadcrumbItems={defaultBreadcrumbs}
                    tabs={CONTRACT_FORM_TABS}
                    activeTab="overview"
                    onCancel={handleDiscard}
                    onSave={mode === 'view' ? () => router.push(ROUTES.CONTRACT_EDIT(contractId!)) : submit}
                    submitting={isSubmitting}
                    saveLabel={mode === 'view' ? 'Edit Contract' : mode === 'edit' ? 'Update Contract' : 'Save Contract'}
                    stepwise={stepwise}
                    cancelLabel={mode === 'view' ? 'Back' : 'Cancel'}
                    headerExtra={mode === 'view' && contractId ? <PdfActionsButton module="CONTRACT" recordId={contractId} /> : undefined}
                    recordView={{
                        title: contractTitle || shownContractNumber || '',
                        code: shownContractNumber || undefined,
                        subtitle: organizationName || undefined,
                        avatarIcon: <HistoryEduOutlinedIcon sx={{ fontSize: 28 }} />,
                        editHref: contractId ? ROUTES.CONTRACT_EDIT(contractId) : undefined,
                        editLabel: 'Edit Contract',
                        backHref: ROUTES.CONTRACTS,
                        audit,
                    }}
                    mode={mode}
                    toast={<AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={closeToast} />}
                >
                    {/* ── Contract Details ── */}
                    <FormSection icon={<HistoryEduOutlinedIcon sx={{ fontSize: 18 }} />} label="Contract Details">
                        <FormGrid columns={3}>
                            <RhfSelect<ContractFormData>
                                name="contractTitle"
                                label="Contract Title"
                                required
                                options={titleOptions}
                                keepOptions
                                onValueChange={handleContractTitleChange}
                                hint="Contract Titles saved on Product Catalog products"
                                emptyText={
                                    titleProducts.isLoading
                                        ? 'Loading Contract Titles…'
                                        : titleProducts.isError
                                          ? 'Could not load the Contract Titles'
                                          : 'No Contract Titles yet: add one on a product (Contract Create = Yes)'
                                }
                                placeholder="Select Contract Title"
                            />
                            <RhfSelect<ContractFormData> name="status" alwaysSet label="Status" required options={[...CONTRACT_STATUSES]} placeholder="Select Status" />
                            <RhfAmountField<ContractFormData> name="contractValue" label="Contract Value" hint="Total contract amount (₹)" />
                            <RhfLookup<ContractFormData, 'user'>
                                name="assignedTo"
                                label="Contract Manager"
                                required
                                lookupType="user"
                                placeholder="Assign to user..."
                            />
                            <RhfLookup<ContractFormData, 'organization'>
                                name="organizationName"
                                label="Organization Name"
                                required
                                options={organizationNames}
                                lookupType="organization"
                                onSelectRecord={handleOrganizationPicked}
                                onClearRecord={handleOrganizationCleared}
                                placeholder="Search or select organization..."
                            />
                            <RhfLookup<ContractFormData, 'contact'>
                                name="contact"
                                label="Contact Person"
                                required
                                options={contactNames}
                                lookupType="contact"
                                lockedLookupFilters={organizationContactLookupFilters(organizationName)}
                                onSelectRecord={handleContactPicked}
                                placeholder="Search or select contact..."
                            />
                            <RhfLookup<ContractFormData, 'opportunity'>
                                name="opportunity"
                                label="Opportunity"
                                lookupType="opportunity"
                                lookupFilters={opportunityFilters}
                                lockedLookupFilters={opportunityLockedFilters}
                                onSelectRecord={handleOpportunityPicked}
                                hint="Closed Won only. Fills the organization, contact, serial and bill"
                                placeholder="Search or select opportunity..."
                            />
                            <RhfTallySerialField<ContractFormData> name="tallySerialNo" organizationId={organizationId} rules={tallySerialRules} />
                        </FormGrid>
                    </FormSection>

                    {/* ── Term & Renewal ── */}
                    <FormSection icon={<EventRepeatOutlinedIcon sx={{ fontSize: 18 }} />} label="Term & Renewal">
                        <FormGrid columns={3}>
                            <RhfTextField<ContractFormData>
                                name="startDate"
                                label="Contract Start Date"
                                type="date"
                                onChange={(e) => handleStartDateChange(e.target.value)}
                            />
                            <RhfTextField<ContractFormData>
                                name="endDate"
                                label="Contract End Date"
                                type="date"
                                hint="Start Date + Contract Period"
                                onChange={(e) => followEndDate(e.target.value)}
                            />
                            <RhfSelect<ContractFormData>
                                name="contractPeriod"
                                label="Contract Period"
                                options={CONTRACT_PERIODS}
                                placeholder="Select Period"
                                hint="Sets the End Date"
                                onValueChange={handlePeriodChange}
                            />
                            <RhfDateTimeField<ContractFormData>
                                dateName="renewalReminderDate"
                                label="Renewal Reminder Date"
                                combined
                                disabled
                                hint={`${reminderDays} days before the End Date, set by the admin`}
                            />
                            <RhfMultiAutocomplete<ContractFormData>
                                name="contractType"
                                label="Contract Type"
                                options={CONTRACT_TYPES}
                                placeholder="Select contract types..."
                                size="lg"
                            />
                            {/* Shown for Contract Type "No of Visit" (the form's field rule). */}
                            <RhfTextField<ContractFormData> name="allocatedVisits" label="Allocated Visits" type="number" fieldSize="xs" />
                        </FormGrid>
                    </FormSection>

                    {/* ── Billing ── */}
                    <FormSection icon={<ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} />} label="Billing">
                        <FormGrid columns={3}>
                            <RhfTextField<ContractFormData>
                                name="invoiceNo"
                                label="Invoice No"
                                placeholder="e.g. INV-2026-0982"
                                maxLength={FIELD_MAX_LENGTH.shortCode}
                                fieldSize="sm"
                            />
                            <RhfTextField<ContractFormData> name="invoiceDate" label="Invoice Date" type="date" hint="Filled from the opportunity" allowPastDates />
                            <RhfAmountField<ContractFormData> name="billAmount" label="Bill Amount" />
                            <FormGridItem span="full">
                                <RhfTextField<ContractFormData>
                                    name="description"
                                    label="Description"
                                    multiline
                                    placeholder="Scope, visits included, special terms..."
                                />
                            </FormGridItem>
                        </FormGrid>
                    </FormSection>
                    <DynamicModuleCustomFields module="contracts" tabKey="overview" sx={{ px: 0, pb: 0 }} />
                </CommonFormLayout>
            </FormConfigProvider>
        </FormProvider>
    );
}
