'use client';

import { businessToday } from '@/utils/businessClock';
import { NO_PAST_DATES } from '@/utils/pastDates';
import { useBusinessToday, useNewBusinessDay } from '@/utils/userAvailability';
import { addDays } from '@/utils/zonedTime';
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useResetTab } from '@/hooks/useResetTab';
import { useRouter } from 'next/navigation';
import { FormProvider, type FieldErrors, type Path } from 'react-hook-form';
import { focusFormField } from '@/utils/formFocus';
import { Box, Alert, Button } from '@mui/material';

// Icons
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';

import { type BreadcrumbItem } from '../common/AppBreadcrumbs';
import { AppToast } from '../common/AppToast';
import { useSaveFlash } from '@/utils/saveFlash';
import { useRecordReturn } from '@/hooks/useRecordReturn';
import { CommonFormLayout } from '../common/CommonFormLayout';
import { BreadcrumbsSkeleton, FormCardSkeleton, RecordDetailSkeleton } from '../common/skeletons';
import { type FormTabDefinition } from '../common/Drawer';
import { KEEP_USER_EDITS, keepEditedLists, recordSaveGate, useRecordFormSync, useRhfForm, withDefaultAssignee, withDropdownDefaults } from '@/components/forms';
import { LineItemsPending } from '@/components/forms/LineItemsPending';
import { useQueryClient } from '@tanstack/react-query';
import { useQuotation } from '@/hooks/queries/useQuotations';
import { opportunityDetailQuery, useOpportunityQuoteReadiness } from '@/hooks/queries/useOpportunities';
import { QuoteReadinessList } from '@/components/opportunities/QuoteReadinessList';
import { organizationDetailQuery } from '@/hooks/queries/useOrganizations';
import { contactDetailQuery } from '@/hooks/queries/useContacts';
import { useAuth } from '@/context/AuthContext';
import { getFormConfigs } from '@/services/masterData.store';
import { findCategory } from '@/utils/formConfig';
import { PAYMENT_TERMS_DESCRIPTIONS, TERMS_TEMPLATE_DESCRIPTIONS, optionDescriptionTemplate } from '@/types/quotation.types';
import { ROUTES } from '@/config/constants';
import type { Opportunity } from '@/types/opportunity.types';
import type { Quotation, QuotationFormData } from '@/types/quotation.types';
import {
    organizationService,
    contactService,
    quotationService,
} from '@/services';
import { quotationFormSchema } from '@/validations';
import {
    QuotationOverviewSection,
    QuotationLineItemsSection,
    QuotationAddressSection,
} from './sections';
import { normalizeAddressFields } from '@/utils/addressForm';
import { FormConfigProvider } from '@/context/FormConfigContext';
import { DynamicModuleCustomFields } from '@/components/forms/DynamicModuleCustomFields';
import { PdfActionsButton } from '@/components/pdf/PdfActionsButton';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { removedCategoriesMessage } from '@/components/forms/rhf/lineItemCategories';
import { DEFAULT_CURRENCY } from '@/lib/line-items';
import { useQuotationRevisionRules } from './quotationRevisions';
import { buildQuotationDefaultsFromOpportunity, currentCustomerValues, validUntilFor } from './quoteDefaults';
import { useQuotationPdfTemplates } from '@/hooks/queries/useCompanySettings';
import { ReviseQuotationButton, RevisionBanner } from './ReviseQuotationButton';

export interface CreateQuoteFormProps {
    /** `revise`: a new version of quotation `quotationId` (Jira CRM-235), saved as `<original>-R<n>`. */
    mode?: 'create' | 'edit' | 'view' | 'revise';
    quotationId?: string;
    opportunityId?: string;
    initialData?: Partial<QuotationFormData>;
    breadcrumbItems?: BreadcrumbItem[];
}

export type QuotationTabKey = 'overview' | 'line_items' | 'address';

export const QUOTATION_FORM_TABS: (FormTabDefinition & { id: QuotationTabKey })[] = [
    {
        id: 'overview',
        label: 'Overview',
        icon: <ArticleOutlinedIcon sx={{ fontSize: 18 }} />,
    },
    {
        id: 'line_items',
        label: 'Line Items',
        icon: <ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} />,
    },
    {
        id: 'address',
        label: 'Address Information',
        icon: <PlaceOutlinedIcon sx={{ fontSize: 18 }} />,
    },
];

const OVERVIEW_FIELD_KEYS = [
    'quoteStage',
    'quotationDate',
    'validUntil',
    'termsAndCondition',
    'termsAndConditionDescription',
    'assignedTo',
    'company',
    'validationPeriod',
    'paymentTerms',
    'paymentTermsDescription',
    'preparedFor',
    'productCategory',
];

const LINE_ITEMS_FIELD_KEYS = [
    'lineItems',
    'currency',
    'exchangeRate',
    'lumpSumDiscount',
    'roundOff',
    'totalAmount',
    'totalDiscount',
    'subtotal',
    'actualBeforeTax',
    'totalTax',
    'gstType',
    'roundOffAmount',
    'grandTotal',
];

const ADDRESS_FIELD_KEYS = [
    'organizationName',
    'organizationId',
    'contact',
    'contactId',
    'contactNumber',
    'mailingName',
    'tradeName',
    'gstNumber',
    'contactEmail',
    'billingAddress',
    'billingCity',
    'billingState',
    'billingPostalCode',
    'billingCountry',
    'shippingAddress',
    'shippingCity',
    'shippingState',
    'shippingPostalCode',
    'shippingCountry',
    'copyAddressFromBilling',
];

/** Tab that renders a field (line item paths like `lineItems.0.quantity` go by their first key). */
function quotationFieldTab(path: string): QuotationTabKey | undefined {
    const key = path.split('.')[0];
    if (OVERVIEW_FIELD_KEYS.includes(key)) return 'overview';
    if (LINE_ITEMS_FIELD_KEYS.includes(key)) return 'line_items';
    if (ADDRESS_FIELD_KEYS.includes(key)) return 'address';
    return undefined;
}

/**
 * Fields the server fills in itself (GST Number and Trade Name, from the organization; Quote Stage, from the stage
 * rules, CRM-246): an admin's Required switch doesn't apply, as no one types them. Mirrors
 * QUOTATION_FORM_SERVER_SET_FIELDS of the backend quotation service. Product Category is typed here (CRM-253).
 */
const SERVER_SET_FIELDS = ['gstNumber', 'tradeName', 'quoteStage'] as const;
const quotationServerSetFields = () => SERVER_SET_FIELDS;

/**
 * Values the admin's dropdown defaults must leave alone: the caller's `initialData`, plus Product Category (it starts
 * as the opportunity's, never as the Form Builder's default for that dropdown, CRM-205) and Quote Stage.
 */
function quoteDefaultsKeep(initialData?: Partial<QuotationFormData>): Partial<QuotationFormData> {
    // GST Number has no admin default to keep out; a new quotation is always Draft (the server sets Quote Stage, CRM-246).
    return { productCategory: [], quoteStage: 'Draft', ...initialData };
}

/** Country/state pairs normalised to the ISO address master when address data is loaded. */
const QUOTATION_ADDRESS_PAIRS = [
    ['billingCountry', 'billingState'],
    ['shippingCountry', 'shippingState'],
] as const;

/** A blank quotation. A new one also gets today's dates (`startingDates`). */
const EMPTY_DEFAULTS: QuotationFormData = {
    // Tab 1: Overview
    quoteStage: 'Draft',
    quotationDate: '',
    validUntil: '',
    termsAndCondition: 'Standard Terms & Conditions',
    termsAndConditionDescription: '',
    assignedTo: '',

    company: 'Nandini Infosystems',
    validationPeriod: '30 Days',
    paymentTerms: '50% Advance & 50% on Delivery',
    paymentTermsDescription: '',
    preparedFor: '',
    productCategory: [],

    // Tab 2: Line Items
    currency: DEFAULT_CURRENCY,
    exchangeRate: 1,
    // The editor always shows one empty line (a quotation needs at least one filled line).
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

    // Tab 3: Address Information
    organizationName: '',
    organizationId: '',
    contact: '',
    contactId: '',
    contactNumber: '',
    mailingName: '',
    gstNumber: '',
    contactEmail: '',

    billingAddress: '',
    billingCity: '',
    billingState: '',
    billingPostalCode: '',
    billingCountry: 'IN',

    shippingAddress: '',
    shippingCity: '',
    shippingState: '',
    shippingPostalCode: '',
    shippingCountry: 'IN',
    copyAddressFromBilling: true,

    // Context & Aliases
    opportunityId: '',
    opportunityCode: '',
    quoteDate: '',
};

/** The dates a new quotation starts with: today, valid for 30 days. */
function startingDates(today: string): Pick<QuotationFormData, 'quotationDate' | 'validUntil' | 'quoteDate'> {
    return { quotationDate: today, validUntil: addDays(today, 30), quoteDate: today };
}

/**
 * A quotation built from an opportunity, with the admin's dropdown defaults (stage, company, terms, …) in place
 * of the builder's fixed ones. The terms / payment descriptions are the chosen templates' current text from
 * Admin › Dropdowns (CRM-99), not the built-in copy. Values in `keep` are left as they are.
 */
function withAdminQuoteDefaults(values: QuotationFormData, keep?: Partial<QuotationFormData>): QuotationFormData {
    const configs = getFormConfigs();
    const next = withDropdownDefaults(configs, 'quotations', values, keep);
    const describe = (categoryKey: string, value: string, fallback: Record<string, string>): string =>
        optionDescriptionTemplate(findCategory(configs, categoryKey)?.options.find((o) => o.value === value)?.meta, value, fallback);
    if (keep?.termsAndConditionDescription === undefined) {
        next.termsAndConditionDescription = describe('quote_terms_template', next.termsAndCondition, TERMS_TEMPLATE_DESCRIPTIONS);
    }
    if (keep?.paymentTermsDescription === undefined) {
        next.paymentTermsDescription = describe('quote_payment_terms', next.paymentTerms, PAYMENT_TERMS_DESCRIPTIONS);
    }
    return next;
}

/** What a new version starts with (CRM-235): today's date (Valid Until follows it) and Draft, nothing of the old stage. */
function revisionStart(): Partial<QuotationFormData> {
    const today = businessToday();
    return { quotationDate: today, quoteDate: today, quoteStage: 'Draft' };
}

/** Dotted path of the first error in a (possibly nested) error tree, e.g. `lineItems.0.rate`. */
function firstErrorPath(errors: unknown, prefix = ''): string | null {
    if (!errors || typeof errors !== 'object') return null;
    if ('message' in errors && typeof (errors as { message?: unknown }).message === 'string' && (errors as { message: string }).message) {
        return prefix || null;
    }
    for (const [key, value] of Object.entries(errors as Record<string, unknown>)) {
        if (key === 'ref' || key === 'types' || key === 'root') continue;
        const found = firstErrorPath(value, prefix ? `${prefix}.${key}` : key);
        if (found) return found;
    }
    return null;
}

/** The first message in a (possibly nested) error tree, e.g. a line item's `lineItems.0.rate`. */
function getFirstErrorText(errors: unknown): string | null {
    if (!errors || typeof errors !== 'object') return null;
    if ('message' in errors && typeof (errors as { message?: unknown }).message === 'string' && (errors as { message: string }).message) {
        return (errors as { message: string }).message;
    }
    for (const [key, value] of Object.entries(errors as Record<string, unknown>)) {
        if (key === 'ref' || key === 'types') continue; // RHF's DOM ref and per-rule messages
        const found = getFirstErrorText(value);
        if (found) return found;
    }
    return null;
}

export function CreateQuoteForm({
    mode = 'create',
    quotationId,
    opportunityId,
    initialData,
    breadcrumbItems,
}: CreateQuoteFormProps) {
    const router = useRouter();
    const recordReturn = useRecordReturn('quotations');
    const opportunityReturn = useRecordReturn('opportunities');
    const username = useAuth().user?.username;
    // Revise loads the quotation like an edit, then saves a new version (CRM-235).
    const isRevise = mode === 'revise';
    const isEdit = mode !== 'create';
    const revisions = useQuotationRevisionRules();
    const [quotation, setQuotation] = useState<Quotation | null>(null);
    const showNumber = useShowRecordNumber();
    const [opportunity, setOpportunity] = useState<Opportunity | null>(null);
    const fromOpportunity = mode === 'create' && Boolean(opportunityId);
    // A new quotation from an opportunity: true until the opportunity (and its organization / contact) has loaded.
    const [creatingFromOpportunity, setCreatingFromOpportunity] = useState<boolean>(fromOpportunity);
    const [activeTab, setActiveTab] = useResetTab<QuotationTabKey>('overview');
    const [addressPrepopulated, setAddressPrepopulated] = useState(true);
    // A new quotation needs a complete opportunity (CRM-279): reached by its URL, the page says what is missing (Save
    // is refused by the API until then).
    const { data: readiness } = useOpportunityQuoteReadiness(opportunityId, { enabled: mode === 'create' });
    const quoteMissing = mode === 'create' ? (readiness?.missing ?? []) : [];
    // A new quotation from an opportunity (CRM-284): its Product Category and line items are the opportunity's and
    // can't be changed here (edit and revise keep them editable). One the opportunity left empty stays editable.
    const lockProductCategory = fromOpportunity && (opportunity?.productCategory?.length ?? 0) > 0;
    const lockLineItems = fromOpportunity && (opportunity?.lineItems?.length ?? 0) > 0;

    const today = useBusinessToday();
    const { methods, toast, showToast, closeToast, stepwise } =
        useRhfForm<QuotationFormData>({
            schema: quotationFormSchema,
            noPastDates: NO_PAST_DATES.quotation,
            module: 'quotations',
            defaultValues: { ...EMPTY_DEFAULTS, ...(mode === 'create' ? startingDates(today) : {}), ...initialData },
            dropdownDefaults: { enabled: mode === 'create', keep: quoteDefaultsKeep(initialData) },
            assigneeField: 'assignedTo',
            relaxedFields: quotationServerSetFields,
        });

    const { reset, handleSubmit, formState } = methods;
    const { isDirty, isSubmitting } = formState;
    // Left open past midnight: a new version is dated the new day, and a new quotation's Valid Until goes along with its
    // date, which useRhfForm moved.
    useNewBusinessDay((day, before) => {
        const { quotationDate, validUntil, validationPeriod } = methods.getValues();
        if (isRevise && quotationDate === before) methods.setValue('quotationDate', day);
        if (mode === 'create' && quotationDate === day && validUntil === validUntilFor(before, validationPeriod)) {
            methods.resetField('validUntil', { defaultValue: validUntilFor(day, validationPeriod) });
        }
    });

    // The saved quotation (edit / view), through the query its page and drawer share (CRM-157): from a list, its row
    // draws the form at once and the record refreshes it; a refresh keeps what the user has changed. List rows carry
    // no line items (CRM-159): the Line items tab and Save wait for the record itself (`load.complete`).
    const queryClient = useQueryClient();
    const editedId = isEdit ? quotationId : undefined;
    const quotationQuery = useQuotation(editedId, { placeholderFromList: true });
    // Prints with one of its issuing company's templates (Admin › PDF Templates, CRM-359).
    const companyTemplateIds = useQuotationPdfTemplates(quotation?.company);
    // Revise (CRM-349): the organization's and contact's current values, which replace the copy the revised version
    // was saved with (that version keeps it). `null` until they have loaded for the quotation's links.
    const [currentCustomer, setCurrentCustomer] = useState<{ key: string; values: Partial<QuotationFormData> } | null>(null);
    const currentCustomerRef = useRef<Partial<QuotationFormData>>({});
    const load = useRecordFormSync(editedId, quotationQuery, (found, { keepEdits }) => {
        setQuotation(found);
        const values = normalizeAddressFields<QuotationFormData>(
            { ...EMPTY_DEFAULTS, ...found, ...(isRevise ? { ...revisionStart(), ...currentCustomerRef.current } : {}), ...initialData },
            QUOTATION_ADDRESS_PAIRS
        );
        // A refresh keeps the user's line items whole (with their totals), never mixed line by line with the record's.
        if (keepEdits) reset(keepEditedLists(values, methods), KEEP_USER_EDITS);
        else reset(values);
    });
    const customerKey = isRevise && quotation ? `${quotation.id}|${quotation.organizationId ?? ''}|${quotation.contactId ?? ''}` : null;
    useEffect(() => {
        if (!customerKey || !quotation || currentCustomer?.key === customerKey) return;
        let active = true;
        // Fetched afresh (not a cached copy), so a change made a moment ago on the organization or contact shows.
        const fresh = <T,>(query: { queryKey: readonly unknown[]; queryFn: () => Promise<T | null> }) =>
            queryClient.fetchQuery({ ...query, staleTime: 0 }).catch(() => null);
        Promise.all([
            quotation.organizationId ? fresh(organizationDetailQuery(quotation.organizationId)) : null,
            quotation.contactId ? fresh(contactDetailQuery(quotation.contactId)) : null,
        ]).then(([organization, contact]) => {
            if (!active) return;
            const values = currentCustomerValues(organization, contact);
            currentCustomerRef.current = values;
            // The form shows once these are in (the page waits below), so nothing the user typed is replaced.
            reset(normalizeAddressFields<QuotationFormData>({ ...methods.getValues(), ...values }, QUOTATION_ADDRESS_PAIRS));
            setCurrentCustomer({ key: customerKey, values });
        });
        return () => {
            active = false;
        };
    }, [customerKey, quotation, currentCustomer?.key, queryClient, reset, methods]);
    const loading = isEdit ? load.loading || (isRevise && currentCustomer?.key !== customerKey) : creatingFromOpportunity;
    const quotationMissing = Boolean(editedId) && quotationQuery.data === null;
    const quotationLoadError = Boolean(editedId) && quotationQuery.isError && quotationQuery.data === undefined ? quotationQuery.error : null;
    useEffect(() => {
        if (quotationMissing) {
            showToast('Quotation record not found.', 'error');
            const timer = setTimeout(() => recordReturn.leave(ROUTES.QUOTATIONS), 1200);
            return () => clearTimeout(timer);
        }
        if (quotationLoadError) {
            showToast(quotationLoadError instanceof Error ? quotationLoadError.message : 'Failed to load quotation details.', 'error');
        }
    }, [quotationMissing, quotationLoadError, recordReturn, showToast]);


    useEffect(() => {
        if (isEdit) return;
        let active = true;

        // Create mode: load from opportunity
        if (!opportunityId) return;

        // Through the opportunity's own query: opened from its page or drawer, it is already in the cache.
        queryClient
            .fetchQuery(opportunityDetailQuery(opportunityId))
            .then(async (found) => {
                if (!active) return;
                if (!found) {
                    showToast('Opportunity record not found.', 'error');
                    return;
                }
                setOpportunity(found);

                // Look up linked organization & contact to prefill address: by id when linked, otherwise the record
                // of that exact name (trimmed, case-insensitive) via POST /resolve (CRM-153: never a whole search
                // result). The contact at the opportunity's organization wins a tie.
                const sameText = (a: string | undefined, b: string | undefined) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
                const orgName = (found.organizationName ?? '').trim();
                const [org, contact] = await Promise.all([
                    found.organizationId
                        ? queryClient.fetchQuery(organizationDetailQuery(found.organizationId)).then((o) => o ?? undefined)
                        : organizationService
                              .resolve({ value: orgName, limit: 5 })
                              .then((orgs) => orgs.find((o) => sameText(o.organizationName, orgName))),
                    found.contactId
                        ? queryClient.fetchQuery(contactDetailQuery(found.contactId)).then((c) => c ?? undefined)
                        : contactService
                              .resolve({
                                  value: found.contact ?? '',
                                  limit: 5,
                                  prefer: orgName ? { conditions: { organizationName: { op: 'contains', value: orgName } } } : null,
                              })
                              .then((contacts) => contacts.find((c) => sameText(c.name, found.contact))),
                ]);
                if (!active) return;

                const defaults = buildQuotationDefaultsFromOpportunity(
                    found,
                    org,
                    contact
                );

                if (!defaults.billingAddress || !defaults.billingCity || !defaults.billingPostalCode) {
                    setAddressPrepopulated(false);
                }

                // Assigned to follows the opportunity's owner; without one, the logged-in user.
                reset(
                    withDefaultAssignee(
                        { ...withAdminQuoteDefaults(defaults, quoteDefaultsKeep(initialData)), ...initialData },
                        'assignedTo',
                        username
                    )
                );
            })
            .catch((err) => {
                if (active) {
                    showToast(
                        err instanceof Error ? err.message : 'Failed to load opportunity details.',
                        'error'
                    );
                }
            })
            .finally(() => {
                if (active) setCreatingFromOpportunity(false);
            });

        return () => {
            active = false;
        };
    }, [isEdit, opportunityId, initialData, reset, showToast, username, queryClient]);

    const defaultBreadcrumbs: BreadcrumbItem[] = isRevise
        ? [
              { label: 'Sales' },
              { label: 'Quotations', href: ROUTES.QUOTATIONS },
              { label: showNumber('quotation') && quotation?.quotationCode ? `Revise: ${quotation.quotationCode}` : 'Revise Quotation' },
          ]
        : isEdit
        ? [
              { label: 'Sales' },
              { label: 'Quotations', href: ROUTES.QUOTATIONS },
              {
                  label: showNumber('quotation') && quotation?.quotationCode
                      ? `${mode === 'view' ? 'View' : 'Edit'}: ${quotation.quotationCode}`
                      : `${mode === 'view' ? 'View' : 'Edit'} Quotation`,
              },
          ]
        : [
              { label: 'Sales' },
              { label: 'Opportunities', href: ROUTES.OPPORTUNITIES },
              {
                  label: showNumber('opportunity') && opportunity?.opportunityCode
                      ? `Quote: ${opportunity.opportunityCode}`
                      : 'Create Quote',
              },
          ];

    // On an invalid save: open the tab holding the first error, then focus that field (as the other forms do) and
    // surface its message in the toast. Hidden tabs can't take focus, so the focus waits for the tab to show.
    const onInvalidSubmit = useCallback(
        (errors: FieldErrors<QuotationFormData>) => {
            const firstPath = firstErrorPath(errors);
            const tab = firstPath ? quotationFieldTab(firstPath) : undefined;
            if (tab) setActiveTab(tab);
            showToast(getFirstErrorText(errors) || 'Please correct the highlighted validation errors.', 'error');
            if (firstPath) {
                requestAnimationFrame(() => {
                    if (!focusFormField(firstPath)) methods.setFocus(firstPath as Path<QuotationFormData>);
                });
            }
        },
        [showToast, setActiveTab, methods]
    );

    const onValidSubmit = async (values: QuotationFormData) => {
        // Only the record itself is saved over, never values built from its lean list row (no line items).
        if (!load.complete) return;
        try {
            let saved: Quotation | undefined;
            let message: string;
            if (isRevise && quotationId) {
                saved = await quotationService.revise(quotationId, values);
                message = showNumber('quotation') ? `Quotation revised as "${saved.quotationCode}"!` : 'Quotation revised successfully!';
            } else if (isEdit && quotationId) {
                saved = await quotationService.update(quotationId, values);
                message = showNumber('quotation')
                    ? `Quotation "${saved?.quotationCode || quotation?.quotationCode || quotationId}" updated successfully!`
                    : 'Quotation updated successfully!';
            } else if (opportunityId) {
                saved = await quotationService.createQuotationFromOpportunity(opportunityId, values);
                message = showNumber('quotation')
                    ? `Quotation "${saved.quotationCode}" created successfully for ${saved.organizationName}!`
                    : `Quotation created successfully for ${saved.organizationName}!`;
            } else {
                saved = await quotationService.create(values);
                message = showNumber('quotation') ? `Quotation "${saved.quotationCode}" created successfully!` : 'Quotation created successfully!';
            }
            // A selected Product Category without a line was dropped by the save (CRM-191 / CRM-253), as on opportunities.
            const removed = saved?.removedProductCategories ?? [];
            reset(removed.length && saved?.productCategory ? { ...values, productCategory: saved.productCategory } : values);
            recordReturn.afterSave({
                listPath: ROUTES.QUOTATIONS,
                message: removed.length ? `${message} ${removedCategoriesMessage(removed)}` : message,
                severity: removed.length ? 'warning' : 'success',
                recordId: saved?.id ?? (isEdit ? quotationId : undefined),
            });
        } catch (err: unknown) {
            showToast(
                err instanceof Error
                    ? err.message
                    : isRevise
                    ? 'Failed to revise quotation.'
                    : isEdit
                    ? 'Failed to update quotation.'
                    : 'Failed to create quotation.',
                'error'
            );
        }
    };

    const handleSave = handleSubmit(onValidSubmit, onInvalidSubmit);

    // "Go back and change it" of the Send for approval dialog opens the saved quotation on its Line Items (CRM-679).
    useSaveFlash(quotationId ? ROUTES.QUOTATION_EDIT(quotationId) : '', (flash) => {
        if (flash.formTab) setActiveTab(flash.formTab as QuotationTabKey);
    });

    // A new quotation is started from its opportunity: Cancel goes back there (its list, or its page when the list is hidden).
    const handleDiscard = () =>
        isEdit ? recordReturn.leave(ROUTES.QUOTATIONS, quotationId) : opportunityReturn.leave(ROUTES.OPPORTUNITIES, opportunityId);

    if (loading) {
        return (
            <Box role="status" aria-label={isEdit ? 'Loading quotation details' : 'Loading opportunity and commercial details'}>
                <BreadcrumbsSkeleton />
                {mode === 'view' ? <RecordDetailSkeleton /> : <FormCardSkeleton />}
            </Box>
        );
    }

    return (
        <FormProvider {...methods}>
            <FormConfigProvider module="quotations">
                <CommonFormLayout
                    isDirty={isDirty}
                    {...recordSaveGate(isRevise ? 'edit' : mode, load)}
                    breadcrumbItems={breadcrumbItems || defaultBreadcrumbs}
                    tabs={QUOTATION_FORM_TABS}
                    activeTab={activeTab}
                    onTabChange={(tabId) => setActiveTab(tabId as QuotationTabKey)}
                    onCancel={handleDiscard}
                    onSave={mode === 'view' ? () => router.push(ROUTES.QUOTATION_EDIT(quotationId!)) : handleSave}
                    submitting={isSubmitting}
                    saveLabel={mode === 'view' ? 'Edit Quotation' : isRevise ? 'Save Revision' : isEdit ? 'Update Quotation' : 'Save Quotation'}
                    stepwise={{ ...stepwise, fieldTab: quotationFieldTab }}
                    cancelLabel={mode === 'view' ? 'Back' : 'Cancel'}
                    // A revision is a new quotation: saving it needs no change from the version it copies.
                    mode={isRevise ? 'create' : mode}
                    banner={isRevise && quotation ? <RevisionBanner quotation={quotation} /> : undefined}
                    headerExtra={
                        mode === 'view' && quotationId ? (
                            <>
                                {revisions.canRevise(quotation) && (
                                    <ReviseQuotationButton onClick={() => router.push(ROUTES.QUOTATION_REVISE(quotationId))} />
                                )}
                                <PdfActionsButton module="QUOTATION" recordId={quotationId} linkedTemplateIds={companyTemplateIds} />
                            </>
                        ) : undefined
                    }
                    recordView={{
                        title: quotation?.organizationName || 'Quotation',
                        code: showNumber('quotation') ? quotation?.quotationCode : undefined,
                        avatarIcon: <ReceiptLongOutlinedIcon sx={{ fontSize: 28 }} />,
                        // An older version stays as it was sent (CRM-237): no Edit.
                        editHref: quotationId && !revisions.isSuperseded(quotation) ? ROUTES.QUOTATION_EDIT(quotationId) : undefined,
                        editLabel: 'Edit Quotation',
                        backHref: ROUTES.QUOTATIONS,
                        audit: quotation
                            ? { createdAt: quotation.createdAt, createdBy: quotation.createdBy, updatedAt: quotation.updatedAt, updatedBy: quotation.updatedBy, assignedTo: quotation.assignedTo }
                            : undefined,
                    }}
                    disableContentPadding
                    toast={
                        <AppToast
                            open={toast.open}
                            message={toast.message}
                            severity={toast.severity}
                            onClose={closeToast}
                        />
                    }
                >
                    {mode === 'view' && quotation && revisions.isSuperseded(quotation) && (
                        <Box sx={{ p: 2.5, pb: 0 }}>
                            <Alert severity="info">
                                This version has been revised. It stays as it was sent and can&apos;t be edited; open its latest version to make changes.
                            </Alert>
                        </Box>
                    )}
                    {quoteMissing.length > 0 && opportunityId && (
                        <Box sx={{ p: 2.5, pb: 0 }}>
                            <Alert
                                severity="error"
                                sx={{ flexWrap: { xs: 'wrap', sm: 'nowrap' }, '& .MuiAlert-message': { minWidth: 0 } }}
                                action={
                                    <Button color="inherit" size="small" onClick={() => router.push(ROUTES.OPPORTUNITY_EDIT(opportunityId))}>
                                        Edit Opportunity
                                    </Button>
                                }
                            >
                                <QuoteReadinessList missing={quoteMissing} />
                            </Alert>
                        </Box>
                    )}
                    {!addressPrepopulated && (
                        <Box sx={{ p: 2.5, pb: 0 }}>
                            <Alert severity="info">
                                <strong>Address Requirement:</strong> Please ensure the complete billing address
                                (Street, City, State, and PIN code) is provided in the &quot;Address Information&quot; tab.
                                Quotation generation requires a valid invoice address.
                            </Alert>
                        </Box>
                    )}

                    {/* ── Keep all 3 panels mounted to preserve React Hook Form state across tabs ── */}
                    <div hidden={activeTab !== 'overview'}>
                        <QuotationOverviewSection isNew={!isEdit || isRevise} lockProductCategory={lockProductCategory} />
                        <DynamicModuleCustomFields module="quotations" tabKey="overview" />
                    </div>

                    <div hidden={activeTab !== 'line_items'}>
                        {load.complete ? (
                            <QuotationLineItemsSection
                                locked={lockLineItems}
                                lockedHint="Line items come from the opportunity. To change them, edit the opportunity before creating the quote."
                            />
                        ) : (
                            <LineItemsPending load={load} />
                        )}
                        <DynamicModuleCustomFields module="quotations" tabKey="line_items" />
                    </div>

                    <div hidden={activeTab !== 'address'}>
                        <QuotationAddressSection />
                        <DynamicModuleCustomFields module="quotations" tabKey="address" />
                    </div>
                </CommonFormLayout>
            </FormConfigProvider>
        </FormProvider>
    );
}

export default CreateQuoteForm;
